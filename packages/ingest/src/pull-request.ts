import type { Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import type { IngestError } from './errors';

/**
 * A pull request (GitHub) or merge request (GitLab) identified from its URL.
 * `projectPath` is the full namespace/repo path — kept whole because GitLab
 * groups nest arbitrarily deep (`group/subgroup/repo`).
 */
export type PullRequestProvider = 'github' | 'gitlab';

export type PullRequestRef = {
	provider: PullRequestProvider;
	host: string;
	projectPath: string;
	number: number;
};

const GITHUB_PR = /^https?:\/\/([^/]+)\/(.+)\/pull\/(\d+)(?:[/?#]|$)/;
const GITLAB_MR =
	/^https?:\/\/([^/]+)\/(.+)\/-\/merge_requests\/(\d+)(?:[/?#]|$)/;

/**
 * Parses a GitHub pull-request or GitLab merge-request URL. Providers are
 * distinguished by URL shape (`/pull/N` vs `/-/merge_requests/N`), not by host,
 * so self-hosted GitHub Enterprise / GitLab instances parse correctly.
 */
export function parsePullRequestUrl(
	url: string,
): Result<PullRequestRef, IngestError> {
	// GitLab first: its `/-/merge_requests/N` shape is more specific, so a
	// project path that happens to contain `/pull/N` isn't mis-claimed by the
	// GitHub pattern's greedy path segment.
	const gitlab = GITLAB_MR.exec(url);
	if (gitlab) {
		return refFrom('gitlab', gitlab);
	}
	const github = GITHUB_PR.exec(url);
	if (github) {
		return refFrom('github', github);
	}
	return err<IngestError>({
		code: 'unrecognized-url',
		message: `not a GitHub PR or GitLab MR URL: ${url}`,
	});
}

/**
 * The git ref under which a provider publishes a PR/MR head. Fetching it brings
 * the proposed changes into a local checkout without a provider API.
 */
export function pullRequestHeadRef(
	provider: PullRequestProvider,
	number: number,
): string {
	if (!Number.isInteger(number) || number <= 0) {
		throw new Error(
			`pull request number must be a positive integer, got ${number}`,
		);
	}
	return provider === 'github'
		? `refs/pull/${number}/head`
		: `refs/merge-requests/${number}/head`;
}

function refFrom(
	provider: PullRequestProvider,
	match: RegExpExecArray,
): Result<PullRequestRef, IngestError> {
	const host = match[1];
	const projectPath = match[2];
	const rawNumber = match[3];
	if (
		host === undefined ||
		projectPath === undefined ||
		rawNumber === undefined
	) {
		return err<IngestError>({
			code: 'unrecognized-url',
			message: 'malformed PR/MR URL',
		});
	}
	// The number comes from untrusted URL input, so a non-positive value (e.g.
	// `/pull/0`) is an expected parse failure, not a caller contract violation.
	const number = Number.parseInt(rawNumber, 10);
	if (!Number.isSafeInteger(number) || number <= 0) {
		return err<IngestError>({
			code: 'unrecognized-url',
			message: `PR/MR number must be a positive integer: ${rawNumber}`,
		});
	}
	return ok({
		provider,
		host,
		projectPath: projectPath.replace(/\/$/, ''),
		number,
	});
}
