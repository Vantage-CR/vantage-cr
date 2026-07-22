import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion, PlanFile } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { executeReviewCommand } from './execute-review-command';
import { createKeymapEngine } from './keymap-engine';
import {
	REVIEW_BINDINGS,
	REVIEW_COMMANDS,
	selectReviewContext,
} from './review-bindings';
import { createWorkspaceStore } from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'a.ts', ranges: [{ start: 1, end: 2 }] },
	{ path: 'b.ts', ranges: [{ start: 1, end: 1 }] },
];

function planWithOmitTag(): PlanFile {
	const plan = buildPlan({ changedRegions: REGIONS, rationale: 'r' });
	return {
		...plan,
		items: plan.items.map((item) =>
			item.id === 'a.ts#0'
				? { ...item, omitRecommendation: { reason: 'generated lockfile' } }
				: item,
		),
	};
}

function makeStore(plan = planWithOmitTag()) {
	return createWorkspaceStore({
		plan,
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
}

describe('review bindings — context-filtered availability', () => {
	it('acceptance: ro is listed only when the focused item carries an omit-recommendation', () => {
		const engine = createKeymapEngine(REVIEW_BINDINGS);
		const store = makeStore();

		// Focused on the tagged item: r → o is offered.
		store.getState().focusItem('a.ts#0');
		const tagged = engine.continuations(
			['r'],
			selectReviewContext(store.getState()),
		);
		expect(tagged.map((c) => c.key)).toContain('o');

		// Focused on an untagged item: r exists, but o is absent — not greyed.
		store.getState().focusItem('b.ts#0');
		const untagged = engine.continuations(
			['r'],
			selectReviewContext(store.getState()),
		);
		expect(untagged.map((c) => c.key)).toContain('a');
		expect(untagged.map((c) => c.key)).not.toContain('o');
	});

	it('r-chords vanish entirely without focus or on a terminal item', () => {
		const engine = createKeymapEngine(REVIEW_BINDINGS);
		const store = makeStore();
		expect(
			engine.continuations(['r'], selectReviewContext(store.getState())),
		).toEqual([]);

		store.getState().focusItem('a.ts#0');
		store.getState().decide('a.ts#0', 'approved');
		expect(
			engine.continuations(['r'], selectReviewContext(store.getState())),
		).toEqual([]);
	});

	it('rr hides once the item is already in review', () => {
		const engine = createKeymapEngine(REVIEW_BINDINGS);
		const store = makeStore();
		store.getState().focusItem('a.ts#0');
		store.getState().startReview('a.ts#0');
		const keys = engine
			.continuations(['r'], selectReviewContext(store.getState()))
			.map((c) => c.key);
		expect(keys).not.toContain('r');
		expect(keys).toContain('a');
	});

	it('navigation stays available regardless of review state', () => {
		const engine = createKeymapEngine(REVIEW_BINDINGS);
		const context = selectReviewContext(makeStore().getState());
		expect(engine.press(']', context)).toEqual({
			kind: 'fired',
			command: REVIEW_COMMANDS.nextItem,
		});
	});
});

describe('executeReviewCommand', () => {
	it('ro excludes with the recommendation reason as the logged reason', () => {
		const store = makeStore();
		store.getState().focusItem('a.ts#0');
		executeReviewCommand(store, REVIEW_COMMANDS.excludePerRecommendation);
		const item = store.getState().plan.items[0];
		expect(item?.state).toBe('excluded');
		const event = store.getState().events.at(-1);
		expect(event).toMatchObject({
			type: 'item-excluded',
			reason: 'generated lockfile',
		});
	});

	it('approve/reject/start route to the store for the focused item', () => {
		const store = makeStore();
		store.getState().focusItem('b.ts#0');
		executeReviewCommand(store, REVIEW_COMMANDS.startReview);
		expect(store.getState().plan.items[1]?.state).toBe('in-review');
		executeReviewCommand(store, REVIEW_COMMANDS.reject);
		expect(store.getState().plan.items[1]?.state).toBe('rejected');
	});

	it('next/previous walk plan order and wrap', () => {
		const store = makeStore();
		executeReviewCommand(store, REVIEW_COMMANDS.nextItem);
		expect(store.getState().focusedItemId).toBe('a.ts#0');
		executeReviewCommand(store, REVIEW_COMMANDS.nextItem);
		expect(store.getState().focusedItemId).toBe('b.ts#0');
		executeReviewCommand(store, REVIEW_COMMANDS.nextItem);
		expect(store.getState().focusedItemId).toBe('a.ts#0'); // wrapped
		executeReviewCommand(store, REVIEW_COMMANDS.previousItem);
		expect(store.getState().focusedItemId).toBe('b.ts#0');
	});

	it('peek/panel commands dispatch to the injected handlers', () => {
		const store = makeStore();
		const calls: string[] = [];
		executeReviewCommand(store, REVIEW_COMMANDS.peekDefinition, {
			onPeekDefinition: () => calls.push('peek'),
		});
		executeReviewCommand(store, REVIEW_COMMANDS.panelLeft, {
			onPanelMove: (direction) => calls.push(`panel-${direction}`),
		});
		// Missing handlers are safe no-ops.
		executeReviewCommand(store, REVIEW_COMMANDS.peekBack);
		expect(calls).toEqual(['peek', 'panel-left']);
	});
});
