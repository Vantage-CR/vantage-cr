export type { ChunkViewerProps, SourceProvider } from './chunk-viewer';
export { ChunkViewer } from './chunk-viewer';
export type { CoverageLine, CoverageUpdate } from './coverage-decorations';
export {
	coverageDecorations,
	coverageField,
	coverageTheme,
	setCoverage,
} from './coverage-decorations';
export type { CoverageMinimapProps } from './coverage-minimap';
export { CoverageMinimap } from './coverage-minimap';
export type { FocusedChunk } from './focused-chunk';
export { selectFocusedChunk } from './focused-chunk';
export type { PlanSidebarProps } from './plan-sidebar';
export { PlanSidebar, STATE_COLORS } from './plan-sidebar';
export type { WorkspaceLayoutProps } from './workspace-layout';
export { StatusBar, WorkspaceLayout } from './workspace-layout';
export type {
	ItemLedgerSummary,
	ReviewDecision,
	WorkspaceInput,
	WorkspaceState,
	WorkspaceStore,
} from './workspace-store';
export {
	createWorkspaceStore,
	selectCoverage,
	selectItemSummaries,
	selectLedger,
} from './workspace-store';
