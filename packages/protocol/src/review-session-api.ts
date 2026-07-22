import type { Result } from './result';
import type { ChangedRegion, CrEvent, PlanFile } from './workspace';

/**
 * The UI ↔ core boundary. Desktop binds it in-process; the hosted pipeline
 * binds it over typed RPC. Deliberately minimal — it grows one work issue at
 * a time, never ahead of an implemented capability.
 */
export type ReviewSessionApi = {
	/** The changed regions of the diff under review (the coverage universe). */
	getChangedRegions(): Promise<Result<readonly ChangedRegion[]>>;
	getPlan(): Promise<Result<PlanFile>>;
	/** Appends to the CR-audit timeline; seq/deviceId are assigned by the core. */
	appendEvent(
		event: Omit<CrEvent, 'seq' | 'deviceId'>,
	): Promise<Result<CrEvent>>;
	getEvents(): Promise<Result<readonly CrEvent[]>>;
};
