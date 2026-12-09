# Terminal IA v2 — Etapa A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App Electron novo, do zero: boas-vindas com nome, grade de terminais lado a lado com status, temas, e leitura estruturada de eventos das CLIs.

**Architecture:** main (TypeScript) guarda PTYs, SQLite e leitores de sessão; preload expõe API tipada; renderer em módulos ES sem framework. Todo dado das CLIs vira um `Evento` tipado (`src/shared/eventos.ts`), gravado no SQLite e repassado ao renderer. Nunca se lê o texto da tela como fonte de dado, exceto a detecção de "pergunta pendente" no buffer do `@xterm/headless`.

**Tech Stack:** Electron 43.3.0, TypeScript 7.0.2, esbuild 0.28.2, `@lydell/node-pty` 1.2.0-beta.18, `@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0, `@xterm/headless` 6.0.0, `chokidar` 6.0.0, `@fontsource/inter` 5.3.1, `node:sqlite`, `node --test` (Node 24 executa `.ts` direto).

**Spec:** `docs/superpowers/specs/2026-12-09-terminal-ia-v2-etapa-a-design.md`

## Global Constraints

- Projeto novo na branch órfã `v2`; **nada** do app 0.1.9 é copiado ou lido (código, banco, dados).
- Dados do app em `userData` com nome `terminal-ia-v2` (nunca tocar nos dados do 0.1.9).
- Sem conta, login ou assinatura: só o campo de nome (1–40 caracteres), guardado em `config`.
- Módulos testáveis são puros (sem importar `electron`); testes `.ts` em `test/*.test.ts`, rodando com `node --test test/*.test.ts`.
- Compatível com type stripping do Node 24: sem `enum`, sem parameter properties, `import type` para tipos, imports relativos com extensão `.ts`.
- `tokens.css` é a única fonte de cor/tipografia/forma; CSS dos componentes só usa `var(--…)`, sem hex/rgb literal.
- Acessibilidade: AA (texto 4,5:1, controles 3:1), `:focus-visible`, alvos ≥ 32px, status sempre também em texto, `prefers-reduced-motion`, landmarks, modais com trava e devolução de foco.
- Nenhum texto abaixo de 12px. Fonte Inter embutida (OFL), sem CDN.
- Respostas IPC: `{ ok: true, dados } | { ok: false, erro: string }`.
- Mensagens ao usuário em português; commits em português, terminando com a linha exata `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Verificação manual (teclado, leitor de tela, visual) não é feita por subagentes: vira checklist no relatório.

## Mapa de arquivos

```
package.json  tsconfig.json  .gitignore  scripts/build.mjs  scripts/gerar-icone.mjs
src/shared/{eventos,nome,temas,api}.ts
src/main/{main,db,ipc,pty-manager,status-terminal,clis,bandeja}.ts
src/main/leitores/{claude-jsonl,observador}.ts
src/preload/preload.ts
src/renderer/{index.html,tokens.css,app.css,app.ts,a11y.ts,roteador.ts}
src/renderer/telas/{boas-vindas,terminais,aparencia}.ts
src/renderer/componentes/{lateral,cartao-terminal,modal}.ts
test/*.test.ts   test/fixtures/claude-sessao.jsonl
assets/ias/*.svg (já existem)
```

---

### Task 1: Esqueleto do projeto, build e janela vazia

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `scripts/build.mjs`, `src/main/main.ts`, `src/preload/preload.ts`, `src/renderer/index.html`, `src/renderer/app.ts`, `test/esqueleto.test.ts`

**Interfaces:**
- Produces: `npm run build` (gera `dist/`), `npm start`, `npm test`, `npm run typecheck`; janela com `index.html` e `window.api` ainda vazio.

- [ ] **Step 1: package.json**

```json
{
  "name": "terminal-ia-v2",
  "version": "0.2.0",
  "private": true,
  "type": "module",
  "main": "dist/main/main.cjs",
  "scripts": {
    "build": "node scripts/build.mjs",
    "start": "node scripts/build.mjs && electron .",
    "test": "node --test test/*.test.ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@lydell/node-pty": "1.2.0-beta.18"
  },
  "devDependencies": {
    "@fontsource/inter": "5.3.1",
    "@types/node": "26.6.11",
    "@xterm/addon-fit": "0.11.0",
    "@xterm/headless": "6.0.0",
    "@xterm/xterm": "6.0.0",
    "chokidar": "6.0.0",
    "electron": "43.3.0",
    "esbuild": "0.28.2",
    "typescript": "7.0.2"
  }
}
```

Run `npm install`.

- [ ] **Step 2: tsconfig.json e .gitignore**

```json
{
  "compilerOptions": {
    "target": "ES2023", "module": "ESNext", "moduleResolution": "Bundler",
    "lib": ["ES2023", "DOM", "DOM.Iterable"], "types": ["node"],
    "strict": true, "noEmit": true, "skipLibCheck": true,
    "allowImportingTsExtensions": true, "verbatimModuleSyntax": true,
    "noUncheckedIndexedAccess": true
  },
  "include": ["src", "test", "scripts"]
}
```

`.gitignore`: `node_modules/`, `dist/`, `.superpowers/`, `*.log`.

- [ ] **Step 3: teste que falha (esqueleto)**

`test/esqueleto.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

test('build gera main, preload e renderer', async () => {
  const { construir } = await import('../scripts/build.mjs');
  await construir();
  for (const f of ['dist/main/main.cjs', 'dist/preload/preload.cjs', 'dist/renderer/app.js', 'dist/renderer/index.html']) {
    assert.ok(existsSync(f), f);
  }
});
```
Run `npm test` → FAIL (script ausente).

- [ ] **Step 4: scripts/build.mjs**

```js
import { build } from 'esbuild';
import { cpSync, mkdirSync, existsSync } from 'node:fs';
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
  for (const f of ['inter-latin-400-normal.woff2', 'inter-latin-600-normal.woff2'])
    cpSync(r('node_modules/@fontsource/inter/files/' + f), r('dist/renderer/fontes/' + f));
  cpSync(r('node_modules/@fontsource/inter/LICENSE'), r('dist/renderer/fontes/LICENSE-inter.txt'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await construir();
```
(Se `tokens.css`/`app.css` ainda não existirem nesta tarefa, crie-os vazios; o `if (existsSync)` não é necessário.)

- [ ] **Step 5: janela mínima**

`src/main/main.ts`:
```ts
import { app, BrowserWindow } from 'electron';
import path from 'node:path';

app.setName('terminal-ia-v2');
app.setPath('userData', path.join(app.getPath('appData'), 'terminal-ia-v2'));
if (!app.requestSingleInstanceLock()) app.quit();

function criarJanela() {
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, backgroundColor: '#1e1f23',
    webPreferences: { preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  return win;
}
app.whenReady().then(criarJanela);
app.on('window-all-closed', () => app.quit());
```
`src/preload/preload.ts`: `import { contextBridge } from 'electron'; contextBridge.exposeInMainWorld('api', {});`
`src/renderer/index.html`: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; script-src 'self'"><title>Terminal IA</title><link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="app.css"></head><body><div id="app"></div><script type="module" src="app.js"></script></body></html>`
`src/renderer/app.ts`: `document.getElementById('app')!.textContent = 'Terminal IA';`

- [ ] **Step 6: verificar e commitar**

Run `npm test` → PASS; `npm run typecheck` → sem erros.
```bash
git add -A && git commit -m "feat: esqueleto Electron + TypeScript com build esbuild" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Contrato de eventos

**Files:** Create `src/shared/eventos.ts`, `test/eventos.test.ts`.

**Interfaces — Produces:**
```ts
export type TipoCli = 'claude' | 'codex' | 'gemini' | 'opencode' | 'comum';
export type EstadoTerminal = 'ocupado' | 'ocioso' | 'pergunta' | 'encerrado' | 'indisponivel';
export type Evento =
  | { tipo: 'terminal.estado'; terminalId: string; estado: EstadoTerminal; ts: number }
  | { tipo: 'agente.iniciou'; terminalId: string; agenteId: string; descricao: string; ts: number }
  | { tipo: 'agente.terminou'; terminalId: string; agenteId: string; ts: number }
  | { tipo: 'agente.tokens'; terminalId: string; entrada: number; saida: number; ts: number }
  | { tipo: 'arquivo.alterado'; terminalId: string; caminho: string; ts: number };
export function eventoValido(x: unknown): x is Evento;
export const TIPOS_CLI: TipoCli[];
```

- [ ] **Step 1: teste**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventoValido, TIPOS_CLI } from '../src/shared/eventos.ts';

test('aceita eventos bem formados', () => {
  assert.ok(eventoValido({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocioso', ts: 1 }));
  assert.ok(eventoValido({ tipo: 'agente.tokens', terminalId: 't1', entrada: 10, saida: 5, ts: 1 }));
  assert.ok(eventoValido({ tipo: 'agente.iniciou', terminalId: 't1', agenteId: 'a', descricao: 'x', ts: 1 }));
});
test('rejeita formato errado', () => {
  assert.equal(eventoValido(null), false);
  assert.equal(eventoValido({ tipo: 'terminal.estado', terminalId: 't1', estado: 'dormindo', ts: 1 }), false);
  assert.equal(eventoValido({ tipo: 'agente.tokens', terminalId: 't1', entrada: '10', saida: 5, ts: 1 }), false);
  assert.equal(eventoValido({ tipo: 'inventado', terminalId: 't1', ts: 1 }), false);
});
test('tipos de CLI conhecidos', () => {
  assert.deepEqual(TIPOS_CLI, ['claude', 'codex', 'gemini', 'opencode', 'comum']);
});
```
Run → FAIL.

- [ ] **Step 2: implementação** — tipos acima mais:

```ts
const ESTADOS = ['ocupado', 'ocioso', 'pergunta', 'encerrado', 'indisponivel'];
const str = (v: unknown) => typeof v === 'string' && v.length > 0;
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

export function eventoValido(x: unknown): x is Evento {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  if (!str(e.terminalId) || !num(e.ts)) return false;
  switch (e.tipo) {
    case 'terminal.estado': return typeof e.estado === 'string' && ESTADOS.includes(e.estado);
    case 'agente.iniciou': return str(e.agenteId) && typeof e.descricao === 'string';
    case 'agente.terminou': return str(e.agenteId);
    case 'agente.tokens': return num(e.entrada) && num(e.saida);
    case 'arquivo.alterado': return str(e.caminho);
    default: return false;
  }
}
```

- [ ] **Step 3:** `npm test` → PASS. Commit `feat: contrato tipado de eventos`.

---

### Task 3: Banco SQLite

**Files:** Create `src/main/db.ts`, `test/db.test.ts`.

**Interfaces — Produces:**
```ts
export interface Projeto { id: number; caminho: string; nome: string; ultimoUso: number }
export interface TerminalReg { id: string; projetoId: number; tipo: TipoCli; titulo: string; criadoEm: number }
export class Banco {
  constructor(caminho: string);                         // ':memory:' nos testes
  obterConfig<T>(chave: string, padrao: T): T;
  salvarConfig(chave: string, valor: unknown): void;
  adicionarProjeto(caminho: string, agora?: number): Projeto;   // upsert por caminho
  listarProjetos(): Projeto[];                           // mais recente primeiro
  removerProjeto(id: number): void;
  criarTerminal(r: { id: string; projetoId: number; tipo: TipoCli; titulo: string }, agora?: number): TerminalReg;
  listarTerminais(projetoId: number): TerminalReg[];
  removerTerminal(id: string): void;
  gravarEvento(e: Evento): void;
  listarEventos(terminalId: string, limite?: number): Evento[];
  fechar(): void;
}
export const VERSAO_SCHEMA = 1;
```

- [ ] **Step 1: testes**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';

test('config usa padrão e persiste JSON', () => {
  const b = new Banco(':memory:');
  assert.equal(b.obterConfig('usuario.nome', ''), '');
  b.salvarConfig('usuario.nome', 'Ana Souza');
  assert.equal(b.obterConfig('usuario.nome', ''), 'Ana Souza');
  b.salvarConfig('tema', { id: 'grafite' });
  assert.deepEqual(b.obterConfig('tema', null), { id: 'grafite' });
});
test('projetos: upsert por caminho, nome da pasta, ordem por uso', () => {
  const b = new Banco(':memory:');
  const a = b.adicionarProjeto('C:\\dev\\api-pedidos', 100);
  b.adicionarProjeto('/home/x/app-mobile', 200);
  assert.equal(a.nome, 'api-pedidos');
  b.adicionarProjeto('C:\\dev\\api-pedidos', 300);
  const l = b.listarProjetos();
  assert.equal(l.length, 2);
  assert.equal(l[0]!.nome, 'api-pedidos');
  assert.equal(l[1]!.nome, 'app-mobile');
});
test('terminais e remoção em cascata', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  assert.equal(b.listarTerminais(p.id).length, 1);
  b.gravarEvento({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocupado', ts: 5 });
  assert.equal(b.listarEventos('t1').length, 1);
  b.removerProjeto(p.id);
  assert.equal(b.listarTerminais(p.id).length, 0);
});
test('eventos voltam validados e na ordem', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'comum', titulo: 't' });
  b.gravarEvento({ tipo: 'agente.tokens', terminalId: 't1', entrada: 1, saida: 2, ts: 1 });
  b.gravarEvento({ tipo: 'agente.tokens', terminalId: 't1', entrada: 3, saida: 4, ts: 2 });
  const ev = b.listarEventos('t1');
  assert.deepEqual(ev.map((e) => e.ts), [1, 2]);
});
test('schema versionado', () => {
  const b = new Banco(':memory:');
  assert.equal(VERSAO_SCHEMA, 1);
  b.fechar();
});
```

- [ ] **Step 2: implementação** com `DatabaseSync` de `node:sqlite`. Pontos obrigatórios:
  - `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;`
  - `migrar()`: lê `PRAGMA user_version`; se `< 1`, cria `config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL)`, `projetos(id INTEGER PRIMARY KEY AUTOINCREMENT, caminho TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, ultimo_uso INTEGER NOT NULL)`, `terminais(id TEXT PRIMARY KEY, projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, tipo TEXT NOT NULL, titulo TEXT NOT NULL, criado_em INTEGER NOT NULL)`, `eventos(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, terminal_id TEXT NOT NULL REFERENCES terminais(id) ON DELETE CASCADE, tipo TEXT NOT NULL, payload_json TEXT NOT NULL)` + índice `eventos(terminal_id, ts)`; depois `PRAGMA user_version = 1`.
  - `obterConfig`: `JSON.parse` do valor; ausente ou JSON inválido → `padrao`.
  - nome do projeto: último segmento de `caminho.split(/[\\/]/)` não vazio.
  - `adicionarProjeto`: `INSERT … ON CONFLICT(caminho) DO UPDATE SET ultimo_uso = excluded.ultimo_uso`, devolve o registro.
  - `listarEventos`: `ORDER BY ts, id`, `LIMIT` (padrão 500), descarta linhas cujo `JSON.parse` não passa em `eventoValido`.
  - `gravarEvento`: payload = evento sem `tipo`, `terminalId`, `ts` serializado; reconstruir os campos em `listarEventos`.

- [ ] **Step 3:** `npm test` → PASS; `npm run typecheck`. Commit `feat: banco SQLite com migração, config, projetos, terminais e eventos`.

---

### Task 4: Nome do usuário e iniciais

**Files:** Create `src/shared/nome.ts`, `test/nome.test.ts`.

**Interfaces — Produces:**
```ts
export type ResultadoNome = { ok: true; nome: string } | { ok: false; erro: string };
export function validarNome(bruto: string): ResultadoNome;   // trim, colapsa espaços, 1–40 chars
export function iniciais(nome: string): string;              // até 2 letras, maiúsculas
export function saudacao(nome: string, hora: number): string; // "Bom dia, Ana"
```

- [ ] **Step 1: testes**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarNome, iniciais, saudacao } from '../src/shared/nome.ts';

test('validarNome', () => {
  assert.deepEqual(validarNome('  Ana   Souza '), { ok: true, nome: 'Ana Souza' });
  assert.equal(validarNome('   ').ok, false);
  assert.equal(validarNome('a'.repeat(41)).ok, false);
  assert.equal(validarNome('a'.repeat(40)).ok, true);
});
test('iniciais', () => {
  assert.equal(iniciais('Matheus Machado'), 'MM');
  assert.equal(iniciais('ana'), 'AN');
  assert.equal(iniciais('Maria da Silva Santos'), 'MS');
  assert.equal(iniciais('é'), 'É');
});
test('saudacao por hora', () => {
  assert.equal(saudacao('Ana Souza', 8), 'Bom dia, Ana');
  assert.equal(saudacao('Ana Souza', 14), 'Boa tarde, Ana');
  assert.equal(saudacao('Ana Souza', 21), 'Boa noite, Ana');
  assert.equal(saudacao('Ana Souza', 3), 'Boa noite, Ana');
});
```
- [ ] **Step 2: implementar** (erro: "Digite seu nome." / "O nome pode ter no máximo 40 caracteres."; iniciais: 1 palavra → 2 primeiras letras; 2+ palavras → primeira letra da primeira e da última; usar `Array.from` para letras Unicode; saudação: 5–11 dia, 12–17 tarde, resto noite, usa a primeira palavra).
- [ ] **Step 3:** testes PASS. Commit `feat: validação do nome, iniciais e saudação`.

---

### Task 5: Temas e contraste

**Files:** Create `src/shared/temas.ts`, `test/temas.test.ts`.

**Interfaces — Produces:**
```ts
export interface Tema { id: string; nome: string; escuro: boolean; autor: string;
  fundo: string; painel: string; principal: string; borda: string; bordaCampo: string;
  texto: string; suave: string; acento: string; acentoTexto: string; sobreAcento: string;
  verde: string; amarelo: string; vermelho: string }
export const TEMAS: Tema[];                      // 10 embutidos, 'grafite' primeiro
export function razaoContraste(a: string, b: string): number;
export function validarTema(json: unknown): { ok: true; tema: Tema } | { ok: false; erro: string };
export function achados(t: Tema): string[];      // lista de pares que reprovam AA (vazia = ok)
```

- [ ] **Step 1: testes**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMAS, razaoContraste, validarTema, achados } from '../src/shared/temas.ts';

test('razaoContraste conhecida', () => {
  assert.ok(Math.abs(razaoContraste('#000000', '#ffffff') - 21) < 0.01);
  assert.ok(Math.abs(razaoContraste('#777777', '#ffffff') - 4.48) < 0.05);
});
test('10 temas embutidos, ids únicos, grafite primeiro', () => {
  assert.equal(TEMAS.length, 10);
  assert.equal(new Set(TEMAS.map((t) => t.id)).size, 10);
  assert.equal(TEMAS[0]!.id, 'grafite');
  assert.ok(TEMAS.some((t) => !t.escuro) && TEMAS.some((t) => t.escuro));
});
for (const t of TEMAS) {
  test(`contraste AA no tema ${t.id}`, () => assert.deepEqual(achados(t), []));
}
test('validarTema aceita um tema completo e rejeita hex inválido ou campo ausente', () => {
  assert.equal(validarTema({ ...TEMAS[0]!, id: 'meu' }).ok, true);
  assert.equal(validarTema({ ...TEMAS[0]!, acento: 'azul' }).ok, false);
  const { fundo: _f, ...semFundo } = TEMAS[0]!;
  assert.equal(validarTema(semFundo).ok, false);
  assert.equal(validarTema('x').ok, false);
});
test('validarTema reprova tema importado com contraste ruim', () => {
  const r = validarTema({ ...TEMAS[0]!, id: 'ruim', texto: '#3a3b40' });
  assert.equal(r.ok, false);
});
```

- [ ] **Step 2: implementação.** `achados(t)` verifica: `texto`, `suave`, `acentoTexto`, `verde`, `amarelo`, `vermelho` contra `painel` **e** `principal` (≥ 4,5); `sobreAcento` contra `acento` (≥ 4,5); `bordaCampo` contra `painel` e `principal` (≥ 3). `validarTema` exige `id` (`/^[a-z0-9-]{2,32}$/`), `nome` (1–40), `autor` string, `escuro` boolean, todas as demais chaves em `#rrggbb`, e então exige `achados(t).length === 0` (senão `erro` lista os pares). Luminância WCAG padrão.

  Valores dos 10 temas (todos já verificados em AA; `autor` = origem da paleta):

  | id | nome | escuro | fundo | painel | principal | borda | bordaCampo | texto | suave | acento | acentoTexto | sobreAcento | verde | amarelo | vermelho |
  |---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
  | grafite | Grafite | sim | #1e1f23 | #2c2d31 | #323338 | #4a4c53 | #7d818c | #f2f3f5 | #c4c7ce | #5865f2 | #a5adff | #ffffff | #4ade80 | #fbbf24 | #f87171 |
  | claro | Claro | não | #f2f3f5 | #ffffff | #f7f8fa | #c9ccd3 | #8a8f98 | #1c1d21 | #4a4d55 | #4752c4 | #3a45b8 | #ffffff | #15803d | #a16207 | #b91c1c |
  | dracula | Dracula | sim | #21222c | #282a36 | #2f3141 | #44475a | #7b88b8 | #f8f8f2 | #c9cce0 | #bd93f9 | #d6bcff | #1b1330 | #4ade80 | #fbbf24 | #f87171 |
  | nord | Nord | sim | #2b303b | #2e3440 | #3b4252 | #4c566a | #8794b0 | #eceff4 | #c8d0de | #88c0d0 | #8fbcbb | #10202a | #4ade80 | #fbbf24 | #fca5a5 |
  | tokyo-night | Tokyo Night | sim | #16161e | #1a1b26 | #24283b | #3b4261 | #6f79a8 | #c0caf5 | #a9b1d6 | #7aa2f7 | #9bb8ff | #0d1330 | #4ade80 | #fbbf24 | #f87171 |
  | catppuccin-mocha | Catppuccin Mocha | sim | #181825 | #1e1e2e | #313244 | #45475a | #8088a8 | #cdd6f4 | #bac2de | #cba6f7 | #d9bfff | #1a1030 | #4ade80 | #fbbf24 | #f87171 |
  | one-dark | One Dark | sim | #21252b | #282c34 | #2c313a | #3e4451 | #7a8294 | #e6e9ef | #b6bdca | #61afef | #8cc4f5 | #0a1a2a | #4ade80 | #fbbf24 | #f87171 |
  | gruvbox-dark | Gruvbox Dark | sim | #1d2021 | #282828 | #32302f | #504945 | #9a8c7e | #ebdbb2 | #bdae93 | #fabd2f | #fabd2f | #1d1500 | #4ade80 | #fbbf24 | #f87171 |
  | solarized-light | Solarized Light | não | #eee8d5 | #fdf6e3 | #f5efdc | #d3cbb0 | #7a8a8d | #073642 | #4a5f66 | #1f6fa8 | #17608f | #ffffff | #166534 | #854d0e | #b91c1c |
  | github-light | GitHub Light | não | #f6f8fa | #ffffff | #f6f8fa | #d0d7de | #6e7781 | #1f2328 | #4a525b | #0969da | #0550ae | #ffffff | #15803d | #a16207 | #b91c1c |

  Se `achados` apontar algum par em algum tema, ajuste **só** o valor reprovado (escurecer em tema claro, clarear em escuro) até passar e registre no relatório.
- [ ] **Step 3:** testes PASS. Commit `feat: 10 temas embutidos com validação de contraste AA`.

---

### Task 6: Status do terminal (headless)

**Files:** Create `src/main/status-terminal.ts`, `test/status-terminal.test.ts`.

**Interfaces — Produces:**
```ts
export class StatusTerminal {
  constructor(cols: number, rows: number, agora?: () => number, silencioMs?: number); // padrão Date.now, 2500
  escrever(dados: string): Promise<void>;
  redimensionar(cols: number, rows: number): void;
  estado(): 'ocupado' | 'ocioso' | 'pergunta';
  linhasVisiveis(): string[];            // texto sem escapes, sem linhas vazias à direita
  liberar(): void;
}
export function pareceUmaPergunta(linhas: string[]): boolean;
```
Regra: `pergunta` se as últimas 6 linhas não vazias casam `/\(y\/n\)|\[y\/n\]|Do you want to|Allow this|Permitir\?|Press enter to continue/i`; senão `ocupado` se `agora() - ultimaEscrita < silencioMs`; senão `ocioso`.

- [ ] **Step 1: testes** (relógio injetado):

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StatusTerminal, pareceUmaPergunta } from '../src/main/status-terminal.ts';

test('ocupado logo após saída e ocioso após o silêncio', async () => {
  let t = 1000;
  const s = new StatusTerminal(80, 24, () => t, 2500);
  await s.escrever('compilando...\r\n');
  assert.equal(s.estado(), 'ocupado');
  t += 2501;
  assert.equal(s.estado(), 'ocioso');
  s.liberar();
});
test('remove códigos de escape do texto', async () => {
  const s = new StatusTerminal(80, 24, () => 0);
  await s.escrever('\x1b[31mvermelho\x1b[0m ok\r\n');
  assert.ok(s.linhasVisiveis().includes('vermelho ok'));
  s.liberar();
});
test('detecta pergunta pendente', async () => {
  let t = 0;
  const s = new StatusTerminal(80, 24, () => t, 2500);
  await s.escrever('Do you want to proceed? (y/n)');
  t += 10_000;
  assert.equal(s.estado(), 'pergunta');
  s.liberar();
});
test('pareceUmaPergunta', () => {
  assert.equal(pareceUmaPergunta(['ok', 'Allow this command?']), true);
  assert.equal(pareceUmaPergunta(['tudo certo']), false);
});
```
- [ ] **Step 2: implementação.** `import xterm from '@xterm/headless'; const { Terminal } = xterm;` `new Terminal({ cols, rows, allowProposedApi: true, scrollback: 200 })`. `escrever` resolve no callback de `term.write(dados, cb)` e registra `ultima = agora()`. `linhasVisiveis` percorre `term.buffer.active` de `0` a `length-1` usando `getLine(i)?.translateToString(true)`, e remove linhas vazias do fim.
- [ ] **Step 3:** testes PASS. Commit `feat: detector de estado do terminal com buffer headless`.

---

### Task 7: Leitor de logs do Claude Code

**Files:** Create `src/main/leitores/claude-jsonl.ts`, `src/main/leitores/observador.ts`, `test/claude-jsonl.test.ts`, `test/fixtures/claude-sessao.jsonl`.

**Interfaces — Produces:**
```ts
export function pastaDeSessoes(cwd: string, home?: string): string;  // ~/.claude/projects/<cwd com não alfanuméricos → '-'>
export function interpretarLinha(linha: string, terminalId: string, ts?: number): Evento[]; // tolerante: lixo → []
export class ObservadorSessoes {
  constructor(opcoes: { terminalId: string; cwd: string; home?: string; aoEvento: (e: Evento) => void });
  iniciar(): void;       // chokidar na pasta, lê só linhas novas (offset por arquivo), ignora o histórico anterior ao início
  parar(): Promise<void>;
}
```
Regras de `interpretarLinha` (formato JSONL do Claude Code; campos ausentes são ignorados, nunca lançam):
- `type: 'assistant'` com `message.usage.{input_tokens,output_tokens}` numéricos → `agente.tokens` (entrada = `input_tokens`, saída = `output_tokens`).
- Em `message.content[]`, bloco `type: 'tool_use'` com `name` `Task` ou `Agent` → `agente.iniciou` (`agenteId` = `id` do bloco, `descricao` = `input.description` ou `input.subagent_type` ou `''`).
- `type: 'user'` com `message.content[]` bloco `type: 'tool_result'` → `agente.terminou` (`agenteId` = `tool_use_id`) **somente** se o `agenteId` foi visto antes como iniciado; para manter `interpretarLinha` puro, ela emite `agente.terminou` para todo `tool_result` e o `ObservadorSessoes` filtra pelos ids iniciados.
- Bloco `tool_use` de `Edit`, `Write`, `MultiEdit`, `NotebookEdit` com `input.file_path` string → `arquivo.alterado`.
- `ts`: `Date.parse(linha.timestamp)` se válido, senão o parâmetro, senão `Date.now()`.

- [ ] **Step 1: fixture `test/fixtures/claude-sessao.jsonl`** (uma linha JSON por linha):

```
{"type":"assistant","timestamp":"2026-12-09T16:00:00.000Z","message":{"usage":{"input_tokens":120,"output_tokens":45},"content":[{"type":"text","text":"Vou dividir o trabalho."},{"type":"tool_use","id":"toolu_A","name":"Task","input":{"description":"Escrever testes","subagent_type":"general-purpose"}}]}}
{"type":"assistant","timestamp":"2026-12-09T16:00:05.000Z","message":{"usage":{"input_tokens":10,"output_tokens":5},"content":[{"type":"tool_use","id":"toolu_B","name":"Edit","input":{"file_path":"src/routes/pedidos.py"}}]}}
{"type":"user","timestamp":"2026-12-09T16:01:00.000Z","message":{"content":[{"type":"tool_result","tool_use_id":"toolu_A","content":"ok"}]}}
linha-que-nao-e-json
{"type":"summary","summary":"x"}
```

- [ ] **Step 2: testes**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { interpretarLinha, pastaDeSessoes } from '../src/main/leitores/claude-jsonl.ts';

const linhas = readFileSync(new URL('./fixtures/claude-sessao.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
const ev = (i: number) => interpretarLinha(linhas[i]!, 't1');

test('tokens e início de subagente', () => {
  const e = ev(0);
  assert.ok(e.some((x) => x.tipo === 'agente.tokens' && x.entrada === 120 && x.saida === 45));
  assert.ok(e.some((x) => x.tipo === 'agente.iniciou' && x.agenteId === 'toolu_A' && x.descricao === 'Escrever testes'));
});
test('arquivo alterado', () => {
  assert.ok(ev(1).some((x) => x.tipo === 'arquivo.alterado' && x.caminho === 'src/routes/pedidos.py'));
});
test('fim do subagente por tool_result', () => {
  assert.deepEqual(ev(2).map((x) => x.tipo), ['agente.terminou']);
});
test('lixo e tipos desconhecidos não lançam', () => {
  assert.deepEqual(ev(3), []);
  assert.deepEqual(ev(4), []);
  assert.deepEqual(interpretarLinha('{"type":"assistant","message":{"usage":{"input_tokens":"x"}}}', 't1'), []);
});
test('timestamp da linha vira ts', () => {
  assert.equal(ev(0)[0]!.ts, Date.parse('2026-12-09T16:00:00.000Z'));
});
test('pastaDeSessoes', () => {
  assert.equal(pastaDeSessoes('C:\\dev\\api-pedidos', 'C:\\Users\\x').replaceAll('\\', '/'), 'C:/Users/x/.claude/projects/C--dev-api-pedidos');
});
```

- [ ] **Step 3: implementar** `claude-jsonl.ts` (puro) e `observador.ts`: `chokidar.watch(pasta, { ignoreInitial: false, depth: 3 })`; ao iniciar, para cada `.jsonl` existente registrar `offset = tamanho atual` (ignora histórico); em `add` de arquivo novo `offset = 0`; em `change` ler de `offset` até o fim com `fs.createReadStream({start})`, quebrar em linhas completas (guardar resto parcial), interpretar e chamar `aoEvento`; manter `Set` de `agenteId` iniciados e só repassar `agente.terminou` conhecidos. Pasta inexistente: tentar de novo a cada 5 s até existir (a CLI cria a pasta no primeiro uso); `parar()` fecha o watcher e o timer. Observador sem teste automatizado de FS (coberto por `interpretarLinha`); registrar isso no relatório.
- [ ] **Step 4:** testes PASS. Commit `feat: leitor estruturado dos logs do Claude Code`.

---

### Task 8: Detecção de CLIs, PTY, IPC e bandeja

**Files:** Create `src/shared/api.ts`, `src/main/clis.ts`, `src/main/pty-manager.ts`, `src/main/ipc.ts`, `src/main/bandeja.ts`, `scripts/gerar-icone.mjs`; modify `src/main/main.ts`, `src/preload/preload.ts`; Test `test/clis.test.ts`.

**Interfaces — Produces (`src/shared/api.ts`):**
```ts
export type Resp<T> = { ok: true; dados: T } | { ok: false; erro: string };
export interface CliInfo { tipo: TipoCli; nome: string; caminho: string | null }
export interface Api {
  config: { obter<T>(chave: string, padrao: T): Promise<T>; salvar(chave: string, valor: unknown): Promise<Resp<null>> };
  projetos: { escolher(): Promise<Resp<Projeto | null>>; adicionar(caminho: string): Promise<Resp<Projeto>>;
              listar(): Promise<Projeto[]>; remover(id: number): Promise<Resp<null>> };
  clis: { detectar(): Promise<CliInfo[]> };
  terminais: { criar(projetoId: number, tipo: TipoCli): Promise<Resp<TerminalReg>>; listar(projetoId: number): Promise<TerminalReg[]>;
               escrever(id: string, dados: string): void; redimensionar(id: string, cols: number, rows: number): void;
               fechar(id: string): Promise<Resp<null>>; reproduzir(id: string): Promise<string> };
  aoEvento(cb: (e: Evento) => void): () => void;
  aoDados(cb: (id: string, dados: string) => void): () => void;
}
declare global { interface Window { api: Api } }
```
(`Projeto`, `TerminalReg` vêm de `db.ts` via `import type`; `reproduzir` devolve o texto acumulado recente do terminal, até 200 KB, para reidratar a tela ao reabrir a janela.)

- [ ] **Step 1: teste de `clis.ts`**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { acharNoPath, comandoPadrao } from '../src/main/clis.ts';

test('acharNoPath encontra executável pelo PATH e PATHEXT', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'cli-'));
  writeFileSync(path.join(d, 'claude.cmd'), '');
  const r = acharNoPath('claude', { PATH: d, PATHEXT: '.EXE;.CMD' }, 'win32');
  assert.equal(r, path.join(d, 'claude.cmd'));
  assert.equal(acharNoPath('codex', { PATH: d, PATHEXT: '.EXE;.CMD' }, 'win32'), null);
});
test('comandoPadrao do terminal comum por plataforma', () => {
  assert.equal(comandoPadrao('comum', 'win32', {}), 'powershell.exe');
  assert.equal(comandoPadrao('comum', 'linux', { SHELL: '/bin/zsh' }), '/bin/zsh');
  assert.equal(comandoPadrao('claude', 'win32', {}), 'claude');
});
```
- [ ] **Step 2: `clis.ts`** — `acharNoPath(nome, env, plataforma)` percorre `PATH` (separador `;` no win32, `:` senão), tentando `nome` e `nome+ext` para cada ext de `PATHEXT` (win32); `comandoPadrao`; `detectarClis(env = process.env)` devolve `CliInfo[]` para `claude` ("Claude Code"), `codex` ("Codex"), `gemini` ("Gemini CLI"), `opencode` ("OpenCode").
- [ ] **Step 3: `pty-manager.ts`** (sem teste unitário: depende de binário nativo) — `GerenciadorPty` com `criar({id, tipo, cwd, cols, rows})` usando `@lydell/node-pty` `spawn(comando, [], { name: 'xterm-256color', cwd, cols, rows, env: process.env })`; mantém por terminal: o pty, um `StatusTerminal`, um buffer circular de até 200 KB do texto recente (para `reproduzir`) e, se `tipo === 'claude'`, um `ObservadorSessoes`. Em `onData`: acrescenta ao buffer, `status.escrever`, chama `aoDados(id, dados)`. A cada 500 ms compara `status.estado()` com o último emitido e emite `terminal.estado` só quando muda; `onExit` emite `terminal.estado` com `encerrado`. Falha do `spawn` → emitir `indisponivel` e não lançar. Métodos: `escrever`, `redimensionar` (pty e status), `fechar`, `reproduzir`, `quantosVivos()`, `encerrarTodos()`. Callbacks `aoEvento(e)` e `aoDados(id, dados)` injetados no construtor.
- [ ] **Step 4: `ipc.ts`** — `registrarIpc(banco, gerenciador, janela)`: `ipcMain.handle` para cada canal de `Api` (`config:obter`, `config:salvar`, `projeto:escolher` com `dialog.showOpenDialog({properties:['openDirectory']})`, `projeto:adicionar` que valida com `fs.statSync(caminho).isDirectory()`, `projeto:listar`, `projeto:remover`, `cli:detectar`, `terminal:criar`, `terminal:listar`, `terminal:fechar`, `terminal:reproduzir`) e `ipcMain.on` para `terminal:escrever` / `terminal:redimensionar`. Todo handler com `try/catch` devolvendo `{ok:false, erro: mensagem em português}`. Em `terminal:criar`: título `"<n> · <Nome da CLI>"` (n = quantidade atual + 1), cria o registro no banco, `gerenciador.criar`. Eventos do gerenciador: `banco.gravarEvento(e)` (ignorar falha) e `janela.webContents.send('evento', e)`; dados: `send('terminal:dados', id, dados)`.
- [ ] **Step 5: `preload.ts`** — `contextBridge.exposeInMainWorld('api', {...})` implementando `Api` com `ipcRenderer.invoke/send/on`; `aoEvento` e `aoDados` devolvem função que remove o listener.
- [ ] **Step 6: bandeja** — `scripts/gerar-icone.mjs` grava `assets/tray.png` (32×32, quadrado arredondado `#5865f2`) montando o PNG com `zlib.deflateSync` e CRC32 manual (sem dependência); `bandeja.ts` cria `Tray(nativeImage.createFromPath(...))` com menu "Abrir Terminal IA" e "Sair" (esta chama `gerenciador.encerrarTodos()` e `app.exit()`); clique no ícone reabre a janela. `main.ts`: no evento `close` da janela, se `gerenciador.quantosVivos() > 0` e não está saindo de fato → `event.preventDefault(); win.hide()` e mostrar notificação "Os terminais continuam rodando em segundo plano."; senão sai. Adicionar `assets/tray.png` à cópia do build (`assets` já é copiado inteiro).
- [ ] **Step 7:** `npm test`, `npm run typecheck`, `npm run build` sem erros. Commit `feat: detecção de CLIs, PTY com status, IPC tipado e bandeja`.

---

### Task 9: Base visual, layout e navegação

**Files:** Create `src/renderer/tokens.css`, `src/renderer/app.css`, `src/renderer/a11y.ts`, `src/renderer/roteador.ts`, `src/renderer/componentes/lateral.ts`, `src/renderer/componentes/modal.ts`, `src/renderer/tema.ts`, `test/html-acessibilidade.test.ts`, `test/css-tokens.test.ts`; modify `src/renderer/index.html`, `src/renderer/app.ts`.

**Interfaces — Produces:**
```ts
// a11y.ts
export const SELETOR_FOCAVEL: string;
export function destinoDoTab(focaveis: HTMLElement[] | {id?:string}[], ativo: unknown, voltando: boolean): number; // índice
export function indiceDaTecla(tecla: string, indice: number, total: number): number | null; // setas/Home/End
// tema.ts
export function aplicarTema(t: Tema): void;      // grava cada token em document.documentElement.style (--fundo, --painel, ...)
// roteador.ts
export type Tela = 'inicio' | 'terminais' | 'aparencia' | 'orquestrar' | 'memoria' | 'permissoes' | 'clis' | 'uso';
export function irPara(tela: Tela): void; export function aoMudarTela(cb: (t: Tela) => void): void;
// modal.ts
export function abrirModal(opts: { titulo: string; corpo: HTMLElement; acoes: { rotulo: string; primaria?: boolean; aoClicar: () => void }[] }): Promise<void>;
```

- [ ] **Step 1: `tokens.css`** — `@font-face` Inter 400 e 600 (`fontes/…woff2`, `font-display: swap`); `:root` com os tokens do tema Grafite (`--fundo --painel --principal --borda --borda-campo --texto --suave --acento --acento-texto --sobre-acento --verde --amarelo --vermelho`), mais `--acento-suave: color-mix(in srgb, var(--acento) 18%, transparent)`, `--fonte-ui: 'Inter', system-ui, sans-serif`, `--fonte-mono: 'Cascadia Mono', Consolas, monospace`, escala `--fs-xs:12px --fs-sm:13px --fs-md:14px --fs-base:16px --fs-lg:20px --fs-xl:28px`, `--raio:10px --raio-btn:8px`, `--alvo-min:32px`, `--foco-anel: 2px solid var(--acento-texto)`, `--largura-lateral: 260px`; bloco `@media (prefers-reduced-motion: reduce) { *,*::before,*::after { animation-duration:.001ms !important; transition-duration:.001ms !important } }`.
- [ ] **Step 2: teste de tokens/CSS** (`test/css-tokens.test.ts`): lê `src/renderer/*.css`; (a) `app.css` não contém `#[0-9a-f]{3,8}\b` nem `rgb(`; (b) todo `var(--x)` usado em `app.css` está definido em `tokens.css` ou localmente; (c) nenhum `font-size` literal abaixo de 12px (`/font-size:\s*(\d+(\.\d+)?)px/`) em nenhum CSS; (d) `tokens.css` define as 13 cores de tema. Run → FAIL antes do CSS.
- [ ] **Step 3: `index.html`** — estrutura: link "Pular para o conteúdo" (`a.pular href="#principal"`), `<div id="app">` com `<aside id="lateral" aria-label="Navegação">`, `<main id="principal" tabindex="-1">`, `<div id="avisos" role="status" aria-live="polite" aria-atomic="false">`, `<div id="modal-fundo" hidden>` com `<div id="modal" role="dialog" aria-modal="true" aria-labelledby="modal-titulo" tabindex="-1">`. `lang="pt-BR"`. Manter a CSP da Task 1.
- [ ] **Step 4: teste HTML** (`test/html-acessibilidade.test.ts`): o HTML contém `lang="pt-BR"`, skip link para `#principal`, `<main`, `<aside` com `aria-label`, `role="status"`, `role="dialog"` com `aria-modal="true"` e `aria-labelledby`, nenhum `<img` sem `alt`, nenhum `<button` sem texto/`aria-label` (checagem por regex sobre o HTML estático).
- [ ] **Step 5: `a11y.ts`** com teste em `test/a11y.test.ts`: `indiceDaTecla('ArrowRight', 2, 3) === 0` (circular), `'ArrowLeft'` de 0 → `total-1`, `'Home'` → 0, `'End'` → `total-1`, outra tecla → `null`; `destinoDoTab`: de último focável avançando → 0; do primeiro voltando → último; foco fora da lista → 0 (avançando) ou último (voltando).
- [ ] **Step 6: componentes** — `modal.ts`: abre `#modal-fundo`, guarda `document.activeElement`, foca o primeiro campo/botão, instala **uma vez** keydown no `document` (age só se o modal está aberto): `Escape` fecha, `Tab` usa `destinoDoTab`; ao fechar devolve o foco ao gatilho (se desconectado, procura `[data-foco="<valor>"]`). `lateral.ts`: monta a barra — logo e "Terminal IA", item Início, seção "PROJETOS (PASTAS)" (lista com contador de terminais; botão "Abrir pasta…"), seção "EM <projeto>" com Terminais e os itens Orquestrar, Memória e conhecimento, Permissões (marcados com o texto "em breve" e `aria-disabled="true"`), seção "MINHA CONTA" com CLIs e modelos e Uso e custos (idem "em breve") e Aparência e temas (ativo), e no rodapé o avatar (iniciais) + nome (`nome` + texto "Perfil local"). Cada item é um `<button>`/`<a>` real com `aria-current="page"` no ativo. `roteador.ts`: mostra a tela e move o foco para `#principal`. `app.ts`: ao iniciar, `await api.config.obter('tema', 'grafite')` → `aplicarTema`; `nome = await api.config.obter('usuario.nome', '')`; se vazio → tela `inicio` em modo boas-vindas, senão `terminais`.
- [ ] **Step 7: `app.css`** — layout em grid `var(--largura-lateral) 1fr`, lateral com fundo `--fundo`, principal `--principal`, cartões `--painel` com borda `--borda`, botões (`.btn`, `.btn-primario` com `--acento`/`--sobre-acento`, `.btn-ghost`), campos com borda `--borda-campo`, `:where(a,button,input,select,textarea,[tabindex]):focus-visible { outline: var(--foco-anel); outline-offset: 2px }`, `.so-leitor`, `.pular`, alvos `min-height: var(--alvo-min)`, estados de item (`[aria-current="page"]`, `[aria-disabled="true"]` com cor `--suave`, sem opacity para texto), avatar circular.
- [ ] **Step 8:** `npm test` (HTML, CSS, a11y) PASS; `npm run build`. Commit `feat: tokens, layout, navegação e utilitários de acessibilidade`.

---

### Task 10: Tela de boas-vindas (com nome)

**Files:** Create `src/renderer/telas/boas-vindas.ts`; modify `src/renderer/app.css`, `src/renderer/app.ts`.

**Interfaces — Consumes:** `validarNome` (Task 4), `window.api.config`, `window.api.clis`, `window.api.projetos`, `irPara`. **Produces:** `montarBoasVindas(raiz: HTMLElement, aoConcluir: () => void): void`.

- [ ] **Step 1:** Conteúdo da tela, em um `<section aria-labelledby="bv-titulo">` centralizado (largura máx. 640px): logo, `<h1 id="bv-titulo">Bem-vindo ao Terminal IA</h1>`, subtítulo "Suas CLIs de IA, terminais reais e o contexto do projeto num só lugar."
  1. **Cartão "Como devemos chamar você?"** no topo: `<label for="bv-nome">Seu nome</label>` + `<input id="bv-nome" autocomplete="name" maxlength="40">` + botão "Continuar"; erro de `validarNome` em `<p id="bv-nome-erro" role="alert">` e `aria-describedby`/`aria-invalid` no campo. Ao salvar com sucesso: `api.config.salvar('usuario.nome', nome)`, atualizar a lateral e liberar o cartão 2 e 3 (antes disso ficam com `aria-disabled` e opacidade só no cartão, o texto continua legível).
  2. **Cartão "CLIs encontradas no seu computador"** com os quatro logos (`assets/<tipo>.svg`… **atenção**: os arquivos são `assets/ias/claude.svg`, `codex.svg`, `gemini.svg`, `opencode.svg`; `alt=""` porque o nome vem em texto ao lado); cada CLI mostra nome + "encontrada" (verde) ou "não encontrada" (texto, não só cor) e, quando ausente, o texto "instalar" como link informativo (`<span>` com instrução "Instale a CLI e reabra o app"; sem abrir rede). Logos monocromáticos (`codex`, `opencode`) renderizados como máscara CSS (`mask-image` + `background: currentColor`) para seguir o tema.
  3. **Cartão "Abra a pasta de um projeto"**: área de soltar pasta (`dragover`/`drop` usando `webUtils.getPathForFile` exposto pelo preload como `api.caminhoDoArquivo(file)` — adicionar essa função ao `Api` e ao preload) e botão "Escolher pasta…" (`api.projetos.escolher()`); lista "Recentes" (`api.projetos.listar()`, cada um um botão). Escolher/soltar/recente → `api.projetos.adicionar` → `aoConcluir()`.
- [ ] **Step 2:** Se o nome já existe ao abrir (reabrir o app), esta tela só aparece pelo botão Início da lateral; o campo vem preenchido e o botão diz "Salvar".
- [ ] **Step 3:** `npm run typecheck && npm run build && npm test` sem erros. Commit `feat: tela de boas-vindas com nome, CLIs e abrir pasta`.

---

### Task 11: Tela de terminais (grade lado a lado)

**Files:** Create `src/renderer/telas/terminais.ts`, `src/renderer/componentes/cartao-terminal.ts`; modify `src/renderer/app.css`; Test `test/estado-texto.test.ts`.

**Interfaces — Produces:**
```ts
// cartao-terminal.ts
export function textoDoEstado(e: EstadoTerminal): string;  // 'Trabalhando' | 'Aguardando' | 'Precisa da sua resposta' | 'Encerrado' | 'Indisponível'
export function montarCartao(t: TerminalReg, api: Api, aoFechar: () => void): { el: HTMLElement; atualizarEstado(e: EstadoTerminal): void; ajustar(): void };
// terminais.ts
export function montarTerminais(raiz: HTMLElement, projeto: Projeto): () => void; // devolve função de limpeza
```

- [ ] **Step 1: teste** `textoDoEstado('ocupado') === 'Trabalhando'`, `'ocioso' → 'Aguardando'`, `'pergunta' → 'Precisa da sua resposta'`, `'encerrado' → 'Encerrado'`, `'indisponivel' → 'Indisponível'`. FAIL → implementar → PASS (módulo `cartao-terminal.ts` importa `@xterm/xterm` só dentro das funções de montagem, para o teste carregar em Node: usar `import type` no topo e `await import('@xterm/xterm')` dentro de `montarCartao`; separar `textoDoEstado` em `src/renderer/componentes/estado-texto.ts` sem dependências para o teste).
- [ ] **Step 2: tela** — `<header>` do projeto: nome (`<h1>`), caminho em mono, botões "Novo terminal" (abre menu/modal para escolher o tipo entre as CLIs detectadas + "Terminal comum"; CLIs ausentes desabilitadas com o texto "não encontrada"), "Fechar projeto" (volta à lista, não mata terminais) e "Recolher todos". Abaixo, `<div class="grade" role="list">` com um cartão por terminal; colunas via CSS grid `repeat(auto-fit, minmax(420px, 1fr))`; cartão maximizado ocupa a grade inteira (`aria-expanded`). Ao entrar: `api.terminais.listar(projeto.id)` e, para cada, `montarCartao` + `api.terminais.reproduzir(id)` escrito no xterm para reidratar.
- [ ] **Step 3: cartão** — cabeçalho com logo da CLI (mesma técnica de máscara), título, **status em texto** (`<span class="estado">` com `textoDoEstado` + ponto colorido `aria-hidden`), botões Recolher, Maximizar, Fechar (cada um com `aria-label` com o título do terminal). Corpo: xterm (`Terminal` + `FitAddon`; tema do xterm montado a partir dos tokens atuais; `fontFamily` mono, `fontSize` 13), `ResizeObserver` → `fit()` → `api.terminais.redimensionar`. Entrada de dados: `term.onData` → `api.terminais.escrever`. Saída: `api.aoDados`. Rodapé do cartão "Enviar mensagem para <CLI>…": `<input>` com `<label class="so-leitor">`, Enter envia texto + `\r`. `term` recebe `aria-label` do título; o contêiner xterm tem `role="group"`.
- [ ] **Step 4: barra de status inferior** no `<main>`: "N terminais em <projeto> · X em execução · Y recolhidos" e a dica "Os terminais continuam rodando se você fechar o app" (como texto). Atualizada por `api.aoEvento`.
- [ ] **Step 5:** typecheck, build e testes sem erros. Commit `feat: grade de terminais lado a lado com status em texto`.

---

### Task 12: Aparência e temas

**Files:** Create `src/renderer/telas/aparencia.ts`; modify `src/renderer/app.css`, `src/renderer/tema.ts`.

**Interfaces — Consumes:** `TEMAS`, `validarTema`, `aplicarTema`, `validarNome`, `window.api.config`. **Produces:** `montarAparencia(raiz: HTMLElement): void`.

- [ ] **Step 1:** Tela `<h1>Aparência e temas</h1>` + parágrafo; três blocos:
  1. **Seu nome:** campo + "Salvar" (mesma validação, `role="alert"` no erro; ao salvar, atualiza a lateral).
  2. **Biblioteca de temas:** filtros "Todos / Escuros / Claros" (`role="radiogroup"`/botões `aria-pressed`) e campo de busca; grade de cartões — cada um com miniatura (faixa de cores do tema renderizada com `style="--t-fundo:…"` aplicado por `setProperty`, nunca string de CSS com hex no CSS estático), nome, "Escuro/Claro", "por <autor> · Contraste do texto <razão>:1 · AA", e botão "Aplicar" (o ativo mostra "Em uso" e `aria-pressed="true"`). Aplicar: `aplicarTema` + `api.config.salvar('tema', id)`.
  3. **Importar tema:** botão "Importar arquivo de tema…" (`<input type="file" accept=".json">`), lê o JSON, `validarTema`; erro listado em `role="alert"`; sucesso: salva em `config` chave `temas.importados` (lista de `Tema`) e aparece na biblioteca com selo "Importado"; "Remover" para os importados.
- [ ] **Step 2:** `app.ts` carrega temas importados no início e resolve o tema salvo por id (importados + embutidos); id desconhecido → `grafite`.
- [ ] **Step 3:** typecheck, build e testes sem erros. Commit `feat: tela de aparência com temas embutidos, importação e nome`.

---

### Task 13: Verificação final e checklist

**Files:** Create `docs/superpowers/etapa-a-checklist.md`; Test `test/fonte-inline.test.ts`.

- [ ] **Step 1:** teste estático `test/fonte-inline.test.ts`: nenhum `src/renderer/**/*.ts` contém `font-size:` inline abaixo de 12px nem hex literal em `style=`/`style.cssText` (exceto `tema.ts`, que escreve valores de tema via `setProperty`).
- [ ] **Step 2:** Rodar `npm test`, `npm run typecheck`, `npm run build`; anexar as saídas ao relatório.
- [ ] **Step 3:** Escrever `docs/superpowers/etapa-a-checklist.md` com o roteiro manual para o usuário (comando: `npm start` na pasta `C:\GitHub\terminal_ia_v2`; app roda ao lado do 0.1.9): primeiro uso pede o nome; avatar/rodapé usam o nome; Tab percorre tudo com foco visível; abrir pasta por botão e por arrastar; criar Claude Code e terminal comum lado a lado; status muda para "Trabalhando"/"Aguardando"; fechar a janela com terminais vivos mantém na bandeja; reabrir mostra o texto recente; trocar entre os 10 temas e checar legibilidade; importar um JSON de tema válido e um inválido; reduzir movimento no Windows e confirmar que nada pisca; leitor de tela (Narrador) anuncia status e erros.
- [ ] **Step 4:** Commit `docs: checklist manual da etapa A e teste estático de estilo`.
