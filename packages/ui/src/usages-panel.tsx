import type { RepoIndex } from '@vantage-cr/code-intel';
import type { CSSProperties, KeyboardEvent, ReactElement } from 'react';
import { useMemo, useRef } from 'react';
import { useStore } from 'zustand';
import type { PeekEntry } from './peek-stack';
import type { WorkspaceStore } from './workspace-store';

/**
 * The find-usages panel (ADR 0008): definitions and usage sites listed
 * SEPARATELY — a reviewed definition says nothing about its call sites, so the
 * two never blur into one list. Picking any row peeks that location (viewed,
 * never reviewed).
 *
 * Local navigation uses keys the chord engine ignores (arrows, Enter,
 * Escape-with-stopPropagation), so the panel never fights the global grammar.
 */
export type UsagesPanelProps = {
	store: WorkspaceStore;
	repoIndex: RepoIndex;
};

export function UsagesPanel({
	store,
	repoIndex,
}: UsagesPanelProps): ReactElement | undefined {
	const symbolName = useStore(store, (state) => state.usagesSymbol);
	const listRef = useRef<HTMLDivElement | null>(null);
	// Memoized on the symbol, not the store snapshot: unrelated CR events must
	// not re-query the index on every render.
	const results = useMemo(
		() =>
			symbolName === undefined
				? undefined
				: {
						definitions: repoIndex.resolveDefinition(symbolName),
						usages: repoIndex.findUsages(symbolName),
					},
		[symbolName, repoIndex],
	);

	if (symbolName === undefined || results === undefined) return undefined;

	const { definitions, usages } = results;

	function peekTarget(entry: PeekEntry): void {
		store.getState().peekAt(entry);
	}

	function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
		if (event.key === 'Escape') {
			// Consumed here: without stopPropagation the window-level chord
			// engine would also see the Escape.
			event.stopPropagation();
			store.getState().closeUsages();
			return;
		}
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		moveFocus(listRef.current, event.key === 'ArrowDown' ? 1 : -1);
	}

	return (
		<section
			aria-label={`Usages of ${symbolName}`}
			style={PANEL_STYLE}
			onKeyDown={onKeyDown}
			ref={listRef}
		>
			<header style={HEADER_STYLE}>
				<strong>{symbolName}</strong>
				<span style={{ opacity: 0.6 }}>
					{' '}
					· {definitions.length} definition(s), {usages.length} usage(s)
				</span>
				<button
					type="button"
					style={{ marginLeft: 'auto' }}
					onClick={() => store.getState().closeUsages()}
				>
					close
				</button>
			</header>
			<h3 style={GROUP_STYLE}>Definitions</h3>
			<ul style={LIST_STYLE}>
				{definitions.map((definition) => (
					<li key={`${definition.path}:${definition.symbol.range.start}`}>
						<button
							type="button"
							style={ROW_STYLE}
							onClick={() =>
								peekTarget({
									path: definition.path,
									symbolName: definition.symbol.name,
									range: definition.symbol.range,
									source: 'definition',
								})
							}
						>
							<code>{definition.path}</code>:{definition.symbol.range.start}
							<span style={KIND_STYLE}>{definition.symbol.kind}</span>
						</button>
					</li>
				))}
				{definitions.length === 0 ? <li style={EMPTY_STYLE}>none</li> : null}
			</ul>
			<h3 style={GROUP_STYLE}>Usages</h3>
			<ul style={LIST_STYLE}>
				{usages.map((usage) => (
					<li key={`${usage.path}:${usage.line}:${usage.kind}`}>
						<button
							type="button"
							style={ROW_STYLE}
							onClick={() =>
								peekTarget({
									path: usage.path,
									symbolName,
									range: { start: usage.line, end: usage.line },
									source: 'usage',
								})
							}
						>
							<code>{usage.path}</code>:{usage.line}
							<span style={KIND_STYLE}>{usage.kind}</span>
							{usage.enclosingSymbol === undefined ? null : (
								<span style={{ opacity: 0.6 }}>
									{' '}
									in {usage.enclosingSymbol}
								</span>
							)}
						</button>
					</li>
				))}
				{usages.length === 0 ? <li style={EMPTY_STYLE}>none</li> : null}
			</ul>
		</section>
	);
}

/** Roving focus over the panel's row buttons; wraps at the ends. */
function moveFocus(container: HTMLElement | null, offset: 1 | -1): void {
	if (container === null) return;
	const rows = [...container.querySelectorAll('button')];
	if (rows.length === 0) return;
	const active = document.activeElement;
	const index = rows.findIndex((row) => row === active);
	const next = rows[(index + offset + rows.length) % rows.length];
	next?.focus();
}

const PANEL_STYLE: CSSProperties = {
	border: '1px solid #444',
	borderRadius: 6,
	marginTop: '0.75rem',
	padding: '0 0 0.4rem',
	overflow: 'hidden',
};

const HEADER_STYLE: CSSProperties = {
	display: 'flex',
	alignItems: 'baseline',
	gap: '0.5rem',
	padding: '0.4rem 0.6rem',
	borderBottom: '1px solid #333',
};

const GROUP_STYLE: CSSProperties = {
	margin: '0.5rem 0.6rem 0.2rem',
	fontSize: '0.8rem',
	textTransform: 'uppercase',
	opacity: 0.7,
};

const LIST_STYLE: CSSProperties = {
	listStyle: 'none',
	margin: 0,
	padding: 0,
};

const ROW_STYLE: CSSProperties = {
	display: 'block',
	width: '100%',
	textAlign: 'left',
	padding: '0.2rem 0.6rem',
	border: 'none',
	background: 'transparent',
	color: 'inherit',
	font: 'inherit',
	cursor: 'pointer',
};

const KIND_STYLE: CSSProperties = {
	marginLeft: '0.5rem',
	fontSize: '0.75rem',
	padding: '0 0.3rem',
	border: '1px solid #555',
	borderRadius: 3,
	opacity: 0.8,
};

const EMPTY_STYLE: CSSProperties = {
	padding: '0.2rem 0.6rem',
	opacity: 0.6,
};
