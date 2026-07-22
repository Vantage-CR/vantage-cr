import type { ChangedRegion, GitPort, Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { parseUnifiedDiff } from './unified-diff';

/**
 * A diff to acquire from a local checkout. `range` is any revision range git
 * accepts — `main...feature` (changes on feature since the merge base, the
 * PR-review shape), `base..head`, or a single commit.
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

	const diff = await git.run(input.cwd, [
		'diff',
		'--no-color',
		'--no-ext-diff',
		'-U0',
		'-M',
		input.range,
		'--',
	]);
	if (!diff.ok) {
		return err({ code: 'git-failed', message: diff.error.message });
	}
	return ok(parseUnifiedDiff(diff.value));
}
