import { defineConfig } from 'vitest/config';

/**
 * Component tests need a DOM; `globals` lets Testing Library register its
 * auto-cleanup afterEach.
 */
export default defineConfig({
	test: {
		environment: 'jsdom',
		globals: true,
	},
});
