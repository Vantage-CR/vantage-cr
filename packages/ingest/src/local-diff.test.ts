import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GitPort, Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { acquireLocalDiff } from './local-diff';

/**
 * A real git-backed GitPort for the fixture tests — validates the "matches git
 * diff exactly" acceptance against actual repositories, not canned text. It is
 * test-scoped; the shipped host adapters live with the desktop/server issues.
 */
function nodeGitPort(): GitPort {
	return {
		run(cwd: string, args: readonly string[]): Promise<Result<string>> {
			try {
				const stdout = execFileSync('git', [...args], {
					cwd,
					encoding: 'utf8',
				});
				return Promise.resolve(ok(stdout));
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				return Promise.resolve(err(new Error(message)));
			}
		},
	};
}

const createdDirs: string[] = [];

function initRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), 'vcr-ingest-'));
	createdDirs.push(dir);
	const git = (args: readonly string[]): void => {
		execFileSync('git', [...args], { cwd: dir, encoding: 'utf8' });
	};
	git(['init', '-q', '-b', 'main']);
	git(['config', 'user.email', 'test@example.com']);
	git(['config', 'user.name', 'Vantage Test']);
	git(['config', 'commit.gpgsign', 'false']);
	return dir;
}

function writeAndCommit(
	dir: string,
	files: Record<string, string>,
	message: string,
): void {
	for (const [path, content] of Object.entries(files)) {
		writeFileSync(join(dir, path), content);
	}
	execFileSync('git', ['add', '-A'], { cwd: dir });
	execFileSync('git', ['commit', '-q', '-m', message], { cwd: dir });
}

function lines(...values: readonly string[]): string {
	return `${values.join('\n')}\n`;
}

afterEach(() => {
	while (createdDirs.length > 0) {
		const dir = createdDirs.pop();
		if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
	}
});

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
