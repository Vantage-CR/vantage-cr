import type { SupportedLanguage } from './code-intel';

/**
 * Supplies the grammar `.wasm` bytes for a language. Injectable so a browser or
 * Web Worker host can resolve grammars by URL while the Node default reads them
 * from `node_modules` — the tree-sitter implementation never hardcodes a path.
 */
export type GrammarLoader = (
	language: SupportedLanguage,
) => Promise<Uint8Array>;
