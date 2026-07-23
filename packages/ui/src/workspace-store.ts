import {
	applyPlanMutation,
	type CoverageReport,
	checkCoverageInvariant,
	deriveFileAudit,
	isTerminalState,
} from '@vantage-cr/core';
import type {
	ChangedRegion,
	CoverageFile,
	CrEvent,
	LineCoverageState,
	LineRange,
	PlanFile,
	PlanItem,
	PlanItemState,
} from '@vantage-cr/protocol';
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
	currentPeek,
	EMPTY_PEEK_STACK,
	type PeekEntry,
	type PeekStack,
	peekBack as peekBackStep,
	peekForward as peekForwardStep,
	pushPeek,
} from './peek-stack';

/**
 * The workspace store: plan + append-only CR-event timeline + focus. All
 * derived truth (line ledger, coverage invariant) comes from the deterministic
 * core — the UI never re-implements coverage logic, it only renders it.
 */

export type ReviewDecision = 'approved' | 'rejected';

export type WorkspaceState = {
	plan: PlanFile;
	changedRegions: readonly ChangedRegion[];
	/** Append-only; seq is monotonic for this store's device. */
	events: readonly CrEvent[];
	focusedItemId: string | undefined;
	/** Chunk focus routing: select an item and log that it was viewed. */
	focusItem(itemId: string): void;
	/** The human opens the item for actual review (viewed ≠ reviewed). */
	startReview(itemId: string): void;
	/** A human terminal decision; flips append new events, never rewrite. */
	decide(itemId: string, decision: ReviewDecision): void;
	/** Exclude with a logged reason — the only path out besides a decision. */
	exclude(itemId: string, reason: string): void;
	/** Ephemeral peek navigation (ADR 0008): viewed, never reviewed. */
	peek: PeekStack;
	/** The symbol whose usages panel is open, if any. */
	usagesSymbol: string | undefined;
	/**
	 * Opens `entry` on the peek surface. Any plan item overlapping the peeked
	 * range is logged as viewed (ledger 'seen'); nothing is ever decided here.
	 */
	peekAt(entry: PeekEntry): void;
	/** Steps back through the peek history; backing out of the first closes. */
	peekBack(): void;
	/** Steps forward through retained peek history. */
	peekForward(): void;
	/** Closes the peek surface, retaining history (mouse parity). */
	closePeek(): void;
	/**
	 * The explicit "Review this" promotion: adds the peeked piece to the plan
	 * through the core mutation gate, focuses it, and starts its review. A
	 * re-promotion of an already-tracked piece just refocuses it.
	 */
	promoteCurrentPeek(): void;
	openUsages(symbolName: string): void;
	closeUsages(): void;
	/**
	 * The blame/history panel toggle. Ephemeral and eventless: history is
	 * commit metadata, not diff content — viewing it never touches the ledger.
	 */
	blameOpen: boolean;
	toggleBlame(): void;
};

export type WorkspaceStore = StoreApi<WorkspaceState>;

export type WorkspaceInput = {
	plan: PlanFile;
	changedRegions: readonly ChangedRegion[];
	deviceId: string;
	/** Prior timeline (e.g. loaded from audit/cr-events.jsonl). */
	events?: readonly CrEvent[];
};

