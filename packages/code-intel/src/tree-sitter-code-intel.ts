import { Language, Parser } from 'web-tree-sitter';
import type {
	ChunkRequest,
	CodeIntel,
	CodeSymbol,
	SupportedLanguage,
} from './code-intel';
import { chunkBoundariesOf, symbolsOverlapping } from './declarations';
import { extractSymbols } from './extract-symbols';
import type { GrammarLoader } from './grammar-loader';

export type TreeSitterOptions = {
	/** Override grammar resolution; defaults to the Node loader (`tree-sitter-wasms`). */
	grammarLoader?: GrammarLoader;
};

let runtimeReady: Promise<void> | undefined;

/**
 * Creates a tree-sitter–backed `CodeIntel`. The wasm runtime initializes once per
 * process; grammars load lazily and are cached across calls, so the factory is
 * cheap to hold as a long-lived singleton (e.g. one per Web Worker).
 */
export async function createTreeSitterCodeIntel(
	options?: TreeSitterOptions,
): Promise<CodeIntel> {
	await ensureRuntime();
	const grammarLoader =
		options?.grammarLoader ??
		(await import('./node-grammar-loader')).nodeGrammarLoader();
	const languages = new Map<SupportedLanguage, Language>();

	async function languageFor(language: SupportedLanguage): Promise<Language> {
		const cached = languages.get(language);
		if (cached !== undefined) return cached;
		const loaded = await Language.load(await grammarLoader(language));
		languages.set(language, loaded);
		return loaded;
	}

	async function symbolsOf(request: ChunkRequest): Promise<CodeSymbol[]> {
		const parser = new Parser();
		parser.setLanguage(await languageFor(request.language));
		const tree = parser.parse(request.source);
		try {
			return tree === null ? [] : extractSymbols(tree.rootNode);
		} finally {
			tree?.delete();
			parser.delete();
		}
	}

	return {
		async chunkBoundaries(request) {
			return chunkBoundariesOf(await symbolsOf(request));
		},
		async symbolsInRange(request) {
			return symbolsOverlapping(await symbolsOf(request), request.range);
		},
	};
}

function ensureRuntime(): Promise<void> {
	if (runtimeReady === undefined) runtimeReady = Parser.init();
	return runtimeReady;
}
