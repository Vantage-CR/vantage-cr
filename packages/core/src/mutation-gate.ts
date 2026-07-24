import type {
	ChangedRegion,
	PlanFile,
	PlanItem,
	Result,
} from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { coveredLineSets, coversAtLeast } from './coverage';

/**
 * The single gate through which any plan change passes (docs/decisions/0006).
 * The agent proposes mutations; this deterministic code decides. A mutation
 * that would shrink the set of covered changed lines is rejected regardless of
 * who proposed it — exclusion is a terminal state, never a removal.
 */

export type PlanMutation =
	| {
			kind: 'exclude-item';
			itemId: string;
			/** The human-actioned reason; logged into the item. */
			reason: string;
	  }
	| {
			kind: 'merge-items';
			/** Two or more existing items, merged in place of the first. */
			itemIds: readonly string[];
			title: string;
	  }
	| {
			kind: 'reorder';
			/** Must be a permutation of the current item ids. */
			orderedItemIds: readonly string[];
	  }
	| {
			kind: 'add-item';
			/**
			 * An explicitly promoted piece (peek → "Review this", ADR 0008). The
			 * item always enters as 'pending' — a promotion commits to reviewing
			 * it, it never pre-decides it.
			 */
			item: AddedItem;
	  }
	| {
			kind: 'recommend-omit';
			itemId: string;
			/**
			 * The agent's advisory reason. Attaching a tag decides NOTHING: the
			 * item's state, coverage, and ledger are untouched — only the human
			 * exclude action (which requires this tag) consumes it.
			 */
			reason: string;
	  };

export type AddedItem = {
	id: string;
	title: string;
	/** Matches PlanItem's (Zod-inferred, mutable) region array type. */
	regions: PlanItem['regions'];
};

export type MutationRejection = {
	code:
		| 'unknown-item'
		| 'no-omit-recommendation'
		| 'already-terminal'
		| 'invalid-merge'
		| 'invalid-order'
		| 'invalid-item'
		| 'coverage-would-shrink';
	message: string;
};

/**
 * Applies `mutation` to `plan`, returning the new plan or a rejection. Pure:
 * the input plan is never mutated. Every accepted mutation must additionally
 * be recorded as a 'plan-mutated' CR-audit event by the caller.
 */
export function applyPlanMutation(
	plan: PlanFile,
	mutation: PlanMutation,
): Result<PlanFile, MutationRejection> {
	const mutated = mutate(plan, mutation);
	if (!mutated.ok) return mutated;

	if (!coversAtLeast(coveredLineSets(mutated.value), coveredLineSets(plan))) {
		return err<MutationRejection>({
			code: 'coverage-would-shrink',
			message: 'mutation would remove changed lines from the plan',
		});
	}
	return mutated;
}

function mutate(
	plan: PlanFile,
	mutation: PlanMutation,
): Result<PlanFile, MutationRejection> {
	switch (mutation.kind) {
		case 'exclude-item':
			return excludeItem(plan, mutation.itemId, mutation.reason);
		case 'merge-items':
			return mergeItems(plan, mutation.itemIds, mutation.title);
		case 'reorder':
			return reorder(plan, mutation.orderedItemIds);
		case 'add-item':
			return addItem(plan, mutation.item);
		case 'recommend-omit':
			return recommendOmit(plan, mutation.itemId, mutation.reason);
	}
}

function excludeItem(
	plan: PlanFile,
	itemId: string,
	reason: string,
): Result<PlanFile, MutationRejection> {
	if (reason.trim() === '') throw new Error('exclusion reason is required');

	const item = plan.items.find((candidate) => candidate.id === itemId);
	if (item === undefined) {
		return err<MutationRejection>({
			code: 'unknown-item',
			message: `no plan item '${itemId}'`,
		});
	}
	if (item.omitRecommendation === undefined) {
		return err<MutationRejection>({
			code: 'no-omit-recommendation',
			message: `item '${itemId}' has no agent omit-recommendation to action`,
		});
	}
	if (item.state !== 'pending' && item.state !== 'in-review') {
		return err<MutationRejection>({
			code: 'already-terminal',
			message: `item '${itemId}' is already ${item.state}`,
		});
	}

	const items = plan.items.map((candidate): PlanItem => {
		if (candidate.id !== itemId) return candidate;
		return { ...candidate, state: 'excluded', exclusionReason: reason };
	});
	return ok({ ...plan, items });
}

