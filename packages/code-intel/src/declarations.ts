import type { LineRange } from '@vantage-cr/protocol';
import type { CodeSymbol } from './code-intel';

/**
 * The deterministic derivation over extracted symbols — kept free of tree-sitter
 * so it is unit- and property-testable without loading wasm. The extraction layer
 * (`extract-symbols.ts`) produces the `CodeSymbol[]`; these functions turn it into
 * the chunk boundaries and range queries the rest of the system consumes.
 */

/** Ascending, unique 1-based start lines of the top-level symbols. */
export function chunkBoundariesOf(symbols: readonly CodeSymbol[]): number[] {
	const starts = new Set<number>();
	for (const symbol of symbols) {
		if (symbol.isTopLevel) starts.add(symbol.range.start);
	}
	return [...starts].sort((a, b) => a - b);
}

/** Symbols overlapping `range`, ordered by start line, then end line, then name. */
export function symbolsOverlapping(
	symbols: readonly CodeSymbol[],
	range: LineRange,
): CodeSymbol[] {
	return symbols
		.filter((symbol) => overlaps(symbol.range, range))
		.sort(compareSymbols);
}

/** Two inclusive line ranges overlap when neither ends before the other starts. */
function overlaps(a: LineRange, b: LineRange): boolean {
	return a.start <= b.end && b.start <= a.end;
}

function compareSymbols(a: CodeSymbol, b: CodeSymbol): number {
	if (a.range.start !== b.range.start) return a.range.start - b.range.start;
	if (a.range.end !== b.range.end) return a.range.end - b.range.end;
	return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}
