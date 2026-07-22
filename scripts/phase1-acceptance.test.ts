import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
	renderReport,
	runAcceptance,
	systemGitPort,
} from './phase1-acceptance';

const fixtures: string[] = [];

afterAll(() => {
	for (const dir of fixtures) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, args: readonly string[]): string {
	return execFileSync('git', [...args], { cwd, encoding: 'utf8' });
}

/** A repo whose feature branch changes two TS files with a cross-file call. */
function makeFixtureRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), 'vcr-acceptance-test-'));
	fixtures.push(dir);
	git(dir, ['init', '-q', '-b', 'main']);
	git(dir, ['config', 'user.email', 'test@example.com']);
	git(dir, ['config', 'user.name', 'Test']);

	writeFileSync(
		join(dir, 'util.ts'),
		`export function helper(x: number): number {\n\treturn x;\n}\n`,
	);
	writeFileSync(
		join(dir, 'core.ts'),
		`import { helper } from './util';\nexport function run(): number {\n\treturn helper(1);\n}\n`,
	);
	git(dir, ['add', '.']);
	git(dir, ['commit', '-q', '-m', 'base']);

	git(dir, ['checkout', '-q', '-b', 'feature']);
	writeFileSync(
		join(dir, 'util.ts'),
		[
			`export function helper(x: number): number {`,
			`\treturn x * 2;`,
			`}`,
			`export function extra(): number {`,
			`\treturn helper(3);`,
			`}`,
			``,
		].join('\n'),
	);
	writeFileSync(
		join(dir, 'core.ts'),
		[
			`import { helper, extra } from './util';`,
			`export function run(): number {`,
			`\treturn helper(1) + extra();`,
			`}`,
			``,
		].join('\n'),
	);
	git(dir, ['add', '.']);
	git(dir, ['commit', '-q', '-m', 'feature work']);
	return dir;
}

describe('phase 1 acceptance pipeline (local mode)', () => {
	it('produces a complete, dependency-ordered plan and coverage report', async () => {
		const repo = makeFixtureRepo();
		const result = await runAcceptance(systemGitPort(), {
			cwd: repo,
			range: 'main...feature',
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const { plan, coverage, dependencyOrder } = result.value;

		// The exit criterion: every changed line maps to a plan item. Resolution
		// is pending by construction (review hasn't happened), so the full
		// terminal-state invariant is intentionally not asserted here.
		expect(coverage.unmappedLines).toEqual([]);
		expect(coverage.unresolvedLines.length).toBeGreaterThan(0);

		// by-function grouping split util.ts at its two function boundaries.
		const utilItems = plan.items.filter((item) =>
			item.regions.some((region) => region.path === 'util.ts'),
		);
		expect(utilItems.length).toBeGreaterThan(1);

		// The dependee (util) precedes its consumer (core) — both in the file
		// order and in the sequenced plan.
		expect(dependencyOrder).toEqual(['util.ts', 'core.ts']);
		const firstPaths = plan.items.map((item) => item.regions[0]?.path);
		expect(firstPaths.indexOf('util.ts')).toBeLessThan(
			firstPaths.indexOf('core.ts'),
		);

		// Every item starts pending — no verdicts anywhere in the pipeline.
		expect(plan.items.every((item) => item.state === 'pending')).toBe(true);
	});

	it('renders a readable report and fails closed on bad input', async () => {
		const repo = makeFixtureRepo();
		const result = await runAcceptance(systemGitPort(), {
			cwd: repo,
			range: 'main...feature',
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;

		const report = renderReport(result.value);
		expect(report).toContain('plan coverage: COMPLETE (0 unmapped line(s))');
		expect(report).toContain('dependency order: util.ts → core.ts');
		expect(report).toMatch(/awaiting review: \d+ line\(s\)/);

		const bad = await runAcceptance(systemGitPort(), {});
		expect(bad.ok).toBe(false);
	});

	it('rejects degenerate local-mode inputs as Results, never throws', async () => {
		const repo = makeFixtureRepo();
		// Empty range.
		const empty = await runAcceptance(systemGitPort(), {
			cwd: repo,
			range: '   ',
		});
		expect(empty.ok).toBe(false);
		// --base is PR-mode only.
		const withBase = await runAcceptance(systemGitPort(), {
			cwd: repo,
			range: 'main...feature',
			baseRef: 'main',
		});
		expect(withBase.ok).toBe(false);
		// A bare committish would diff the working tree — unreadable via git show.
		const bare = await runAcceptance(systemGitPort(), {
			cwd: repo,
			range: 'main',
		});
		expect(bare.ok).toBe(false);
		if (!bare.ok) expect(bare.error.message).toContain('two-sided');
	});
});
