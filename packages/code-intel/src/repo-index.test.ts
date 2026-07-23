import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { CodeSymbol } from './code-intel';
import type { ReferenceKind, SymbolReference } from './references';
import type { FileAnalysis } from './repo-index';
import { buildRepoIndex } from './repo-index';

function def(name: string, start: number, end: number): CodeSymbol {
	return { name, kind: 'function', range: { start, end }, isTopLevel: true };
}

function ref(
	name: string,
	line: number,
	kind: ReferenceKind = 'call',
): SymbolReference {
	return { name, line, kind };
}

const UTIL: FileAnalysis = {
	path: 'util.ts',
	symbols: [def('helper', 1, 3), def('shared', 5, 7)],
	references: [],
};
const CORE: FileAnalysis = {
	path: 'core.ts',
	symbols: [def('run', 1, 6)],
	references: [
		ref('helper', 1, 'import'),
		ref('helper', 3),
		ref('shared', 4, 'reference'),
		ref('run', 5), // recursion
	],
};
const UI: FileAnalysis = {
	path: 'ui.ts',
	symbols: [def('render', 1, 4)],
	references: [ref('run', 2), ref('helper', 3)],
};

describe('buildRepoIndex — resolveDefinition', () => {
	it('finds all top-level definitions of a name across files, path-ordered', () => {
		const index = buildRepoIndex([UI, CORE, UTIL]);
		expect(index.resolveDefinition('helper')).toEqual([
			{ path: 'util.ts', symbol: def('helper', 1, 3) },
		]);
		expect(index.resolveDefinition('missing')).toEqual([]);
	});

	it('ignores nested (non-top-level) symbols', () => {
		const index = buildRepoIndex([
			{
				path: 'a.ts',
				symbols: [
					{
						name: 'method',
						kind: 'method',
						range: { start: 2, end: 3 },
						isTopLevel: false,
					},
				],
				references: [],
			},
		]);
		expect(index.resolveDefinition('method')).toEqual([]);
	});
});

describe('buildRepoIndex — findUsages', () => {
	it('lists every reference site with kind and enclosing symbol, ordered', () => {
		const index = buildRepoIndex([UI, CORE, UTIL]);
		expect(index.findUsages('helper')).toEqual([
			{ path: 'core.ts', line: 1, kind: 'import', enclosingSymbol: 'run' },
			{ path: 'core.ts', line: 3, kind: 'call', enclosingSymbol: 'run' },
			{ path: 'ui.ts', line: 3, kind: 'call', enclosingSymbol: 'render' },
		]);
	});

	it('leaves enclosingSymbol undefined for module-scope usages', () => {
		const index = buildRepoIndex([
			{
				path: 'a.ts',
				symbols: [def('fn', 1, 2)],
				references: [ref('other', 9)], // outside any top-level span
			},
		]);
		expect(index.findUsages('other')).toEqual([
			{ path: 'a.ts', line: 9, kind: 'call', enclosingSymbol: undefined },
		]);
	});
});

describe('buildRepoIndex — callGraph', () => {
	it('derives deduped caller→callee edges including recursion self-edges', () => {
		const index = buildRepoIndex([UI, CORE, UTIL]);
		expect(index.callGraph()).toEqual([
			{
				callerPath: 'core.ts',
				callerName: 'run',
				calleePath: 'core.ts',
				calleeName: 'run',
			},
			{
				callerPath: 'core.ts',
				callerName: 'run',
				calleePath: 'util.ts',
				calleeName: 'helper',
			},
			{
				callerPath: 'ui.ts',
				callerName: 'render',
				calleePath: 'core.ts',
				calleeName: 'run',
			},
			{
				callerPath: 'ui.ts',
				callerName: 'render',
				calleePath: 'util.ts',
				calleeName: 'helper',
			},
		]);
	});

	it('excludes import/reference kinds and unresolved or module-scope calls', () => {
		const index = buildRepoIndex([
			{
				path: 'a.ts',
				symbols: [def('fn', 1, 3)],
				references: [
					ref('unresolved', 2), // no definition anywhere
					ref('fn', 9), // module scope — no enclosing caller
				],
			},
		]);
		expect(index.callGraph()).toEqual([]);
	});
});

