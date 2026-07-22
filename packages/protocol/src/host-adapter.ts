import type { Result } from './result';

/**
 * The only gateway between the host-agnostic core and the outside world.
 * Desktop implements it over Tauri IPC; the hosted pipeline implements it
 * with Node APIs. See docs/decisions/0010-architecture-host-agnostic-core.md.
 */
export type HostAdapter = {
	fs: FileSystemPort;
	git: GitPort;
	secrets: SecretsPort;
	/** Absolute directory where review workspaces are stored on this host. */
	workspacesDir(): Promise<string>;
};

export type FileSystemPort = {
	readTextFile(path: string): Promise<Result<string>>;
	writeTextFile(path: string, content: string): Promise<Result<void>>;
	appendTextFile(path: string, content: string): Promise<Result<void>>;
	readDir(path: string): Promise<Result<readonly string[]>>;
	exists(path: string): Promise<boolean>;
	makeDir(path: string): Promise<Result<void>>;
};

export type GitPort = {
	/**
	 * Runs `git <args>` in `cwd` and resolves stdout. Expected failures (bad
	 * range, not a repository, unreachable remote) come back as a failed Result.
	 */
	run(cwd: string, args: readonly string[]): Promise<Result<string>>;
};

export type SecretsPort = {
	get(key: string): Promise<string | undefined>;
	set(key: string, value: string): Promise<Result<void>>;
	remove(key: string): Promise<Result<void>>;
};
