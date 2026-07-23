import type { LineRange } from '@vantage-cr/protocol';

/**
 * The pure peek-stack model (ADR 0008): vim-jumplist semantics over peeked
 * locations. `index` points at the currently displayed entry; -1 means the
 * peek surface is closed (backing out of the first entry closes it, and
 * forward from closed re-opens the retained history). A new peek truncates
 * everything ahead of the cursor, exactly like vim's jump list.
 */

export type PeekEntry = {
	path: string;
	symbolName: string;
	range: LineRange;
	/**
	 * Why this location was peeked — definition (gd), a usage pick (gu), or a
	 * blame-panel history entry.
	 */
	source: 'definition' | 'usage' | 'history';
	/**
	 * Commit to load the source at (history peeks). Absent = working tree.
	 * The range is the CURRENT piece range applied at the historical ref — a
	 * documented v1 approximation; per-commit line tracking is host-side work.
	 */
	ref?: string;
};

export type PeekStack = {
	entries: readonly PeekEntry[];
	index: number;
};

export const EMPTY_PEEK_STACK: PeekStack = { entries: [], index: -1 };

/** Pushes a new entry, dropping any forward history past the cursor. */
export function pushPeek(stack: PeekStack, entry: PeekEntry): PeekStack {
	const kept = stack.entries.slice(0, stack.index + 1);
	return { entries: [...kept, entry], index: kept.length };
}

/** Steps back; backing out of the first entry closes the surface (index -1). */
export function peekBack(stack: PeekStack): PeekStack {
	if (stack.index < 0) return stack;
	return { entries: stack.entries, index: stack.index - 1 };
}

/** Steps forward through retained history; re-opens from closed. */
export function peekForward(stack: PeekStack): PeekStack {
	if (stack.index >= stack.entries.length - 1) return stack;
	return { entries: stack.entries, index: stack.index + 1 };
}

/** The displayed entry, or undefined when the surface is closed. */
export function currentPeek(stack: PeekStack): PeekEntry | undefined {
	return stack.index >= 0 ? stack.entries[stack.index] : undefined;
}

export function canPeekBack(stack: PeekStack): boolean {
	return stack.index >= 0;
}

export function canPeekForward(stack: PeekStack): boolean {
	return stack.index < stack.entries.length - 1;
}
