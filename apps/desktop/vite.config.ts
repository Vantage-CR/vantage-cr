import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Tauri v2 dev flow: `tauri dev` starts this server and points the webview at it.
export default defineConfig({
	plugins: [react()],
	clearScreen: false,
	server: {
		port: 5173,
		strictPort: true,
	},
	build: {
		target: 'es2022',
	},
});