export function createWorkspaceStore(input: WorkspaceInput): WorkspaceStore {
	const { deviceId } = input;

	return createStore<WorkspaceState>((set, get) => {
		/**
		 * The next sequence number for THIS device: seq is monotonic per device
		 * (crEventBase), so a merged timeline containing other devices' events
		 * must not influence it — only our own maximum does.
		 */
		function nextSeq(): number {
			let highest = 0;
			for (const event of get().events) {
				if (event.deviceId === deviceId && event.seq > highest) {
					highest = event.seq;
				}
			}
			return highest + 1;
		}

		/** One atomic set: append the event and apply any state/focus change. */
		function push(
			event: CrEvent,
			changes?: {
				itemState?: { itemId: string; state: PlanItemState };
				focusItemId?: string;
				/** A gate-approved replacement plan (plan-mutated events). */
				plan?: PlanFile;
			},
		): void {
			const { events, plan } = get();
			const basePlan = changes?.plan ?? plan;
			set({
				events: [...events, event],
				plan:
					changes?.itemState === undefined
						? basePlan
						: withItemState(
								basePlan,
								changes.itemState.itemId,
								changes.itemState.state,
							),
				...(changes?.focusItemId === undefined
					? {}
					: { focusedItemId: changes.focusItemId }),
			});
		}

		return {
			plan: input.plan,
			changedRegions: input.changedRegions,
			events: input.events === undefined ? [] : [...input.events],
			focusedItemId: undefined,
			focusItem(itemId) {
				requireItem(get().plan, itemId);
				push(
					{ type: 'item-viewed', itemId, seq: nextSeq(), deviceId },
					{ focusItemId: itemId },
				);
			},
			startReview(itemId) {
				requireItem(get().plan, itemId);
				push(
					{ type: 'review-started', itemId, seq: nextSeq(), deviceId },
					{ itemState: { itemId, state: 'in-review' } },
				);
			},
			decide(itemId, decision) {
				requireItem(get().plan, itemId);
				push(
					{ type: 'decision', itemId, decision, seq: nextSeq(), deviceId },
					{ itemState: { itemId, state: decision } },
				);
			},
			exclude(itemId, reason) {
				requireItem(get().plan, itemId);
				// Precondition, not user-input validation: the input surface must
				// validate before calling — an empty reason here is a caller bug.
				if (reason.trim() === '')
					throw new Error('exclusion requires a logged reason');
				push(
					{ type: 'item-excluded', itemId, reason, seq: nextSeq(), deviceId },
					{ itemState: { itemId, state: 'excluded' } },
				);
			},
			peek: EMPTY_PEEK_STACK,
			usagesSymbol: undefined,
			peekAt(entry) {
				// Viewed ≠ reviewed: overlapping plan items get an item-viewed
				// event (ledger 'seen'); the ledger is monotone, so re-peeking a
				// reviewed item never downgrades it.
				const overlapping = get().plan.items.filter((item) =>
					itemOverlaps(item, entry),
				);
				for (const item of overlapping) {
					push({
						type: 'item-viewed',
						itemId: item.id,
						seq: nextSeq(),
						deviceId,
					});
				}
				set({ peek: pushPeek(get().peek, entry) });
			},
			peekBack() {
				set({ peek: peekBackStep(get().peek) });
			},
			peekForward() {
				set({ peek: peekForwardStep(get().peek) });
			},
			closePeek() {
				set({ peek: { entries: get().peek.entries, index: -1 } });
			},
			promoteCurrentPeek() {
				const entry = currentPeek(get().peek);
				// A command racing a peek close deliberately no-ops (same policy
				// as unfocused review commands).
				if (entry === undefined) return;
				// A ref-tagged (history) peek shows the piece AS OF a commit;
				// promoting would review current-tree lines under historical
				// provenance. The binding's `when` hides rr for these — this
				// guard covers the race.
				if (entry.ref !== undefined) return;
				const itemId = promotedItemId(entry);
				const existing = get().plan.items.find((item) => item.id === itemId);
				if (existing !== undefined) {
					get().focusItem(itemId);
					if (existing.state === 'pending') get().startReview(itemId);
					set({ peek: { entries: get().peek.entries, index: -1 } });
					return;
				}
				const mutated = applyPlanMutation(get().plan, {
					kind: 'add-item',
					item: {
						id: itemId,
						title: `${entry.symbolName} (${entry.path})`,
						regions: [{ path: entry.path, ranges: [{ ...entry.range }] }],
					},
				});
				// The entry came from code intel, so a gate rejection here is a
				// construction bug, not an expected outcome of valid use.
				if (!mutated.ok) throw new Error(mutated.error.message);
				push(
					{
						type: 'plan-mutated',
						description: `promoted '${itemId}' from peek (${entry.source})`,
						seq: nextSeq(),
						deviceId,
					},
					{ plan: mutated.value, focusItemId: itemId },
				);
				get().startReview(itemId);
				set({ peek: { entries: get().peek.entries, index: -1 } });
			},
			blameOpen: false,
			toggleBlame() {
				set({ blameOpen: !get().blameOpen });
			},
			openUsages(symbolName) {
				if (symbolName.trim() === '')
					throw new Error('usages need a symbol name');
				set({ usagesSymbol: symbolName });
			},
			closeUsages() {
				set({ usagesSymbol: undefined });
			},
		};
	});
}

// ---------------------------------------------------------------------------
// derived selectors — thin wrappers over the deterministic core
// ---------------------------------------------------------------------------

export type ItemLedgerSummary = {
	itemId: string;
	state: PlanItemState;
	isTerminal: boolean;
	totalLines: number;
	seenLines: number;
	reviewedLines: number;
};

