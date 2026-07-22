import { act, render, screen, waitFor } from '@testing-library/react';
import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { ChunkViewer } from './chunk-viewer';
import { selectFocusedChunk } from './focused-chunk';
import { createWorkspaceStore } from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'alpha.ts', ranges: [{ start: 1, end: 2 }] },
	{ path: 'beta.ts', ranges: [{ start: 2, end: 2 }] },
];

const SOURCES: Record<string, string> = {
	'alpha.ts': 'const a = 1;\nconst b = 2;\nconst c = 3;',
	'beta.ts': 'let x;\nlet y;',
};

function setup() {
	const store = createWorkspaceStore({
		plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
	const loads: string[] = [];
	render(
		<ChunkViewer
			store={store}
			loadSource={async (path) => {
				loads.push(path);
				return SOURCES[path] ?? '';
			}}
		/>,
	);
	return { store, loads };
}

describe('ChunkViewer', () => {
	it('prompts until an item is focused', () => {
		setup();
		expect(
			screen.getByText('Select a plan item to start reviewing.'),
		).toBeTruthy();
	});

	it('loads the focused file, renders it read-only with coverage decorations', async () => {
		const { store } = setup();
		act(() => store.getState().focusItem('alpha.ts#0'));

		await waitFor(() => {
			expect(screen.getByText('const a = 1;')).toBeTruthy();
		});
		const editor = screen.getByTestId('chunk-editor');
		// The ledger marked the item's lines seen (item-viewed on focus); the
		// decorations carry that state onto the exact lines.
		const seen = editor.querySelectorAll('[data-coverage="seen"]');
		expect(seen.length).toBe(2);
		// Read-only: no contenteditable surface accepts input.
		const content = editor.querySelector('.cm-content');
		expect(content?.getAttribute('contenteditable')).toBe('false');
	});

	it('review actions redecorate WITHOUT reloading or replacing the document', async () => {
		const { store, loads } = setup();
		act(() => store.getState().focusItem('alpha.ts#0'));
		await waitFor(() => expect(screen.getByText('const a = 1;')).toBeTruthy());
		const contentBefore = screen
			.getByTestId('chunk-editor')
			.querySelector('.cm-content');

		// Deciding the focused item must not re-fetch the source or swap the
		// EditorState — scroll/selection survive review actions.
		act(() => store.getState().decide('alpha.ts#0', 'approved'));
		await waitFor(() => {
			const reviewed = screen
				.getByTestId('chunk-editor')
				.querySelectorAll('[data-coverage="reviewed"]');
			expect(reviewed.length).toBe(2);
		});
		expect(loads).toEqual(['alpha.ts']);
		const contentAfter = screen
			.getByTestId('chunk-editor')
			.querySelector('.cm-content');
		expect(contentAfter).toBe(contentBefore);
	});

	it('paints co-located items in their OWN ledger states (whole-file view)', async () => {
		// Two items in one file via chunk boundaries: lines 1-2 and lines 3-4.
		const regions: readonly ChangedRegion[] = [
			{ path: 'multi.ts', ranges: [{ start: 1, end: 4 }] },
		];
		const store = createWorkspaceStore({
			plan: buildPlan({
				changedRegions: regions,
				rationale: 'r',
				grouping: 'by-function',
				chunkBoundaries: new Map([['multi.ts', [1, 3]]]),
			}),
			changedRegions: regions,
			deviceId: 'test-device',
		});
		render(
			<ChunkViewer
				store={store}
				loadSource={async () => 'one\ntwo\nthree\nfour'}
			/>,
		);

		act(() => store.getState().focusItem('multi.ts#0'));
		await waitFor(() => expect(screen.getByText('one')).toBeTruthy());
		const editor = screen.getByTestId('chunk-editor');
		// The focused item's lines are seen; its neighbor's stay untouched —
		// visible as context, never inheriting the focus.
		const byState = (state: string) =>
			[...editor.querySelectorAll(`[data-coverage="${state}"]`)].map(
				(el) => el.textContent,
			);
		await waitFor(() => {
			expect(byState('seen')).toEqual(['one', 'two']);
		});
		expect(byState('untouched')).toEqual(['three', 'four']);
	});

	it('swaps the document when focus moves to another file', async () => {
		const { store, loads } = setup();
		act(() => store.getState().focusItem('alpha.ts#0'));
		await waitFor(() => expect(screen.getByText('const a = 1;')).toBeTruthy());

		act(() => store.getState().focusItem('beta.ts#0'));
		await waitFor(() => expect(screen.getByText('let x;')).toBeTruthy());
		expect(screen.queryByText('const a = 1;')).toBeNull();
		expect(loads).toEqual(['alpha.ts', 'beta.ts']);
	});
});

describe('ChunkViewer — 5k-line acceptance', () => {
	it('virtualizes a 5k-line file: few DOM lines, correct decoration states', async () => {
		const BigRegions: readonly ChangedRegion[] = [
			{ path: 'big.ts', ranges: [{ start: 1, end: 5000 }] },
		];
		const store = createWorkspaceStore({
			plan: buildPlan({ changedRegions: BigRegions, rationale: 'r' }),
			changedRegions: BigRegions,
			deviceId: 'test-device',
		});
		const bigSource = Array.from(
			{ length: 5000 },
			(_, i) => `const v${i} = ${i};`,
		).join('\n');
		render(<ChunkViewer store={store} loadSource={async () => bigSource} />);
		act(() => store.getState().focusItem('big.ts#0'));
		await waitFor(() => {
			expect(screen.getByText('const v0 = 0;')).toBeTruthy();
		});

		const editor = screen.getByTestId('chunk-editor');
		const renderedLines = editor.querySelectorAll('.cm-line');
		// CM6's viewport materializes only the visible window — this is what
		// keeps a 5k-line diff smooth. Every rendered changed line carries its
		// ledger state.
		expect(renderedLines.length).toBeGreaterThan(0);
		expect(renderedLines.length).toBeLessThan(100);
		for (const line of renderedLines) {
			expect(line.getAttribute('data-coverage')).toBe('seen');
		}
	});
});

describe('selectFocusedChunk', () => {
	it('is undefined without focus and stable per snapshot', () => {
		const store = createWorkspaceStore({
			plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
			changedRegions: REGIONS,
			deviceId: 'test-device',
		});
		expect(selectFocusedChunk(store.getState())).toBeUndefined();
		store.getState().focusItem('beta.ts#0');
		const first = selectFocusedChunk(store.getState());
		const second = selectFocusedChunk(store.getState());
		expect(first).toBe(second);
		expect(first).toMatchObject({
			itemId: 'beta.ts#0',
			path: 'beta.ts',
			ledgerLines: [{ line: 2, state: 'seen' }],
		});
	});
});
