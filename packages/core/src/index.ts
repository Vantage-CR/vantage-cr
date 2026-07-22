export type { CoverageGap, CoverageReport } from './coverage';
export {
	checkCoverageInvariant,
	coveredLineSets,
	coversAtLeast,
	isTerminalState,
} from './coverage';
export { deriveFileAudit } from './file-audit';
export type { MutationRejection, PlanMutation } from './mutation-gate';
export { applyPlanMutation } from './mutation-gate';
