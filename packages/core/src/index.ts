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
export type { PlanBuildInput } from './plan-builder';
export { buildPlan } from './plan-builder';
export type { SequenceInput } from './sequencing';
export {
	GROUPING_STRATEGIES,
	SEQUENCING_STRATEGIES,
	sequencePlan,
} from './sequencing';
