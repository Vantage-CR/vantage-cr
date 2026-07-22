import { EditorState } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import type { CoverageLine } from './coverage-decorations';
import { coverageField, setCoverage } from './coverage-decorations';

function makeState(lineCount: number): EditorState {
	const doc = Array.from({ length: lineCount }, (_, i) => `line ${i + 1}`).join(
		'\n',
	);
	return EditorState.create({ doc, extensions: [coverageField] });
}

function applyCoverage(
	state: EditorState,
	lines: readonly CoverageLine[],
	forDocLines = state.doc.lines,
): EditorState {
	return state.update({
		annotations: setCoverage.of({ lines, forDocLines }),
	}).state;
}

/** [lineNumber, coverageState] pairs from the decoration set. */
function decoratedLines(state: EditorState): [number, string][] {
	const set: DecorationSet = state.field(coverageField);
	const result: [number, string][] = [];
	const cursor = set.iter();
	while (cursor.value !== null) {
		const line = state.doc.lineAt(cursor.from).number;
		const attribute = cursor.value.spec.attributes?.['data-coverage'];
		result.push([line, String(attribute)]);
		cursor.next();
	}
	return result;
}

describe('coverage decorations', () => {
	it('decorates exactly the ledger lines with their states', () => {
		const state = applyCoverage(makeState(6), [
			{ line: 2, state: 'seen' },
			{ line: 5, state: 'reviewed' },
			{ line: 3, state: 'untouched' }, // out-of-order input is fine
		]);
		expect(decoratedLines(state)).toEqual([
			[2, 'seen'],
			[3, 'untouched'],
			[5, 'reviewed'],
		]);
	});

	it('drops a stale update computed for a different document', () => {
		const state = applyCoverage(
			makeState(6),
			[{ line: 2, state: 'seen' }],
			999, // computed against a doc that no longer exists
		);
		expect(decoratedLines(state)).toEqual([]);
	});

	it('ignores out-of-bounds lines instead of throwing', () => {
		const state = applyCoverage(makeState(3), [
			{ line: 0, state: 'seen' },
			{ line: 2, state: 'seen' },
			{ line: 99, state: 'reviewed' },
		]);
		expect(decoratedLines(state)).toEqual([[2, 'seen']]);
	});

	it('replaces the previous set on a new update', () => {
		const first = applyCoverage(makeState(4), [{ line: 1, state: 'seen' }]);
		const second = applyCoverage(first, [{ line: 4, state: 'reviewed' }]);
		expect(decoratedLines(second)).toEqual([[4, 'reviewed']]);
	});

	it('acceptance: builds a 5k-line decoration set quickly and correctly', () => {
		const state = makeState(5000);
		// Every other line changed, alternating seen/reviewed — 2500 decorations.
		const lines: CoverageLine[] = [];
		for (let line = 1; line <= 5000; line += 2) {
			lines.push({
				line,
				state: line % 4 === 1 ? 'seen' : 'reviewed',
			});
		}
		const started = performance.now();
		const decorated = applyCoverage(state, lines);
		const elapsed = performance.now() - started;

		const painted = decoratedLines(decorated);
		expect(painted).toHaveLength(2500);
		expect(painted[0]).toEqual([1, 'seen']);
		expect(painted[1]).toEqual([3, 'reviewed']);
		expect(painted.at(-1)).toEqual([4999, 'reviewed']);
		// Loose bound: linear build should be far under this even on CI.
		expect(elapsed).toBeLessThan(500);
	});
});
