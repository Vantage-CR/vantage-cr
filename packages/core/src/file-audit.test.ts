import type {
	ChangedRegion,
	CrEvent,
	PlanFile,
	PlanItem,
} from '@vantage-cr/protocol';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { deriveFileAudit } from './file-audit';

function planWith(items: readonly PlanItem[]): PlanFile {
	return {
		version: 1,
		strategy: { grouping: 'by-logical-chunk', sequencing: 'dependency-order' },
		rationale: 'test fixture',
		items: [...items],
	};
}

function item(
	overrides: Partial<PlanItem> & Pick<PlanItem, 'id' | 'regions'>,
): PlanItem {
	return { title: overrides.id, state: 'pending', ...overrides };
}

let seq = 0;
function viewed(itemId: string): CrEvent {
	seq += 1;
	return { seq, deviceId: 'd1', type: 'item-viewed', itemId };
}
function decided(
	itemId: string,
	decision: 'approved' | 'rejected' = 'approved',
): CrEvent {
	seq += 1;
	return { seq, deviceId: 'd1', type: 'decision', itemId, decision };
}
function excluded(itemId: string): CrEvent {
	seq += 1;
	return {
		seq,
		deviceId: 'd1',
		type: 'item-excluded',
		itemId,
		reason: 'generated',
	};
}
function carriedForward(itemId: string): CrEvent {
	seq += 1;
	return {
		seq,
		deviceId: 'd1',
		type: 'carry-forward',
		itemId,
		contentHash: 'abc123',
	};
}
function reviewStarted(itemId: string): CrEvent {
	seq += 1;
	return { seq, deviceId: 'd1', type: 'review-started', itemId };
}
function planMutated(): CrEvent {
	seq += 1;
	return {
		seq,
		deviceId: 'd1',
		type: 'plan-mutated',
		description: 'merged i1+i2',
	};
}

/** Flattens a CoverageFile to a `path:line -> state` map for easy assertions. */
function ledgerMap(
	regions: readonly ChangedRegion[],
	plan: PlanFile,
	events: readonly CrEvent[],
) {
	const coverage = deriveFileAudit(regions, plan, events);
	const map = new Map<string, string>();
	for (const file of coverage.files) {
		for (const { line, state } of file.lines)
			map.set(`${file.path}:${line}`, state);
	}
	return map;
}

