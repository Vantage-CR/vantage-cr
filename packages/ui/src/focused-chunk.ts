import type { CoverageLine } from './coverage-decorations';
import type { WorkspaceState } from './workspace-store';
import { selectLedger } from './workspace-store';

/**
 * What the chunk viewer needs for the focused plan item: the file to display
 * and that file's ledger slice (every changed line with its coverage state).
 *
 * Deliberately WHOLE-FILE: when several plan items share a file, the viewer
 * paints the other items' changed lines too — in their own ledger states
 * (typically `untouched`), never inheriting the focused item's. The reviewer
 * sees the surrounding change context and its true audit state at once; only
 * the ledger (deriveFileAudit) decides which lines the focus marked seen.
 *
 * A multi-region item displays its first (primary) path; cross-file paging
 * arrives with the navigation work (#14/#15).
 */
export type FocusedChunk = {
	itemId: string;
	path: string;
	ledgerLines: readonly CoverageLine[];
};

const FOCUS_CACHE = new WeakMap<WorkspaceState, FocusedChunk | undefined>();

export function selectFocusedChunk(
	state: WorkspaceState,
): FocusedChunk | undefined {
	if (FOCUS_CACHE.has(state)) return FOCUS_CACHE.get(state);
	const chunk = deriveFocusedChunk(state);
	FOCUS_CACHE.set(state, chunk);
	return chunk;
}

function deriveFocusedChunk(state: WorkspaceState): FocusedChunk | undefined {
	const item = state.plan.items.find((i) => i.id === state.focusedItemId);
	const path = item?.regions[0]?.path;
	if (item === undefined || path === undefined) return undefined;
	const file = selectLedger(state).files.find((f) => f.path === path);
	return {
		itemId: item.id,
		path,
		ledgerLines: (file?.lines ?? []).map((entry) => ({
			line: entry.line,
			state: entry.state,
		})),
	};
}
