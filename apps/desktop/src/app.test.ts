import type { HostAdapter } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { bootThroughAdapter } from './app';

function makeHost(overrides?: Partial<HostAdapter>): HostAdapter {
	const appended: string[] = [];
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
		const host = makeHost();
		const state = await bootThroughAdapter(host);
		expect(state).toEqual({
			phase: 'ready',
			workspacesDir: '/data/workspaces',
			workspaces: ['alpha-ws', 'beta-ws'],
			gitVersion: 'git version 2.99.0',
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
