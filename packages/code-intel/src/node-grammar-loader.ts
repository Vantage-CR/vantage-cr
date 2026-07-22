import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { SupportedLanguage } from './code-intel';
import type { GrammarLoader } from './grammar-loader';

/**
 * Node-only grammar loader. Imported dynamically by the factory so that a browser
 * bundle supplying its own loader never pulls in `node:fs`/`node:module`.
 */

const GRAMMAR_MODULE: Record<SupportedLanguage, string> = {
	typescript: 'tree-sitter-wasms/out/tree-sitter-typescript.wasm',
	tsx: 'tree-sitter-wasms/out/tree-sitter-tsx.wasm',
	javascript: 'tree-sitter-wasms/out/tree-sitter-javascript.wasm',
};

/** Resolves the prebuilt grammar wasm from `tree-sitter-wasms` via Node resolution. */
export function nodeGrammarLoader(): GrammarLoader {
	const require = createRequire(import.meta.url);
	return async (language) =>
		readFile(require.resolve(GRAMMAR_MODULE[language]));
}
