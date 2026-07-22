import { ok } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import type { TauriBindings } from './tauri-host';
import { createTauriHost } from './tauri-host';

type ExecuteResult = { code: number | null; stdout: string; stderr: string };

function makeBindings(overrides?: Partial<TauriBindings>): TauriBindings {
	const files = new Map<string, string>();
	return {
		async readTextFile(path) {
			const content = files.get(path);
			if (content === undefined) throw `No such file: ${path}`;
			return content;
		},
		async writeTextFile(path, content, options) {
			const previous = options?.append === true ? (files.get(path) ?? '') : '';
			files.set(path, previous + content);
		},
		async readDir() {
			return [{ name: 'ws-b' }, { name: 'ws-a' }];
		},
		async exists() {
			return true;
		},
		async mkdir() {},
		async execute(): Promise<ExecuteResult> {
			return { code: 0, stdout: 'ok\n', stderr: '' };
		},
		async invoke() {
			return null;
		},
		async appDataDir() {
			return '/data';
		},
		async joinPath(...parts) {
			return parts.join('/');
		},
		...overrides,
	};
}

describe('TauriHost fs port', () => {
	it('round-trips write/append/read as Results', async () => {
		const host = createTauriHost(makeBindings());
		expect(await host.fs.writeTextFile('/data/f.txt', 'one\n')).toEqual(
			ok(undefined),
		);
		expect(await host.fs.appendTextFile('/data/f.txt', 'two\n')).toEqual(
			ok(undefined),
		);
		const read = await host.fs.readTextFile('/data/f.txt');
		expect(read).toEqual(ok('one\ntwo\n'));
	});

	it('maps thrown IPC errors (including plain strings) to failed Results', async () => {
		const host = createTauriHost(makeBindings());
		const missing = await host.fs.readTextFile('/data/absent.txt');
		expect(missing.ok).toBe(false);
		if (!missing.ok) {
			expect(missing.error).toBeInstanceOf(Error);
			expect(missing.error.message).toContain('absent.txt');
		}
	});

	it('lists directory entry names', async () => {
		const host = createTauriHost(makeBindings());
		expect(await host.fs.readDir('/data/workspaces')).toEqual(
			ok(['ws-b', 'ws-a']),
		);
	});
});

describe('TauriHost git port', () => {
	it('resolves stdout on exit 0', async () => {
		const host = createTauriHost(
			makeBindings({
				async execute(program, args, cwd) {
					expect(program).toBe('git');
					expect(args).toEqual(['status', '--porcelain']);
					expect(cwd).toBe('/repo');
					return { code: 0, stdout: 'clean\n', stderr: '' };
				},
			}),
		);
		expect(await host.git.run('/repo', ['status', '--porcelain'])).toEqual(
			ok('clean\n'),
		);
	});

	it('returns a failed Result with stderr on non-zero exit', async () => {
		const host = createTauriHost(
			makeBindings({
				async execute() {
					return { code: 128, stdout: '', stderr: 'fatal: not a repo\n' };
				},
			}),
		);
		const result = await host.git.run('/tmp', ['diff', 'bad..range']);
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.message).toContain('exited 128');
			expect(result.error.message).toContain('fatal: not a repo');
		}
	});
});

describe('TauriHost secrets port', () => {
	it('maps keyring commands and normalizes null to undefined', async () => {
		const store = new Map<string, string>();
		const host = createTauriHost(
			makeBindings({
				async invoke(command, args) {
					const key = String(args.key);
					if (command === 'secret_get') return store.get(key) ?? null;
					if (command === 'secret_set') {
						store.set(key, String(args.value));
						return null;
					}
					if (command === 'secret_remove') {
						store.delete(key);
						return null;
					}
					throw new Error(`unknown command ${command}`);
				},
			}),
		);
		expect(await host.secrets.get('token')).toBeUndefined();
		expect(await host.secrets.set('token', 's3cret')).toEqual(ok(undefined));
		expect(await host.secrets.get('token')).toBe('s3cret');
		expect(await host.secrets.remove('token')).toEqual(ok(undefined));
		expect(await host.secrets.get('token')).toBeUndefined();
	});

	it('propagates keyring errors from get() — never conflated with absent', async () => {
		const host = createTauriHost(
			makeBindings({
				async invoke() {
					throw 'keychain locked';
				},
			}),
		);
		await expect(host.secrets.get('token')).rejects.toBeDefined();
	});
});

describe('TauriHost workspacesDir', () => {
	it('creates <appData>/workspaces once and caches the resolution', async () => {
		let mkdirCalls = 0;
		let existsCalls = 0;
		const host = createTauriHost(
			makeBindings({
				async exists() {
					existsCalls += 1;
					return false;
				},
				async mkdir() {
					mkdirCalls += 1;
				},
			}),
		);
		expect(await host.workspacesDir()).toBe('/data/workspaces');
		expect(await host.workspacesDir()).toBe('/data/workspaces');
		expect(existsCalls).toBe(1);
		expect(mkdirCalls).toBe(1);
	});

	it('retries after a failed first attempt instead of caching the rejection', async () => {
		let attempts = 0;
		const host = createTauriHost(
			makeBindings({
				async appDataDir() {
					attempts += 1;
					if (attempts === 1) throw new Error('transient');
					return '/data';
				},
			}),
		);
		await expect(host.workspacesDir()).rejects.toThrow('transient');
		expect(await host.workspacesDir()).toBe('/data/workspaces');
	});
});