describe('buildRepoIndex — fileDependencyOrder', () => {
	it('orders dependees first (util before core before ui)', () => {
		const index = buildRepoIndex([UI, CORE, UTIL]);
		expect(index.fileDependencyOrder()).toEqual([
			'util.ts',
			'core.ts',
			'ui.ts',
		]);
	});

	it('includes isolated files and stays deterministic on cycles', () => {
		const a: FileAnalysis = {
			path: 'a.ts',
			symbols: [def('fa', 1, 2)],
			references: [ref('fb', 1)],
		};
		const b: FileAnalysis = {
			path: 'b.ts',
			symbols: [def('fb', 1, 2)],
			references: [ref('fa', 1)],
		};
		const island: FileAnalysis = {
			path: 'island.ts',
			symbols: [],
			references: [],
		};
		const order = buildRepoIndex([b, island, a]).fileDependencyOrder();
		// The dependency-free island is ready first; the a↔b cycle is then
		// broken deterministically at the smallest path.
		expect(order).toEqual(['island.ts', 'a.ts', 'b.ts']);
		expect(buildRepoIndex([a, b, island]).fileDependencyOrder()).toEqual(order);
	});

	it('property: permutation-invariant and respects every acyclic edge', () => {
		const nameArb = fc.constantFrom('f0', 'f1', 'f2', 'f3', 'f4');
		const fileArb = fc
			.record({
				n: fc.integer({ min: 0, max: 4 }),
				defs: fc.uniqueArray(nameArb, { maxLength: 2 }),
				refs: fc.array(nameArb, { maxLength: 3 }),
			})
			.map(
				({ n, defs, refs }): FileAnalysis => ({
					path: `f${n}.ts`,
					symbols: defs.map((d, i) => def(d, i * 10 + 1, i * 10 + 2)),
					references: refs.map((r, i) => ref(r, i + 1)),
				}),
			);
		fc.assert(
			fc.property(
				fc
					.uniqueArray(fileArb, {
						minLength: 1,
						maxLength: 5,
						selector: (file) => file.path,
					})
					.chain((files) =>
						fc
							.shuffledSubarray(files, {
								minLength: files.length,
								maxLength: files.length,
							})
							.map((shuffled) => ({ files, shuffled })),
					),
				({ files, shuffled }) => {
					const order = buildRepoIndex(files).fileDependencyOrder();
					const orderShuffled = buildRepoIndex(shuffled).fileDependencyOrder();
					const samePaths =
						order.length === files.length &&
						[...order].sort().join() ===
							files
								.map((f) => f.path)
								.sort()
								.join();
					const invariant = order.join() === orderShuffled.join();
					const edges = crossFileEdges(files);
					const position = new Map(order.map((path, i) => [path, i]));
					// Only an acyclic graph admits a full topological order to check.
					const respectsEdges =
						hasCycle(edges) ||
						edges.every(
							([dependee, dependent]) =>
								(position.get(dependee) ?? -1) <
								(position.get(dependent) ?? -1),
						);
					return samePaths && invariant && respectsEdges;
				},
			),
		);
	});
});

/** Independent oracle: [dependee, dependent] pairs from cross-file name matches. */
function crossFileEdges(
	files: readonly FileAnalysis[],
): readonly [string, string][] {
	const edges: [string, string][] = [];
	for (const file of files) {
		for (const reference of file.references) {
			for (const other of files) {
				if (other.path === file.path) continue;
				if (
					other.symbols.some((s) => s.isTopLevel && s.name === reference.name)
				)
					edges.push([other.path, file.path]);
			}
		}
	}
	return edges;
}

function hasCycle(edges: readonly [string, string][]): boolean {
	const adjacency = new Map<string, string[]>();
	for (const [from, to] of edges) {
		adjacency.set(from, [...(adjacency.get(from) ?? []), to]);
	}
	const visiting = new Set<string>();
	const done = new Set<string>();
	const visit = (node: string): boolean => {
		if (visiting.has(node)) return true;
		if (done.has(node)) return false;
		visiting.add(node);
		const cyclic = (adjacency.get(node) ?? []).some(visit);
		visiting.delete(node);
		done.add(node);
		return cyclic;
	};
	return [...adjacency.keys()].some(visit);
}
