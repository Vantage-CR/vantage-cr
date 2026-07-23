import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { executeReviewCommand } from './execute-review-command';
import { createKeymapEngine } from './keymap-engine';
import type { PeekEntry } from './peek-stack';
import {
	REVIEW_BINDINGS,
	REVIEW_COMMANDS,
	selectReviewContext,
} from './review-bindings';
import { createWorkspaceStore, selectLedger } from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'a.ts', ranges: [{ start: 1, end: 4 }] },
	{ path: 'b.ts', ranges: [{ start: 1, end: 1 }] },
];

function makeStore() {
	return createWorkspaceStore({
		plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
}

function entry(overrides: Partial<PeekEntry> = {}): PeekEntry {
	return {
		path: 'helpers.ts',
		symbolName: 'formatTotals',
		range: { start: 10, end: 20 },
		source: 'definition',
		...overrides,
	};
}

describe('peekAt — viewed, never reviewed (ADR 0008)', () => {
	it('acceptance: peeking unchanged code records nothing and decides nothing', () => {
		const store = makeStore();
		store.getState().peekAt(entry());
		expect(store.getState().events).toEqual([]);
		expect(
			store.getState().plan.items.every((i) => i.state === 'pending'),
		).toBe(true);
	});

	it('peeking into a plan item marks it viewed (ledger seen), nothing more', () => {
		const store = makeStore();
		store
			.getState()
			.peekAt(entry({ path: 'a.ts', range: { start: 2, end: 3 } }));

		const events = store.getState().events;
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ type: 'item-viewed', itemId: 'a.ts#0' });

		const file = selectLedger(store.getState()).files.find(
			(f) => f.path === 'a.ts',
		);
		expect(file?.lines.every((line) => line.state === 'seen')).toBe(true);
		expect(store.getState().plan.items[0]?.state).toBe('pending');
		expect(store.getState().focusedItemId).toBeUndefined();
	});
});

describe('promoteCurrentPeek — the explicit "Review this"', () => {
	it('acceptance: rr promotion adds the peeked piece to the tracked plan in review', () => {
		const store = makeStore();
		store.getState().peekAt(entry());
		store.getState().promoteCurrentPeek();

		const state = store.getState();
		const promoted = state.plan.items.at(-1);
		expect(promoted).toMatchObject({
			id: 'helpers.ts#L10-20',
			state: 'in-review',
			regions: [{ path: 'helpers.ts', ranges: [{ start: 10, end: 20 }] }],
		});
		expect(state.focusedItemId).toBe('helpers.ts#L10-20');
		expect(state.events.map((event) => event.type)).toEqual([
			'plan-mutated',
			'review-started',
		]);
		// The peek surface closed; its history is retained for Ctrl-i.
		expect(state.peek.index).toBe(-1);
		expect(state.peek.entries).toHaveLength(1);
	});

	it('re-promoting the same piece refocuses instead of duplicating', () => {
		const store = makeStore();
		store.getState().peekAt(entry());
		store.getState().promoteCurrentPeek();
		const itemCount = store.getState().plan.items.length;

		store.getState().peekAt(entry());
		store.getState().promoteCurrentPeek();
		expect(store.getState().plan.items).toHaveLength(itemCount);
		expect(store.getState().focusedItemId).toBe('helpers.ts#L10-20');
	});

	it('no-ops when the peek surface is closed (race policy)', () => {
		const store = makeStore();
		store.getState().promoteCurrentPeek();
		expect(store.getState().events).toEqual([]);
	});
});

describe('history peeks are not promotable', () => {
	it('rr is absent for a ref-tagged peek and the store guards the race', () => {
		const engine = createKeymapEngine(REVIEW_BINDINGS);
		const store = makeStore();
		store.getState().peekAt(entry({ ref: 'cafe123cafe123' }));

		// Neither rr meaning is offered: promote is blocked for history peeks
		// and start-review is blocked while any peek is active.
		const keys = engine
			.continuations(['r'], selectReviewContext(store.getState()))
			.map((c) => c.key);
		expect(keys).not.toContain('r');

		// The race guard: a direct command no-ops rather than promoting
		// current-tree lines under historical provenance.
		const itemsBefore = store.getState().plan.items.length;
		store.getState().promoteCurrentPeek();
		expect(store.getState().plan.items).toHaveLength(itemsBefore);
		expect(
			store.getState().events.filter((e) => e.type === 'plan-mutated'),
		).toEqual([]);
	});
});

describe('rr disambiguation + peek navigation chords', () => {
	it('rr means promote while peeking and start-review otherwise', () => {
		const engine = createKeymapEngine(REVIEW_BINDINGS);
		const store = makeStore();
		store.getState().focusItem('a.ts#0');

		engine.press('r', selectReviewContext(store.getState()));
		expect(engine.press('r', selectReviewContext(store.getState()))).toEqual({
			kind: 'fired',
			command: REVIEW_COMMANDS.startReview,
		});

		store.getState().peekAt(entry());
		engine.press('r', selectReviewContext(store.getState()));
		expect(engine.press('r', selectReviewContext(store.getState()))).toEqual({
			kind: 'fired',
			command: REVIEW_COMMANDS.promotePeek,
		});
	});

	it('Ctrl-o/Ctrl-i are hidden without peek history and route to the store', () => {
		const engine = createKeymapEngine(REVIEW_BINDINGS);
		const store = makeStore();

		expect(
			engine.press('Ctrl-o', selectReviewContext(store.getState())),
		).toEqual({ kind: 'idle' });

		store.getState().peekAt(entry());
		store.getState().peekAt(entry({ symbolName: 'other', path: 'other.ts' }));

		executeReviewCommand(store, REVIEW_COMMANDS.peekBack);
		expect(store.getState().peek.index).toBe(0);
		executeReviewCommand(store, REVIEW_COMMANDS.peekForward);
		expect(store.getState().peek.index).toBe(1);

		expect(
			engine.press('Ctrl-i', selectReviewContext(store.getState())),
		).toEqual({ kind: 'idle' }); // at the top of the stack — nothing forward
	});
});
