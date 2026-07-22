import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { CodeSymbol, SymbolKind } from './code-intel';
import { chunkBoundariesOf, symbolsOverlapping } from './declarations';

function sym(
	name: string,
	start: number,
	end: number,
	isTopLevel = true,
	kind: SymbolKind = 'function',
): CodeSymbol {
	return { name, kind, range: { start, end }, isTopLevel };
}

/** True when `a` sorts at or before `b` under the (start, end, name) order. */
function inOrder(a: CodeSymbol, b: CodeSymbol): boolean {
	if (a.range.start !== b.range.start) return a.range.start < b.range.start;
	if (a.range.end !== b.range.end) return a.range.end < b.range.end;
	return a.name <= b.name;
}

describe('chunkBoundariesOf', () => {
	it('returns ascending, unique start lines of top-level symbols only', () => {
		const symbols = [
			sym('a', 10, 20),
			sym('m', 12, 14, false), // nested member — never a boundary
			sym('b', 1, 5),
			sym('c', 10, 30), // shares a start line with 'a'
		];
		expect(chunkBoundariesOf(symbols)).toEqual([1, 10]);
	});

	it('is empty when there are no top-level symbols', () => {
		expect(chunkBoundariesOf([])).toEqual([]);
		expect(chunkBoundariesOf([sym('m', 3, 4, false)])).toEqual([]);
	});

	it('property: boundaries are the sorted-unique set of top-level starts', () => {
		const symbolArb = fc.record({
			name: fc.string(),
			start: fc.integer({ min: 1, max: 200 }),
			length: fc.integer({ min: 0, max: 50 }),
			isTopLevel: fc.boolean(),
		});
		fc.assert(
			fc.property(fc.array(symbolArb, { maxLength: 40 }), (raw) => {
				const symbols = raw.map((r) =>
					sym(r.name, r.start, r.start + r.length, r.isTopLevel),
				);
				const boundaries = chunkBoundariesOf(symbols);
				const expected = [
					...new Set(
						symbols.filter((s) => s.isTopLevel).map((s) => s.range.start),
					),
				].sort((a, b) => a - b);
				const ascending = boundaries.every(
					(value, i) => i === 0 || value > (boundaries[i - 1] ?? value),
				);
				return (
					ascending &&
					boundaries.length === expected.length &&
					boundaries.every((value, i) => value === expected[i])
				);
			}),
		);
	});
});

describe('symbolsOverlapping', () => {
	it('keeps symbols whose inclusive range intersects the query, boundaries included', () => {
		const symbols = [
			sym('before', 1, 4),
			sym('touch-start', 5, 8), // ends exactly at range start
			sym('inside', 9, 9),
			sym('touch-end', 10, 15), // starts exactly at range end
			sym('after', 11, 20),
		];
		const names = symbolsOverlapping(symbols, { start: 8, end: 10 }).map(
			(s) => s.name,
		);
		expect(names).toEqual(['touch-start', 'inside', 'touch-end']);
	});

	it('orders by start, then end, then name — a total, stable order', () => {
		const symbols = [
			sym('z', 5, 9),
			sym('a', 5, 9), // same span as z → name breaks the tie
			sym('wide', 5, 12), // same start, later end
			sym('early', 3, 4),
		];
		const names = symbolsOverlapping(symbols, { start: 1, end: 100 }).map(
			(s) => s.name,
		);
		expect(names).toEqual(['early', 'a', 'z', 'wide']);
	});

	it('property: result is exactly the overlapping subset, in a deterministic order', () => {
		const symbolArb = fc.record({
			name: fc.string(),
			start: fc.integer({ min: 1, max: 100 }),
			length: fc.integer({ min: 0, max: 30 }),
		});
		fc.assert(
			fc.property(
				fc.array(symbolArb, { maxLength: 30 }),
				fc.integer({ min: 1, max: 100 }),
				fc.integer({ min: 0, max: 30 }),
				(raw, qStart, qLen) => {
					const symbols = raw.map((r) =>
						sym(r.name, r.start, r.start + r.length),
					);
					const range = { start: qStart, end: qStart + qLen };
					const result = symbolsOverlapping(symbols, range);
					const overlaps = (s: CodeSymbol) =>
						s.range.start <= range.end && range.start <= s.range.end;
					const correctSubset =
						result.length === symbols.filter(overlaps).length &&
						result.every(overlaps);
					const ordered = result.every((s, i) => {
						const prev = result[i - 1];
						return prev === undefined || inOrder(prev, s);
					});
					const deterministic =
						JSON.stringify(result) ===
						JSON.stringify(symbolsOverlapping(symbols, range));
					return correctSubset && ordered && deterministic;
				},
			),
		);
	});
});
