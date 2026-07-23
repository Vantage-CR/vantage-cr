import type { LineRange } from '@vantage-cr/protocol';
import type { CSSProperties, ReactElement } from 'react';
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { HistoryEntry, HistoryProvider, SummaryProvider } from './history';
import type { WorkspaceState, WorkspaceStore } from './workspace-store';

/**
 * The blame/history panel: chronological per-piece commit history (newest
 * first) with a content-hash-keyed summary slot per entry. Summaries come only
 * from the cache provider — an empty slot says so explicitly; nothing is ever
 * fabricated (live generation is Phase 3). Picking an entry opens a history
 * peek, so the main review flow is never disturbed.
 */
export type BlamePanelProps = {
	store: WorkspaceStore;
	loadHistory: HistoryProvider;
	loadSummary?: SummaryProvider;
};

type HistoryState =
	| { phase: 'loading' }
	| { phase: 'failed' }
	| { phase: 'ready'; entries: readonly HistoryEntry[] };

export function BlamePanel({
	store,
	loadHistory,
	loadSummary,
}: BlamePanelProps): ReactElement | undefined {
	const isOpen = useStore(store, (state) => state.blameOpen);
	const target = useStore(store, selectBlameTarget);
	const [history, setHistory] = useState<HistoryState>({ phase: 'loading' });

	// Depend on the target's PRIMITIVES: the derived target object is fresh per
	// store snapshot, and an object dep would re-fetch history on every CR
	// event (including the item-viewed a history peek itself logs).
	const path = target?.path;
	const start = target?.range.start;
	const end = target?.range.end;
	useEffect(() => {
		if (!isOpen || path === undefined || start === undefined) return;
		if (end === undefined) return;
		let cancelled = false;
		setHistory({ phase: 'loading' });
		loadHistory(path, { start, end })
			.then((entries) => {
				if (!cancelled) setHistory({ phase: 'ready', entries });
			})
			.catch(() => {
				if (!cancelled) setHistory({ phase: 'failed' });
			});
		return () => {
			cancelled = true;
		};
	}, [isOpen, path, start, end, loadHistory]);

	if (!isOpen || target === undefined) return undefined;

	return (
		<section aria-label={`History: ${target.path}`} style={PANEL_STYLE}>
			<header style={HEADER_STYLE}>
				<strong>History</strong>{' '}
				<code style={{ opacity: 0.75 }}>{target.path}</code>
				<span style={{ opacity: 0.6 }}>
					{' '}
					· lines {target.range.start}–{target.range.end}
				</span>
				<button
					type="button"
					style={{ marginLeft: 'auto' }}
					onClick={() => store.getState().toggleBlame()}
				>
					close
				</button>
			</header>
			{history.phase === 'loading' ? (
				<p style={NOTE_STYLE}>Loading history…</p>
			) : history.phase === 'failed' ? (
				<p style={NOTE_STYLE}>History unavailable for this piece.</p>
			) : history.entries.length === 0 ? (
				<p style={NOTE_STYLE}>No commits touch this piece.</p>
			) : (
				<ol style={LIST_STYLE}>
					{history.entries.map((entry) => (
						<li key={entry.hash}>
							<button
								type="button"
								style={ROW_STYLE}
								onClick={() =>
									store.getState().peekAt({
										path: target.path,
										symbolName: entry.subject,
										range: target.range,
										source: 'history',
										ref: entry.hash,
									})
								}
							>
								<code style={HASH_STYLE}>{entry.hash.slice(0, 7)}</code>
								<span>{entry.subject}</span>
								<span style={META_STYLE}>
									{entry.author} · {displayDate(entry.authoredAt)}
								</span>
							</button>
							<div style={SUMMARY_STYLE}>
								<SummarySlot
									contentHash={entry.contentHash}
									loadSummary={loadSummary}
								/>
							</div>
						</li>
					))}
				</ol>
			)}
		</section>
	);
}

type SummarySlotProps = {
	contentHash: string;
	loadSummary: SummaryProvider | undefined;
};

