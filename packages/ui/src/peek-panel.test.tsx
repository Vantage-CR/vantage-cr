import { act, render, screen, waitFor } from '@testing-library/react';
import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { PeekPanel } from './peek-panel';
import type { PeekEntry } from './peek-stack';
import type { WorkspaceStore } from './workspace-store';
import { createWorkspaceStore } from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'a.ts', ranges: [{ start: 1, end: 2 }] },
];

function makeStore(): WorkspaceStore {
	return createWorkspaceStore({
		plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
}

function historyEntry(): PeekEntry {
	return {
		path: 'a.ts',
		symbolName: 'wire helper',
		range: { start: 1, end: 2 },
		source: 'history',
		ref: 'cafe123cafe123',
	};
}

describe('PeekPanel — historical loading is honest', () => {
	it('a ref-tagged peek without a historical provider fails; the working tree is NEVER shown', async () => {
		const store = makeStore();
		const workingTreeLoads: string[] = [];
		render(
			<PeekPanel
				store={store}
				loadSource={async (path) => {
					workingTreeLoads.push(path);
					return 'CURRENT TREE CONTENT';
				}}
			/>,
		);
		act(() => store.getState().peekAt(historyEntry()));

		await waitFor(() => {
			expect(screen.getByRole('alert').textContent).toContain(
				'Could not load a.ts',
			);
		});
		// The safety claim: no silent working-tree fallback for a historical
		// view — the plain provider must not even be consulted.
		expect(workingTreeLoads).toEqual([]);
		expect(screen.queryByText('CURRENT TREE CONTENT')).toBeNull();
	});

	it('a rejecting historical provider surfaces the same failure state', async () => {
		const store = makeStore();
		render(
			<PeekPanel
				store={store}
				loadSource={async () => 'CURRENT TREE CONTENT'}
				loadHistoricalSource={async () => {
					throw new Error('bad ref');
				}}
			/>,
		);
		act(() => store.getState().peekAt(historyEntry()));

		await waitFor(() => {
			expect(screen.getByRole('alert')).toBeTruthy();
		});
		expect(screen.queryByText('CURRENT TREE CONTENT')).toBeNull();
	});
});
