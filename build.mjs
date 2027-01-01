// Copies only the public pages into dist/ and bundles the community script.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await mkdir('dist');
for (const p of ['index.html', 'online-classes', 'community']) await cp(p, `dist/${p}`, { recursive: true });
await build({ entryPoints: ['src/community.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: 'dist/community/app.js' });
