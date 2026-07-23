import { describe, expect, it } from 'vitest';
import { parsePullRequestUrl, pullRequestHeadRef } from './pull-request';

describe('parsePullRequestUrl', () => {
	it('parses a github.com pull request URL', () => {
		const result = parsePullRequestUrl(
			'https://github.com/vantage-cr/vantage-cr/pull/28',
		);
		expect(result).toEqual({
			ok: true,
			value: {
				provider: 'github',
				host: 'github.com',
				projectPath: 'vantage-cr/vantage-cr',
				number: 28,
			},
		});
	});

	it('parses a GitHub Enterprise host by URL shape, not hostname', () => {
		const result = parsePullRequestUrl(
			'https://github.acme.internal/team/app/pull/7',
		);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.provider).toBe('github');
			expect(result.value.host).toBe('github.acme.internal');
			expect(result.value.number).toBe(7);
		}
	});

	it('parses a GitLab MR URL, keeping a nested group path whole', () => {
		const result = parsePullRequestUrl(
			'https://gitlab.com/group/subgroup/app/-/merge_requests/42',
		);
		expect(result).toEqual({
			ok: true,
			value: {
				provider: 'gitlab',
				host: 'gitlab.com',
				projectPath: 'group/subgroup/app',
				number: 42,
			},
		});
	});

	it('tolerates a trailing slash, query, or fragment', () => {
		for (const url of [
			'https://github.com/o/r/pull/5/',
			'https://github.com/o/r/pull/5?w=1',
			'https://github.com/o/r/pull/5#discussion',
			'https://github.com/o/r/pull/5/files',
		]) {
			const result = parsePullRequestUrl(url);
			expect(result.ok).toBe(true);
			if (result.ok)
				expect(result.value).toMatchObject({ projectPath: 'o/r', number: 5 });
		}
	});

	it('rejects a non-positive PR/MR number (e.g. /pull/0)', () => {
		for (const url of [
			'https://github.com/o/r/pull/0',
			'https://github.com/o/r/pull/00',
			'https://gitlab.com/o/r/-/merge_requests/0',
		]) {
			const result = parsePullRequestUrl(url);
			expect(result.ok).toBe(false);
			if (!result.ok) expect(result.error.code).toBe('unrecognized-url');
		}
	});

	it('prefers the more-specific GitLab MR shape when both could match', () => {
		const result = parsePullRequestUrl(
			'https://gitlab.com/x/pull/9/-/merge_requests/5',
		);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.provider).toBe('gitlab');
			expect(result.value.number).toBe(5);
			expect(result.value.projectPath).toBe('x/pull/9');
		}
	});

	it('rejects a URL that is neither a PR nor an MR', () => {
		for (const url of [
			'https://github.com/o/r',
			'https://github.com/o/r/issues/5',
			'https://example.com/whatever',
			'not a url',
		]) {
			const result = parsePullRequestUrl(url);
			expect(result.ok).toBe(false);
			if (!result.ok) expect(result.error.code).toBe('unrecognized-url');
		}
	});
});

describe('pullRequestHeadRef', () => {
	it('maps providers to their head ref namespace', () => {
		expect(pullRequestHeadRef('github', 12)).toBe('refs/pull/12/head');
		expect(pullRequestHeadRef('gitlab', 12)).toBe(
			'refs/merge-requests/12/head',
		);
	});

	it('throws on a non-positive number — a contract violation', () => {
		expect(() => pullRequestHeadRef('github', 0)).toThrow();
		expect(() => pullRequestHeadRef('github', -1)).toThrow();
	});
});
