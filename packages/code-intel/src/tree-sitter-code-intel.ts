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
	// Cache the in-flight promise, not the resolved Language, so concurrent calls
	// for one language share a single load; evict on failure so a transient error
	// doesn't poison the cache permanently.
	const languages = new Map<SupportedLanguage, Promise<Language>>();

	function languageFor(language: SupportedLanguage): Promise<Language> {
		const cached = languages.get(language);
		if (cached !== undefined) return cached;
		const loading = (async () =>
			Language.load(await grammarLoader(language)))();
		languages.set(language, loading);
		loading.catch(() => languages.delete(language));
		return loading;
	}

	async function symbolsOf(request: ChunkRequest): Promise<CodeSymbol[]> {
		// Resolve the grammar before allocating the parser, so a load failure can
		// never orphan a wasm-backed Parser.
		const language = await languageFor(request.language);
		const parser = new Parser();
		try {
			parser.setLanguage(language);
			const tree = parser.parse(request.source);
			try {
				return tree === null ? [] : extractSymbols(tree.rootNode);
			} finally {
				tree?.delete();
			}
		} finally {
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
	if (runtimeReady === undefined) {
		// Evict a rejected init so a transient wasm-load failure can be retried
		// rather than poisoning every future factory call.
		runtimeReady = Parser.init().catch((error: unknown) => {
			runtimeReady = undefined;
			throw error;
		});
	}
	return runtimeReady;
}
