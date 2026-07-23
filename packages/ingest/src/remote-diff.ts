import type { ChangedRegion, GitPort, Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import type { IngestError } from './errors';
import { acquireLocalDiff } from './local-diff';
import type { PullRequestRef } from './pull-request';
import { parsePullRequestUrl, pullRequestHeadRef } from './pull-request';

export type CloneInput = {
	url: string;
	/** Destination path for the checkout (created by clone). */
	targetDir: string;
	/** An existing directory to run `git clone` from. */
	cwd: string;
};

export type PullRequestDiffInput = {
	/** A local checkout whose `remote` points at the PR/MR's repository. */
	cwd: string;
	url: string;
	/**
	 * The base to diff against, e.g. `origin/main`. Defaults to the remote's
	 * default branch (`<remote>/HEAD`). A PR's true base branch is provider
	 * metadata, so pass it explicitly when it isn't the default.
	 */
	baseRef?: string;
	/** Remote name to fetch from; defaults to `origin`. */
	remote?: string;
};

export type PullRequestDiff = {
	ref: PullRequestRef;
	regions: readonly ChangedRegion[];
	/** The exact commit the diff was taken against — read file contents here. */
	headSha: string;
};

/** Clones `url` into `targetDir`. Thin wrapper for setting up a PR checkout. */
export async function cloneRepository(
	git: GitPort,
	input: CloneInput,
): Promise<Result<void, IngestError>> {
	const result = await git.run(input.cwd, [
		'clone',
		input.url,
		input.targetDir,
	]);
	return result.ok
		? ok(undefined)
		: err({ code: 'git-failed', message: result.error.message });
}

/**
 * Acquires the changed regions of a GitHub PR or GitLab MR by fetching its head
 * ref into the local checkout and diffing it against the base — the same
 * `ChangedRegion[]` a local checkout of those commits would yield, which is
 * this issue's acceptance. Reduces entirely to {@link acquireLocalDiff}.
 *
 * A malformed URL, a git failure, or an unresolvable base come back as failed
 * Results.
 */
export async function acquirePullRequestDiff(
	git: GitPort,
	input: PullRequestDiffInput,
): Promise<Result<PullRequestDiff, IngestError>> {
	const parsed = parsePullRequestUrl(input.url);
	if (!parsed.ok) return parsed;
	const ref = parsed.value;
	const remote = input.remote ?? 'origin';

	const headRef = pullRequestHeadRef(ref.provider, ref.number);
	const fetched = await git.run(input.cwd, ['fetch', remote, headRef]);
	if (!fetched.ok) {
		return err({ code: 'git-failed', message: fetched.error.message });
	}

	// Pin the fetched head to a sha immediately, so a concurrent fetch on the
	// same checkout can't move FETCH_HEAD out from under the diff.
	const head = await git.run(input.cwd, ['rev-parse', 'FETCH_HEAD']);
	if (!head.ok) {
		return err({ code: 'git-failed', message: head.error.message });
	}
	const headSha = head.value.trim();

	const base = await resolveBase(git, input.cwd, input.baseRef, remote);
	if (!base.ok) return base;

	const diff = await acquireLocalDiff(git, {
		cwd: input.cwd,
		range: `${base.value}...${headSha}`,
	});
	if (!diff.ok) return diff;
	return ok({ ref, regions: diff.value, headSha });
}

/** Uses an explicit base if given, else the remote's default branch. */
async function resolveBase(
	git: GitPort,
	cwd: string,
	baseRef: string | undefined,
	remote: string,
): Promise<Result<string, IngestError>> {
	if (baseRef !== undefined && baseRef.trim() !== '') {
		return ok(baseRef.trim());
	}
	const head = await git.run(cwd, [
		'rev-parse',
		'--abbrev-ref',
		`${remote}/HEAD`,
	]);
	if (!head.ok) {
		return err<IngestError>({
			code: 'base-unresolved',
			message: `could not resolve ${remote}/HEAD; pass baseRef explicitly`,
		});
	}
	return ok(head.value.trim());
}
