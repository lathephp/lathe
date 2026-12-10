import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
// The workbench is no workspace package, so it imports the plugin from its build.
import { lathe } from '../packages/vite-plugin/dist/index.js';

// The root is this folder wherever the build runs, so the output lands in
// workbench/public/vendor/lathe/extensions, which the workbench commits. Rolldown's
// cwd is pinned too: its chunk hashes depend on it, and the committed names must not.
export default defineConfig({
  root: import.meta.dirname,
  build: { rolldownOptions: { cwd: import.meta.dirname } },
  plugins: [lathe({ mode: 'app' }), tailwindcss()],
});
