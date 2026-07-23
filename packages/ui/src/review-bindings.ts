import { isTerminalState } from '@vantage-cr/core';
import type { PlanItemState } from '@vantage-cr/protocol';
import { selectBlameTarget } from './blame-panel';
import type { KeyBinding } from './keymap-engine';
import { canPeekBack, canPeekForward, currentPeek } from './peek-stack';
import type { WorkspaceState } from './workspace-store';

/**
 * The review chord grammar (ADR 0009). Availability derives from the focused
 * item's state: an r-chord you cannot use right now simply is not there. The
 * commands the store does not own (peek, panels) dispatch to injected
 * handlers — the peek stack arrives with #15.
 */

export type ReviewContext = {
	hasFocus: boolean;
	focusedState: PlanItemState | undefined;
	hasOmitRecommendation: boolean;
	/** A peek entry is on display; rr means "review this" instead of start. */
	peekActive: boolean;
	/** Promotable = a working-tree peek; history (ref-tagged) peeks are not. */
	canPromotePeek: boolean;
	canPeekBack: boolean;
	canPeekForward: boolean;
	/** The focused item resolves to a blameable piece (path + span). */
	canToggleBlame: boolean;
};

export const REVIEW_COMMANDS = {
	peekDefinition: 'peek.definition',
	findUsages: 'peek.usages',
	peekBack: 'peek.back',
	peekForward: 'peek.forward',
	toggleBlame: 'blame.toggle',
	promotePeek: 'review.promote-peek',
	startReview: 'review.start',
	approve: 'review.approve',
	reject: 'review.reject',
	excludePerRecommendation: 'review.exclude-per-recommendation',
	nextItem: 'nav.next-item',
	previousItem: 'nav.previous-item',
	panelLeft: 'panel.left',
	panelDown: 'panel.down',
	panelUp: 'panel.up',
	panelRight: 'panel.right',
} as const;

export type ReviewCommand =
	(typeof REVIEW_COMMANDS)[keyof typeof REVIEW_COMMANDS];

const CAN_ACT = (context: ReviewContext): boolean =>
	context.hasFocus &&
	context.focusedState !== undefined &&
	!isTerminalState(context.focusedState);

export const REVIEW_BINDINGS: readonly KeyBinding<
	ReviewContext,
	ReviewCommand
>[] = [
	{
		chord: ['g', 'd'],
		command: REVIEW_COMMANDS.peekDefinition,
		label: 'peek definition',
	},
	{
		chord: ['g', 'u'],
		command: REVIEW_COMMANDS.findUsages,
		label: 'find usages',
	},
	{
		chord: ['g', 'b'],
		command: REVIEW_COMMANDS.toggleBlame,
		label: 'blame / history',
		// History is per-piece: gated on an actual blameable target (not just
		// focus) so the chord can never toggle an invisible panel.
		when: (context) => context.canToggleBlame,
	},
	{
		// The same chord, context-disambiguated: while a peek is on display rr
		// is the explicit "Review this" promotion (ADR 0008); otherwise it
		// starts review of the focused item. `when` guards are disjoint, so the
		// engine only ever sees one of the two.
		chord: ['r', 'r'],
		command: REVIEW_COMMANDS.promotePeek,
		label: 'review this (promote)',
		when: (context) => context.canPromotePeek,
	},
	{
		chord: ['r', 'r'],
		command: REVIEW_COMMANDS.startReview,
		label: 'start review',
		when: (context) =>
			!context.peekActive &&
			CAN_ACT(context) &&
			context.focusedState !== 'in-review',
	},
	{
		chord: ['r', 'a'],
		command: REVIEW_COMMANDS.approve,
		label: 'approve',
		when: CAN_ACT,
	},
	{
		chord: ['r', 'j'],
		command: REVIEW_COMMANDS.reject,
		label: 'reject',
		when: CAN_ACT,
	},
	{
		chord: ['r', 'o'],
		command: REVIEW_COMMANDS.excludePerRecommendation,
		label: 'exclude (per recommendation)',
		// The acceptance: ro exists only when the agent proposed an omission —
		// and the human actions it; the tag stays advisory otherwise.
		when: (context) => CAN_ACT(context) && context.hasOmitRecommendation,
	},
	{ chord: [']'], command: REVIEW_COMMANDS.nextItem, label: 'next item' },
	{
		chord: ['['],
		command: REVIEW_COMMANDS.previousItem,
		label: 'previous item',
	},
	{
		chord: ['Ctrl-o'],
		command: REVIEW_COMMANDS.peekBack,
		label: 'peek back',
		when: (context) => context.canPeekBack,
	},
	{
		chord: ['Ctrl-i'],
		command: REVIEW_COMMANDS.peekForward,
		label: 'peek forward',
		when: (context) => context.canPeekForward,
	},
	{
		chord: ['Ctrl-w', 'h'],
		command: REVIEW_COMMANDS.panelLeft,
		label: 'panel left',
	},
	{
		chord: ['Ctrl-w', 'j'],
		command: REVIEW_COMMANDS.panelDown,
		label: 'panel down',
	},
	{
		chord: ['Ctrl-w', 'k'],
		command: REVIEW_COMMANDS.panelUp,
		label: 'panel up',
	},
	{
		chord: ['Ctrl-w', 'l'],
		command: REVIEW_COMMANDS.panelRight,
		label: 'panel right',
	},
];

const CONTEXT_CACHE = new WeakMap<WorkspaceState, ReviewContext>();

/** The keymap context for the current snapshot (memoized per snapshot). */
export function selectReviewContext(state: WorkspaceState): ReviewContext {
	const cached = CONTEXT_CACHE.get(state);
	if (cached !== undefined) return cached;
	const focused = state.plan.items.find((i) => i.id === state.focusedItemId);
	const peeked = currentPeek(state.peek);
	const context: ReviewContext = {
		hasFocus: focused !== undefined,
		focusedState: focused?.state,
		hasOmitRecommendation: focused?.omitRecommendation !== undefined,
		peekActive: peeked !== undefined,
		// A history peek shows the piece AS OF a commit; promoting it would
		// silently review current-tree lines under historical provenance, so
		// ref-tagged peeks are not promotable — the chord is absent, not greyed.
		canPromotePeek: peeked !== undefined && peeked.ref === undefined,
		canPeekBack: canPeekBack(state.peek),
		canPeekForward: canPeekForward(state.peek),
		canToggleBlame: selectBlameTarget(state) !== undefined,
	};
	CONTEXT_CACHE.set(state, context);
	return context;
}
