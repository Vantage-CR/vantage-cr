import type { Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { z } from 'zod';

/**
 * The trust boundary for model output (ADR 0001/0006): every proposal enters
 * the system through `parseProposal`, which is lenient about markdown fences
 * and strict about everything else. Schemas are STRICT — a named unknown key
 * rejects at any nesting level — so verdict-smuggling (`verdict`, `decision`,
 * `approved`, anything) fails structurally. (Prototype-flavored keys like
 * `__proto__` are STRIPPED rather than rejected by Zod; parsed data exposes
 * only the validated named fields, so nothing downstream can read them.) No
 * schema carries a verdict field; every string must be non-blank after
 * trimming (matching the gate's contract, so schema-valid output can never
 * throw there); and a clustering proposal references changed regions by
 * index, so the model can neither invent nor drop lines.
 */

// ---------------------------------------------------------------------------
// schemas
// ---------------------------------------------------------------------------

/**
 * Non-blank after trimming — mirrors protocol's nonBlankString. Plain min(1)
 * would let a whitespace-only string through and crash the gate's blank-guard
 * downstream; trimming here keeps "schema-valid never throws" true.
 */
const nonBlankString = z
	.string()
	.min(1)
	.refine((value) => value.trim() !== '', {
		message: 'must not be blank',
	});

/** Clusters the provided changed regions (by index) into plan items. */
export const planProposalSchema = z.strictObject({
	rationale: nonBlankString,
	items: z
		.array(
			z.strictObject({
				title: nonBlankString,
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
	rationale: nonBlankString,
	orderedItemIds: z.array(nonBlankString).min(1),
});

export type OrderingProposal = z.infer<typeof orderingProposalSchema>;

/** Advisory skip candidates (gate: recommend-omit; humans action them). */
export const omitRecommendationsProposalSchema = z.strictObject({
	recommendations: z
		.array(
			z.strictObject({
				itemId: nonBlankString,
				reason: nonBlankString,
			}),
		)
		.min(1),
});

export type OmitRecommendationsProposal = z.infer<
	typeof omitRecommendationsProposalSchema
>;

/** A chunk summary plus advisories — context for the reviewer, never a call. */
export const chunkSummaryProposalSchema = z.strictObject({
	itemId: nonBlankString,
	summary: nonBlankString,
	advisories: z.array(
		z.strictObject({
			text: nonBlankString,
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
 * fields, wrong types, named unknown keys) come back as rejections — expected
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
