import type {
	ChangedRegion,
	PlanFile,
	SequencingStrategy,
} from '@vantage-cr/protocol';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkCoverageInvariant } from './coverage';
import { buildPlan } from './plan-builder';
import { SEQUENCING_STRATEGIES, sequencePlan } from './sequencing';

function planFrom(paths: readonly string[]) {
	const regions: ChangedRegion[] = paths.map((path, index) => ({
		path,
		ranges: [{ start: index + 1, end: index + 1 }],
	}));
	return {
		regions,
		plan: buildPlan({ changedRegions: regions, rationale: 'r' }),
	};
}

function orderedPaths(
	paths: readonly string[],
	sequencing: SequencingStrategy,
	dependencyOrder?: readonly string[],
) {
	const { plan } = planFrom(paths);
	return sequencePlan({ plan, sequencing, dependencyOrder }).items.map(
		(item) => item.regions[0]?.path,
	);
}

describe('sequencePlan', () => {
	it('types-first hoists type-like files ahead, canonical within each group', () => {
		const result = orderedPaths(
			[
				'app.ts',
				'user.types.ts',
				'schema.ts',
				'zod.ts',
				'api.d.ts',
				'types/core.ts',
			],
			'types-first',
		);
		expect(result).toEqual([
			// types-like, canonical (path-sorted)
			'api.d.ts',
			'schema.ts',
			'types/core.ts',
			'user.types.ts',
			// the rest, canonical
			'app.ts',
			'zod.ts',
		]);
	});

	it('dependency-order follows the injected topological order; unknown files sort last', () => {
		const result = orderedPaths(
			['ui.ts', 'core.ts', 'util.ts', 'orphan.ts'],
			'dependency-order',
			['util.ts', 'core.ts', 'ui.ts'], // dependees first
		);
		expect(result).toEqual(['util.ts', 'core.ts', 'ui.ts', 'orphan.ts']);
	});

	it('bottom-up is the reverse dependency order; unknown files still last', () => {
		const result = orderedPaths(
			['ui.ts', 'core.ts', 'util.ts', 'orphan.ts'],
			'bottom-up',
			['util.ts', 'core.ts', 'ui.ts'],
		);
		expect(result).toEqual(['ui.ts', 'core.ts', 'util.ts', 'orphan.ts']);
	});

	it('falls back to canonical order when no dependency graph is supplied', () => {
		expect(orderedPaths(['c.ts', 'a.ts', 'b.ts'], 'dependency-order')).toEqual([
			'a.ts',
			'b.ts',
			'c.ts',
		]);
		expect(orderedPaths(['c.ts', 'a.ts', 'b.ts'], 'bottom-up')).toEqual([
			'a.ts',
			'b.ts',
			'c.ts',
		]);
	});

	it('records the applied sequencing strategy on the plan', () => {
		const { plan } = planFrom(['a.ts']);
		expect(
			sequencePlan({ plan, sequencing: 'bottom-up' }).strategy.sequencing,
		).toBe('bottom-up');
	});

	it('orders a multi-region item by its smallest path', () => {
		// A merged item spanning two files — sequencing keys on the
		// lexicographically smallest path ('a.ts'), placing it before 'm.ts'.
		const plan: PlanFile = {
			version: 1,
			strategy: { grouping: 'by-file', sequencing: 'dependency-order' },
			rationale: 'r',
			items: [
				{
					id: 'mid',
					title: 'm.ts',
					regions: [{ path: 'm.ts', ranges: [{ start: 1, end: 1 }] }],
					state: 'pending',
				},
				{
					id: 'multi',
					title: 'multi',
					regions: [
						{ path: 'z.ts', ranges: [{ start: 9, end: 9 }] },
						{ path: 'a.ts', ranges: [{ start: 2, end: 2 }] },
					],
					state: 'pending',
				},
			],
		};
		const result = sequencePlan({ plan, sequencing: 'types-first' });
		expect(result.items.map((i) => i.id)).toEqual(['multi', 'mid']); // a.ts < m.ts
	});

	it('property: every strategy is a pure reorder that preserves coverage', () => {
		const pathArb = fc.constantFrom(
			'a.ts',
			'b.ts',
			'c.ts',
			'types/x.ts',
			'y.d.ts',
			'z.ts',
		);
		fc.assert(
			fc.property(
				fc.uniqueArray(pathArb, { minLength: 1, maxLength: 6 }),
				fc.constantFrom<SequencingStrategy>(...SEQUENCING_STRATEGIES),
				fc.array(pathArb, { maxLength: 6 }),
				(paths, sequencing, dependencyOrder) => {
					const { regions, plan } = planFrom(paths);
					const sequenced = sequencePlan({ plan, sequencing, dependencyOrder });

					const before = plan.items.map((i) => i.id).sort();
					const after = sequenced.items.map((i) => i.id).sort();
					const sameSet =
						before.length === after.length &&
						before.every((id, i) => id === after[i]);
					const coveragePreserved =
						checkCoverageInvariant(regions, sequenced).unmappedLines.length ===
						0;
					// Items themselves are untouched — only their order changes.
					const itemsUnchanged = sequenced.items.every((item) =>
						plan.items.some(
							(original) => original.id === item.id && original === item,
						),
					);
					const deterministic =
						JSON.stringify(sequenced) ===
						JSON.stringify(sequencePlan({ plan, sequencing, dependencyOrder }));

					return (
						sameSet && coveragePreserved && itemsUnchanged && deterministic
					);
				},
			),
		);
	});
});
