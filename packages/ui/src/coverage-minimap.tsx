import type { CSSProperties, ReactElement } from 'react';
import { useStore } from 'zustand';
import { STATE_COLORS } from './plan-sidebar';
import type { WorkspaceStore } from './workspace-store';
import { selectItemSummaries } from './workspace-store';

/**
 * The at-a-glance completeness map: one block per plan item, sized by its line
 * count and colored by its ledger state. Absence of color communicates state —
 * the reviewer sees remaining work without scrolling anything.
 */
export type CoverageMinimapProps = {
	store: WorkspaceStore;
};

export function CoverageMinimap({ store }: CoverageMinimapProps): ReactElement {
	const summaries = useStore(store, selectItemSummaries);
	const focusItem = useStore(store, (state) => state.focusItem);
	const totalLines = summaries.reduce((sum, s) => sum + s.totalLines, 0);

	return (
		<div
			role="group"
			aria-label="Coverage minimap"
			data-testid="coverage-minimap"
			style={MINIMAP_STYLE}
		>
			{summaries.map((summary) => (
				<button
					key={summary.itemId}
					type="button"
					data-state={summary.state}
					aria-label={`${summary.itemId}: ${summary.state}`}
					onClick={() => focusItem(summary.itemId)}
					style={{
						...BLOCK_STYLE,
						background: STATE_COLORS[summary.state],
						flexGrow: totalLines === 0 ? 1 : summary.totalLines,
					}}
				/>
			))}
		</div>
	);
}

const MINIMAP_STYLE: CSSProperties = {
	display: 'flex',
	flexDirection: 'column',
	gap: 1,
	width: '0.6rem',
	minHeight: '8rem',
};

const BLOCK_STYLE: CSSProperties = {
	border: 'none',
	padding: 0,
	minHeight: 3,
	cursor: 'pointer',
};
