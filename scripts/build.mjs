import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const r = (p) => raiz + p;

const comum = { bundle: true, sourcemap: true, logLevel: 'warning' };

export async function construir() {
  await construirMain(r('dist'));
  await construirRenderer(r('dist/renderer'));
}

/** Main e preload. `destino`: pasta absoluta. O teste da ligação (test/ligacao) usa uma temporária. */
export async function construirMain(destino) {
  const d = (p) => destino + '/' + p;
  await build({ ...comum, entryPoints: [r('src/main/main.ts')], outfile: d('main/main.cjs'),
    platform: 'node', format: 'cjs', external: ['electron', '@lydell/node-pty'] });
  cpSync(r('src/main/subagentes/hook.cjs'), d('main/hook.cjs')); // copiado para <userData>/hooks/ ao iniciar
  await build({ ...comum, entryPoints: [r('src/preload/preload.ts')], outfile: d('preload/preload.cjs'),
    platform: 'node', format: 'cjs', external: ['electron'] });
}

/** `destino`: pasta absoluta. O teste da tela (test/tela) usa uma temporária. */
export async function construirRenderer(destino) {
  const d = (p) => destino + '/' + p;
  await build({ ...comum, entryPoints: [r('src/renderer/app.ts')], outfile: d('app.js'),
    platform: 'browser', format: 'esm' });
  mkdirSync(d('fontes'), { recursive: true });
  for (const f of ['index.html', 'tokens.css', 'app.css']) cpSync(r('src/renderer/' + f), d(f));
  cpSync(r('assets'), d('assets'), { recursive: true });
  cpSync(r('node_modules/@xterm/xterm/css/xterm.css'), d('xterm.css'));
  for (const peso of [400, 500, 600, 700]) {
    const f = `inter-latin-${peso}-normal.woff2`;
    cpSync(r('node_modules/@fontsource/inter/files/' + f), d('fontes/' + f));
  }
  cpSync(r('node_modules/@fontsource/inter/LICENSE'), d('fontes/LICENSE-inter.txt'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await construir();
