export type { CoverageGap, CoverageReport } from './coverage';
export {
	checkCoverageInvariant,
	coveredLineSets,
	coversAtLeast,
	isTerminalState,
} from './coverage';
export type { MutationRejection, PlanMutation } from './mutation-gate';
export { applyPlanMutation } from './mutation-gate';
