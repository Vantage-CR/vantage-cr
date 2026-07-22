import type { CodeIntel } from './code-intel';
import { languageForPath } from './code-intel';

export type SourceFile = {
	path: string;
	source: string;
};

/**
 * Builds `buildPlan`'s `chunkBoundaries` map from a set of source files. Files
 * whose extension is unsupported, or that yield no boundaries, are omitted — and
 * `buildPlan` then falls back to a whole-file chunk for them.
 */
export async function chunkBoundaryMap(
	codeIntel: CodeIntel,
	files: readonly SourceFile[],
): Promise<ReadonlyMap<string, readonly number[]>> {
	const entries = new Map<string, readonly number[]>();
	for (const file of files) {
		const language = languageForPath(file.path);
		if (language === undefined) continue;
		const boundaries = await codeIntel.chunkBoundaries({
			source: file.source,
			language,
		});
		if (boundaries.length > 0) entries.set(file.path, boundaries);
	}
	return entries;
}
