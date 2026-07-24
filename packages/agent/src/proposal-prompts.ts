import type { ChangedRegion, PlanFile } from '@vantage-cr/protocol';

/**
 * Pure prompt builders for the proposal pipeline. Every template states the
 * advisory contract explicitly — the model structures and contextualizes, the
 * human decides — and demands exactly one JSON object matching the paired
 * schema in `proposals.ts`. Transport (which model, how called) is the chat
 * surfaces' concern (#18/#20), not this module's.
 */

export type PromptPair = {
	system: string;
	user: string;
};

const NO_VERDICT_CONTRACT =
	'You never review, approve, reject, or judge code — the human reviewer ' +
	'decides everything. Respond with exactly one JSON object matching the ' +
	'requested shape and nothing else: no prose, no extra fields.';

export type PlanProposalPromptInput = {
	changedRegions: readonly ChangedRegion[];
	/** Free-text reviewer preferences (loose guidance, never binding). */
	instructions?: string;
};

/** Prompt for clustering the changed regions into a review plan. */
export function planProposalPrompt(input: PlanProposalPromptInput): PromptPair {
	const regions = input.changedRegions
		.map((region, index) => `${index}: ${describeRegion(region)}`)
		.join('\n');
	return {
		system:
			'You cluster a code diff into logically reviewable units and order ' +
			`them for a human reviewer. ${NO_VERDICT_CONTRACT} Shape: ` +
			'{"rationale": string, "items": [{"title": string, ' +
			'"regionIndexes": number[]}]}. Reference regions ONLY by their ' +
			'listed index, and use every region index exactly once across all ' +
			'items.',
		user: [
			'Changed regions:',
			regions,
			...(input.instructions === undefined
				? []
				: [`Reviewer preferences (non-binding): ${input.instructions}`]),
		].join('\n'),
	};
}

export type OrderingProposalPromptInput = {
	plan: PlanFile;
	/** Free-text reviewer preferences (loose guidance, never binding). */
	instructions?: string;
};

/** Prompt for proposing a walk order over the existing items. */
export function orderingProposalPrompt(
	input: OrderingProposalPromptInput,
): PromptPair {
	const items = input.plan.items
		.map((item) => `- ${item.id}: ${item.title}`)
		.join('\n');
	return {
		system:
			'You propose the order in which a human should review the plan ' +
			`items below. ${NO_VERDICT_CONTRACT} Shape: {"rationale": string, ` +
			'"orderedItemIds": string[]} — a permutation of the given ids.',
		user: [
			'Plan items:',
			items,
			...(input.instructions === undefined
				? []
				: [`Reviewer preferences (non-binding): ${input.instructions}`]),
		].join('\n'),
	};
}

export type OmitRecommendationsPromptInput = {
	plan: PlanFile;
};

/** Prompt for advisory skip candidates (generated code, lockfiles, …). */
export function omitRecommendationsPrompt(
	input: OmitRecommendationsPromptInput,
): PromptPair {
	const items = input.plan.items
		.map((item) => `- ${item.id}: ${item.title} (${describeItem(item)})`)
		.join('\n');
	return {
		system:
			'You flag plan items a human reviewer might reasonably skip ' +
			'(generated files, lockfiles, vendored code). These are advisory ' +
			`tags only — the human decides whether to exclude. ${NO_VERDICT_CONTRACT} ` +
			'Shape: {"recommendations": [{"itemId": string, "reason": string}]}. ' +
			'Only include items genuinely worth flagging.',
		user: `Plan items:\n${items}`,
	};
}

export type ChunkSummaryPromptInput = {
	itemId: string;
	title: string;
	/** The chunk's source, already sliced by the caller. */
	code: string;
};

/** Prompt for an advisory chunk summary. */
export function chunkSummaryPrompt(input: ChunkSummaryPromptInput): PromptPair {
	return {
		system:
			'You summarize a code chunk for the human who is about to review ' +
			'it, and list advisories — questions or context worth their ' +
			`attention. You never state whether the code is good or bad. ${NO_VERDICT_CONTRACT} ` +
			'Shape: {"itemId": string, "summary": string, ' +
			'"advisories": [{"text": string}]}.',
		user: `Item ${input.itemId} — ${input.title}\n\n${input.code}`,
	};
}

function describeRegion(region: ChangedRegion): string {
	const ranges = region.ranges
		.map((range) => `${range.start}-${range.end}`)
		.join(', ');
	return `${region.path} lines ${ranges}`;
}

function describeItem(item: PlanFile['items'][number]): string {
	return item.regions.map(describeRegion).join('; ');
}
