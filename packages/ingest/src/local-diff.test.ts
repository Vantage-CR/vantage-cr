import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
	cleanupFixtures,
	initRepo,
	lines,
	nodeGitPort,
	writeAndCommit,
} from './git-fixture';
import { acquireLocalDiff } from './local-diff';

afterEach(cleanupFixtures);

describe('acquireLocalDiff', () => {
	it('reports the new side of a modification plus appended lines across a range', async () => {
		const dir = initRepo();
		writeAndCommit(
			dir,
			{ 'app.ts': lines('line1', 'line2', 'line3', 'line4', 'line5') },
			'base',
		);
		execFileSync('git', ['checkout', '-q', '-b', 'feature'], { cwd: dir });
		writeAndCommit(
			dir,
			{
				'app.ts': lines(
					'line1',
					'line2',
					'CHANGED3',
					'line4',
					'line5',
					'added6',
					'added7',
				),
			},
			'edit',
		);

		const result = await acquireLocalDiff(nodeGitPort(), {
			cwd: dir,
			range: 'main...feature',
		});
		expect(result).toEqual({
			ok: true,
			value: [
				{
					path: 'app.ts',
					ranges: [
						{ start: 3, end: 3 },
						{ start: 6, end: 7 },
					],
				},
			],
		});
	});

	it('reports an added file and ignores a deleted one in the same range', async () => {
		const dir = initRepo();
		writeAndCommit(
			dir,
			{ 'keep.ts': lines('k1', 'k2'), 'gone.ts': lines('g1') },
			'base',
		);
		execFileSync('git', ['checkout', '-q', '-b', 'feature'], { cwd: dir });
		rmSync(join(dir, 'gone.ts'));
		writeAndCommit(
			dir,
			{ 'fresh.ts': lines('f1', 'f2', 'f3') },
			'add and remove',
		);

		const result = await acquireLocalDiff(nodeGitPort(), {
			cwd: dir,
			range: 'main...feature',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toEqual([
				{ path: 'fresh.ts', ranges: [{ start: 1, end: 3 }] },
			]);
		}
	});

	it('returns an unquoted path for a non-ASCII filename (core.quotepath pinned off)', async () => {
		const dir = initRepo();
		writeAndCommit(dir, { 'seed.ts': lines('s1') }, 'base');
		execFileSync('git', ['checkout', '-q', '-b', 'feature'], { cwd: dir });
		// Cyrillic: identical under NFC/NFD, so no macOS normalization ambiguity.
		writeAndCommit(dir, { 'файл.ts': lines('a', 'b') }, 'add non-ascii file');

		const result = await acquireLocalDiff(nodeGitPort(), {
			cwd: dir,
			range: 'main...feature',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toEqual([
				{ path: 'файл.ts', ranges: [{ start: 1, end: 2 }] },
			]);
		}
	});

	it('keeps a real leading b/ path segment when the repo sets diff.noprefix', async () => {
		// diff.noprefix drops the b/ prefix, so a file genuinely under a dir
		// named b/ emits `+++ b/f.ts` — indistinguishable from a prefixed path.
		// The forced --dst-prefix restores the prefix so the strip is unambiguous.
		const dir = initRepo();
		execFileSync('git', ['config', 'diff.noprefix', 'true'], { cwd: dir });
		mkdirSync(join(dir, 'b'));
		writeAndCommit(dir, { 'b/f.ts': lines('one') }, 'base');
		execFileSync('git', ['checkout', '-q', '-b', 'feature'], { cwd: dir });
		writeAndCommit(dir, { 'b/f.ts': lines('one', 'two') }, 'append');

		const result = await acquireLocalDiff(nodeGitPort(), {
			cwd: dir,
			range: 'main...feature',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value).toEqual([
				{ path: 'b/f.ts', ranges: [{ start: 2, end: 2 }] },
			]);
		}
	});

	it('returns a git-failed Result for an unknown revision', async () => {
		const dir = initRepo();
		writeAndCommit(dir, { 'app.ts': lines('a') }, 'base');

		const result = await acquireLocalDiff(nodeGitPort(), {
			cwd: dir,
			range: 'does-not-exist..main',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('git-failed');
	});

	it('throws on an empty range — a caller contract violation', async () => {
		const dir = initRepo();
		writeAndCommit(dir, { 'app.ts': lines('a') }, 'base');
		await expect(
			acquireLocalDiff(nodeGitPort(), { cwd: dir, range: '  ' }),
		).rejects.toThrow();
	});
});
