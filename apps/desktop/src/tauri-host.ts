import { invoke } from '@tauri-apps/api/core';
import { appDataDir, join } from '@tauri-apps/api/path';
import {
	exists,
	mkdir,
	readDir,
	readTextFile,
	writeTextFile,
} from '@tauri-apps/plugin-fs';
import { Command } from '@tauri-apps/plugin-shell';
import type { HostAdapter, Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';

/**
 * The IPC surface TauriHost consumes, injectable so unit tests cover the
 * adapter's Result mapping without a running Tauri shell. `tauriBindings()`
 * wires the real plugins.
 */
export type TauriBindings = {
	readTextFile(path: string): Promise<string>;
	writeTextFile(
		path: string,
		content: string,
		options?: { append?: boolean },
	): Promise<void>;
	readDir(path: string): Promise<readonly { name: string }[]>;
	exists(path: string): Promise<boolean>;
	mkdir(path: string, options?: { recursive?: boolean }): Promise<void>;
	/** Runs an allow-listed executable; resolves even on non-zero exit. */
	execute(
		program: string,
		args: readonly string[],
		cwd: string,
	): Promise<{ code: number | null; stdout: string; stderr: string }>;
	invoke(command: string, args: Record<string, unknown>): Promise<unknown>;
	appDataDir(): Promise<string>;
	joinPath(...parts: readonly string[]): Promise<string>;
};

/** The production bindings over the Tauri v2 plugins. */
export function tauriBindings(): TauriBindings {
	return {
		readTextFile,
		writeTextFile,
		readDir,
		exists,
		mkdir,
		async execute(program, args, cwd) {
			const output = await Command.create(program, [...args], {
				cwd,
			}).execute();
			return {
				code: output.code,
				stdout: output.stdout,
				stderr: output.stderr,
			};
		},
		invoke,
		appDataDir,
		joinPath: join,
	};
}

/**
 * `HostAdapter` over Tauri IPC (ADR 0010): fs via the fs plugin scoped to the
 * app data dir, git via the shell plugin's allow-listed `git`, secrets via the
 * keyring commands in the Rust shell (macOS Keychain), workspaces under
 * `<appData>/workspaces` (created on first use).
 */
export function createTauriHost(
	bindings: TauriBindings = tauriBindings(),
): HostAdapter {
	let workspacesDirPromise: Promise<string> | undefined;

	return {
		fs: {
			readTextFile: (path) => toResult(() => bindings.readTextFile(path)),
			writeTextFile: (path, content) =>
				toResult(() => bindings.writeTextFile(path, content)),
			appendTextFile: (path, content) =>
				toResult(() => bindings.writeTextFile(path, content, { append: true })),
			readDir: (path) =>
				toResult(async () =>
					(await bindings.readDir(path)).map((entry) => entry.name),
				),
			exists: (path) => bindings.exists(path),
			makeDir: (path) =>
				toResult(() => bindings.mkdir(path, { recursive: true })),
		},
		git: {
			async run(cwd, args) {
				try {
					const output = await bindings.execute('git', args, cwd);
					if (output.code !== 0) {
						return err(
							new Error(
								`git ${args[0] ?? ''} exited ${output.code ?? 'signal'}: ${output.stderr.trim()}`,
							),
						);
					}
					return ok(output.stdout);
				} catch (error) {
					return err(toError(error));
				}
			},
		},
		secrets: {
			async get(key) {
				const value = await bindings.invoke('secret_get', { key });
				return typeof value === 'string' ? value : undefined;
			},
			set: (key, value) =>
				toResult(async () => {
					await bindings.invoke('secret_set', { key, value });
				}),
			remove: (key) =>
				toResult(async () => {
					await bindings.invoke('secret_remove', { key });
				}),
		},
		workspacesDir() {
			const cached = workspacesDirPromise;
			if (cached !== undefined) return cached;
			const loading = ensureWorkspacesDir(bindings);
			workspacesDirPromise = loading;
			// Evict a failed attempt so a transient error can be retried.
			loading.catch(() => {
				workspacesDirPromise = undefined;
			});
			return loading;
		},
	};
}

async function ensureWorkspacesDir(bindings: TauriBindings): Promise<string> {
	const dir = await bindings.joinPath(
		await bindings.appDataDir(),
		'workspaces',
	);
	if (!(await bindings.exists(dir)))
		await bindings.mkdir(dir, { recursive: true });
	return dir;
}

/** Wraps a throwing IPC call into the protocol's Result shape. */
async function toResult<T>(run: () => Promise<T>): Promise<Result<T>> {
	try {
		return ok(await run());
	} catch (error) {
		return err(toError(error));
	}
}

/** Tauri IPC rejections are often plain strings; normalize to Error. */
function toError(value: unknown): Error {
	return value instanceof Error ? value : new Error(String(value));
}
