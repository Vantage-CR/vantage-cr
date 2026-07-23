#!/usr/bin/env tsx
/**
 * Phase 1 acceptance CLI (issue #10): one command that ingests a real PR (or a
 * local commit range) and prints a complete review plan plus a coverage report,
 * proving the ingest → code-intel → core loop end-to-end before any UI exists.
 *
 *   pnpm run acceptance -- <pr-url> [--base <ref>] [--grouping g] [--sequencing s]
 *   pnpm run acceptance -- --cwd <checkout> --range <a..b> [...]
 *
 * Exits non-zero unless the coverage invariant reports complete.
 */

import { execFile } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
	chunkBoundaryMap,
	createTreeSitterCodeIntel,
	languageForPath,
	type SourceFile,
} from '@vantage-cr/code-intel';
import {
	buildPlan,
	type CoverageReport,
	checkCoverageInvariant,
	sequencePlan,
} from '@vantage-cr/core';
import {
	acquireLocalDiff,
	acquirePullRequestDiff,
	cloneRepository,
	type IngestError,
} from '@vantage-cr/ingest';
import {
	type ChangedRegion,
	err,
	type GitPort,
	type GroupingStrategy,
	ok,
	type PlanFile,
	type Result,
	type SequencingStrategy,
} from '@vantage-cr/protocol';

// ---------------------------------------------------------------------------
// types
// ---------------------------------------------------------------------------

export type AcceptanceInput = {
	/** Ingest a PR/MR by URL (clones into a scratch dir)… */
	prUrl?: string;
	/** …or diff an existing local checkout. */
	cwd?: string;
	range?: string;
	baseRef?: string;
	grouping?: GroupingStrategy;
	sequencing?: SequencingStrategy;
};

export type AcceptanceResult = {
	plan: PlanFile;
	coverage: CoverageReport;
	dependencyOrder: readonly string[];
};

// ---------------------------------------------------------------------------
// pipeline
// ---------------------------------------------------------------------------

/**
 * The full Phase 1 loop over an injected GitPort: acquire changed regions,
 * read changed files at the diffed commit, derive chunk boundaries and the
 * file dependency order, build and sequence the plan, and check the coverage
 * invariant. Expected failures (bad URL, git errors) come back as a Result.
 */
export async function runAcceptance(
	git: GitPort,
	input: AcceptanceInput,
): Promise<Result<AcceptanceResult, IngestError>> {
	const acquired = await acquireRegions(git, input);
	if (!acquired.ok) return acquired;
	const { cwd, revision, regions } = acquired.value;

	const files = await readChangedFiles(git, cwd, revision, regions);
	const codeIntel = await createTreeSitterCodeIntel();
	const chunkBoundaries = await chunkBoundaryMap(codeIntel, files);
	const repoIndex = await codeIntel.indexRepo(files);
	const dependencyOrder = repoIndex.fileDependencyOrder();

	const plan = sequencePlan({
		plan: buildPlan({
			changedRegions: regions,
			rationale: `Phase 1 acceptance run over ${input.prUrl ?? input.range ?? 'diff'}`,
			grouping: input.grouping ?? 'by-function',
			chunkBoundaries,
		}),
		sequencing: input.sequencing ?? 'dependency-order',
		dependencyOrder,
	});
	const coverage = checkCoverageInvariant(regions, plan);
	return ok({ plan, coverage, dependencyOrder });
}

type AcquiredDiff = {
	cwd: string;
	/** The commit whose tree the changed files are read from. */
	revision: string;
	regions: readonly ChangedRegion[];
};

async function acquireRegions(
	git: GitPort,
	input: AcceptanceInput,
): Promise<Result<AcquiredDiff, IngestError>> {
	if (input.prUrl !== undefined) {
		const scratch = mkdtempSync(join(tmpdir(), 'vcr-acceptance-'));
		const checkout = join(scratch, 'repo');
		const cloned = await cloneRepository(git, {
			url: repositoryUrlOf(input.prUrl),
			targetDir: checkout,
			cwd: scratch,
		});
		if (!cloned.ok) return cloned;
		const diff = await acquirePullRequestDiff(git, {
			cwd: checkout,
			url: input.prUrl,
			baseRef: input.baseRef,
		});
		if (!diff.ok) return diff;
		return ok({
			cwd: checkout,
			revision: diff.value.headSha,
			regions: diff.value.regions,
		});
	}

	if (
		input.cwd === undefined ||
		input.range === undefined ||
		input.range.trim() === ''
	) {
		return err<IngestError>({
			code: 'unrecognized-url',
			message: 'provide a PR url, or --cwd with --range',
		});
	}
	if (input.baseRef !== undefined) {
		return err<IngestError>({
			code: 'unrecognized-url',
			message: '--base applies to PR mode only; encode the base in --range',
		});
	}
	// A bare committish would diff against the working tree, whose content
	// cannot be read back via `git show` — require an explicit two-sided range
	// so the head side is a commit.
	if (!input.range.includes('..')) {
		return err<IngestError>({
			code: 'unrecognized-url',
			message: `--range must be two-sided (<base>..<head>), got: ${input.range}`,
		});
	}
	const diff = await acquireLocalDiff(git, {
		cwd: input.cwd,
		range: input.range,
	});
	if (!diff.ok) return diff;
	// The range's right-hand side is the head; let git resolve it.
	const head = input.range.split('...').pop()?.split('..').pop() ?? 'HEAD';
	return ok({ cwd: input.cwd, revision: head, regions: diff.value });
}

