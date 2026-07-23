import { beforeAll, describe, expect, it } from 'vitest';
import { chunkBoundaryMap } from './chunk-map';
import type { CodeIntel } from './code-intel';
import type { GrammarLoader } from './grammar-loader';
import { nodeGrammarLoader } from './node-grammar-loader';
import { createTreeSitterCodeIntel } from './tree-sitter-code-intel';

const TS_SOURCE = [
	`import { z } from 'zod';`,
	``,
	`export type Foo = { a: number };`,
	``,
	`export function alpha(x: number): number {`,
	`\treturn x + 1;`,
	`}`,
	``,
	`const beta = (y: number) => y * 2;`,
	``,
	`export class Widget {`,
	`\t#count = 0;`,
	`\ttick() {`,
	`\t\tthis.#count += 1;`,
	`\t}`,
	`\tget count() {`,
	`\t\treturn this.#count;`,
	`\t}`,
	`}`,
	``,
	`export const schema = createSchema();`,
].join('\n');

const JS_SOURCE = [
	`function greet(name) {`,
	`\treturn 'hi ' + name;`,
	`}`,
	`class Box {}`,
	`const f = function () {};`,
].join('\n');

const TSX_SOURCE = [
	`export function App(): JSX.Element {`,
	`\treturn <div>hi</div>;`,
	`}`,
].join('\n');

let codeIntel: CodeIntel;

beforeAll(async () => {
	codeIntel = await createTreeSitterCodeIntel();
});

describe('tree-sitter CodeIntel — chunkBoundaries', () => {
	it('splits a TS file at each top-level declaration, not at imports or members', async () => {
		expect(
			await codeIntel.chunkBoundaries({
				source: TS_SOURCE,
				language: 'typescript',
			}),
		).toEqual([3, 5, 9, 11, 21]);
	});

	it('parses plain JavaScript', async () => {
		expect(
			await codeIntel.chunkBoundaries({
				source: JS_SOURCE,
				language: 'javascript',
			}),
		).toEqual([1, 4, 5]);
	});

	it('parses TSX (JSX syntax)', async () => {
		expect(
			await codeIntel.chunkBoundaries({ source: TSX_SOURCE, language: 'tsx' }),
		).toEqual([1]);
	});

	it('is empty for a declaration-free file', async () => {
		expect(
			await codeIntel.chunkBoundaries({
				source: `import { a } from './a';\nconsole.log(a);\n`,
				language: 'typescript',
			}),
		).toEqual([]);
	});

	it('does not throw on malformed source', async () => {
		await expect(
			codeIntel.chunkBoundaries({
				source: `export function broken(  {\nclass {\n`,
				language: 'typescript',
			}),
		).resolves.toEqual([]);
	});

	it('is deterministic across repeated calls', async () => {
		const first = await codeIntel.chunkBoundaries({
			source: TS_SOURCE,
			language: 'typescript',
		});
		const second = await codeIntel.chunkBoundaries({
			source: TS_SOURCE,
			language: 'typescript',
		});
		expect(second).toEqual(first);
	});
});

describe('tree-sitter CodeIntel — symbolsInRange', () => {
	it('returns the class and its members overlapping the range, ordered by start', async () => {
		const symbols = await codeIntel.symbolsInRange({
			source: TS_SOURCE,
			language: 'typescript',
			range: { start: 11, end: 19 },
		});
		expect(
			symbols.map((s) => ({
				name: s.name,
				kind: s.kind,
				isTopLevel: s.isTopLevel,
			})),
		).toEqual([
			{ name: 'Widget', kind: 'class', isTopLevel: true },
			{ name: 'tick', kind: 'method', isTopLevel: false },
			{ name: 'count', kind: 'method', isTopLevel: false },
		]);
	});

	it('classifies declaration kinds, including arrow/expression variables as functions', async () => {
		const symbols = await codeIntel.symbolsInRange({
			source: TS_SOURCE,
			language: 'typescript',
			range: { start: 1, end: 100 },
		});
		const byName = new Map(symbols.map((s) => [s.name, s.kind]));
		expect(byName.get('Foo')).toBe('type');
		expect(byName.get('alpha')).toBe('function');
		expect(byName.get('beta')).toBe('function'); // const = arrow
		expect(byName.get('schema')).toBe('variable'); // const = call
		expect(byName.get('Widget')).toBe('class');
	});

	it('excludes symbols that do not touch the range', async () => {
		const names = (
			await codeIntel.symbolsInRange({
				source: TS_SOURCE,
				language: 'typescript',
				range: { start: 5, end: 7 },
			})
		).map((s) => s.name);
		expect(names).toEqual(['alpha']);
	});
});

