import type { Node } from 'web-tree-sitter';
import type { CodeSymbol, SymbolKind } from './code-intel';

/**
 * Walks a parsed syntax tree into `CodeSymbol[]`: every top-level declaration
 * (unwrapping `export`), plus the members of top-level classes/interfaces marked
 * non-top-level. Resilient to `ERROR`/`null` nodes from malformed source — it
 * extracts what it can and never throws. The deterministic derivation over the
 * result lives in `declarations.ts`.
 */
export function extractSymbols(root: Node): CodeSymbol[] {
	const symbols: CodeSymbol[] = [];
	for (const child of root.namedChildren) {
		if (child === null) continue;
		const declaration = unwrapExport(child);
		if (declaration === undefined) continue;
		const symbol = toSymbol(declaration, true);
		if (symbol === undefined) continue;
		symbols.push(symbol, ...members(declaration));
	}
	return symbols;
}

/** tree-sitter node types → symbol kinds; a Map since the keys are grammar
 * identifiers (snake_case), not our own object properties. */
const KIND_BY_TYPE = new Map<string, SymbolKind>([
	['function_declaration', 'function'],
	['generator_function_declaration', 'function'],
	['class_declaration', 'class'],
	['abstract_class_declaration', 'class'],
	['interface_declaration', 'interface'],
	['type_alias_declaration', 'type'],
	['enum_declaration', 'enum'],
	['lexical_declaration', 'variable'],
	['variable_declaration', 'variable'],
	['method_definition', 'method'],
	['method_signature', 'method'],
]);

const CONTAINER_TYPES = new Set([
	'class_declaration',
	'abstract_class_declaration',
	'interface_declaration',
]);

/** An `export` statement contributes its wrapped declaration; anything without one
 * (re-exports, `export default <expr>`) is not a tracked chunk. */
function unwrapExport(node: Node): Node | undefined {
	if (node.type !== 'export_statement') return node;
	return node.childForFieldName('declaration') ?? undefined;
}

function toSymbol(node: Node, isTopLevel: boolean): CodeSymbol | undefined {
	const baseKind = KIND_BY_TYPE.get(node.type);
	if (baseKind === undefined) return undefined;
	return {
		name: nameOf(node) ?? '(anonymous)',
		kind: refineKind(node, baseKind),
		range: { start: node.startPosition.row + 1, end: node.endPosition.row + 1 },
		isTopLevel,
	};
}

/** A `const`/`let` bound to an arrow or function expression reads as a function. */
function refineKind(node: Node, kind: SymbolKind): SymbolKind {
	if (kind !== 'variable') return kind;
	const value = firstDeclarator(node)?.childForFieldName('value');
	return value?.type === 'arrow_function' ||
		value?.type === 'function_expression'
		? 'function'
		: 'variable';
}

function members(node: Node): CodeSymbol[] {
	if (!CONTAINER_TYPES.has(node.type)) return [];
	const body = node.childForFieldName('body');
	if (body === null) return [];
	const result: CodeSymbol[] = [];
	for (const member of body.namedChildren) {
		if (member === null) continue;
		const symbol = toSymbol(member, false);
		if (symbol !== undefined) result.push(symbol);
	}
	return result;
}

function nameOf(node: Node): string | undefined {
	const named = node.childForFieldName('name');
	if (named !== null) return named.text;
	return firstDeclarator(node)?.childForFieldName('name')?.text;
}

/**
 * The first `variable_declarator` of a declaration. A multi-declarator statement
 * (`const a = .., b = ..`) or a destructuring bind surfaces only its first/pattern
 * name — an accepted approximation: chunk boundaries key off the statement start,
 * not the individual names, so coverage is unaffected.
 */
function firstDeclarator(node: Node): Node | undefined {
	for (const child of node.namedChildren) {
		if (child?.type === 'variable_declarator') return child;
	}
	return undefined;
}
