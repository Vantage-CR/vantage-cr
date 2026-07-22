import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GitPort, Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';

/**
 * Real git-backed test support for the ingest package. Not exported from the
 * package entry point — it is only imported by *.test.ts files, where it
 * exercises `acquire*` against actual repositories rather than canned text. The
 * shipped host adapters live with the desktop/server issues.
 */
export function nodeGitPort(): GitPort {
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

/** Creates a tracked temp directory; cleaned up by {@link cleanupFixtures}. */
export function makeTempDir(prefix = 'vcr-ingest-'): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	createdDirs.push(dir);
	return dir;
}

/** Initializes a fresh working repo with deterministic identity/config. */
export function initRepo(): string {
	const dir = makeTempDir();
	git(dir, ['init', '-q', '-b', 'main']);
	git(dir, ['config', 'user.email', 'test@example.com']);
	git(dir, ['config', 'user.name', 'Vantage Test']);
	git(dir, ['config', 'commit.gpgsign', 'false']);
	return dir;
}

/** Runs a git command in `dir`, throwing on failure (test setup helper). */
export function git(dir: string, args: readonly string[]): string {
	return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8' });
}

export function writeAndCommit(
	dir: string,
	files: Record<string, string>,
	message: string,
): void {
	for (const [path, content] of Object.entries(files)) {
		writeFileSync(join(dir, path), content);
	}
	git(dir, ['add', '-A']);
	git(dir, ['commit', '-q', '-m', message]);
}

/** Joins lines with a trailing newline (a clean text file body). */
export function lines(...values: readonly string[]): string {
	return `${values.join('\n')}\n`;
}

export function cleanupFixtures(): void {
	while (createdDirs.length > 0) {
		const dir = createdDirs.pop();
		if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
	}
}
