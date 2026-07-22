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

export type ChunkViewerProps = {
	store: WorkspaceStore;
	loadSource: SourceProvider;
};

export function ChunkViewer({
	store,
	loadSource,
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
		return () => {
			viewRef.current = undefined;
			view.destroy();
		};
	}, []);

	// Focus change → load the file, swap the document, repaint coverage.
	useEffect(() => {
		const view = viewRef.current;
		if (chunk === undefined || view === undefined) return;
		let cancelled = false;
		void loadSource(chunk.path).then((source) => {
			const liveView = viewRef.current;
			if (cancelled || liveView === undefined) return;
			liveView.setState(stateFor(source));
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
			aria-label={chunk === undefined ? 'Chunk' : `Chunk: ${chunk.path}`}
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