describe('injectable grammar loading', () => {
	it('uses a custom GrammarLoader and retries after a transient failure', async () => {
		const delegate = nodeGrammarLoader();
		let attempts = 0;
		const loader: GrammarLoader = async (language) => {
			attempts += 1;
			if (attempts === 1) throw new Error('transient load failure');
			return delegate(language);
		};
		const custom = await createTreeSitterCodeIntel({ grammarLoader: loader });

		// First call surfaces the loader failure...
		await expect(
			custom.chunkBoundaries({ source: JS_SOURCE, language: 'javascript' }),
		).rejects.toThrow('transient load failure');

		// ...and the failed grammar is not cached, so the next call retries and works.
		expect(
			await custom.chunkBoundaries({
				source: JS_SOURCE,
				language: 'javascript',
			}),
		).toEqual([1, 4, 5]);
		expect(attempts).toBe(2);
	});
});

describe('tree-sitter CodeIntel — indexRepo', () => {
	// A three-file fixture repo: util defines, core consumes util, ui consumes both.
	const FixtureRepo = [
		{
			path: 'src/util.ts',
			source: [
				`export function helper(x: number): number {`, // 1
				`\treturn x * 2;`, //                              2
				`}`, //                                           3
				`export class Widget {`, //                       4
				`\trender(): void {}`, //                         5
				`}`, //                                           6
			].join('\n'),
		},
		{
			path: 'src/core.ts',
			source: [
				`import { helper, Widget } from './util';`, //    1
				`export function run(n: number): number {`, //    2
				`\tconst w = new Widget();`, //                   3
				`\tw.render();`, //                               4
				`\tif (n === 0) return 0;`, //                    5
				`\treturn helper(n) + run(n - 1);`, //            6  call + recursion
				`}`, //                                           7
			].join('\n'),
		},
		{
			path: 'src/ui.ts',
			source: [
				`import { run } from './core';`, //               1
				`import { helper } from './util';`, //            2
				`export function show(items: number[]): number[] {`, // 3
				`\tconst doubled = items.map(helper);`, //        4  callback reference
				`\treturn [run(doubled.length)];`, //             5  call
				`}`, //                                           6
			].join('\n'),
		},
		{ path: 'README.md', source: '# not indexed' },
	];

	it('findUsages lists every call site of a changed function (acceptance)', async () => {
		const index = await codeIntel.indexRepo(FixtureRepo);
		expect(index.findUsages('helper')).toEqual([
			{
				path: 'src/core.ts',
				line: 1,
				kind: 'import',
				enclosingSymbol: undefined,
			},
			{ path: 'src/core.ts', line: 6, kind: 'call', enclosingSymbol: 'run' },
			{
				path: 'src/ui.ts',
				line: 2,
				kind: 'import',
				enclosingSymbol: undefined,
			},
			{
				path: 'src/ui.ts',
				line: 4,
				kind: 'reference',
				enclosingSymbol: 'show',
			},
		]);
	});

	it('resolves a definition and separates it from its usages', async () => {
		const index = await codeIntel.indexRepo(FixtureRepo);
		const definitions = index.resolveDefinition('helper');
		expect(definitions).toHaveLength(1);
		expect(definitions[0]?.path).toBe('src/util.ts');
		expect(definitions[0]?.symbol.range).toEqual({ start: 1, end: 3 });
		// The definition line is never among the usages.
		expect(
			index.findUsages('helper').some((u) => u.path === 'src/util.ts'),
		).toBe(false);
	});

	it('derives the call graph including method, constructor, and recursive calls', async () => {
		const index = await codeIntel.indexRepo(FixtureRepo);
		expect(index.callGraph()).toEqual([
			{
				callerPath: 'src/core.ts',
				callerName: 'run',
				calleePath: 'src/core.ts',
				calleeName: 'run',
			},
			{
				callerPath: 'src/core.ts',
				callerName: 'run',
				calleePath: 'src/util.ts',
				calleeName: 'Widget',
			},
			{
				callerPath: 'src/core.ts',
				callerName: 'run',
				calleePath: 'src/util.ts',
				calleeName: 'helper',
			},
			{
				callerPath: 'src/ui.ts',
				callerName: 'show',
				calleePath: 'src/core.ts',
				calleeName: 'run',
			},
			// Note: `show` only *passes* helper as a callback (kind 'reference'),
			// so no show→helper call edge — findUsages still surfaces the site.
		]);
	});

	it('orders files dependees-first for sequencePlan dependencyOrder', async () => {
		const index = await codeIntel.indexRepo(FixtureRepo);
		expect(index.fileDependencyOrder()).toEqual([
			'src/util.ts',
			'src/core.ts',
			'src/ui.ts',
		]);
	});

	it('finds JSX component render sites as construct usages (tsx)', async () => {
		const index = await codeIntel.indexRepo([
			{
				path: 'src/widget.tsx',
				source: [
					`export function Widget(): JSX.Element {`, // 1
					`\treturn <div/>;`, //                        2
					`}`, //                                      3
				].join('\n'),
			},
			{
				path: 'src/app.tsx',
				source: [
					`import { Widget } from './widget';`, //     1
					`export function App(): JSX.Element {`, //   2
					`\treturn <Widget size={2}><Widget/></Widget>;`, // 3
					`}`, //                                      4
				].join('\n'),
			},
		]);
		// Opening + self-closing tags count once each; the closing tag and the
		// `size` attribute name do not.
		expect(index.findUsages('Widget')).toEqual([
			{
				path: 'src/app.tsx',
				line: 1,
				kind: 'import',
				enclosingSymbol: undefined,
			},
			{
				path: 'src/app.tsx',
				line: 3,
				kind: 'construct',
				enclosingSymbol: 'App',
			},
			{
				path: 'src/app.tsx',
				line: 3,
				kind: 'construct',
				enclosingSymbol: 'App',
			},
		]);
		expect(index.findUsages('size')).toEqual([]);
		expect(index.callGraph()).toEqual([
			{
				callerPath: 'src/app.tsx',
				callerName: 'App',
				calleePath: 'src/widget.tsx',
				calleeName: 'Widget',
			},
		]);
	});

	it('does not report parameter, namespace-import, or catch bindings as usages', async () => {
		const index = await codeIntel.indexRepo([
			{
				path: 'src/defs.ts',
				source: `export function run(): void {}\nexport function helper(): void {}\n`,
			},
			{
				path: 'src/bindings.ts',
				source: [
					`import * as run from './defs';`, //          1  namespace binding, not a usage
					`export function proc(helper?: number): number {`, // 2  param binding, not a usage
					`\ttry {`, //                                 3
					`\t\treturn helper ?? 0;`, //                 4  genuine reference
					`\t} catch (run) {`, //                       5  catch binding, not a usage
					`\t\treturn 1;`, //                           6
					`\t}`, //                                     7
					`}`, //                                      8
				].join('\n'),
			},
		]);
		expect(index.findUsages('run')).toEqual([]);
		expect(index.findUsages('helper')).toEqual([
			{
				path: 'src/bindings.ts',
				line: 4,
				kind: 'reference',
				enclosingSymbol: 'proc',
			},
		]);
	});

	it('counts object-literal shorthand as a usage but not destructuring', async () => {
		const index = await codeIntel.indexRepo([
			{
				path: 'src/defs.ts',
				source: `export function helper(): void {}\n`,
			},
			{
				path: 'src/uses.ts',
				source: [
					`import { helper } from './defs';`, //        1
					`export const api = { helper };`, //          2  shorthand — a usage
					`const { helper: local } = api;`, //          3  destructuring — binds, not a usage
				].join('\n'),
			},
		]);
		expect(index.findUsages('helper')).toEqual([
			{
				path: 'src/uses.ts',
				line: 1,
				kind: 'import',
				enclosingSymbol: undefined,
			},
			{
				path: 'src/uses.ts',
				line: 2,
				kind: 'reference',
				enclosingSymbol: 'api',
			},
		]);
	});
});

describe('chunkBoundaryMap', () => {
	it('builds a per-path boundary map, skipping unsupported and empty files', async () => {
		const map = await chunkBoundaryMap(codeIntel, [
			{ path: 'src/a.ts', source: TS_SOURCE },
			{ path: 'src/b.js', source: JS_SOURCE },
			{ path: 'notes.md', source: '# not code' }, // unsupported extension
			{ path: 'src/empty.ts', source: `import a from 'a';\nconsole.log(a);\n` }, // no top-level decls
		]);
		expect([...map.keys()].sort()).toEqual(['src/a.ts', 'src/b.js']);
		expect(map.get('src/a.ts')).toEqual([3, 5, 9, 11, 21]);
		expect(map.get('src/b.js')).toEqual([1, 4, 5]);
	});
});
