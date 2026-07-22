import type { PlanItemState } from '@vantage-cr/protocol';
import type { CSSProperties, ReactElement } from 'react';
import { useStore } from 'zustand';
import type { ItemLedgerSummary, WorkspaceStore } from './workspace-store';
import { selectItemSummaries } from './workspace-store';

/**
 * The plan sidebar — the primary navigational object (concept §3). One row per
 * plan item, colored by its ledger state, with seen/reviewed line counts from
 * the deterministic ledger. Clicking a row routes chunk focus (and logs
 * `item-viewed`). Colors ride on `data-state` so themes can restyle later.
 */

export const STATE_COLORS: Record<PlanItemState, string> = {
	pending: '#8a8f98',
	'in-review': '#4c8dd6',
	approved: '#3f9d63',
	rejected: '#c95555',
	excluded: '#b08a3e',
};

export type PlanSidebarProps = {
	store: WorkspaceStore;
};

export function PlanSidebar({ store }: PlanSidebarProps): ReactElement {
	const summaries = useStore(store, selectItemSummaries);
	const plan = useStore(store, (state) => state.plan);
	const focusedItemId = useStore(store, (state) => state.focusedItemId);
	const focusItem = useStore(store, (state) => state.focusItem);

	return (
		<nav aria-label="Review plan" style={SIDEBAR_STYLE}>
			<ol style={LIST_STYLE}>
				{plan.items.map((item, index) => {
					const summary = summaries[index];
					if (summary === undefined) return undefined;
					return (
						<li key={item.id}>
							<button
								type="button"
								data-state={item.state}
								aria-current={item.id === focusedItemId ? 'true' : undefined}
								onClick={() => focusItem(item.id)}
								style={{
									...ROW_STYLE,
									borderLeft: `4px solid ${STATE_COLORS[item.state]}`,
									background:
										item.id === focusedItemId ? '#2a2f38' : 'transparent',
								}}
							>
								<span style={TITLE_STYLE}>{item.title}</span>
								<span data-testid={`counts-${item.id}`} style={COUNTS_STYLE}>
									{describeProgress(summary)}
								</span>
							</button>
						</li>
					);
				})}
			</ol>
		</nav>
	);
}

/** "reviewed 3/5" | "seen 2/5" | "5 lines" — the strongest ledger fact wins. */
function describeProgress(summary: ItemLedgerSummary): string {
	if (summary.reviewedLines > 0)
		return `reviewed ${summary.reviewedLines}/${summary.totalLines}`;
	if (summary.seenLines > 0)
		return `seen ${summary.seenLines}/${summary.totalLines}`;
	return `${summary.totalLines} line(s)`;
}

const SIDEBAR_STYLE: CSSProperties = {
	overflowY: 'auto',
	minWidth: '16rem',
	borderRight: '1px solid #333',
};

const LIST_STYLE: CSSProperties = {
	listStyle: 'none',
	margin: 0,
	padding: 0,
};

const ROW_STYLE: CSSProperties = {
	display: 'flex',
	justifyContent: 'space-between',
	gap: '0.5rem',
	width: '100%',
	padding: '0.4rem 0.6rem',
	border: 'none',
	color: 'inherit',
	font: 'inherit',
	textAlign: 'left',
	cursor: 'pointer',
};

const TITLE_STYLE: CSSProperties = {
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
};

const COUNTS_STYLE: CSSProperties = {
	opacity: 0.7,
	whiteSpace: 'nowrap',
};
