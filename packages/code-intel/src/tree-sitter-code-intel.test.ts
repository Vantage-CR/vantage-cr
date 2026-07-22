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
