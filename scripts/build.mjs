import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const r = (p) => raiz + p;

export async function construir() {
  const comum = { bundle: true, sourcemap: true, logLevel: 'warning' };
  await build({ ...comum, entryPoints: [r('src/main/main.ts')], outfile: r('dist/main/main.cjs'),
    platform: 'node', format: 'cjs', external: ['electron', '@lydell/node-pty'] });
  await build({ ...comum, entryPoints: [r('src/preload/preload.ts')], outfile: r('dist/preload/preload.cjs'),
    platform: 'node', format: 'cjs', external: ['electron'] });
  await build({ ...comum, entryPoints: [r('src/renderer/app.ts')], outfile: r('dist/renderer/app.js'),
    platform: 'browser', format: 'esm' });
  mkdirSync(r('dist/renderer/fontes'), { recursive: true });
  for (const f of ['index.html', 'tokens.css', 'app.css']) cpSync(r('src/renderer/' + f), r('dist/renderer/' + f));
  cpSync(r('assets'), r('dist/renderer/assets'), { recursive: true });
  cpSync(r('node_modules/@xterm/xterm/css/xterm.css'), r('dist/renderer/xterm.css'));
  for (const peso of [400, 500, 600, 700]) {
    const f = `inter-latin-${peso}-normal.woff2`;
    cpSync(r('node_modules/@fontsource/inter/files/' + f), r('dist/renderer/fontes/' + f));
  }
  cpSync(r('node_modules/@fontsource/inter/LICENSE'), r('dist/renderer/fontes/LICENSE-inter.txt'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await construir();
