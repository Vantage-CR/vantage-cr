import { describe, expect, it } from 'vitest';
import { languageForPath } from './code-intel';

describe('languageForPath', () => {
	it('maps supported extensions to their grammar', () => {
		expect(languageForPath('src/a.ts')).toBe('typescript');
		expect(languageForPath('src/a.mts')).toBe('typescript');
		expect(languageForPath('src/a.cts')).toBe('typescript');
		expect(languageForPath('src/a.tsx')).toBe('tsx');
		expect(languageForPath('src/a.js')).toBe('javascript');
		expect(languageForPath('src/a.mjs')).toBe('javascript');
		expect(languageForPath('src/a.cjs')).toBe('javascript');
		expect(languageForPath('src/a.jsx')).toBe('javascript');
	});

	it('is case-insensitive on the extension', () => {
		expect(languageForPath('README.TS')).toBe('typescript');
		expect(languageForPath('Component.TSX')).toBe('tsx');
	});

	it('returns undefined for unsupported or extension-less paths', () => {
		expect(languageForPath('go.mod')).toBeUndefined();
		expect(languageForPath('script.py')).toBeUndefined();
		expect(languageForPath('Makefile')).toBeUndefined();
		expect(languageForPath('')).toBeUndefined();
	});

	it('keys on the final extension of a dotted filename', () => {
		expect(languageForPath('a.test.ts')).toBe('typescript');
		expect(languageForPath('a.d.ts')).toBe('typescript');
	});
});
