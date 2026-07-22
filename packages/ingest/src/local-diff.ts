import type { ChangedRegion, GitPort, Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { parseUnifiedDiff } from './unified-diff';

/**
 * A diff to acquire from a local checkout. `range` is a revision range git
 * diff accepts — `main...feature` (changes on feature since the merge base,
 * the PR-review shape) or `base..head`. A bare commit is not a range: `git
 * diff <commit>` compares the working tree to that commit, so pass `<commit>^..<commit>`
 * to review a single commit's own changes.
 */
export type DiffRangeInput = {
	/** Absolute path to the git working tree. */
	cwd: string;
	range: string;
};

export type IngestError = {
	code: 'git-failed';
	message: string;
};

/**
 * Acquires the changed regions of a commit range from a local checkout,
 * shelling out to git through the injected {@link GitPort}. This is the engine
 * every other diff source reduces to.
 *
 * @throws if `range` is empty — a caller contract violation. A git failure
 * (bad range, not a repository) is an expected outcome of valid use and comes
 * back as a failed Result instead.
 */
export async function acquireLocalDiff(
	git: GitPort,
	input: DiffRangeInput,
): Promise<Result<readonly ChangedRegion[], IngestError>> {
	if (input.range.trim() === '') {
		throw new Error('range is required');
	}

	// Pin everything that affects pathname rendering so parseNewPath's `b/`
	// strip is sound regardless of host git config: core.quotepath=false emits
	// raw UTF-8 (not octal-escaped) paths, and explicit prefixes override
	// diff.mnemonicPrefix / diff.noprefix.
	const diff = await git.run(input.cwd, [
		'-c',
		'core.quotepath=false',
		'diff',
		'--no-color',
		'--no-ext-diff',
		'-U0',
		'-M',
		'--src-prefix=a/',
		'--dst-prefix=b/',
		input.range,
		'--',
	]);
	if (!diff.ok) {
		return err({ code: 'git-failed', message: diff.error.message });
	}
	return ok(parseUnifiedDiff(diff.value));
}
