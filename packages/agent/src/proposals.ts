import type { Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { z } from 'zod';

/**
 * The trust boundary for model output (ADR 0001/0006): every proposal enters
 * the system through `parseProposal`, which is lenient about markdown fences
 * and strict about everything else. Schemas are STRICT — unknown keys reject —
 * so verdict-smuggling (`verdict`, `decision`, `approved`, anything) fails
 * structurally at any nesting level. No schema carries a verdict field, and a
 * clustering proposal references changed regions by index, so the model can
 * neither invent nor drop lines.
 */

// ---------------------------------------------------------------------------
// schemas
// ---------------------------------------------------------------------------

const rationaleField = z.string().min(1);

/** Clusters the provided changed regions (by index) into plan items. */
export const planProposalSchema = z.strictObject({
	rationale: rationaleField,
	items: z
		.array(
			z.strictObject({
				title: z.string().min(1),
				/**
				 * Indexes into the changed-region list the prompt presented.
				 * `planFromProposal` requires a partition: every region exactly
				 * once across all items.
				 */
				regionIndexes: z.array(z.number().int().nonnegative()).min(1),
			}),
		)
		.min(1),
});

export type PlanProposal = z.infer<typeof planProposalSchema>;

/** A walk order over the existing plan items (gate: reorder). */
export const orderingProposalSchema = z.strictObject({
	rationale: rationaleField,
	orderedItemIds: z.array(z.string().min(1)).min(1),
});

export type OrderingProposal = z.infer<typeof orderingProposalSchema>;

/** Advisory skip candidates (gate: recommend-omit; humans action them). */
export const omitRecommendationsProposalSchema = z.strictObject({
	recommendations: z
		.array(
			z.strictObject({
				itemId: z.string().min(1),
				reason: z.string().min(1),
			}),
		)
		.min(1),
});

export type OmitRecommendationsProposal = z.infer<
	typeof omitRecommendationsProposalSchema
>;

/** A chunk summary plus advisories — context for the reviewer, never a call. */
export const chunkSummaryProposalSchema = z.strictObject({
	itemId: z.string().min(1),
	summary: z.string().min(1),
	advisories: z.array(
		z.strictObject({
			text: z.string().min(1),
		}),
	),
});

export type ChunkSummaryProposal = z.infer<typeof chunkSummaryProposalSchema>;

// ---------------------------------------------------------------------------
// the parse boundary
// ---------------------------------------------------------------------------

export type ProposalRejection = {
	code: 'invalid-json' | 'invalid-shape';
	message: string;
};

/**
 * Parses raw model text into a validated proposal. Accepts an optional
 * ```/```json fence around the payload; everything else must be exactly one
 * JSON object matching `schema`. Malformed text and shape violations (missing
 * fields, wrong types, ANY unknown key) come back as rejections — expected
 * outcomes of calling a model, never throws.
 */
export function parseProposal<Schema extends z.ZodType>(
	text: string,
	schema: Schema,
): Result<z.infer<Schema>, ProposalRejection> {
	let raw: unknown;
	try {
		raw = JSON.parse(stripCodeFence(text.trim()));
	} catch (error) {
		return err<ProposalRejection>({
			code: 'invalid-json',
			message: error instanceof Error ? error.message : 'response is not JSON',
		});
	}
	const parsed = schema.safeParse(raw);
	if (!parsed.success) {
		return err<ProposalRejection>({
			code: 'invalid-shape',
			message: parsed.error.issues
				.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
				.join('; '),
		});
	}
	return ok(parsed.data);
}

/** Removes one wrapping ``` / ```json fence, if present. */
function stripCodeFence(text: string): string {
	if (!text.startsWith('```')) return text;
	const firstNewline = text.indexOf('\n');
	if (firstNewline === -1 || !text.endsWith('```')) return text;
	return text.slice(firstNewline + 1, -3).trim();
}