describe('deriveFileAudit', () => {
	const changed: ChangedRegion[] = [
		{ path: 'a.ts', ranges: [{ start: 1, end: 3 }] },
	];

	it('marks every changed line untouched with no events', () => {
		const plan = planWith([item({ id: 'i1', regions: changed })]);
		expect(deriveFileAudit(changed, plan, [])).toEqual({
			version: 1,
			files: [
				{
					path: 'a.ts',
					lines: [
						{ line: 1, state: 'untouched' },
						{ line: 2, state: 'untouched' },
						{ line: 3, state: 'untouched' },
					],
				},
			],
		});
	});

	it('advances viewed lines to seen and decided lines to reviewed', () => {
		const plan = planWith([
			item({
				id: 'i1',
				regions: [{ path: 'a.ts', ranges: [{ start: 1, end: 1 }] }],
			}),
			item({
				id: 'i2',
				regions: [{ path: 'a.ts', ranges: [{ start: 2, end: 3 }] }],
			}),
		]);
		const map = ledgerMap(changed, plan, [viewed('i1'), decided('i2')]);
		expect(map.get('a.ts:1')).toBe('seen');
		expect(map.get('a.ts:2')).toBe('reviewed');
		expect(map.get('a.ts:3')).toBe('reviewed');
	});

	it('never downgrades: a view after a decision stays reviewed', () => {
		const plan = planWith([item({ id: 'i1', regions: changed })]);
		const map = ledgerMap(changed, plan, [decided('i1'), viewed('i1')]);
		expect([...map.values()]).toEqual(['reviewed', 'reviewed', 'reviewed']);
	});

	it('carry-forward counts as reviewed', () => {
		const plan = planWith([item({ id: 'i1', regions: changed })]);
		const map = ledgerMap(changed, plan, [carriedForward('i1')]);
		expect([...map.values()]).toEqual(['reviewed', 'reviewed', 'reviewed']);
	});

	it('review-started advances to seen; plan-mutated has no effect', () => {
		const plan = planWith([item({ id: 'i1', regions: changed })]);
		expect([
			...ledgerMap(changed, plan, [reviewStarted('i1')]).values(),
		]).toEqual(['seen', 'seen', 'seen']);
		expect([...ledgerMap(changed, plan, [planMutated()]).values()]).toEqual([
			'untouched',
			'untouched',
			'untouched',
		]);
	});

	it('leaves an excluded item’s lines untouched (two-layer separation)', () => {
		const plan = planWith([
			item({
				id: 'i1',
				regions: changed,
				omitRecommendation: { reason: 'generated' },
			}),
		]);
		const map = ledgerMap(changed, plan, [excluded('i1')]);
		expect([...map.values()]).toEqual(['untouched', 'untouched', 'untouched']);
	});

	it('ignores an event for an unknown item without throwing', () => {
		const plan = planWith([item({ id: 'i1', regions: changed })]);
		expect(() =>
			deriveFileAudit(changed, plan, [viewed('ghost')]),
		).not.toThrow();
		expect([...ledgerMap(changed, plan, [viewed('ghost')]).values()]).toEqual([
			'untouched',
			'untouched',
			'untouched',
		]);
	});

	it('acceptance: viewing an item that also covers unchanged lines only advances the changed ones', () => {
		// The item covers a.ts 1-5, but only 1-3 are in the diff; 4-5 are the
		// "unchanged code" a peek might touch and must never enter the ledger.
		const plan = planWith([
			item({
				id: 'i1',
				regions: [{ path: 'a.ts', ranges: [{ start: 1, end: 5 }] }],
			}),
		]);
		const coverage = deriveFileAudit(changed, plan, [viewed('i1')]);
		const lines = coverage.files[0]?.lines ?? [];
		expect(lines.map((l) => l.line)).toEqual([1, 2, 3]); // domain is only changed lines
		expect(lines.every((l) => l.state === 'seen')).toBe(true);
	});

	it('acceptance: peeking purely-unchanged code (an item outside the diff) never alters the ledger', () => {
		const plan = planWith([
			item({ id: 'diff', regions: changed }),
			item({
				id: 'peeked',
				regions: [{ path: 'other.ts', ranges: [{ start: 10, end: 20 }] }],
			}),
		]);
		const before = ledgerMap(changed, plan, []);
		const after = ledgerMap(changed, plan, [
			viewed('peeked'),
			decided('peeked'),
		]);
		expect(after).toEqual(before); // other.ts is not in the diff → no effect
		expect([...after.keys()]).toEqual(['a.ts:1', 'a.ts:2', 'a.ts:3']);
	});

	it('property: the ledger derives deterministically from the event log, order-independent', () => {
		const regions: ChangedRegion[] = [
			{ path: 'a.ts', ranges: [{ start: 1, end: 4 }] },
			{ path: 'b.ts', ranges: [{ start: 1, end: 2 }] },
		];
		const plan = planWith([
			item({
				id: 'i1',
				regions: [{ path: 'a.ts', ranges: [{ start: 1, end: 2 }] }],
			}),
			item({
				id: 'i2',
				regions: [{ path: 'a.ts', ranges: [{ start: 3, end: 4 }] }],
			}),
			item({
				id: 'i3',
				regions: [{ path: 'b.ts', ranges: [{ start: 1, end: 2 }] }],
			}),
		]);
		const eventArb = fc.constantFrom<CrEvent>(
			viewed('i1'),
			reviewStarted('i1'),
			decided('i1'),
			viewed('i2'),
			decided('i2', 'rejected'),
			viewed('i3'),
			excluded('i3'),
			carriedForward('i2'),
			planMutated(),
		);
		fc.assert(
			fc.property(
				fc.array(eventArb, { maxLength: 14 }),
				// A per-event sort key drives an arbitrary permutation (not just a
				// reversal), so this establishes general order-independence.
				fc.array(fc.integer(), { maxLength: 14 }),
				(events, keys) => {
					const permuted = events
						.map((event, index) => ({ event, key: keys[index] ?? index }))
						.sort((a, b) => a.key - b.key)
						.map((entry) => entry.event);
					const canonical = deriveFileAudit(regions, plan, events);
					const reordered = deriveFileAudit(regions, plan, permuted);
					return JSON.stringify(canonical) === JSON.stringify(reordered);
				},
			),
		);
	});
});