// Each zustand `set` produces a fresh state object, so a WeakMap keyed on the
// snapshot memoizes derivations: selectors return referentially stable values
// per snapshot (required by useSyncExternalStore) and stay pure for non-React
// callers.
const LEDGER_CACHE = new WeakMap<WorkspaceState, CoverageFile>();
const COVERAGE_CACHE = new WeakMap<WorkspaceState, CoverageReport>();
const SUMMARIES_CACHE = new WeakMap<WorkspaceState, ItemLedgerSummary[]>();

/** The line ledger, straight from the core. */
export function selectLedger(state: WorkspaceState): CoverageFile {
	return memoized(LEDGER_CACHE, state, () =>
		deriveFileAudit(state.changedRegions, state.plan, state.events),
	);
}

/** The coverage invariant report, straight from the core. */
export function selectCoverage(state: WorkspaceState): CoverageReport {
	return memoized(COVERAGE_CACHE, state, () =>
		checkCoverageInvariant(state.changedRegions, state.plan),
	);
}

/** Per-item rollup of state + ledger line counts, in plan order. */
export function selectItemSummaries(
	state: WorkspaceState,
): ItemLedgerSummary[] {
	return memoized(SUMMARIES_CACHE, state, () => deriveItemSummaries(state));
}

function deriveItemSummaries(state: WorkspaceState): ItemLedgerSummary[] {
	const lineStates = ledgerLineStates(selectLedger(state));
	return state.plan.items.map((item) => {
		const counts = countItemLines(item.regions, lineStates);
		return {
			itemId: item.id,
			state: item.state,
			isTerminal: isTerminalState(item.state),
			totalLines: counts.total,
			seenLines: counts.seen,
			reviewedLines: counts.reviewed,
		};
	});
}

function countItemLines(
	regions: PlanFile['items'][number]['regions'],
	lineStates: ReadonlyMap<string, LineCoverageState>,
): { total: number; seen: number; reviewed: number } {
	const counts = { total: 0, seen: 0, reviewed: 0 };
	for (const region of regions) {
		for (const range of region.ranges) {
			for (let line = range.start; line <= range.end; line += 1) {
				const lineState = lineStates.get(`${region.path}:${line}`);
				// The ledger's domain is changed lines only. A promoted
				// out-of-diff item counts 0/0/0 here — its review progress lives
				// in item.state alone, never in a line rollup the ledger cannot
				// back.
				if (lineState === undefined) continue;
				counts.total += 1;
				if (lineState === 'seen') counts.seen += 1;
				if (lineState === 'reviewed') counts.reviewed += 1;
			}
		}
	}
	return counts;
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function memoized<T>(
	cache: WeakMap<WorkspaceState, T>,
	state: WorkspaceState,
	derive: () => T,
): T {
	const cached = cache.get(state);
	if (cached !== undefined) return cached;
	const value = derive();
	cache.set(state, value);
	return value;
}

function ledgerLineStates(
	ledger: CoverageFile,
): Map<string, LineCoverageState> {
	const states = new Map<string, LineCoverageState>();
	for (const file of ledger.files) {
		for (const entry of file.lines) {
			states.set(`${file.path}:${entry.line}`, entry.state);
		}
	}
	return states;
}

function withItemState(
	plan: PlanFile,
	itemId: string,
	state: PlanItemState,
): PlanFile {
	return {
		...plan,
		items: plan.items.map((item) =>
			item.id === itemId ? { ...item, state } : item,
		),
	};
}

function requireItem(plan: PlanFile, itemId: string): void {
	if (!plan.items.some((item) => item.id === itemId)) {
		throw new Error(`unknown plan item: ${itemId}`);
	}
}

/**
 * Deterministic id for a promoted peek target: the same piece promoted twice
 * collides on purpose, which routes re-promotion to a refocus instead of a
 * duplicate plan item.
 */
function promotedItemId(entry: PeekEntry): string {
	return `${entry.path}#L${entry.range.start}-${entry.range.end}`;
}

function itemOverlaps(item: PlanItem, entry: PeekEntry): boolean {
	return item.regions.some(
		(region) =>
			region.path === entry.path &&
			region.ranges.some((range) => rangesOverlap(range, entry.range)),
	);
}

function rangesOverlap(a: LineRange, b: LineRange): boolean {
	return a.start <= b.end && b.start <= a.end;
}
