import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { buildRepoIndex } from '@vantage-cr/code-intel';
import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { ReviewWorkspace } from './review-workspace';
import type { WorkspaceStore } from './workspace-store';
import { createWorkspaceStore } from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'a.ts', ranges: [{ start: 1, end: 2 }] },
];

const SOURCES: Record<string, string> = {
	'a.ts': 'helperFn();\nconst x = 1;',
	'helpers.ts': '// helpers\nexport function helperFn() {\n\treturn 1;\n}\n',
};

const REPO_INDEX = buildRepoIndex([
	{
		path: 'a.ts',
		symbols: [],
		references: [{ name: 'helperFn', line: 1, kind: 'call' }],
	},
	{
		path: 'helpers.ts',
		symbols: [
			{
				name: 'helperFn',
				kind: 'function',
				range: { start: 2, end: 4 },
				isTopLevel: true,
			},
		],
		references: [],
	},
]);

function setup(): WorkspaceStore {
	const store = createWorkspaceStore({
		plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
	render(
		<ReviewWorkspace
			store={store}
			loadSource={async (path) => SOURCES[path] ?? ''}
			repoIndex={REPO_INDEX}
			loadHistory={async () => [
				{
					hash: 'cafe123cafe123cafe123',
					subject: 'wire helper into a',
					author: 'ada',
					authoredAt: '2026-07-10T10:00:00Z',
					contentHash: 'hash-1',
				},
			]}
			loadHistoricalSource={async (path, ref) =>
				`// ${path} as of ${ref}\nhelperFn(); // old call\n`
			}
			whichKeyDelayMs={0}
		/>,
	);
	return store;
}

function pressKey(key: string, init?: KeyboardEventInit): void {
	act(() => {
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key, cancelable: true, ...init }),
		);
	});
}

async function focusChunkWithCursorOnHelperFn(
	store: WorkspaceStore,
): Promise<void> {
	pressKey(']'); // focus the first plan item
	await waitFor(() => {
		expect(screen.getByText('helperFn();')).toBeTruthy();
	});
	// The CM cursor sits at position 0 — on `helperFn`.
	void store;
}

describe('ReviewWorkspace — peek and usages, end to end', () => {
	it('gd peeks the definition: viewed only, promotable via rr', async () => {
		const store = setup();
		await focusChunkWithCursorOnHelperFn(store);

		pressKey('g');
		pressKey('d');
		await waitFor(() => {
			expect(
				screen.getByRole('region', { name: 'Peek: helperFn' }),
			).toBeTruthy();
		});
		expect(screen.getByText('viewed — not reviewed')).toBeTruthy();

		// Peeking decided nothing: only navigation events so far.
		const decidedTypes = store
			.getState()
			.events.filter(
				(event) => event.type === 'decision' || event.type === 'item-excluded',
			);
		expect(decidedTypes).toEqual([]);
		expect(store.getState().plan.items).toHaveLength(1);

		// rr while peeking = "Review this": the piece joins the tracked plan.
		pressKey('r');
		pressKey('r');
		const promoted = store.getState().plan.items.at(-1);
		expect(promoted).toMatchObject({
			id: 'helpers.ts#L2-4',
			state: 'in-review',
		});
	});

	it('gu lists definitions and usages separately; picking a row peeks it', async () => {
		const store = setup();
		await focusChunkWithCursorOnHelperFn(store);

		pressKey('g');
		pressKey('u');
		const panel = screen.getByRole('region', { name: 'Usages of helperFn' });
		expect(panel).toBeTruthy();
		expect(screen.getByText('Definitions')).toBeTruthy();
		expect(screen.getByText('Usages')).toBeTruthy();
		expect(screen.getByText('call')).toBeTruthy();

		// Picking the definition row opens the peek surface on it.
		fireEvent.click(screen.getByRole('button', { name: /helpers\.ts/ }));
		await waitFor(() => {
			expect(
				screen.getByRole('region', { name: 'Peek: helperFn' }),
			).toBeTruthy();
		});

		// Escape inside the panel closes it without reaching the chord engine.
		fireEvent.keyDown(panel, { key: 'Escape' });
		expect(
			screen.queryByRole('region', { name: 'Usages of helperFn' }),
		).toBeNull();
	});

	it('Ctrl-o closes the peek; Ctrl-i re-opens the retained entry', async () => {
		const store = setup();
		await focusChunkWithCursorOnHelperFn(store);

		pressKey('g');
		pressKey('d');
		await waitFor(() => {
			expect(
				screen.getByRole('region', { name: 'Peek: helperFn' }),
			).toBeTruthy();
		});

		pressKey('o', { ctrlKey: true });
		expect(screen.queryByRole('region', { name: 'Peek: helperFn' })).toBeNull();

		pressKey('i', { ctrlKey: true });
		await waitFor(() => {
			expect(
				screen.getByRole('region', { name: 'Peek: helperFn' }),
			).toBeTruthy();
		});
	});
});

describe('ReviewWorkspace — blame/history, end to end', () => {
	it('acceptance: gb opens history; an entry opens a peek without losing the main flow', async () => {
		const store = setup();
		await focusChunkWithCursorOnHelperFn(store);

		pressKey('g');
		pressKey('b');
		await waitFor(() => {
			expect(screen.getByText('wire helper into a')).toBeTruthy();
		});

		fireEvent.click(screen.getByRole('button', { name: /wire helper into a/ }));
		await waitFor(() => {
			expect(screen.getByText('helperFn(); // old call')).toBeTruthy();
		});
		// Provenance: the peek is pinned to the commit, not the working tree
		// (the short hash appears in both the blame row and the peek header).
		expect(screen.getAllByText('cafe123').length).toBeGreaterThanOrEqual(2);
		expect(screen.getByText('viewed — not reviewed')).toBeTruthy();

		// The main flow is untouched: focus unchanged, chunk still loaded, and
		// Ctrl-o returns without disturbing the blame panel.
		expect(store.getState().focusedItemId).toBe('a.ts#0');
		expect(screen.getByText('helperFn();')).toBeTruthy();
		pressKey('o', { ctrlKey: true });
		expect(screen.queryByText('helperFn(); // old call')).toBeNull();
		expect(screen.getByText('wire helper into a')).toBeTruthy();
	});

	it('gb is hidden without focus and toggles the panel closed again', async () => {
		const store = setup();

		// No focus: the chord is absent — pressing it stays idle, no panel.
		pressKey('g');
		pressKey('b');
		expect(store.getState().blameOpen).toBe(false);

		await focusChunkWithCursorOnHelperFn(store);
		pressKey('g');
		pressKey('b');
		await waitFor(() => {
			expect(screen.getByText('wire helper into a')).toBeTruthy();
		});
		pressKey('g');
		pressKey('b');
		expect(screen.queryByText('wire helper into a')).toBeNull();
	});
});