/** The repository clone URL for a PR/MR URL (strip the /pull|/merge_requests tail). */
function repositoryUrlOf(prUrl: string): string {
	return prUrl
		.replace(/\/(-\/)?merge_requests\/\d+.*$/, '')
		.replace(/\/pull\/\d+.*$/, '');
}

/**
 * Reads each changed file's content at `revision`. Files that cannot be read
 * (deleted at head, binary quirks) are skipped — the plan still covers their
 * lines via the whole-file fallback; only chunking/ordering lose precision.
 */
async function readChangedFiles(
	git: GitPort,
	cwd: string,
	revision: string,
	regions: readonly ChangedRegion[],
): Promise<SourceFile[]> {
	const files: SourceFile[] = [];
	const paths = [...new Set(regions.map((region) => region.path))];
	for (const path of paths) {
		if (languageForPath(path) === undefined) continue;
		const shown = await git.run(cwd, ['show', `${revision}:${path}`]);
		if (shown.ok) files.push({ path, source: shown.value });
	}
	return files;
}

// ---------------------------------------------------------------------------
// rendering
// ---------------------------------------------------------------------------

export function renderReport(result: AcceptanceResult): string {
	const { plan, coverage, dependencyOrder } = result;
	const lines: string[] = [];
	lines.push(
		`plan: ${plan.items.length} item(s) — grouping ${plan.strategy.grouping}, sequencing ${plan.strategy.sequencing}`,
		'',
	);
	plan.items.forEach((item, position) => {
		const spans = item.regions
			.map(
				(region) =>
					`${region.path}:${region.ranges.map((r) => (r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`)).join(',')}`,
			)
			.join(' + ');
		lines.push(
			`  ${String(position + 1).padStart(3)}. [${item.state}] ${spans}`,
		);
	});
	// A fresh plan is complete when every changed line is *mapped*; resolution
	// (approve/reject/exclude) is the human review that follows — its pending
	// count is reported, never judged.
	const mapped = coverage.unmappedLines.length === 0;
	lines.push(
		'',
		`dependency order: ${dependencyOrder.join(' → ') || '(none)'}`,
		'',
		`plan coverage: ${mapped ? 'COMPLETE' : 'INCOMPLETE'} (${coverage.unmappedLines.length} unmapped line(s))`,
		`awaiting review: ${coverage.unresolvedLines.length} line(s) in pending items`,
	);
	return lines.join('\n');
}

// ---------------------------------------------------------------------------
// CLI entry
// ---------------------------------------------------------------------------

const execFileAsync = promisify(execFile);

/** GitPort over the system git binary; expected git failures become Results. */
export function systemGitPort(): GitPort {
	return {
		async run(cwd, args) {
			try {
				const { stdout } = await execFileAsync('git', [...args], {
					cwd,
					maxBuffer: 64 * 1024 * 1024,
				});
				return ok(stdout);
			} catch (error) {
				return err(error instanceof Error ? error : new Error(String(error)));
			}
		},
	};
}

function parseArgs(argv: readonly string[]): AcceptanceInput {
	const input: AcceptanceInput = {};
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === undefined) break;
		// pnpm forwards the `--` separator verbatim; it is not an option.
		if (arg === '--') continue;
		if (!arg.startsWith('--')) {
			input.prUrl = arg;
			continue;
		}
		const value = argv[index + 1];
		if (value === undefined) throw new Error(`missing value for ${arg}`);
		index += 1;
		applyOption(input, arg, value);
	}
	return input;
}

function applyOption(
	input: AcceptanceInput,
	option: string,
	value: string,
): void {
	if (option === '--cwd') input.cwd = value;
	else if (option === '--range') input.range = value;
	else if (option === '--base') input.baseRef = value;
	else if (option === '--grouping') input.grouping = asGrouping(value);
	else if (option === '--sequencing') input.sequencing = asSequencing(value);
	else throw new Error(`unknown option ${option}`);
}

function asGrouping(value: string): GroupingStrategy {
	if (
		value === 'by-file' ||
		value === 'by-function' ||
		value === 'by-logical-chunk'
	) {
		return value;
	}
	throw new Error(`unknown grouping: ${value}`);
}

function asSequencing(value: string): SequencingStrategy {
	if (
		value === 'types-first' ||
		value === 'dependency-order' ||
		value === 'bottom-up'
	) {
		return value;
	}
	throw new Error(`unknown sequencing: ${value}`);
}

async function main(): Promise<void> {
	const input = parseArgs(process.argv.slice(2));
	const result = await runAcceptance(systemGitPort(), input);
	if (!result.ok) {
		console.error(`acceptance: ${result.error.code}: ${result.error.message}`);
		process.exitCode = 2;
		return;
	}
	console.log(renderReport(result.value));
	// Exit criterion: the built plan maps every changed line. Resolution state
	// is inherently pending pre-review and never fails the acceptance.
	if (result.value.coverage.unmappedLines.length > 0) process.exitCode = 1;
}

// Only run as a CLI when executed directly, not when imported by tests.
if (process.argv[1]?.endsWith('phase1-acceptance.ts') === true) {
	main().catch((error: unknown) => {
		console.error(error);
		process.exitCode = 2;
	});
}