/** The cacheable summary slot: cached text, or an honest empty placeholder. */
function SummarySlot({
	contentHash,
	loadSummary,
}: SummarySlotProps): ReactElement {
	const [slot, setSlot] = useState<
		{ resolved: false } | { resolved: true; summary: string | undefined }
	>({ resolved: false });

	useEffect(() => {
		if (loadSummary === undefined) {
			setSlot({ resolved: true, summary: undefined });
			return;
		}
		let cancelled = false;
		setSlot({ resolved: false });
		loadSummary(contentHash)
			.then((summary) => {
				if (!cancelled) setSlot({ resolved: true, summary });
			})
			.catch(() => {
				if (!cancelled) setSlot({ resolved: true, summary: undefined });
			});
		return () => {
			cancelled = true;
		};
	}, [contentHash, loadSummary]);

	if (!slot.resolved) return <span style={{ opacity: 0.5 }}>…</span>;
	if (slot.summary === undefined) {
		return <span style={{ opacity: 0.5 }}>no summary yet</span>;
	}
	return <span>{slot.summary}</span>;
}

type BlameTarget = {
	path: string;
	range: LineRange;
};

const TARGET_CACHE = new WeakMap<WorkspaceState, BlameTarget | undefined>();

/**
 * The focused item's primary region collapsed to one span — "the piece" whose
 * history is traced. Memoized per snapshot for useSyncExternalStore stability.
 */
export function selectBlameTarget(
	state: WorkspaceState,
): BlameTarget | undefined {
	if (TARGET_CACHE.has(state)) return TARGET_CACHE.get(state);
	const target = deriveBlameTarget(state);
	TARGET_CACHE.set(state, target);
	return target;
}

function deriveBlameTarget(state: WorkspaceState): BlameTarget | undefined {
	const item = state.plan.items.find((i) => i.id === state.focusedItemId);
	const region = item?.regions[0];
	const first = region?.ranges[0];
	if (region === undefined || first === undefined) return undefined;
	let start = first.start;
	let end = first.end;
	for (const range of region.ranges) {
		if (range.start < start) start = range.start;
		if (range.end > end) end = range.end;
	}
	return { path: region.path, range: { start, end } };
}

/** Local display only (exports stay sequence-only); invalid dates pass raw. */
function displayDate(isoTimestamp: string): string {
	const parsed = Date.parse(isoTimestamp);
	if (Number.isNaN(parsed)) return isoTimestamp;
	return new Date(parsed).toLocaleDateString();
}

const PANEL_STYLE: CSSProperties = {
	border: '1px solid #444',
	borderRadius: 6,
	marginTop: '0.75rem',
	overflow: 'hidden',
};

const HEADER_STYLE: CSSProperties = {
	display: 'flex',
	alignItems: 'baseline',
	gap: '0.5rem',
	padding: '0.4rem 0.6rem',
	borderBottom: '1px solid #333',
};

const NOTE_STYLE: CSSProperties = {
	padding: '0.4rem 0.6rem',
	opacity: 0.7,
};

const LIST_STYLE: CSSProperties = {
	listStyle: 'none',
	margin: 0,
	padding: '0.2rem 0',
	maxHeight: '14rem',
	overflow: 'auto',
};

const ROW_STYLE: CSSProperties = {
	display: 'flex',
	gap: '0.5rem',
	alignItems: 'baseline',
	width: '100%',
	textAlign: 'left',
	padding: '0.2rem 0.6rem',
	border: 'none',
	background: 'transparent',
	color: 'inherit',
	font: 'inherit',
	cursor: 'pointer',
};

const HASH_STYLE: CSSProperties = {
	opacity: 0.7,
};

const META_STYLE: CSSProperties = {
	marginLeft: 'auto',
	fontSize: '0.8rem',
	opacity: 0.6,
};

const SUMMARY_STYLE: CSSProperties = {
	padding: '0 0.6rem 0.3rem 3.6rem',
	fontSize: '0.85rem',
};
