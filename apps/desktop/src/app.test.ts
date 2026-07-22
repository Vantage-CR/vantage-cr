import type { HostAdapter } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { bootThroughAdapter } from './app';

function makeHost(
	overrides?: Partial<HostAdapter>,
	appended: string[] = [],
): HostAdapter {
	return {
		fs: {
			readTextFile: async () => ok(''),
			writeTextFile: async () => ok(undefined),
			appendTextFile: async (path, content) => {
				appended.push(`${path}:${content}`);
				return ok(undefined);
			},
			readDir: async () => ok(['beta-ws', '.boot.log', 'alpha-ws']),
			exists: async () => true,
			makeDir: async () => ok(undefined),
		},
		git: { run: async () => ok('git version 2.99.0\n') },
		secrets: {
			get: async () => undefined,
			set: async () => ok(undefined),
			remove: async () => ok(undefined),
		},
		workspacesDir: async () => '/data/workspaces',
		...overrides,
	};
}

describe('bootThroughAdapter', () => {
	it('lists sorted workspaces (dot-entries excluded) and logs the boot', async () => {
		const appended: string[] = [];
		const host = makeHost(undefined, appended);
		const state = await bootThroughAdapter(host);
		expect(state).toEqual({
			phase: 'ready',
			workspacesDir: '/data/workspaces',
			workspaces: ['alpha-ws', 'beta-ws'],
			gitVersion: 'git version 2.99.0',
		});
		// The externally-verifiable acceptance artifact: exactly one boot line.
		expect(appended).toEqual([
			'/data/workspaces/.boot.log:booted; 2 workspace(s); git version 2.99.0\n',
		]);
	});

	it('reaches ready with an unavailable marker when git fails', async () => {
		const base = makeHost();
		const host = makeHost({
			git: { run: async () => err(new Error('not allow-listed')) },
			fs: base.fs,
		});
		const state = await bootThroughAdapter(host);
		expect(state).toMatchObject({
			phase: 'ready',
			gitVersion: 'unavailable: not allow-listed',
		});
	});

	it('surfaces a readDir failure as an error state, not a crash', async () => {
		const base = makeHost();
		const host = makeHost({
			fs: { ...base.fs, readDir: async () => err(new Error('scope denied')) },
		});
		expect(await bootThroughAdapter(host)).toEqual({
			phase: 'error',
			message: 'scope denied',
		});
	});

	it('maps a thrown adapter failure to an error state', async () => {
		const host = makeHost({
			workspacesDir: async () => {
				throw new Error('no app data dir');
			},
		});
		expect(await bootThroughAdapter(host)).toEqual({
			phase: 'error',
			message: 'no app data dir',
		});
	});
});
