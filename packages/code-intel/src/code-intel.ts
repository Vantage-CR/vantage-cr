import type { LineRange } from '@vantage-cr/protocol';
import type { RepoIndex } from './repo-index';

/**
 * Languages the tree-sitter implementation can parse. TS/JS/TSX ship as prebuilt
 * grammar wasm (ADR 0010); Python/Go and an LSP-backed implementation are later
 * drop-ins behind this same interface.
 */
export type SupportedLanguage = 'typescript' | 'tsx' | 'javascript';

export type SymbolKind =
	| 'function'
	| 'class'
	| 'interface'
	| 'type'
	| 'enum'
	| 'variable'
	| 'method';

/** A named declaration found in a source file, with its 1-based inclusive line span. */
export type CodeSymbol = {
	name: string;
	kind: SymbolKind;
	range: LineRange;
	/**
	 * True for declarations directly at file scope. Only top-level symbols seed
	 * chunk boundaries; nested members (class methods) surface in `symbolsInRange`
	 * for navigation but never split the file into chunks.
	 */
	isTopLevel: boolean;
};

export type ChunkRequest = {
	source: string;
	language: SupportedLanguage;
};

export type SymbolsInRangeRequest = ChunkRequest & {
	/** 1-based inclusive line range to intersect against. */
	range: LineRange;
};

/**
 * Repo-local code intelligence over a single file's source. This issue implements
 * chunking + symbol extraction; call-graph/find-usages/resolve-definition (issue
 * #6) extend the same interface. Approximate and name-based by design — enough for
 * review navigation and plan clustering, not a type checker.
 */
export type CodeIntel = {
	/**
	 * Ascending, unique 1-based start lines of the file's top-level chunks. Feeds
	 * `buildPlan`'s `chunkBoundaries`, where each changed line joins the chunk of
	 * the greatest boundary at or before it (lines before the first boundary form
	 * a leading chunk). An empty or declaration-free file yields no boundaries.
	 */
	chunkBoundaries(request: ChunkRequest): Promise<readonly number[]>;
	/**
	 * Symbols whose line span overlaps `request.range`, ordered by start line then
	 * end line then name — a deterministic, stable view for a given source.
	 */
	symbolsInRange(
		request: SymbolsInRangeRequest,
	): Promise<readonly CodeSymbol[]>;
	/**
	 * Analyzes a set of files into a repo-level index: definition lookup,
	 * find-usages, call graph, and the dependees-first file order that feeds
	 * `sequencePlan`'s `dependencyOrder`. Files with unsupported extensions are
	 * skipped. Name-based and approximate — see `RepoIndex`.
	 */
	indexRepo(files: readonly SourceFile[]): Promise<RepoIndex>;
};

/** A file offered for analysis; `languageForPath` decides participation. */
export type SourceFile = {
	path: string;
	source: string;
};

const EXTENSION_LANGUAGE: Record<string, SupportedLanguage> = {
	ts: 'typescript',
	mts: 'typescript',
	cts: 'typescript',
	tsx: 'tsx',
	js: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	jsx: 'javascript',
};

/**
 * Maps a file path to its parser language by extension, or `undefined` when the
 * extension is unsupported (the caller skips code intel for that file).
 */
export function languageForPath(path: string): SupportedLanguage | undefined {
	const dot = path.lastIndexOf('.');
	if (dot === -1) return undefined;
	return EXTENSION_LANGUAGE[path.slice(dot + 1).toLowerCase()];
}
