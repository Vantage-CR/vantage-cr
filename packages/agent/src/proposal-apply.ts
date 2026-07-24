import type { MutationRejection } from '@vantage-cr/core';
import { applyPlanMutation, checkCoverageInvariant } from '@vantage-cr/core';
import type { ChangedRegion, PlanFile, Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import type {
	OmitRecommendationsProposal,
	OrderingProposal,
	PlanProposal,
} from './proposals';

/**
 * Deterministic application of validated proposals: clustering assembles a
 * complete plan (or rejects), ordering and omit tags go through the core
 * mutation gate. The model proposes; this code — and the gate behind it —
 * disposes.
 */

export type PlanAssemblyRejection = {
	code: 'invalid-region-refs';
	message: string;
};

export type PlanStrategy = PlanFile['strategy'];

export type PlanFromProposalInput = {
	changedRegions: readonly ChangedRegion[];
	proposal: PlanProposal;
	/** Recorded on the plan; defaults to agent clustering in dependency order. */
	strategy?: PlanStrategy;
};

/**
 * Builds a PlanFile from a clustering proposal. The proposal's regionIndexes
 * must PARTITION the changed regions — every index exactly once — which is
 * what makes 100% coverage hold by construction; any missing, duplicate, or
 * out-of-range reference rejects the whole proposal.
 */
export function planFromProposal(
	input: PlanFromProposalInput,
): Result<PlanFile, PlanAssemblyRejection> {
	const { changedRegions, proposal } = input;
	if (changedRegions.length === 0) {
		throw new Error('a plan needs at least one changed region');
	}

	const partition = checkPartition(changedRegions.length, proposal);
	if (partition !== undefined) {
		return err<PlanAssemblyRejection>({
			code: 'invalid-region-refs',
			message: partition,
		});
	}

	const plan: PlanFile = {
		version: 1,
		strategy: input.strategy ?? {
			grouping: 'by-logical-chunk',
			sequencing: 'dependency-order',
		},
		rationale: proposal.rationale,
		items: proposal.items.map((item, index) => ({
			id: `item#${index}`,
			title: item.title,
			regions: item.regionIndexes.flatMap((regionIndex) => {
				const region = changedRegions[regionIndex];
				return region === undefined ? [] : [structuredClone(region)];
			}),
			state: 'pending' as const,
		})),
	};

	// By-construction guarantee, asserted: a partition over the changed
	// regions cannot leave unmapped lines — if it did, this module is broken.
	const coverage = checkCoverageInvariant(changedRegions, plan);
	if (coverage.unmappedLines.length > 0) {
		throw new Error('plan assembly left changed lines unmapped');
	}
	return ok(plan);
}

/** Routes an ordering proposal through the gate's reorder mutation. */
export function applyOrderingProposal(
	plan: PlanFile,
	proposal: OrderingProposal,
): Result<PlanFile, MutationRejection> {
	return applyPlanMutation(plan, {
		kind: 'reorder',
		orderedItemIds: proposal.orderedItemIds,
	});
}

/**
 * Routes advisory omit tags through the gate, one per recommendation.
 * All-or-nothing from the caller's view: the first rejection returns the
 * error and the partially tagged plan is discarded — the caller still holds
 * the untagged original.
 */
export function applyOmitRecommendations(
	plan: PlanFile,
	proposal: OmitRecommendationsProposal,
): Result<PlanFile, MutationRejection> {
	let current = plan;
	for (const recommendation of proposal.recommendations) {
		const applied = applyPlanMutation(current, {
			kind: 'recommend-omit',
			itemId: recommendation.itemId,
			reason: recommendation.reason,
		});
		if (!applied.ok) return applied;
		current = applied.value;
	}
	return ok(current);
}

/** Human-readable partition violation, or undefined when valid. */
function checkPartition(
	regionCount: number,
	proposal: PlanProposal,
): string | undefined {
	const seen = new Set<number>();
	for (const item of proposal.items) {
		for (const regionIndex of item.regionIndexes) {
			if (regionIndex >= regionCount) {
				return `region index ${regionIndex} is out of range (0..${regionCount - 1})`;
			}
			if (seen.has(regionIndex)) {
				return `region index ${regionIndex} appears in more than one item`;
			}
			seen.add(regionIndex);
		}
	}
	if (seen.size !== regionCount) {
		const missing = [];
		for (let index = 0; index < regionCount; index += 1) {
			if (!seen.has(index)) missing.push(index);
		}
		return `changed regions not covered by any item: ${missing.join(', ')}`;
	}
	return undefined;
}
