import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
	cleanupFixtures,
	git,
	initRepo,
	lines,
	makeTempDir,
	nodeGitPort,
	writeAndCommit,
} from './git-fixture';
import { acquireLocalDiff } from './local-diff';
import { acquirePullRequestDiff, cloneRepository } from './remote-diff';

afterEach(cleanupFixtures);

/**
 * Builds a bare "origin" holding `main` plus a PR/MR head ref, and returns both
 * the bare path and the head commit sha so tests can cross-check against a
 * direct local diff. The head branch is pushed to `refPath` (e.g.
 * `refs/pull/1/head`) exactly as GitHub/GitLab publish it.
 */
function makeOriginWithPr(refPath: string): {
	origin: string;
	headSha: string;
} {
	const seed = initRepo();
	writeAndCommit(
		seed,
		{ 'app.ts': lines('one', 'two', 'three', 'four') },
		'base',
	);
	git(seed, ['checkout', '-q', '-b', 'pr-branch']);
	writeAndCommit(
		seed,
		{
			'app.ts': lines('one', 'CHANGED', 'three', 'four', 'added5'),
			'new.ts': lines('n1', 'n2'),
		},
		'pr work',
	);
	const headSha = git(seed, ['rev-parse', 'HEAD']).trim();

	const origin = makeTempDir('vcr-origin-');
	git(origin, ['init', '-q', '--bare', '-b', 'main']);
	git(seed, ['push', '-q', origin, 'main']);
	git(seed, ['push', '-q', origin, `HEAD:${refPath}`]);
	return { origin, headSha };
}

describe('acquirePullRequestDiff', () => {
	it('ingests a GitHub PR to the same ChangedRegion[] as a direct local diff', async () => {
		const { origin, headSha } = makeOriginWithPr('refs/pull/1/head');
		const clone = join(makeTempDir('vcr-clone-'), 'repo');
		const cloned = await cloneRepository(nodeGitPort(), {
			url: origin,
			targetDir: clone,
			cwd: makeTempDir('vcr-run-'),
		});
		expect(cloned.ok).toBe(true);

		const viaPr = await acquirePullRequestDiff(nodeGitPort(), {
			cwd: clone,
			url: 'https://github.com/owner/repo/pull/1',
		});
		// The reference: fetch the same head, diff origin/main...<sha> directly.
		await nodeGitPort().run(clone, ['fetch', 'origin', 'refs/pull/1/head']);
		const viaLocal = await acquireLocalDiff(nodeGitPort(), {
			cwd: clone,
			range: `origin/main...${headSha}`,
		});

		expect(viaPr.ok).toBe(true);
		expect(viaLocal.ok).toBe(true);
		if (viaPr.ok && viaLocal.ok) {
			expect(viaPr.value.ref).toMatchObject({ provider: 'github', number: 1 });
			// The exact diffed commit is exposed so callers can read files at it.
			expect(viaPr.value.headSha).toBe(headSha);
			expect(viaPr.value.regions).toEqual(viaLocal.value);
			expect(viaPr.value.regions).toEqual([
				{
					path: 'app.ts',
					ranges: [
						{ start: 2, end: 2 },
						{ start: 5, end: 5 },
					],
				},
				{ path: 'new.ts', ranges: [{ start: 1, end: 2 }] },
			]);
		}
	});

	it('ingests a GitLab MR via its merge-requests head ref', async () => {
		const { origin } = makeOriginWithPr('refs/merge-requests/2/head');
		const clone = join(makeTempDir('vcr-clone-'), 'repo');
		await cloneRepository(nodeGitPort(), {
			url: origin,
			targetDir: clone,
			cwd: makeTempDir('vcr-run-'),
		});

		const result = await acquirePullRequestDiff(nodeGitPort(), {
			cwd: clone,
			url: 'https://gitlab.com/group/app/-/merge_requests/2',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.ref).toMatchObject({ provider: 'gitlab', number: 2 });
			expect(result.value.regions).toEqual([
				{
					path: 'app.ts',
					ranges: [
						{ start: 2, end: 2 },
						{ start: 5, end: 5 },
					],
				},
				{ path: 'new.ts', ranges: [{ start: 1, end: 2 }] },
			]);
		}
	});

	it('defaults the base to the remote default branch when none is given', async () => {
		const { origin } = makeOriginWithPr('refs/pull/3/head');
		const clone = join(makeTempDir('vcr-clone-'), 'repo');
		await cloneRepository(nodeGitPort(), {
			url: origin,
			targetDir: clone,
			cwd: makeTempDir('vcr-run-'),
		});
		// No baseRef — resolveBase must fall back to origin/HEAD (origin/main).
		const result = await acquirePullRequestDiff(nodeGitPort(), {
			cwd: clone,
			url: 'https://github.com/owner/repo/pull/3',
		});
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value.regions.length).toBeGreaterThan(0);
	});

	it('returns unrecognized-url for a non PR/MR URL', async () => {
		const dir = initRepo();
		const result = await acquirePullRequestDiff(nodeGitPort(), {
			cwd: dir,
			url: 'https://github.com/owner/repo/issues/9',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('unrecognized-url');
	});

	it('returns a Result (does not throw) for a /pull/0 URL', async () => {
		const dir = initRepo();
		const result = await acquirePullRequestDiff(nodeGitPort(), {
			cwd: dir,
			url: 'https://github.com/owner/repo/pull/0',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('unrecognized-url');
	});

	it('honors an explicit (whitespace-padded) baseRef', async () => {
		const { origin } = makeOriginWithPr('refs/pull/1/head');
		const clone = join(makeTempDir('vcr-clone-'), 'repo');
		await cloneRepository(nodeGitPort(), {
			url: origin,
			targetDir: clone,
			cwd: makeTempDir('vcr-run-'),
		});
		const result = await acquirePullRequestDiff(nodeGitPort(), {
			cwd: clone,
			url: 'https://github.com/owner/repo/pull/1',
			baseRef: '  origin/main  ',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.regions).toEqual([
				{
					path: 'app.ts',
					ranges: [
						{ start: 2, end: 2 },
						{ start: 5, end: 5 },
					],
				},
				{ path: 'new.ts', ranges: [{ start: 1, end: 2 }] },
			]);
		}
	});

	it('returns base-unresolved when no base is given and origin/HEAD is absent', async () => {
		const { origin } = makeOriginWithPr('refs/pull/1/head');
		const clone = join(makeTempDir('vcr-clone-'), 'repo');
		await cloneRepository(nodeGitPort(), {
			url: origin,
			targetDir: clone,
			cwd: makeTempDir('vcr-run-'),
		});
		git(clone, ['remote', 'set-head', 'origin', '-d']); // drop origin/HEAD
		const result = await acquirePullRequestDiff(nodeGitPort(), {
			cwd: clone,
			url: 'https://github.com/owner/repo/pull/1',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('base-unresolved');
	});

	it('returns git-failed when the head ref is not on the remote', async () => {
		const { origin } = makeOriginWithPr('refs/pull/1/head');
		const clone = join(makeTempDir('vcr-clone-'), 'repo');
		await cloneRepository(nodeGitPort(), {
			url: origin,
			targetDir: clone,
			cwd: makeTempDir('vcr-run-'),
		});
		const result = await acquirePullRequestDiff(nodeGitPort(), {
			cwd: clone,
			url: 'https://github.com/owner/repo/pull/999',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('git-failed');
	});
});
