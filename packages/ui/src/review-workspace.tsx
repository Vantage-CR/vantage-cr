import type { RepoIndex } from '@vantage-cr/code-intel';
import type { ReactElement } from 'react';
import { useCallback, useRef } from 'react';
import type { ChunkViewerHandle, SourceProvider } from './chunk-viewer';
import { ChunkViewer } from './chunk-viewer';
import { executeReviewCommand } from './execute-review-command';
import { PeekPanel } from './peek-panel';
import type { ReviewCommand } from './review-bindings';
import { UsagesPanel } from './usages-panel';
import { useKeymap } from './use-keymap';
import { WhichKey } from './which-key';
import { WorkspaceLayout } from './workspace-layout';
import type { WorkspaceStore } from './workspace-store';

/**
 * The composed review surface: layout + chunk viewer + peek/usages panels +
 * the chord keymap. Hosts supply the store, a source provider, and the repo
 * index — everything else is wired here, so desktop and server shells stay
 * one-liner thin (ADR 0010).
 */
export type ReviewWorkspaceProps = {
	store: WorkspaceStore;
	loadSource: SourceProvider;
	repoIndex: RepoIndex;
	/** Which-key reveal delay; tests pass 0. */
	whichKeyDelayMs?: number;
};

export function ReviewWorkspace({
	store,
	loadSource,
	repoIndex,
	whichKeyDelayMs,
}: ReviewWorkspaceProps): ReactElement {
	const handleRef = useRef<ChunkViewerHandle | undefined>(undefined);

	const onCommand = useCallback(
		(command: ReviewCommand): void => {
			executeReviewCommand(store, command, {
				onPeekDefinition: () =>
					peekDefinitionAtCursor(store, repoIndex, handleRef.current),
				onFindUsages: () => openUsagesAtCursor(store, handleRef.current),
			});
		},
		[store, repoIndex],
	);

	const pending = useKeymap({ store, onCommand });

	return (
		<WorkspaceLayout store={store}>
			<ChunkViewer
				store={store}
				loadSource={loadSource}
				handleRef={handleRef}
			/>
			<PeekPanel store={store} loadSource={loadSource} />
			<UsagesPanel store={store} repoIndex={repoIndex} />
			<WhichKey
				pending={pending}
				delayMs={whichKeyDelayMs}
				onPick={(key) =>
					window.dispatchEvent(new KeyboardEvent('keydown', { key }))
				}
			/>
		</WorkspaceLayout>
	);
}

/** gd: resolve the identifier under the cursor and peek its definition. */
function peekDefinitionAtCursor(
	store: WorkspaceStore,
	repoIndex: RepoIndex,
	handle: ChunkViewerHandle | undefined,
): void {
	const symbol = handle?.symbolAtCursor();
	if (symbol === undefined) return;
	// Name-based v1 resolution (locked): the first definition wins; the gu
	// usages panel is the disambiguation surface when there are several.
	const definition = repoIndex.resolveDefinition(symbol.name)[0];
	if (definition === undefined) return;
	store.getState().peekAt({
		path: definition.path,
		symbolName: definition.symbol.name,
		range: definition.symbol.range,
		source: 'definition',
	});
}

/** gu: open the usages panel for the identifier under the cursor. */
function openUsagesAtCursor(
	store: WorkspaceStore,
	handle: ChunkViewerHandle | undefined,
): void {
	const symbol = handle?.symbolAtCursor();
	if (symbol === undefined) return;
	store.getState().openUsages(symbol.name);
}
