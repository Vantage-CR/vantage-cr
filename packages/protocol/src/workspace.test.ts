import { describe, expect, it } from 'vitest';
import { crEventSchema, omitRecommendationSchema } from './workspace';

describe('non-blank reason refinements', () => {
	it('rejects whitespace-only omit-recommendation reasons at the trust boundary', () => {
		expect(omitRecommendationSchema.safeParse({ reason: ' ' }).success).toBe(
			false,
		);
		expect(omitRecommendationSchema.safeParse({ reason: '\t\n' }).success).toBe(
			false,
		);
		expect(
			omitRecommendationSchema.safeParse({ reason: 'generated file' }).success,
		).toBe(true);
	});

	it('rejects whitespace-only exclusion reasons in the audit timeline', () => {
		const base = {
			type: 'item-excluded',
			itemId: 'a.ts#0',
			seq: 1,
			deviceId: 'd',
		};
		expect(crEventSchema.safeParse({ ...base, reason: '  ' }).success).toBe(
			false,
		);
		expect(
			crEventSchema.safeParse({ ...base, reason: 'vendored' }).success,
		).toBe(true);
	});
});
