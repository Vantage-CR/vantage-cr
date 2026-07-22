import type { ChangedRegion } from '@vantage-cr/protocol';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from './unified-diff';

describe('parseUnifiedDiff', () => {
	it('returns nothing for an empty diff', () => {
		expect(parseUnifiedDiff('')).toEqual([]);
	});

	it('captures a single added line at its new-side number', () => {
		const diff = [
			'diff --git a/app.ts b/app.ts',
			'index 111..222 100644',
			'--- a/app.ts',
			'+++ b/app.ts',
			'@@ -4,0 +5,1 @@',
			'+const added = true;',
			'',
		].join('\n');
		expect(parseUnifiedDiff(diff)).toEqual([
			{ path: 'app.ts', ranges: [{ start: 5, end: 5 }] },
		]);
	});

	it('reports only the new side of a modification', () => {
		const diff = [
			'diff --git a/app.ts b/app.ts',
			'--- a/app.ts',
			'+++ b/app.ts',
			'@@ -10,1 +10,1 @@',
			'-const x = 1;',
			'+const x = 2;',
			'',
		].join('\n');
		expect(parseUnifiedDiff(diff)).toEqual([
			{ path: 'app.ts', ranges: [{ start: 10, end: 10 }] },
		]);
	});

	it('coalesces consecutive added lines into one range and splits gaps', () => {
		const diff = [
			'diff --git a/app.ts b/app.ts',
			'--- a/app.ts',
			'+++ b/app.ts',
			'@@ -1,0 +2,3 @@',
			'+a',
			'+b',
			'+c',
			'@@ -9,0 +20,1 @@',
			'+far',
			'',
		].join('\n');
		expect(parseUnifiedDiff(diff)).toEqual([
			{
				path: 'app.ts',
				ranges: [
					{ start: 2, end: 4 },
					{ start: 20, end: 20 },
				],
			},
		]);
	});

	it('tracks new-line numbers across context lines when context is present', () => {
		const diff = [
			'diff --git a/app.ts b/app.ts',
			'--- a/app.ts',
			'+++ b/app.ts',
			'@@ -1,3 +1,4 @@',
			' first',
			' second',
			'+inserted',
			' third',
			'',
		].join('\n');
		// context: 1,2 ; added at 3 ; context: 4
		expect(parseUnifiedDiff(diff)).toEqual([
			{ path: 'app.ts', ranges: [{ start: 3, end: 3 }] },
		]);
	});

	it('emits one entry per file, sorted by path', () => {
		const diff = [
			'diff --git a/z.ts b/z.ts',
			'--- a/z.ts',
			'+++ b/z.ts',
			'@@ -0,0 +1,1 @@',
			'+z',
			'diff --git a/a.ts b/a.ts',
			'--- a/a.ts',
			'+++ b/a.ts',
			'@@ -0,0 +1,1 @@',
			'+a',
			'',
		].join('\n');
		expect(parseUnifiedDiff(diff).map((region) => region.path)).toEqual([
			'a.ts',
			'z.ts',
		]);
	});

	it('ignores a deleted file (new side is /dev/null)', () => {
		const diff = [
			'diff --git a/gone.ts b/gone.ts',
			'deleted file mode 100644',
			'--- a/gone.ts',
			'+++ /dev/null',
			'@@ -1,2 +0,0 @@',
			'-line one',
			'-line two',
			'',
		].join('\n');
		expect(parseUnifiedDiff(diff)).toEqual([]);
	});

	it('reports nothing for a pure rename with no content change', () => {
		const diff = [
			'diff --git a/old.ts b/new.ts',
			'similarity index 100%',
			'rename from old.ts',
			'rename to new.ts',
			'',
		].join('\n');
		expect(parseUnifiedDiff(diff)).toEqual([]);
	});

	it('handles hunk headers with omitted line counts (@@ -a +c @@)', () => {
		const diff = [
			'diff --git a/app.ts b/app.ts',
			'--- a/app.ts',
			'+++ b/app.ts',
			'@@ -3 +4 @@',
			'-old',
			'+new',
			'',
		].join('\n');
		expect(parseUnifiedDiff(diff)).toEqual([
			{ path: 'app.ts', ranges: [{ start: 4, end: 4 }] },
		]);
	});

	it('does not mistake content that looks like a header for a header', () => {
		const diff = [
			'diff --git a/doc.md b/doc.md',
			'--- a/doc.md',
			'+++ b/doc.md',
			'@@ -1,0 +1,4 @@',
			'+++ this is a bullet, not a file header',
			'+--- so is this',
			'+@@ not a hunk header @@',
			'+diff --git not a section',
			'',
		].join('\n');
		expect(parseUnifiedDiff(diff)).toEqual([
			{ path: 'doc.md', ranges: [{ start: 1, end: 4 }] },
		]);
	});

	it('property: every reported line falls inside a declared +hunk range and is unique/sorted', () => {
		const addedBlockArb = fc.record({
			newStart: fc.integer({ min: 1, max: 500 }),
			count: fc.integer({ min: 1, max: 6 }),
		});
		fc.assert(
			fc.property(
				fc.array(addedBlockArb, { minLength: 1, maxLength: 8 }),
				(blocks) => {
					// Build a -U0 style diff of pure-insertion hunks with disjoint,
					// increasing new-line ranges so the expected output is known.
					let cursor = 0;
					const hunks: string[] = [
						'diff --git a/f.ts b/f.ts',
						'--- a/f.ts',
						'+++ b/f.ts',
					];
					const expectedLines: number[] = [];
					for (const block of blocks) {
						const start = cursor + block.newStart;
						hunks.push(`@@ -${start - 1},0 +${start},${block.count} @@`);
						for (let offset = 0; offset < block.count; offset += 1) {
							hunks.push(`+line ${start + offset}`);
							expectedLines.push(start + offset);
						}
						cursor = start + block.count;
					}
					const regions = parseUnifiedDiff(`${hunks.join('\n')}\n`);
					const reported = flattenRanges(regions);
					const isSortedUnique = reported.every(
						(line, index) =>
							index === 0 ||
							line > (reported[index - 1] ?? Number.NEGATIVE_INFINITY),
					);
					return (
						isSortedUnique &&
						reported.length === expectedLines.length &&
						reported.every((line, index) => line === expectedLines[index])
					);
				},
			),
		);
	});
});

function flattenRanges(regions: readonly ChangedRegion[]): number[] {
	const lines: number[] = [];
	for (const region of regions) {
		for (const range of region.ranges) {
			for (let line = range.start; line <= range.end; line += 1)
				lines.push(line);
		}
	}
	return lines;
}
