import type { CSSProperties, ReactElement } from 'react';
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { SourceProvider } from './chunk-viewer';
import type { HistoricalSourceProvider } from './history';
import { currentPeek } from './peek-stack';
import type { WorkspaceStore } from './workspace-store';

/**
 * The peek surface (ADR 0008): a stacked read-only slice of the peeked
 * symbol's source. Peeking is viewed, never reviewed — the banner says so, and
 * the only way this content enters the review is the explicit "Review this"
 * promotion (rr, or the button for mouse parity). Ref-tagged entries (history
 * peeks) load through the historical provider and carry an "as of <commit>"
 * provenance line.
 */
export type PeekPanelProps = {
	store: WorkspaceStore;
	loadSource: SourceProvider;
	/** Required to display ref-tagged (history) peeks; absent → honest error. */
	loadHistoricalSource?: HistoricalSourceProvider;
	/** Context lines rendered around the peeked range. */
	contextLines?: number;
};

export function PeekPanel({
	store,
	loadSource,
	loadHistoricalSource,
	contextLines = 3,
}: PeekPanelProps): ReactElement | undefined {
	const peek = useStore(store, (state) => state.peek);
	const entry = currentPeek(peek);
	const [source, setSource] = useState<
		| { phase: 'loading' }
		| { phase: 'failed' }
		| { phase: 'ready'; text: string }
	>({ phase: 'loading' });

	useEffect(() => {
		if (entry === undefined) return;
		// A historical peek must show the file AS OF its commit — falling back
		// to the working tree would silently show the wrong version, so a
		// missing historical provider is a load failure, not a fallback.
		const load =
			entry.ref === undefined
				? loadSource(entry.path)
				: loadHistoricalSource === undefined
					? Promise.reject(new Error('no historical source provider'))
					: loadHistoricalSource(entry.path, entry.ref);
		let cancelled = false;
		setSource({ phase: 'loading' });
		load
			.then((text) => {
				if (!cancelled) setSource({ phase: 'ready', text });
			})
			.catch(() => {
				// A rejecting provider (deleted file, IO error) must surface, not
				// leave the panel on "Loading…" forever.
				if (!cancelled) setSource({ phase: 'failed' });
			});
		return () => {
			cancelled = true;
		};
	}, [entry, loadSource, loadHistoricalSource]);

	if (entry === undefined) return undefined;

	const actions = store.getState();
	const position = `${peek.index + 1} of ${peek.entries.length}`;

	return (
		<section aria-label={`Peek: ${entry.symbolName}`} style={PANEL_STYLE}>
			<header style={HEADER_STYLE}>
				<strong>{entry.symbolName}</strong>{' '}
				<code style={{ opacity: 0.75 }}>{entry.path}</code>
				{entry.ref === undefined ? null : (
					<span style={{ opacity: 0.6 }}>
						as of <code>{entry.ref.slice(0, 7)}</code>
					</span>
				)}
				<span style={{ opacity: 0.6 }}> · {position}</span>
				<span style={BANNER_STYLE}>viewed — not reviewed</span>
			</header>
			<div style={TOOLBAR_STYLE}>
				<button type="button" onClick={() => actions.peekBack()}>
					back
				</button>
				<button
					type="button"
					disabled={peek.index >= peek.entries.length - 1}
					onClick={() => actions.peekForward()}
				>
					forward
				</button>
				<button type="button" onClick={() => actions.promoteCurrentPeek()}>
					review this
				</button>
				<button type="button" onClick={() => actions.closePeek()}>
					close
				</button>
			</div>
			{source.phase === 'loading' ? (
				<p style={{ padding: '0.5rem' }}>Loading {entry.path}…</p>
			) : source.phase === 'failed' ? (
				<p style={{ padding: '0.5rem' }} role="alert">
					Could not load {entry.path}.
				</p>
			) : (
				<PeekSource
					source={source.text}
					start={entry.range.start}
					end={entry.range.end}
					contextLines={contextLines}
				/>
			)}
		</section>
	);
}

type PeekSourceProps = {
	source: string;
	start: number;
	end: number;
	contextLines: number;
};

function PeekSource({
	source,
	start,
	end,
	contextLines,
}: PeekSourceProps): ReactElement {
	const lines = source.split('\n');
	const firstLine = Math.max(1, start - contextLines);
	const lastLine = Math.min(lines.length, end + contextLines);
	const slice = lines.slice(firstLine - 1, lastLine);

	return (
		<pre style={SOURCE_STYLE}>
			{slice.map((text, offset) => {
				const line = firstLine + offset;
				const isPeeked = line >= start && line <= end;
				return (
					<div
						key={line}
						data-line={line}
						style={isPeeked ? PEEKED_LINE_STYLE : undefined}
					>
						<span style={LINE_NUMBER_STYLE}>{line}</span>
						{text}
					</div>
				);
			})}
		</pre>
	);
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

const BANNER_STYLE: CSSProperties = {
	marginLeft: 'auto',
	fontSize: '0.8rem',
	padding: '0 0.4rem',
	border: '1px solid #665',
	borderRadius: 4,
	opacity: 0.85,
};

const TOOLBAR_STYLE: CSSProperties = {
	display: 'flex',
	gap: '0.4rem',
	padding: '0.3rem 0.6rem',
	borderBottom: '1px solid #333',
};

const SOURCE_STYLE: CSSProperties = {
	margin: 0,
	padding: '0.4rem 0',
	overflow: 'auto',
	maxHeight: '16rem',
	fontSize: '0.85rem',
};

const PEEKED_LINE_STYLE: CSSProperties = {
	background: 'rgba(110, 140, 200, 0.18)',
};

const LINE_NUMBER_STYLE: CSSProperties = {
	display: 'inline-block',
	width: '3.2em',
	paddingRight: '0.8em',
	textAlign: 'right',
	opacity: 0.5,
	userSelect: 'none',
};
