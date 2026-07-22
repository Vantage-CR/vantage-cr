import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import { crEventSchema } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import {
	createWorkspaceStore,
	selectCoverage,
	selectItemSummaries,
	selectLedger,
} from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'a.ts', ranges: [{ start: 1, end: 3 }] },
	{ path: 'b.ts', ranges: [{ start: 10, end: 11 }] },
];

function makeStore() {
	return createWorkspaceStore({
		plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
}

describe('workspace store — event timeline', () => {
	it('appends events with monotonic seq and the device id', () => {
		const store = makeStore();
		store.getState().focusItem('a.ts#0');
		store.getState().startReview('a.ts#0');
		store.getState().decide('a.ts#0', 'approved');

		const events = store.getState().events;
		expect(events.map((e) => e.type)).toEqual([
			'item-viewed',
			'review-started',
			'decision',
		]);
		expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
		expect(events.every((e) => e.deviceId === 'test-device')).toBe(true);
	});

	it('seq is monotonic PER DEVICE — other devices in a merged timeline never influence it', () => {
		const store = createWorkspaceStore({
			plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
			changedRegions: REGIONS,
			deviceId: 'test-device',
			// A merged timeline: our device reached 10, another device's events
			// were concatenated after (their own sequence, lower numbers).
			events: [
				{
					type: 'item-viewed',
					itemId: 'a.ts#0',
					seq: 10,
					deviceId: 'test-device',
				},
				{ type: 'item-viewed', itemId: 'a.ts#0', seq: 1, deviceId: 'other' },
				{ type: 'item-viewed', itemId: 'b.ts#0', seq: 2, deviceId: 'other' },
			],
		});
		store.getState().focusItem('b.ts#0');
		// max(test-device) is 10, so the next OUR event is 11 — never last+1 (3),
		// which would collide with our own earlier seq and break the audit order.
		expect(store.getState().events.at(-1)).toMatchObject({
			seq: 11,
			deviceId: 'test-device',
		});
	});

	it('rejects unknown item ids and empty exclusion reasons', () => {
		const store = makeStore();
		expect(() => store.getState().focusItem('nope')).toThrow(
			'unknown plan item',
		);
		expect(() => store.getState().exclude('a.ts#0', '  ')).toThrow(
			'requires a logged reason',
		);
	});

	it('every appended event conforms to crEventSchema', () => {
		const store = makeStore();
		store.getState().focusItem('a.ts#0');
		store.getState().startReview('a.ts#0');
		store.getState().decide('a.ts#0', 'approved');
		store.getState().exclude('b.ts#0', 'vendored');
		for (const event of store.getState().events) {
			expect(crEventSchema.safeParse(event).success).toBe(true);
		}
	});

	it('appends atomically: subscribers never observe focus without its event', () => {
		const store = makeStore();
		const observed: { focused: string | undefined; events: number }[] = [];
		store.subscribe((state) =>
			observed.push({
				focused: state.focusedItemId,
				events: state.events.length,
			}),
		);
		store.getState().focusItem('a.ts#0');
		expect(observed).toEqual([{ focused: 'a.ts#0', events: 1 }]);
	});

	it('decision flips append new events — the timeline is never rewritten', () => {
		const store = makeStore();
		store.getState().decide('a.ts#0', 'approved');
		store.getState().decide('a.ts#0', 'rejected');
		const decisions = store
			.getState()
			.events.filter((e) => e.type === 'decision');
		expect(decisions).toHaveLength(2);
		expect(store.getState().plan.items[0]?.state).toBe('rejected');
	});
});

describe('workspace store — state transitions and focus', () => {
	it('routes focus and marks the item viewed without changing its state', () => {
		const store = makeStore();
		store.getState().focusItem('a.ts#0');
		expect(store.getState().focusedItemId).toBe('a.ts#0');
		expect(store.getState().plan.items[0]?.state).toBe('pending');
	});

	it('startReview → in-review; decide → terminal; exclude → excluded', () => {
		const store = makeStore();
		store.getState().startReview('a.ts#0');
		expect(store.getState().plan.items[0]?.state).toBe('in-review');
		store.getState().decide('a.ts#0', 'approved');
		expect(store.getState().plan.items[0]?.state).toBe('approved');
		store.getState().exclude('b.ts#0', 'generated code');
		expect(store.getState().plan.items[1]?.state).toBe('excluded');
	});
});

describe('derived selectors — deterministic core pass-through', () => {
	it('ledger marks viewed lines seen and decided lines reviewed', () => {
		const store = makeStore();
		store.getState().focusItem('a.ts#0');
		const seenSummary = selectItemSummaries(store.getState())[0];
		expect(seenSummary).toMatchObject({ seenLines: 3, reviewedLines: 0 });

		store.getState().decide('a.ts#0', 'approved');
		const reviewedSummary = selectItemSummaries(store.getState())[0];
		expect(reviewedSummary).toMatchObject({
			seenLines: 0,
			reviewedLines: 3,
			isTerminal: true,
		});
		expect(selectLedger(store.getState()).files[0]?.lines).toEqual([
			{ line: 1, state: 'reviewed' },
			{ line: 2, state: 'reviewed' },
			{ line: 3, state: 'reviewed' },
		]);
	});

	it('coverage completes only when every item is terminal', () => {
		const store = makeStore();
		expect(selectCoverage(store.getState()).isComplete).toBe(false);
		store.getState().decide('a.ts#0', 'approved');
		expect(selectCoverage(store.getState()).isComplete).toBe(false);
		store.getState().exclude('b.ts#0', 'vendored');
		const report = selectCoverage(store.getState());
		expect(report.isComplete).toBe(true);
		expect(report.unresolvedLines).toEqual([]);
	});
});
