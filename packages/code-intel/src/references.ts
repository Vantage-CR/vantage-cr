import type { Node } from 'web-tree-sitter';

/** How a name is used at a reference site. */
export type ReferenceKind = 'call' | 'construct' | 'import' | 'reference';

/** A single use of a name in a source file, at a 1-based line. */
export type SymbolReference = {
	name: string;
	line: number;
	kind: ReferenceKind;
};

/**
 * Extracts every identifier *use* from a parsed tree: call targets (including
 * `obj.method()` property calls), `new` constructors, named import specifiers,
 * and bare references. Declaration name sites — including import aliases and
 * default-import bindings, which bind local names — are skipped, so a definition
 * is never reported as its own usage. Name-based and approximate by design.
 */
export function extractReferences(root: Node): SymbolReference[] {
	const references: SymbolReference[] = [];
	for (const leaf of root.descendantsOfType(IDENTIFIER_TYPES)) {
		if (leaf === null) continue;
		const kind = classifyReference(leaf);
		if (kind === undefined) continue;
		references.push({
			name: leaf.text,
			line: leaf.startPosition.row + 1,
			kind,
		});
	}
	return references;
}

const IDENTIFIER_TYPES = [
	'identifier',
	'property_identifier',
	'type_identifier',
];

/** The reference kind of an identifier leaf, or `undefined` for definition sites. */
function classifyReference(leaf: Node): ReferenceKind | undefined {
	const parent = leaf.parent;
	if (parent === null) return undefined;
	if (parent.type === 'import_specifier') {
		// The `name` field is a use of the imported symbol; an alias binds a
		// local name and is a definition site.
		return isField(leaf, parent, 'name') ? 'import' : undefined;
	}
	// A default import (`import def from ...`) binds a local name only.
	if (parent.type === 'import_clause') return undefined;
	if (parent.type === 'call_expression' && isField(leaf, parent, 'function')) {
		return 'call';
	}
	if (isMethodCallProperty(leaf, parent)) return 'call';
	if (
		parent.type === 'new_expression' &&
		isField(leaf, parent, 'constructor')
	) {
		return 'construct';
	}
	// The `name` field of any declaration/declarator/signature is a definition
	// site, not a usage (member_expression uses `property`, never `name`).
	if (isField(leaf, parent, 'name')) return undefined;
	return 'reference';
}

/** True for the `method` in `obj.method(...)` — a property that is called. */
function isMethodCallProperty(leaf: Node, parent: Node): boolean {
	return (
		parent.type === 'member_expression' &&
		isField(leaf, parent, 'property') &&
		parent.parent?.type === 'call_expression' &&
		isField(parent, parent.parent, 'function')
	);
}

function isField(node: Node, parent: Node, field: string): boolean {
	return parent.childForFieldName(field)?.id === node.id;
}
