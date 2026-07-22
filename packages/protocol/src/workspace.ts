import { z } from 'zod';

/**
 * Zod schemas for the plain-file review-workspace format — the trust boundary
 * between storage/sync and the deterministic core, and itself the favored
 * filesystem-sync provider (docs/decisions/0004). Every file read from disk is
 * parsed through these schemas before the core touches it.
 *
 * Layout of a workspace directory:
 *   plan.json                  — planFileSchema
 *   audit/cr-events.jsonl      — one crEventSchema per line, append-only
 *   coverage.json              — derivable cache; recomputed, never trusted
 *   memory/credentials.jsonl   — one reviewCredentialSchema per line
 *   settings.json              — workspaceSettingsSchema
 */

export const lineRangeSchema = z
	.object({
		/** 1-based, inclusive. */
		start: z.number().int().positive(),
		/** 1-based, inclusive; >= start. */
		end: z.number().int().positive(),
	})
	.refine((range) => range.end >= range.start, {
		message: 'end must be >= start',
	});

export const changedRegionSchema = z.object({
	path: z.string().min(1),
	ranges: z.array(lineRangeSchema),
});

/**
 * Terminal states are 'approved' | 'rejected' | 'excluded' — the coverage
 * invariant (packages/core) requires every changed line to reach one.
 */
export const planItemStateSchema = z.enum([
	'pending',
	'in-review',
	'approved',
	'rejected',
	'excluded',
]);

/**
 * Reasons are meaningful text, not whitespace: the schema gate that admits
 * agent proposals must be at least as strict as the deterministic core it
 * feeds (exclude() rejects blank reasons).
 */
const nonBlankString = z
	.string()
	.min(1)
	.refine((value) => value.trim().length > 0, {
		message: 'must not be blank',
	});

/** An agent-proposed "safe to omit" tag. Advisory until a human actions it. */
export const omitRecommendationSchema = z.object({
	reason: nonBlankString,
});

export const planItemSchema = z
	.object({
		id: z.string().min(1),
		title: z.string().min(1),
		/** The changed lines this item covers. */
		regions: z.array(changedRegionSchema),
		state: planItemStateSchema,
		omitRecommendation: omitRecommendationSchema.optional(),
		/** Required when state is 'excluded' — exclusions carry a logged reason. */
		exclusionReason: nonBlankString.optional(),
	})
	.refine(
		(item) => item.state !== 'excluded' || item.exclusionReason !== undefined,
		{ message: "state 'excluded' requires exclusionReason" },
	);

export const groupingStrategySchema = z.enum([
	'by-file',
	'by-function',
	'by-logical-chunk',
]);

export const sequencingStrategySchema = z.enum([
	'types-first',
	'dependency-order',
	'bottom-up',
]);

export const planFileSchema = z
	.object({
		version: z.literal(1),
		strategy: z.object({
			grouping: groupingStrategySchema,
			sequencing: sequencingStrategySchema,
			/** Free-text preference layer — shapes walk order, never coverage. */
			instructions: z.string().optional(),
		}),
		/** Rationale distilled from the setup chat before it closed. */
		rationale: z.string(),
		/** Walk order = array order. */
		items: z.array(planItemSchema),
	})
	// Item ids are the identity events and coverage lookups key on; duplicates
	// would silently collapse one item into another.
	.refine(
		(plan) =>
			new Set(plan.items.map((item) => item.id)).size === plan.items.length,
		{
			message: 'plan item ids must be unique',
		},
	);

/** Line-level file-audit ledger states (concept §8, layer 1). */
export const lineCoverageStateSchema = z.enum([
	'untouched',
	'seen',
	'reviewed',
]);

export const coverageFileSchema = z.object({
	version: z.literal(1),
	files: z.array(
		z.object({
			path: z.string().min(1),
			lines: z.array(
				z.object({
					line: z.number().int().positive(),
					state: lineCoverageStateSchema,
				}),
			),
		}),
	),
});

const crEventBase = {
	/** Monotonic per-device sequence — the timeline is ordered, not timestamped. */
	seq: z.number().int().positive(),
	deviceId: z.string().min(1),
	/**
	 * Local-only ISO timestamp for relative display ("2 min ago"). Omitted from
	 * exports by default (docs/decisions/0007).
	 */
	at: z.string().optional(),
};

/** CR-audit timeline events (concept §8, layer 2). Append-only. */
export const crEventSchema = z.discriminatedUnion('type', [
	z.object({
		...crEventBase,
		type: z.literal('item-viewed'),
		itemId: z.string().min(1),
	}),
	z.object({
		...crEventBase,
		type: z.literal('review-started'),
		itemId: z.string().min(1),
	}),
	z.object({
		...crEventBase,
		type: z.literal('decision'),
		itemId: z.string().min(1),
		decision: z.enum(['approved', 'rejected']),
	}),
	z.object({
		...crEventBase,
		type: z.literal('item-excluded'),
		itemId: z.string().min(1),
		reason: nonBlankString,
	}),
	z.object({
		...crEventBase,
		type: z.literal('plan-mutated'),
		description: z.string().min(1),
	}),
	z.object({
		...crEventBase,
		type: z.literal('carry-forward'),
		itemId: z.string().min(1),
		contentHash: z.string().min(1),
	}),
]);

/** A content-addressed review credential (concept §9). */
export const reviewCredentialSchema = z.object({
	contentHash: z.string().min(1),
	reviewer: z.string().min(1),
	decision: z.enum(['approved', 'rejected']),
	/** ISO date of the original review — feeds the validity window. */
	reviewedAt: z.string().min(1),
});

export const workspaceSettingsSchema = z.object({
	version: z.literal(1),
	reviewMemoryEnabled: z.boolean(),
	/** Days a credential stays valid; flat window first (docs/decisions/0008). */
	credentialValidityDays: z.number().int().positive(),
});

export type LineRange = z.infer<typeof lineRangeSchema>;
export type ChangedRegion = z.infer<typeof changedRegionSchema>;
export type PlanItemState = z.infer<typeof planItemStateSchema>;
export type OmitRecommendation = z.infer<typeof omitRecommendationSchema>;
export type PlanItem = z.infer<typeof planItemSchema>;
export type GroupingStrategy = z.infer<typeof groupingStrategySchema>;
export type SequencingStrategy = z.infer<typeof sequencingStrategySchema>;
export type PlanFile = z.infer<typeof planFileSchema>;
export type LineCoverageState = z.infer<typeof lineCoverageStateSchema>;
export type CoverageFile = z.infer<typeof coverageFileSchema>;
export type CrEvent = z.infer<typeof crEventSchema>;
export type ReviewCredential = z.infer<typeof reviewCredentialSchema>;
export type WorkspaceSettings = z.infer<typeof workspaceSettingsSchema>;