function mergeItems(
	plan: PlanFile,
	itemIds: readonly string[],
	title: string,
): Result<PlanFile, MutationRejection> {
	if (title.trim() === '') throw new Error('merge title is required');
	if (itemIds.length < 2 || new Set(itemIds).size !== itemIds.length) {
		return err<MutationRejection>({
			code: 'invalid-merge',
			message: 'merge needs two or more distinct item ids',
		});
	}

	const toMerge = itemIds.map((id) =>
		plan.items.find((candidate) => candidate.id === id),
	);
	const missing = toMerge.indexOf(undefined);
	if (missing !== -1) {
		return err<MutationRejection>({
			code: 'unknown-item',
			message: `no plan item '${itemIds[missing]}'`,
		});
	}
	const mergeable = toMerge.filter(
		(item): item is PlanItem => item !== undefined,
	);
	if (
		mergeable.some(
			(item) => item.state !== 'pending' && item.state !== 'in-review',
		)
	) {
		return err<MutationRejection>({
			code: 'invalid-merge',
			message: 'only non-terminal items can be merged',
		});
	}

	const [first, ...rest] = mergeable;
	if (first === undefined) {
		return err<MutationRejection>({
			code: 'invalid-merge',
			message: 'merge needs items',
		});
	}
	const merged: PlanItem = {
		id: first.id,
		title,
		regions: mergeable.flatMap((item) => item.regions),
		state: 'pending',
	};
	const dropped = new Set(rest.map((item) => item.id));
	const items = plan.items
		.filter((candidate) => !dropped.has(candidate.id))
		.map((candidate) => (candidate.id === first.id ? merged : candidate));
	return ok({ ...plan, items });
}

function addItem(
	plan: PlanFile,
	item: AddedItem,
): Result<PlanFile, MutationRejection> {
	if (item.id.trim() === '') throw new Error('item id is required');
	if (item.title.trim() === '') throw new Error('item title is required');

	if (plan.items.some((candidate) => candidate.id === item.id)) {
		return err<MutationRejection>({
			code: 'invalid-item',
			message: `plan already has an item '${item.id}'`,
		});
	}
	if (!hasValidRegions(item.regions)) {
		return err<MutationRejection>({
			code: 'invalid-item',
			message:
				'an added item needs at least one region with valid 1-based ranges',
		});
	}

	const added: PlanItem = {
		id: item.id,
		title: item.title,
		regions: item.regions,
		state: 'pending',
	};
	// Appending can only grow coverage, so the invariant check downstream is
	// trivially satisfied — kept anyway as the single uniform gate.
	return ok({ ...plan, items: [...plan.items, added] });
}

function hasValidRegions(regions: readonly ChangedRegion[]): boolean {
	return (
		regions.length > 0 &&
		regions.every(
			(region) =>
				region.path.trim() !== '' &&
				region.ranges.length > 0 &&
				region.ranges.every(
					(range) =>
						Number.isInteger(range.start) &&
						Number.isInteger(range.end) &&
						range.start >= 1 &&
						range.end >= range.start,
				),
		)
	);
}

/**
 * Attaches (or refreshes) an advisory omit-recommendation. Re-tagging an
 * already-tagged item overwrites the reason — the tag is advisory metadata,
 * not history; the audit trail lives in CR events, not here.
 */
function recommendOmit(
	plan: PlanFile,
	itemId: string,
	reason: string,
): Result<PlanFile, MutationRejection> {
	// Proposals are Zod-validated before the gate, so a blank reason here is
	// a bypassed-boundary caller bug, not model misbehavior.
	if (reason.trim() === '') {
		throw new Error('an omit-recommendation reason is required');
	}

	const item = plan.items.find((candidate) => candidate.id === itemId);
	if (item === undefined) {
		return err<MutationRejection>({
			code: 'unknown-item',
			message: `no plan item '${itemId}'`,
		});
	}
	if (item.state !== 'pending' && item.state !== 'in-review') {
		return err<MutationRejection>({
			code: 'already-terminal',
			message: `item '${itemId}' is already ${item.state}`,
		});
	}

	const items = plan.items.map((candidate): PlanItem => {
		if (candidate.id !== itemId) return candidate;
		return { ...candidate, omitRecommendation: { reason } };
	});
	return ok({ ...plan, items });
}

function reorder(
	plan: PlanFile,
	orderedItemIds: readonly string[],
): Result<PlanFile, MutationRejection> {
	const currentIds = plan.items.map((item) => item.id);
	const isPermutation =
		orderedItemIds.length === currentIds.length &&
		new Set(orderedItemIds).size === orderedItemIds.length &&
		currentIds.every((id) => orderedItemIds.includes(id));
	if (!isPermutation) {
		return err<MutationRejection>({
			code: 'invalid-order',
			message: 'reorder must be a permutation of the current item ids',
		});
	}

	const byId = new Map(plan.items.map((item) => [item.id, item]));
	const items = orderedItemIds.flatMap((id) => {
		const item = byId.get(id);
		return item === undefined ? [] : [item];
	});
	return ok({ ...plan, items });
}
