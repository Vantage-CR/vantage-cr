import { REVIEW_COMMANDS, type ReviewCommand } from './review-bindings';
import type { WorkspaceStore } from './workspace-store';

/**
 * Routes fired keymap commands to their effects: review actions, peek
 * navigation, and promotion go to the store; symbol resolution (gd/gu) and
 * panel moves go to injected handlers — those need the cursor and the code
 * index, which live outside the store (defaults no-op).
 *
 * Focus is re-read live at execution: a keypress racing a focus change
 * deliberately no-ops rather than throwing into the key handler — the
 * bindings' `when` guards make an unfocused fire a race, not a caller bug.
 */

export type CommandHandlers = {
	/** Resolves the symbol at the cursor and opens the peek surface. */
	onPeekDefinition?: () => void;
	/** Resolves the symbol at the cursor and opens the usages panel. */
	onFindUsages?: () => void;
	onPanelMove?: (direction: 'left' | 'down' | 'up' | 'right') => void;
};

export function executeReviewCommand(
	store: WorkspaceStore,
	command: ReviewCommand,
	handlers: CommandHandlers = {},
): void {
	const state = store.getState();
	const focused = state.plan.items.find((i) => i.id === state.focusedItemId);

	switch (command) {
		case REVIEW_COMMANDS.startReview:
			if (focused !== undefined) state.startReview(focused.id);
			return;
		case REVIEW_COMMANDS.approve:
			if (focused !== undefined) state.decide(focused.id, 'approved');
			return;
		case REVIEW_COMMANDS.reject:
			if (focused !== undefined) state.decide(focused.id, 'rejected');
			return;
		case REVIEW_COMMANDS.excludePerRecommendation: {
			// The human actions the agent's advisory tag; its reason becomes the
			// logged exclusion reason.
			const reason = focused?.omitRecommendation?.reason;
			if (focused !== undefined && reason !== undefined) {
				state.exclude(focused.id, reason);
			}
			return;
		}
		case REVIEW_COMMANDS.nextItem:
			focusNeighbor(store, 1);
			return;
		case REVIEW_COMMANDS.previousItem:
			focusNeighbor(store, -1);
			return;
		case REVIEW_COMMANDS.peekDefinition:
			handlers.onPeekDefinition?.();
			return;
		case REVIEW_COMMANDS.findUsages:
			handlers.onFindUsages?.();
			return;
		case REVIEW_COMMANDS.peekBack:
			state.peekBack();
			return;
		case REVIEW_COMMANDS.peekForward:
			state.peekForward();
			return;
		case REVIEW_COMMANDS.promotePeek:
			// No-ops when the peek closed under the keypress — same race policy
			// as the focused-item guards above.
			state.promoteCurrentPeek();
			return;
		case REVIEW_COMMANDS.toggleBlame:
			state.toggleBlame();
			return;
		case REVIEW_COMMANDS.panelLeft:
			handlers.onPanelMove?.('left');
			return;
		case REVIEW_COMMANDS.panelDown:
			handlers.onPanelMove?.('down');
			return;
		case REVIEW_COMMANDS.panelUp:
			handlers.onPanelMove?.('up');
			return;
		case REVIEW_COMMANDS.panelRight:
			handlers.onPanelMove?.('right');
			return;
		default:
			assertNever(command);
	}
}

/** ]/[ walk the plan order and wrap; without focus they enter at an end. */
function focusNeighbor(store: WorkspaceStore, offset: 1 | -1): void {
	const state = store.getState();
	const items = state.plan.items;
	if (items.length === 0) return;
	const index = items.findIndex((i) => i.id === state.focusedItemId);
	const nextIndex =
		index === -1
			? offset === 1
				? 0
				: items.length - 1
			: (index + offset + items.length) % items.length;
	const next = items[nextIndex];
	if (next !== undefined) state.focusItem(next.id);
}

function assertNever(value: never): never {
	throw new Error(`unhandled command: ${String(value)}`);
}
