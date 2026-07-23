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
 * `obj.method()` property calls), `new` constructors and JSX component tags
 * (both `construct`), named import specifiers, object-literal shorthand, and
 * bare references. Binding sites — declaration names, parameters, import
 * aliases, default/namespace-import and catch bindings — are skipped, so a
 * definition is never reported as its own usage. Name-based and approximate by
 * design; residual noise (e.g. loop-variable bindings) is accepted.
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
	// `{ helper }` in an object literal — a use of `helper`. Its destructuring
	// counterpart (`shorthand_property_identifier_pattern`) binds and is not
	// visited.
	'shorthand_property_identifier',
];

/**
 * Parent node types whose identifiers never count as usages: local bindings
 * (`import def`, `import * as ns`), JSX attribute names (props, not symbols),
 * and closing tags (the element is already counted at its opening tag).
 */
const SKIPPED_PARENT_TYPES = new Set([
	'import_clause',
	'namespace_import',
	'jsx_attribute',
	'jsx_closing_element',
]);

/** Parent fields that bind a local name rather than use one. */
const BINDING_FIELDS = ['name', 'pattern', 'parameter'];

/** The reference kind of an identifier leaf, or `undefined` for binding sites. */
function classifyReference(leaf: Node): ReferenceKind | undefined {
	const parent = leaf.parent;
	if (parent === null) return undefined;
	if (parent.type === 'import_specifier') {
		// The `name` field is a use of the imported symbol; an alias binds a
		// local name and is a definition site.
		return isField(leaf, parent, 'name') ? 'import' : undefined;
	}
	if (SKIPPED_PARENT_TYPES.has(parent.type)) return undefined;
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
	// Rendering `<Widget/>` instantiates the component — a construct-like use.
	if (isJsxComponentTag(leaf, parent)) return 'construct';
	if (leaf.type === 'shorthand_property_identifier') return 'reference';
	// A `key:` in an object literal names a property; in a destructuring
	// pattern it selects one — neither is a use of a symbol with that name.
	if (isPairKey(leaf, parent)) return undefined;
	// `name` (declarations), `pattern` (parameters), and `parameter`
	// (paren-less arrows, catch clauses) fields all bind rather than use.
	if (BINDING_FIELDS.some((field) => isField(leaf, parent, field))) {
		return undefined;
	}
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

/** True for the `key` of `{ key: value }` in a literal or a pattern. */
function isPairKey(leaf: Node, parent: Node): boolean {
	return (
		(parent.type === 'pair' || parent.type === 'pair_pattern') &&
		isField(leaf, parent, 'key')
	);
}

/** True for the tag name of `<Widget …>` or `<Widget/>`. */
function isJsxComponentTag(leaf: Node, parent: Node): boolean {
	return (
		(parent.type === 'jsx_opening_element' ||
			parent.type === 'jsx_self_closing_element') &&
		isField(leaf, parent, 'name')
	);
}

function isField(node: Node, parent: Node, field: string): boolean {
	return parent.childForFieldName(field)?.id === node.id;
}
