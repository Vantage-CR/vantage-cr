import { act, render, screen, within } from '@testing-library/react';
import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { WorkspaceLayout } from './workspace-layout';
import { createWorkspaceStore } from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'core.ts', ranges: [{ start: 1, end: 4 }] },
	{ path: 'util.ts', ranges: [{ start: 2, end: 3 }] },
];

function setup() {
	const store = createWorkspaceStore({
		plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
	render(<WorkspaceLayout store={store} />);
	return store;
}

describe('WorkspaceLayout', () => {
	it('renders sidebar rows for every plan item, pending by default', () => {
		setup();
		const sidebar = screen.getByRole('navigation', { name: 'Review plan' });
		const rows = within(sidebar).getAllByRole('button');
		expect(rows).toHaveLength(2);
		for (const row of rows) expect(row.dataset.state).toBe('pending');
		expect(screen.getByRole('status').textContent).toContain(
			'0/2 items terminal',
		);
	});

	it('acceptance: sidebar reflects ledger states live as items change', () => {
		const store = setup();
		const sidebar = screen.getByRole('navigation', { name: 'Review plan' });
		const [first, second] = within(sidebar).getAllByRole('button');
		if (first === undefined || second === undefined) throw new Error('rows');

		// Viewing marks lines seen (viewed ≠ reviewed) but not the item state.
		act(() => store.getState().focusItem('core.ts#0'));
		expect(first.dataset.state).toBe('pending');
		expect(screen.getByTestId('counts-core.ts#0').textContent).toBe('seen 4/4');
		expect(first.getAttribute('aria-current')).toBe('true');

		// A decision flips the row's state and its ledger counts, live.
		act(() => store.getState().decide('core.ts#0', 'approved'));
		expect(first.dataset.state).toBe('approved');
		expect(screen.getByTestId('counts-core.ts#0').textContent).toBe(
			'reviewed 4/4',
		);

		act(() => store.getState().exclude('util.ts#0', 'generated'));
		expect(second.dataset.state).toBe('excluded');

		// The status bar tracks the invariant to completion.
		expect(screen.getByRole('status').textContent).toContain(
			'2/2 items terminal',
		);
		expect(screen.getByRole('status').textContent).toContain('review complete');
	});

	it('minimap blocks follow item states and route focus on click', () => {
		const store = setup();
		const minimap = screen.getByTestId('coverage-minimap');
		const blocks = within(minimap).getAllByRole('button');
		expect(blocks).toHaveLength(2);

		act(() => store.getState().decide('core.ts#0', 'rejected'));
		expect(blocks[0]?.dataset.state).toBe('rejected');

		act(() => blocks[1]?.click());
		expect(store.getState().focusedItemId).toBe('util.ts#0');
	});
});
