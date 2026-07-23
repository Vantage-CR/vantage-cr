import { act, render, screen, waitFor } from '@testing-library/react';
import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { BlamePanel } from './blame-panel';
import type { HistoryEntry } from './history';
import type { WorkspaceStore } from './workspace-store';
import { createWorkspaceStore } from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{
		path: 'a.ts',
		ranges: [
			{ start: 3, end: 5 },
			{ start: 9, end: 10 },
		],
	},
];

const ENTRIES: readonly HistoryEntry[] = [
	{
		hash: 'aaaa111aaaa111aaaa111',
		subject: 'refactor totals',
		author: 'ada',
		authoredAt: '2026-07-20T10:00:00Z',
		contentHash: 'hash-new',
	},
	{
		hash: 'bbbb222bbbb222bbbb222',
		subject: 'introduce totals',
		author: 'grace',
		authoredAt: '2026-07-01T10:00:00Z',
		contentHash: 'hash-old',
	},
];

function makeStore(): WorkspaceStore {
	return createWorkspaceStore({
		plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
}

describe('BlamePanel', () => {
	it('renders nothing while closed or without a focused piece', () => {
		const store = makeStore();
		const { container } = render(
			<BlamePanel store={store} loadHistory={async () => ENTRIES} />,
		);
		expect(container.textContent).toBe('');

		// Open without focus: still nothing — no piece to trace.
		act(() => store.getState().toggleBlame());
		expect(container.textContent).toBe('');
	});

	it('loads per-piece history for the focused span and lists it', async () => {
		const store = makeStore();
		const requests: [string, number, number][] = [];
		render(
			<BlamePanel
				store={store}
				loadHistory={async (path, range) => {
					requests.push([path, range.start, range.end]);
					return ENTRIES;
				}}
			/>,
		);
		act(() => {
			store.getState().focusItem('a.ts#0');
			store.getState().toggleBlame();
		});

		await waitFor(() => {
			expect(screen.getByText('refactor totals')).toBeTruthy();
		});
		expect(screen.getByText('introduce totals')).toBeTruthy();
		// The piece span collapses the item's ranges (3–5, 9–10 → 3–10).
		expect(requests).toEqual([['a.ts', 3, 10]]);
		// Summary slots stay honest without a provider.
		await waitFor(() => {
			expect(screen.getAllByText('no summary yet')).toHaveLength(2);
		});
	});

	it('fills summary slots from the content-hash cache when provided', async () => {
		const store = makeStore();
		render(
			<BlamePanel
				store={store}
				loadHistory={async () => ENTRIES}
				loadSummary={async (contentHash) =>
					contentHash === 'hash-new' ? 'tightens rounding' : undefined
				}
			/>,
		);
		act(() => {
			store.getState().focusItem('a.ts#0');
			store.getState().toggleBlame();
		});

		await waitFor(() => {
			expect(screen.getByText('tightens rounding')).toBeTruthy();
		});
		await waitFor(() => {
			expect(screen.getAllByText('no summary yet')).toHaveLength(1);
		});
	});

	it('acceptance: picking an entry opens a history peek without touching focus', async () => {
		const store = makeStore();
		render(<BlamePanel store={store} loadHistory={async () => ENTRIES} />);
		act(() => {
			store.getState().focusItem('a.ts#0');
			store.getState().toggleBlame();
		});
		await waitFor(() => {
			expect(screen.getByText('refactor totals')).toBeTruthy();
		});
		const eventsBefore = store.getState().events.length;

		act(() => {
			screen.getByRole('button', { name: /refactor totals/ }).click();
		});
		const state = store.getState();
		expect(state.peek.entries[0]).toMatchObject({
			path: 'a.ts',
			range: { start: 3, end: 10 },
			source: 'history',
			ref: 'aaaa111aaaa111aaaa111',
		});
		// Main flow untouched: same focus, plan unchanged; the overlap with the
		// focused item logs viewed (ledger seen) and nothing else.
		expect(state.focusedItemId).toBe('a.ts#0');
		expect(state.plan.items).toHaveLength(1);
		expect(state.events).toHaveLength(eventsBefore + 1);
		expect(state.events.at(-1)?.type).toBe('item-viewed');
	});

	it('a rejecting summary provider degrades to the honest empty slot', async () => {
		const store = makeStore();
		render(
			<BlamePanel
				store={store}
				loadHistory={async () => ENTRIES}
				loadSummary={async () => {
					throw new Error('cache offline');
				}}
			/>,
		);
		act(() => {
			store.getState().focusItem('a.ts#0');
			store.getState().toggleBlame();
		});
		await waitFor(() => {
			expect(screen.getAllByText('no summary yet')).toHaveLength(2);
		});
	});

	it('surfaces a failing history provider', async () => {
		const store = makeStore();
		render(
			<BlamePanel
				store={store}
				loadHistory={async () => {
					throw new Error('git unavailable');
				}}
			/>,
		);
		act(() => {
			store.getState().focusItem('a.ts#0');
			store.getState().toggleBlame();
		});
		await waitFor(() => {
			expect(
				screen.getByText('History unavailable for this piece.'),
			).toBeTruthy();
		});
	});
});
