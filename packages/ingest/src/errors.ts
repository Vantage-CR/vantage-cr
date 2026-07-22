/** Expected runtime failures of the ingest layer, returned as a Result. */
export type IngestError =
	| { code: 'git-failed'; message: string }
	| { code: 'unrecognized-url'; message: string }
	| { code: 'base-unresolved'; message: string };
