import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { useStore } from 'zustand';
import { CoverageMinimap } from './coverage-minimap';
import { PlanSidebar } from './plan-sidebar';
import type { WorkspaceStore } from './workspace-store';
import { selectCoverage, selectItemSummaries } from './workspace-store';

/**
 * The workspace panel layout: plan sidebar + minimap on the left, the main
 * outlet (chunk viewer, #13) in the middle, and a status bar with the coverage
 * invariant's live numbers. Chat surfaces are out of scope here (#18+).
 */
export type WorkspaceLayoutProps = {
	store: WorkspaceStore;
	/** The main panel content; a placeholder until the chunk viewer lands. */
	children?: ReactNode;
};

export function WorkspaceLayout({
	store,
	children,
}: WorkspaceLayoutProps): ReactElement {
	return (
		<div style={LAYOUT_STYLE}>
			<div style={{ gridArea: 'sidebar', overflow: 'hidden' }}>
				<PlanSidebar store={store} />
			</div>
			<main style={MAIN_STYLE}>
				{children ?? <p>Select a plan item to start reviewing.</p>}
			</main>
			<aside aria-label="Minimap" style={ASIDE_STYLE}>
				<CoverageMinimap store={store} />
			</aside>
			<StatusBar store={store} />
		</div>
	);
}

type StatusBarProps = {
	store: WorkspaceStore;
};

/** "N/M items terminal · U unresolved line(s)" from the invariant report. */
export function StatusBar({ store }: StatusBarProps): ReactElement {
	const coverage = useStore(store, selectCoverage);
	const summaries = useStore(store, selectItemSummaries);
	const terminal = summaries.filter((summary) => summary.isTerminal).length;

	return (
		<footer role="status" style={STATUS_STYLE}>
			{terminal}/{summaries.length} items terminal ·{' '}
			{coverage.unresolvedLines.length} unresolved line(s)
			{coverage.isComplete ? ' · review complete' : ''}
		</footer>
	);
}

const LAYOUT_STYLE: CSSProperties = {
	display: 'grid',
	gridTemplateColumns: 'auto 1fr auto',
	gridTemplateRows: '1fr auto',
	gridTemplateAreas: `"sidebar main minimap" "status status status"`,
	height: '100%',
};

const MAIN_STYLE: CSSProperties = {
	gridArea: 'main',
	overflow: 'auto',
	padding: '0.75rem',
};

const ASIDE_STYLE: CSSProperties = {
	gridArea: 'minimap',
	padding: '0.5rem 0.25rem',
};

const STATUS_STYLE: CSSProperties = {
	gridArea: 'status',
	padding: '0.3rem 0.75rem',
	borderTop: '1px solid #333',
	fontSize: '0.85rem',
	opacity: 0.85,
};
