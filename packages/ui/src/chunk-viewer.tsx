import { EditorState } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { coverageDecorations, setCoverage } from './coverage-decorations';
import type { FocusedChunk } from './focused-chunk';
import { selectFocusedChunk } from './focused-chunk';
import type { WorkspaceStore } from './workspace-store';

/**
 * The read-only CM6 chunk viewer: renders the focused item's file with
 * per-line coverage decorations from the deterministic ledger. CM6's viewport
 * virtualizes rendering (only visible lines get DOM), which is what keeps a
 * 5k-line diff smooth. One EditorView per mount; focus changes swap the
 * document and re-dispatch coverage — the view is never recreated.
 */

/** Supplies file content for a path; the host implements it over HostAdapter. */
export type SourceProvider = (path: string) => Promise<string>;

/** The identifier under the cursor, for gd/gu symbol resolution. */
export type CursorSymbol = {
	name: string;
	/** 1-based line of the cursor in the displayed file. */
	line: number;
};

/** Imperative view queries the peek layer needs; provided via `handleRef`. */
export type ChunkViewerHandle = {
	symbolAtCursor(): CursorSymbol | undefined;
};

export type ChunkViewerProps = {
	store: WorkspaceStore;
	loadSource: SourceProvider;
	/** Receives the cursor handle while mounted (undefined after unmount). */
	handleRef?: { current: ChunkViewerHandle | undefined };
};

export function ChunkViewer({
	store,
	loadSource,
	handleRef,
}: ChunkViewerProps): ReactElement {
	const chunk = useStore(store, selectFocusedChunk);
	const containerRef = useRef<HTMLDivElement | null>(null);
	const viewRef = useRef<EditorView | undefined>(undefined);
	const [loadedPath, setLoadedPath] = useState<string | undefined>(undefined);

	// One view per mount (StrictMode-safe: created in the effect, destroyed in
	// its cleanup).
	useEffect(() => {
		const container = containerRef.current;
		if (container === null) return;
		const view = new EditorView({
			state: emptyState(),
			parent: container,
		});
		viewRef.current = view;
		if (handleRef !== undefined) {
			handleRef.current = { symbolAtCursor: () => symbolAtCursor(view) };
		}
		return () => {
			if (handleRef !== undefined) handleRef.current = undefined;
			viewRef.current = undefined;
			view.destroy();
		};
	}, [handleRef]);

	// A new file swaps the document; a coverage-only change (any CR event
	// produces a fresh chunk snapshot) just re-dispatches decorations — the
	// document, scroll, and selection are untouched by review actions.
	const loadedPathRef = useRef<string | undefined>(undefined);
	useEffect(() => {
		const view = viewRef.current;
		if (chunk === undefined || view === undefined) return;
		if (chunk.path === loadedPathRef.current) {
			dispatchCoverage(view, chunk);
			return;
		}
		let cancelled = false;
		void loadSource(chunk.path).then((source) => {
			const liveView = viewRef.current;
			if (cancelled || liveView === undefined) return;
			liveView.setState(stateFor(source));
			loadedPathRef.current = chunk.path;
			dispatchCoverage(liveView, chunk);
			setLoadedPath(chunk.path);
		});
		return () => {
			cancelled = true;
		};
	}, [chunk, loadSource]);

	// The editor container always mounts (the one-view-per-mount effect runs
	// once with empty deps); the prompt overlays it until an item is focused.
	return (
		<section
			// Announce what is DISPLAYED — during a load the old document is
			// still on screen, so the label follows loadedPath.
			aria-label={
				chunk === undefined ? 'Chunk' : `Chunk: ${loadedPath ?? chunk.path}`
			}
			style={{ height: '100%' }}
		>
			{chunk === undefined ? (
				<p>Select a plan item to start reviewing.</p>
			) : (
				<header style={{ padding: '0.25rem 0.5rem', opacity: 0.8 }}>
					<code>{loadedPath ?? chunk.path}</code>
				</header>
			)}
			<div
				ref={containerRef}
				data-testid="chunk-editor"
				style={{ display: chunk === undefined ? 'none' : undefined }}
			/>
		</section>
	);
}

function symbolAtCursor(view: EditorView): CursorSymbol | undefined {
	const head = view.state.selection.main.head;
	const word = view.state.wordAt(head);
	if (word === null) return undefined;
	const name = view.state.sliceDoc(word.from, word.to);
	if (name === '') return undefined;
	return { name, line: view.state.doc.lineAt(head).number };
}

function emptyState(): EditorState {
	return EditorState.create({ doc: '', extensions: baseExtensions() });
}

function stateFor(source: string): EditorState {
	return EditorState.create({ doc: source, extensions: baseExtensions() });
}

function dispatchCoverage(view: EditorView, chunk: FocusedChunk): void {
	view.dispatch({
		annotations: setCoverage.of({
			lines: chunk.ledgerLines,
			forDocLines: view.state.doc.lines,
		}),
	});
}

function baseExtensions() {
	return [
		lineNumbers(),
		coverageDecorations(),
		EditorState.readOnly.of(true),
		EditorView.editable.of(false),
	];
}
