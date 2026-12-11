# Conversas das IAs que voltam ao reabrir: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the app reopens, each Claude Code tab comes back with its conversation. The active tab resumes at once. The other tabs stay "pausada" until the person opens them. A conversation that no longer exists shows a warning with "Começar uma nova" and "Fechar aba". Plain terminals and Codex tabs do not come back.

**Architecture:**
- **Capture.** The main process records Claude's `session_id` into a new `terminais.conversa` column. It reads the id from the `SessionStart` hook, which arrives through the existing hook queue (`hooks/fila/<id>.jsonl`).
- **Clearing.**
  - The column is cleared when the CLI ends inside the tab while the app is open.
  - It is not cleared when the app ends the process: closing the tab, quitting, installing an update, or Windows shutting down.
- **Opening the app.** At startup the main process deletes every row that cannot come back: plain terminals, Codex and the other CLIs, and Claude tabs with no conversation.
- **Resuming.**
  - `terminal:listar` marks the remaining tabs `pausada`.
  - The renderer resumes the visible tab through `terminal:criar` with `{ retomar: <tab id> }`.
  - The main process reads the conversation id from the database and spawns `claude --resume <id> --settings …` as an argument array.
- **Ready signal.**
  - A main-side `SinalPronto` sends `terminal:pronto` after 500 ms of silence that follows the first visible output, or at 15 s, whichever comes first.
  - It sends `terminal:retomada-falhou` when the resumed process exits within 10 s without that signal.
  - On Windows, node-pty's `exit` arrives 1 s or more after the process dies, so the silence check also asks whether the PID is still alive.

**Tech Stack:**
- Electron 43 + TypeScript (esbuild).
- `node:sqlite`, `@lydell/node-pty`, `@xterm/xterm` 6.
- `node --test` runs the .ts files directly.
- Electron screen tests live in `test/tela/`.

**Spec:** `docs/superpowers/specs/2026-12-11-terminal-ia-v2-sessao-design.md`

## Verified before planning (the spec's "Antes de implementar")

- **Codex: does NOT qualify.** Strings in the installed codex 0.175.0 binary were checked, without running it and without reading `~/.codex`:
  - Hooks are supported, including `SessionStart` in `HookEventsToml`, "Session flags" as a hook source, and `-c` config.
  - But every hook passes a trust gate: "Hooks need review" / "Trust all and continue" / "Continue without trusting (hooks won't run)", `HookTrustStatus`.
  - Trust is saved as `hooks.state."<key>".trusted_hash` inside `~/.codex`.
  - The only bypass is `--dangerously-bypass-hook-trust`.
  - The app may not write to `~/.codex` and may not use that flag. So, as the spec's "Se não aceitar" branch says, Codex tabs keep no conversation and do not come back: `TIPOS_COM_CONVERSA = ['claude']`.
  - **Controller ruling (binding):**
    - Codex tabs are not restored in this release. A Codex tab never stores a conversation, and it is deleted at startup like a plain terminal.
    - Never use `--dangerously-bypass-hook-trust`. Never write hook trust into `~/.codex`.
    - Never fall back to `codex resume --last`: it is ambiguous with two Codex tabs in one folder.
  - Where the plan covers this:
    - tests: `test/retomada.test.ts`, `test/sessao-banco.test.ts`, `test/terminais-ipc.test.ts`, `test/ligacao-retomada.test.ts`;
    - the checklist: Task 7;
    - the release notes: Task 7.
- **Claude: qualifies.** Strings in claude.exe 2.1.345 include:
  - `-r, --resume [value]` "Resume a conversation by session ID or name…";
  - "SessionStart:startup hooks";
  - "SessionStart hooks after /clear".
  
  `session_id` already arrives in every queue line (`src/main/subagentes/fila.ts:27`). The `source` values could not be read from the Bun-compiled binary. The plan does not use them and records `session_id` on every `SessionStart`, which is what the spec asks for ("Vale para qualquer `source`").

## Global Constraints

From the spec (verbatim):
- "As abas salvas na tabela `terminais` (`src/main/db.ts:61-66`) voltam na tela sem processo e aparecem como "encerrado""; after this feature, a tab with a saved conversation is "pausada" instead, never "encerrado".
- "Terminais comuns não voltam: "o terminal é um terminal". Isso vale para PowerShell, Prompt de Comando e os de administrador."
- "Aba fechada nunca volta. Ao fechar uma aba, o que se guardou dela sai do banco."
- "O main monta os argumentos como um array, sem shell, e a tela nunca manda o código"
- "A variável `TERMINAL_IA_TERMINAL_ID` continua igual."
- "**Validação no main.** O código precisa ter o formato que a CLI usa: UUID no Claude, e no Codex o formato confirmado no passo acima. Código fora do formato é ignorado."
- "O app nunca lê `~/.claude` nem `~/.codex`."
- "O código da conversa só vem dos ganchos."
- "IPC no formato `{ok, dados|erro}`, com a checagem de remetente de sempre e validação de cada argumento no main."
- ""Retomando a conversa…" e o aviso de falha são anunciados numa região `aria-live="polite"`."
- "Qualquer indicador de carregamento respeita `prefers-reduced-motion`."
- "Botões com ≥ 32 px e foco visível. Textos ≥ 12 px. Contraste AA nos 13 temas. Cores só por `var(--…)`."
- "Todos os textos em PT-BR e escritos com `textContent`."
- "**Tela:** com Claude e Codex falsos no PATH. Os falsos fingem retomar, redesenham uma conversa e recusam código desconhecido. Nunca as CLIs reais."

From the implementer rules (verbatim):
- "Colours only through var(--…)."
- "Text ≥ 12px. Click targets ≥ 32px. Visible focus."
- "State is never shown by colour alone."
- "Set text with textContent only; never innerHTML with data."
- "All copy in PT-BR."
- "WCAG AA in all themes."
- "Respect prefers-reduced-motion."
- "No new dependency."
- "IPC: every channel returns `{ok, dados|erro}` and is validated in main. Sender check, exactly: `!janela || janela.isDestroyed() || janela.webContents !== remetente` → 'Janela inválida.' Every argument (ids, paths, strings, booleans) is validated in main."
- "`node --test` runs .ts directly: no enum, no parameter properties, `import type`, imports with the `.ts` extension."
- "**Never launch the real app.** No `npm start` and no electron on the user's data: it opens %APPDATA%\terminal-ia-v2."
- "**Keep the real AI CLIs off PATH** in every test and build run: Leave out C:\Users\Altis\.local\bin (the real `claude`) and C:\Users\Altis\AppData\Roaming\npm (the real `codex`). Never run a paid AI call. Use fakes on PATH for claude and codex, as the existing tests do."
- "**Folders you never touch:** ~/.claude, ~/.claude.json, ~/.codex, ~/.gemini, %APPDATA%\Terminal IA, %APPDATA%\terminal-ia-v2."
- "**Clipboard:** never use the real clipboard, and never send copy/cut/paste keys in Electron tests."
- "**Processes:** end only your own child handles. Never end a process by name or by a saved PID, and never kill electron.exe by name."
- "**Git:** do not push. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`."
- "**Subagents:** do all the work yourself. Never spawn a subagent, and never spawn a reviewer; the controller reviews after you report."
- "**Tests first:** write the failing test before the code wherever there is behaviour. Run focused tests while iterating, and the full suites once before the final commit."
- "**Final commit:** run npm test, typecheck, build and test:tela on it."
- "Other implementers run test:tela at the same time in other worktrees. If a timing-sensitive scenario fails, rerun it alone (TELA_SO) before concluding anything, and say so in the report."
- "**Questions:** if the spec is unclear or conflicts with the code, reply NEEDS_CONTEXT with the question instead of guessing."

Plan-wide:
- Worktree: `C:\GitHub\terminal_ia_v2_sessao`, branch `v2-sessao`. Never change `C:\GitHub\terminal_ia` (reading its `node_modules` is fine).
- `process.kill(pid, 0)` in `pidVivo` (Task 3) only asks Windows whether the process exists, and only for the PTY's own child. It never ends anything. Do not replace it with any other signal.
- Every command below runs from the Git Bash prompt in `/c/GitHub/terminal_ia_v2_sessao`. Every `node --test`, `npm …` and `git commit` command uses the `sem-clis.sh` wrapper made in Setup.
- Line numbers:
  - They are from `v2-sessao` at 7777fef (on main 9ba63ab).
  - The controller merges main (a4cd062 or later: file editing, Commit panel, folder marks) before Task 1. That merge shifts lines in `app.css`, `ipc.ts`, `api.ts`, `preload.ts`, `preload-falso.cjs` and `janela.cjs`.
  - Always find each anchor by the quoted text next to the line number. If a quoted anchor is missing or appears twice, stop and reply NEEDS_CONTEXT.

---

## Setup (once, before Task 1)

- [ ] **S1. Copy node_modules for real (no link, no install).** Run this in the PowerShell tool:

```powershell
robocopy C:\GitHub\terminal_ia\node_modules C:\GitHub\terminal_ia_v2_sessao\node_modules /E /NFL /NDL /NJH /NJS /NP; if ($LASTEXITCODE -lt 8) { 'copiado' } else { "falhou: $LASTEXITCODE" }
```

Expected: `copiado`.

- [ ] **S2. Write the PATH wrapper.** Create `C:\Users\Altis\AppData\Local\Temp\claude\s\845361886079\scratchpad\sem-clis.sh` with the Write tool. It goes in the scratchpad and is never committed:

```bash
#!/usr/bin/env bash
# Roda o comando sem as CLIs de IA reais no PATH (regra do projeto). Sai com 97 se alguma ainda for achada.
PATH="$(printf '%s' "$PATH" | tr ':' '\n' | grep -viE '/Users/Altis/\.local/bin/?$|/Users/Altis/AppData/Roaming/npm/?$' | paste -sd: -)"
export PATH
for c in claude claude.exe claude.cmd codex codex.exe codex.cmd; do
  if command -v "$c" >/dev/null 2>&1; then echo "CLI real no PATH ($c em $(command -v "$c")): pare" >&2; exit 97; fi
done
exec "$@"
```

- [ ] **S3. Check the wrapper and the baseline.**

```bash
cd /c/GitHub/terminal_ia_v2_sessao && bash /c/Users/Altis/AppData/Local/Temp/claude/s/845361886079/scratchpad/sem-clis.sh node -e "console.log('ok')" && bash /c/Users/Altis/AppData/Local/Temp/claude/s/845361886079/scratchpad/sem-clis.sh npm run typecheck && bash /c/Users/Altis/AppData/Local/Temp/claude/s/845361886079/scratchpad/sem-clis.sh npm run build
```

Expected:
- `ok`;
- typecheck with no output and exit 0;
- build ends without errors.

If the wrapper exits 97, stop and report it.

In the rest of this plan, **`SC`** is short for the full command prefix `bash /c/Users/Altis/AppData/Local/Temp/claude/s/845361886079/scratchpad/sem-clis.sh`. Type the full prefix every time: it is not a shell variable.

---

## Task 1: Conversation column (schema 5), resume rules and startup cleanup

**Files:**
- Create: `src/shared/retomada.ts`
- Modify: `src/main/db.ts:1-10` (imports, `VERSAO_SCHEMA`), `src/main/db.ts:82-87` (migration), `src/main/db.ts:183-185` (new methods after `removerTerminal`)
- Modify: `test/db.test.ts:112`, `test/db.test.ts:202`, `test/chat-ias-banco.test.ts:55`, `test/chat-ias-banco.test.ts:60`
- Test: `test/retomada.test.ts` (new), `test/sessao-banco.test.ts` (new)

**Interfaces:**
- Consumes: `TipoCli` (`src/shared/eventos.ts`), `TerminalReg` (`src/main/db.ts`, type only).
- Produces (`src/shared/retomada.ts`):
  - `CHAVE_TERMINAL_ATIVO = 'terminais.ativo'`;
  - `CONVERSA_VALIDA: RegExp`;
  - `TIPOS_COM_CONVERSA: readonly TipoCli[]` (`['claude']`);
  - `MAX_ULTIMA_LINHA = 300`;
  - `type OpcaoCriar = { retomar: string } | { substituir: string }`;
  - `type TerminalLista = TerminalReg & { pausada: boolean }`;
  - `conversaValida(c: unknown): c is string`;
  - `podeRetomar(tipo: string): boolean`;
  - `argumentosDeRetomada(tipo: TipoCli, conversa: string): string[] | null`.
- Produces (`Banco`):
  - `VERSAO_SCHEMA = 5`;
  - `gravarConversa(id: string, conversa: string | null): boolean`;
  - `obterConversa(id: string): string | null`;
  - `limparAoAbrir(): number`;
  - `substituirTerminal(antigo: string, novo: string): TerminalReg | null`.
  - `TerminalReg` does not change: the conversation id never leaves the main process.

- [ ] **Step 1: Write the failing tests**

`test/retomada.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  argumentosDeRetomada, CHAVE_TERMINAL_ATIVO, conversaValida, MAX_ULTIMA_LINHA, podeRetomar, TIPOS_COM_CONVERSA,
} from '../src/shared/retomada.ts';

const K1 = '11111111-1111-4111-8111-111111111111';

test('conversaValida: só o UUID do session_id do Claude', () => {
  assert.equal(conversaValida(K1), true);
  assert.equal(conversaValida('5D0C1C4E-7F2A-4B8E-9A51-2F3C6D7E8A90'), true);
  for (const ruim of ['', 'abc', `${K1} `, ` ${K1}`, `${K1}\n`, '--resume', '11111111-1111-4111-8111-11111111111g', '11111111111141118111111111111111', null, 7, {}]) {
    assert.equal(conversaValida(ruim), false, JSON.stringify(ruim));
  }
});

test('só o Claude retoma: o Codex só roda ganchos depois de uma aprovação dentro dele (ver o plano)', () => {
  assert.deepEqual([...TIPOS_COM_CONVERSA], ['claude']);
  assert.deepEqual(['claude', 'codex', 'gemini', 'opencode', 'comum', 'x'].map(podeRetomar), [true, false, false, false, false, false]);
});

test('argumentosDeRetomada: --resume e o código, num array; null fora do formato ou de quem não retoma', () => {
  assert.deepEqual(argumentosDeRetomada('claude', K1), ['--resume', K1]);
  assert.equal(argumentosDeRetomada('claude', 'x & del'), null);
  assert.equal(argumentosDeRetomada('codex', K1), null);
  assert.equal(argumentosDeRetomada('comum', K1), null);
});

test('chave da aba ativa e teto da última linha', () => {
  assert.equal(CHAVE_TERMINAL_ATIVO, 'terminais.ativo');
  assert.equal(MAX_ULTIMA_LINHA, 300);
});
```

`test/sessao-banco.test.ts`:

```ts
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';

function arquivoTemp(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'sessao banco '));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); });
  return join(dir, 'b.db');
}
const versaoDe = (db: DatabaseSync): number => Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);

test('banco da versão 4 vai para a 5: coluna conversa, nula, sem perder as abas', (t) => {
  const arq = arquivoTemp(t);
  const b = new Banco(arq);
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' }, 5);
  b.fechar();
  const cru = new DatabaseSync(arq);
  cru.exec('ALTER TABLE terminais DROP COLUMN conversa; PRAGMA user_version = 4;'); // o arquivo como a versão 4 o deixa
  cru.close();
  const c = new Banco(arq);
  assert.equal(VERSAO_SCHEMA, 5);
  assert.deepEqual(c.listarTerminais(p.id), [{ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code', criadoEm: 5, nome: null }]);
  assert.equal(c.obterConversa('t1'), null);
  c.fechar();
  const v = new DatabaseSync(arq);
  assert.equal(versaoDe(v), 5);
  assert.equal((v.prepare('PRAGMA table_info(terminais)').all() as { name: string }[]).map((x) => x.name).at(-1), 'conversa');
  v.close();
});

test('gravarConversa e obterConversa: só UUID; o /clear troca; null apaga; id que não existe não grava', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  assert.equal(b.obterConversa('t1'), null);
  assert.equal(b.gravarConversa('t1', K1), true);
  assert.equal(b.obterConversa('t1'), K1);
  assert.equal(b.gravarConversa('t1', K2), true, 'o /clear troca');
  assert.equal(b.obterConversa('t1'), K2);
  for (const ruim of ['', 'abc', `${K1} `, '--resume', '11111111-1111-4111-8111-11111111111g']) assert.equal(b.gravarConversa('t1', ruim), false, ruim);
  assert.equal(b.obterConversa('t1'), K2, 'código fora do formato é ignorado');
  assert.equal(b.gravarConversa('t1', null), true);
  assert.equal(b.obterConversa('t1'), null);
  assert.equal(b.gravarConversa('nao-existe', K1), false);
  assert.equal(b.obterConversa('nao-existe'), null);
  b.fechar();
});

test('limparAoAbrir: saem os comuns, o Codex e as outras CLIs, e as abas do Claude sem conversa (ou com uma fora do formato)', (t) => {
  const arq = arquivoTemp(t);
  const b = new Banco(arq);
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  const q = b.adicionarProjeto('C:\\dev\\y', 2);
  const novo = (id: string, tipo: TipoCli, n: number, conversa: string | null, projetoId = p.id): void => {
    b.criarTerminal({ id, projetoId, tipo, titulo: `${n} · x` }, n);
    if (conversa) b.gravarConversa(id, conversa);
  };
  novo('c1', 'claude', 1, K1);
  novo('c2', 'claude', 2, null);
  novo('x1', 'codex', 3, K2);
  novo('g1', 'gemini', 4, null);
  novo('m1', 'comum', 5, null);
  novo('ruim', 'claude', 6, null);
  novo('c3', 'claude', 7, K2, q.id);
  b.gravarEvento({ tipo: 'terminal.estado', terminalId: 'm1', estado: 'ocioso', ts: 1 });
  b.fechar();
  const cru = new DatabaseSync(arq);
  cru.prepare('UPDATE terminais SET conversa = ? WHERE id = ?').run('x; del', 'ruim'); // gravado por fora do app
  cru.close();
  const c = new Banco(arq);
  assert.equal(c.obterConversa('ruim'), null, 'fora do formato, nunca chega a quem pergunta');
  assert.equal(c.limparAoAbrir(), 5);
  assert.deepEqual(c.listarTerminais(p.id).map((x) => x.id), ['c1']);
  assert.deepEqual(c.listarTerminais(q.id).map((x) => x.id), ['c3']);
  assert.deepEqual(c.listarEventos('m1'), [], 'os eventos saem junto');
  assert.equal(c.limparAoAbrir(), 0);
  c.fechar();
});

test('substituirTerminal: a linha nova toma o lugar da antiga (projeto, tipo, título e posição), sem conversa e sem nome', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  b.criarTerminal({ id: 'a', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' }, 1);
  b.criarTerminal({ id: 'b', projetoId: p.id, tipo: 'claude', titulo: '2 · Claude Code' }, 2);
  b.criarTerminal({ id: 'c', projetoId: p.id, tipo: 'claude', titulo: '3 · Claude Code' }, 3);
  b.gravarConversa('b', K1);
  b.renomearTerminal('b', 'Conversa velha');
  b.gravarEvento({ tipo: 'terminal.estado', terminalId: 'b', estado: 'encerrado', ts: 1 });
  assert.deepEqual(b.substituirTerminal('b', 'b2'), { id: 'b2', projetoId: p.id, tipo: 'claude', titulo: '2 · Claude Code', criadoEm: 2, nome: null });
  assert.deepEqual(b.listarTerminais(p.id).map((x) => x.id), ['a', 'b2', 'c']);
  assert.equal(b.obterTerminal('b'), null);
  assert.equal(b.obterConversa('b2'), null);
  assert.deepEqual(b.listarEventos('b'), []);
  assert.equal(b.substituirTerminal('nao-existe', 'z'), null);
  assert.equal(b.obterTerminal('z'), null);
  b.fechar();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `SC node --test test/retomada.test.ts test/sessao-banco.test.ts`

Expected: FAIL.
- `retomada.test.ts` cannot load: `Cannot find module '…/src/shared/retomada.ts'`.
- `sessao-banco.test.ts` fails with `assert.equal(VERSAO_SCHEMA, 5)` (4 !== 5) and with `TypeError: b.gravarConversa is not a function` (the DROP COLUMN also fails, because the column does not exist yet).

- [ ] **Step 3: Create `src/shared/retomada.ts`**

```ts
// Conversas das IAs que voltam ao reabrir o app (docs/superpowers/specs/2026-12-11-terminal-ia-v2-sessao-design.md).
// O código da conversa só vem dos ganchos da CLI (SessionStart) e só o main o conhece: a tela pede para retomar pelo id da aba.
import type { TerminalReg } from '../main/db.ts';
import type { TipoCli } from './eventos.ts';

/** Configuração com o id da aba ativa (string) ou null; o main a valida em config:salvar. */
export const CHAVE_TERMINAL_ATIVO = 'terminais.ativo';
/** O session_id do Claude Code: um UUID. */
export const CONVERSA_VALIDA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Quem guarda e retoma conversa. O Codex 0.175.0 aceita ganchos (SessionStart, também por -c), mas só os roda depois que a
 * pessoa os aprova numa tela dele ("Hooks need review"), com a aprovação gravada em ~/.codex. O app não grava em ~/.codex
 * nem pula essa aprovação: as abas do Codex não guardam conversa e não voltam.
 */
export const TIPOS_COM_CONVERSA: readonly TipoCli[] = ['claude'];
/** Teto da última linha que a CLI escreveu, mostrada quando a conversa não volta. */
export const MAX_ULTIMA_LINHA = 300;

/** Terceiro argumento de terminal:criar: retomar a aba pausada ou começar uma conversa nova no lugar da que não voltou. */
export type OpcaoCriar = { retomar: string } | { substituir: string };
/** Aba listada pelo main. `pausada`: aba de IA com conversa guardada e sem processo nesta execução do app. */
export type TerminalLista = TerminalReg & { pausada: boolean };

export function conversaValida(c: unknown): c is string {
  return typeof c === 'string' && CONVERSA_VALIDA.test(c);
}

export function podeRetomar(tipo: string): boolean {
  return (TIPOS_COM_CONVERSA as readonly string[]).includes(tipo);
}

/** Argumentos que retomam a conversa, antes dos de sempre; null: este tipo não retoma, ou o código não tem o formato. */
export function argumentosDeRetomada(tipo: TipoCli, conversa: string): string[] | null {
  if (!podeRetomar(tipo) || !conversaValida(conversa)) return null;
  return ['--resume', conversa];
}
```

- [ ] **Step 4: Change `src/main/db.ts`**

At line 3, after `import { eventoValido } from '../shared/eventos.ts';`, add:

```ts
import { conversaValida, podeRetomar } from '../shared/retomada.ts';
```

At line 10, replace `export const VERSAO_SCHEMA = 4;` with:

```ts
export const VERSAO_SCHEMA = 5;
```

In `migrar()`, replace lines 82-87:

```ts
      if (versao < 4) {
        // Quem respondeu no Chat (null: o Claude). Só coluna nova: o código da versão 3 não sabe dela e continua lendo e gravando.
        const colunas = this.db.prepare('PRAGMA table_info(chat_mensagens)').all() as { name: string }[];
        if (!colunas.some((c) => c.name === 'ia')) this.db.exec('ALTER TABLE chat_mensagens ADD COLUMN ia TEXT');
      }
      this.db.exec(`PRAGMA user_version = ${VERSAO_SCHEMA}`);
```

with:

```ts
      if (versao < 4) {
        // Quem respondeu no Chat (null: o Claude). Só coluna nova: o código da versão 3 não sabe dela e continua lendo e gravando.
        const colunas = this.db.prepare('PRAGMA table_info(chat_mensagens)').all() as { name: string }[];
        if (!colunas.some((c) => c.name === 'ia')) this.db.exec('ALTER TABLE chat_mensagens ADD COLUMN ia TEXT');
      }
      if (versao < 5) {
        // Código da conversa da IA de cada aba (src/shared/retomada.ts). Null: a aba não volta ao reabrir o app.
        const colunas = this.db.prepare('PRAGMA table_info(terminais)').all() as { name: string }[];
        if (!colunas.some((c) => c.name === 'conversa')) this.db.exec('ALTER TABLE terminais ADD COLUMN conversa TEXT');
      }
      this.db.exec(`PRAGMA user_version = ${VERSAO_SCHEMA}`);
```

After `removerTerminal` (lines 183-185), add:

```ts
  /** Código da conversa da IA desta aba; null apaga. Fora do formato, não grava. Verdadeiro se a aba existe e foi gravada. */
  gravarConversa(id: string, conversa: string | null): boolean {
    if (conversa !== null && !conversaValida(conversa)) return false;
    const r = this.db.prepare('UPDATE terminais SET conversa = ? WHERE id = ?').run(conversa, id);
    return Number(r.changes) > 0;
  }

  /** Só o main lê: nunca vai para a tela. Valor fora do formato (gravado por fora do app) vale como nenhum. */
  obterConversa(id: string): string | null {
    const r = this.db.prepare('SELECT conversa FROM terminais WHERE id = ?').get(id) as { conversa: unknown } | undefined;
    return r !== undefined && conversaValida(r.conversa) ? r.conversa : null;
  }

  /**
   * Ao abrir o app, antes de a tela listar as abas: só ficam as de IA que retomam conversa (TIPOS_COM_CONVERSA) e têm uma
   * guardada. Terminais comuns, Codex, as outras CLIs e abas sem conversa saem, com os eventos delas. Devolve quantas saíram.
   */
  limparAoAbrir(): number {
    return this.emTransacao(() => {
      const linhas = this.db.prepare('SELECT id, tipo, conversa FROM terminais').all() as { id: string; tipo: string; conversa: unknown }[];
      const apagar = this.db.prepare('DELETE FROM terminais WHERE id = ?');
      let n = 0;
      for (const l of linhas) {
        if (podeRetomar(l.tipo) && conversaValida(l.conversa)) continue;
        apagar.run(l.id);
        n++;
      }
      return n;
    });
  }

  /**
   * "Começar uma nova": a aba ganha outro id, no mesmo lugar (projeto, tipo, título e criado_em), sem conversa e sem nome.
   * O id novo deixa para trás o processo antigo e a fila de ganchos dele. Null se a antiga não existe.
   */
  substituirTerminal(antigo: string, novo: string): TerminalReg | null {
    return this.emTransacao(() => {
      const t = this.obterTerminal(antigo);
      if (!t) return null;
      this.db.prepare('DELETE FROM terminais WHERE id = ?').run(antigo);
      this.db
        .prepare('INSERT INTO terminais(id, projeto_id, tipo, titulo, criado_em) VALUES(?, ?, ?, ?, ?)')
        .run(novo, t.projetoId, t.tipo, t.titulo, t.criadoEm);
      return { ...t, id: novo, nome: null };
    });
  }
```

- [ ] **Step 5: Update the tests that pin schema 4**

- `test/db.test.ts:112`: change `assert.equal(VERSAO_SCHEMA, 4);` to `assert.equal(VERSAO_SCHEMA, 5);`.
- `test/db.test.ts:202`: change the expected array to `['id', 'projeto_id', 'tipo', 'titulo', 'criado_em', 'nome', 'conversa']`.
- `test/chat-ias-banco.test.ts:55`: change `assert.equal(VERSAO_SCHEMA, 4);` to `assert.ok(VERSAO_SCHEMA >= 4);`.
- `test/chat-ias-banco.test.ts:60`: change `assert.equal(versaoDe(v), 4);` to `assert.equal(versaoDe(v), VERSAO_SCHEMA);`.
- Leave `test/db.test.ts:240` alone. The interrupted v1 migration rolls back every column, `conversa` included.

- [ ] **Step 6: Run the tests to see them pass**

Run: `SC node --test test/retomada.test.ts test/sessao-banco.test.ts test/db.test.ts test/chat-ias-banco.test.ts test/chat-historico.test.ts && SC npm run typecheck`

Expected: PASS: every test ok, `# fail 0`, and typecheck with no output.

- [ ] **Step 7: Commit**

```bash
git add src/shared/retomada.ts src/main/db.ts test/retomada.test.ts test/sessao-banco.test.ts test/db.test.ts test/chat-ias-banco.test.ts
SC git commit -m "feat(sessao): coluna conversa (schema 5), regras de retomada e limpeza das abas ao abrir" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Capture of the conversation id (SessionStart hook)

**Files:**
- Create: `test/fixtures/subagente/hook-session-start.json`
- Modify: `src/main/subagentes/hooks-config.ts:4-7`, `:16-22`, `:25-27`, `:48-66`
- Modify: `src/main/subagentes/hook.cjs:2`, `:12`
- Modify: `src/main/subagentes/fila.ts:3-11`, `:19-27`, `:49-54`, `:214-223`
- Modify: `src/main/subagentes/servico.ts:12-25`, `:105-108`, `:119-120`, `:123-150`
- Modify: `test/hooks-config.test.ts:15`, `test/servico-subagentes.test.ts:91-120`, `test/ligacao.test.ts:178-193`
- Test: `test/sessao-captura.test.ts` (new)

**Interfaces:**
- Consumes: `conversaValida` (Task 1).
- Produces:
  - `EVENTOS_HOOK = ['SubagentStart', 'SubagentStop', 'SessionEnd', 'SessionStart'] as const`;
  - `type EventoHook`;
  - `EVENTOS_SESSAO: readonly EventoHook[]` (`['SessionStart']`);
  - `montarConfigHooks(arquivoHookSeguro: string, eventos?: readonly EventoHook[]): string`;
  - `ResultadoHooks` ok branch gains `arquivoSessao: string` (`<userData>/hooks/claude-sessao.json`);
  - `ResultadoFila` gains `{ tipo: 'conversa'; terminalId: string; conversa: string; ts: number }`;
  - `OpcoesFila.aoConversa?: (terminalId: string, conversa: string) => void`;
  - `OpcoesServico.aoConversa?: (terminalId: string, conversa: string) => void`.
- Behaviour change in `extrasClaude`:
  - It always returns `--settings` when the queue runs.
  - With the panels on, the value is `claude-settings.json` (all four events).
  - With the panels off, it is `claude-sessao.json` (only `SessionStart`).
  - The queue now starts at service creation, whether the panels are on or off.

- [ ] **Step 1: Add the fixture**

`test/fixtures/subagente/hook-session-start.json` is hand-made. It follows the shape of the documented SessionStart payload and the anonymised paths of `hook-session-end.json`; it was not captured from a real Claude, because no CLI may run here.

```json
{
  "session_id": "5d0c1c4e-7f2a-4b8e-9a51-2f3c6d7e8a90",
  "transcript_path": "C:\\Users\\usuario\\.claude\\projects\\C--dev-projeto-demo\\5d0c1c4e-7f2a-4b8e-9a51-2f3c6d7e8a90.jsonl",
  "cwd": "C:\\dev\\projeto-demo",
  "hook_event_name": "SessionStart",
  "source": "startup"
}
```

- [ ] **Step 2: Write the failing tests**

`test/sessao-captura.test.ts`:

```ts
// Captura do código da conversa do Claude (SessionStart): o gancho no --settings, a linha na fila e o aviso ao main.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENTOS_HOOK, EVENTOS_SESSAO, montarConfigHooks, prepararHooks } from '../src/main/subagentes/hooks-config.ts';
import { interpretarLinhaFila, ObservadorFila } from '../src/main/subagentes/fila.ts';
import { criarServicoSubagentes } from '../src/main/subagentes/servico.ts';

const FONTE = fileURLToPath(new URL('../src/main/subagentes/hook.cjs', import.meta.url));
const INICIO = readFileSync(new URL('./fixtures/subagente/hook-session-start.json', import.meta.url), 'utf8');
const K1 = (JSON.parse(INICIO) as { session_id: string }).session_id;
const K2 = '6e1d2d5f-8a3b-4c9f-ab62-3a4d7e8f9b01';
const esperar = async (cond: () => boolean, ms = 10_000): Promise<void> => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};
function pasta(t: TestContext, nome: string): string {
  const d = mkdtempSync(join(tmpdir(), nome));
  t.after(() => { try { rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* não esconde o erro do teste */ } });
  return d;
}
const linha = (evento: string, sessionId: unknown = K1, ts: unknown = 1): string => JSON.stringify({ evento, ts, session_id: sessionId });

test('o SessionStart entra no claude-settings.json (com os painéis) e sozinho no claude-sessao.json (sem eles)', (t) => {
  assert.deepEqual([...EVENTOS_HOOK], ['SubagentStart', 'SubagentStop', 'SessionEnd', 'SessionStart']);
  assert.deepEqual([...EVENTOS_SESSAO], ['SessionStart']);
  assert.deepEqual(JSON.parse(montarConfigHooks('C:/a b/hook.cjs', EVENTOS_SESSAO)),
    { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "C:/a b/hook.cjs" SessionStart', async: true }] }] } });
  const dir = pasta(t, 'captura com espaco ');
  const r = prepararHooks({ pastaUserData: dir, fonteHook: FONTE, nodeDisponivel: true });
  if (!r.ok) throw new Error(r.motivo);
  assert.equal(r.arquivoSessao, join(dir, 'hooks', 'claude-sessao.json'));
  assert.deepEqual(Object.keys((JSON.parse(readFileSync(r.arquivoSettings, 'utf8')) as { hooks: object }).hooks), [...EVENTOS_HOOK]);
  assert.deepEqual(Object.keys((JSON.parse(readFileSync(r.arquivoSessao, 'utf8')) as { hooks: object }).hooks), ['SessionStart']);
});

test('hook.cjs grava o SessionStart na fila só com os campos de sempre, e nada em stdout (o Claude poria isso na conversa)', (t) => {
  const dir = pasta(t, 'hook sessao ');
  const hook = join(dir, 'hook.cjs');
  copyFileSync(FONTE, hook);
  const r = spawnSync(process.execPath, [hook, 'SessionStart'], {
    input: INICIO, encoding: 'utf8', timeout: 10_000, env: { ...process.env, TERMINAL_IA_TERMINAL_ID: 't-1' },
  });
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  const linhas = readFileSync(join(dir, 'fila', 't-1.jsonl'), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x) as Record<string, unknown>);
  assert.equal(linhas.length, 1);
  const { ts, ...campos } = linhas[0]!;
  assert.equal(typeof ts, 'number');
  assert.deepEqual(campos, { evento: 'SessionStart', session_id: K1, transcript_path: (JSON.parse(INICIO) as { transcript_path: string }).transcript_path });
});

test('interpretarLinhaFila: SessionStart com UUID vira "conversa"; fora do formato, descartado; o resto igual', () => {
  assert.deepEqual(interpretarLinhaFila(linha('SessionStart'), 't-1'), { tipo: 'conversa', terminalId: 't-1', conversa: K1, ts: 1 });
  for (const ruim of ['s1', '', `${K1}x`, 'abc-def', null, 42]) {
    assert.deepEqual(interpretarLinhaFila(linha('SessionStart', ruim), 't-1'), { tipo: 'invalido', motivo: 'session_id' }, String(ruim));
  }
  assert.deepEqual(interpretarLinhaFila(linha('SessionStart', K1, 'x'), 't-1'), { tipo: 'invalido', motivo: 'ts' });
  assert.equal(interpretarLinhaFila(linha('SessionEnd'), 't-1').tipo, 'sinal');
});

test('ObservadorFila: cada SessionStart chama aoConversa (o /clear troca o código); um aoConversa que lança não perde as seguintes', async (t) => {
  const dir = pasta(t, 'fila sessao ');
  const conversas: string[] = [];
  let lancar = true;
  const f = new ObservadorFila({
    pasta: dir, intervaloMs: 20, aoSinal: () => {},
    aoConversa: (id, c) => { conversas.push(`${id} ${c}`); if (lancar) { lancar = false; throw new Error('banco'); } },
  });
  try {
    f.iniciar();
    appendFileSync(join(dir, 't-1.jsonl'), `${linha('SessionStart')}\n${linha('SessionStart', K2, 2)}\n`);
    await esperar(() => conversas.length === 2);
    assert.deepEqual(conversas, [`t-1 ${K1}`, `t-1 ${K2}`]);
  } finally { f.parar(); }
});

test('serviço: o código chega ao main com e sem os painéis; sem eles o Claude recebe só o claude-sessao.json', async (t) => {
  for (const paineis of [true, false]) {
    const dir = pasta(t, 'servico sessao ');
    const conversas: string[] = [];
    const s = criarServicoSubagentes({
      pastaUserData: join(dir, 'dados'), fonteHook: FONTE, raizProjetos: join(dir, 'claude', 'projects'), nodeDisponivel: true,
      ligado: () => paineis, aoEvento: () => {}, aoDados: () => {}, intervaloFilaMs: 20,
      aoConversa: (id, c) => { conversas.push(`${id} ${c}`); },
    });
    try {
      const x = s.extrasClaude({ terminalId: 't-1', comando: 'C:\\bin\\claude.exe', cwd: dir });
      const arquivo = paineis ? 'claude-settings.json' : 'claude-sessao.json';
      assert.deepEqual(x, { args: ['--settings', join(dir, 'dados', 'hooks', arquivo)], env: { TERMINAL_IA_TERMINAL_ID: 't-1' } }, arquivo);
      mkdirSync(join(dir, 'dados', 'hooks', 'fila'), { recursive: true });
      appendFileSync(join(dir, 'dados', 'hooks', 'fila', 't-1.jsonl'), `${linha('SessionStart')}\n`);
      await esperar(() => conversas.length === 1);
      assert.deepEqual(conversas, [`t-1 ${K1}`]);
      assert.deepEqual(s.estado(), { disponivel: true, motivo: null, ativos: [] });
    } finally { s.parar(); }
  }
});
```

In `test/servico-subagentes.test.ts`, replace the test at lines 91-101 ("opção desligada: nada é preparado…") with:

```ts
test('opção desligada: o Claude recebe só o gancho da conversa (claude-sessao.json), sem painéis, e isso não é um aviso de falha', () => {
  const m = montar({ ligado: () => false });
  try {
    const x = m.servico.extrasClaude({ terminalId: 't-1', comando: 'C:\\bin\\claude.exe', cwd: m.tmp });
    assert.deepEqual(x, { args: ['--settings', join(m.tmp, 'dados', 'hooks', 'claude-sessao.json')], env: { TERMINAL_IA_TERMINAL_ID: 't-1' } });
    assert.deepEqual(Object.keys((JSON.parse(readFileSync(x!.args[1]!, 'utf8')) as { hooks: object }).hooks), ['SessionStart']);
    assert.deepEqual(m.servico.estado(), { disponivel: true, motivo: null, ativos: [] });
    assert.deepEqual(m.logs, []);
  } finally { m.limpar(); }
  const semNode = montar({ ligado: () => false, nodeDisponivel: false });
  try {
    assert.equal(semNode.servico.extrasClaude({ terminalId: 't-1', comando: 'C:\\bin\\claude.exe', cwd: semNode.tmp }), null, 'sem node, nem a conversa');
    assert.equal(semNode.servico.estado().motivo, null, 'desligada, a falta do node não interessa');
  } finally { semNode.limpar(); }
});
```

In the next test (lines 103-120, "opção lida a cada Claude…"), replace the three `abrir` assertions:
- `assert.equal(abrir('t-1'), null);` becomes `assert.match(abrir('t-1')?.args[1] ?? '', /claude-sessao\.json$/);`
- `assert.equal(abrir('t-2')?.args[0], '--settings');` becomes `assert.match(abrir('t-2')?.args[1] ?? '', /claude-settings\.json$/);`
- `assert.equal(abrir('t-3'), null);` becomes `assert.match(abrir('t-3')?.args[1] ?? '', /claude-sessao\.json$/);`

In `test/hooks-config.test.ts:15`, change the title `'montarConfigHooks: os 3 eventos, assíncronos, com o caminho entre aspas'` to `'montarConfigHooks: os 4 eventos, assíncronos, com o caminho entre aspas'`. The assertions already loop over `EVENTOS_HOOK`.

In `test/ligacao.test.ts`, the test at line 178 pins the old "panels off" launch:
- Change its title to `'opção dos painéis desligada: o próximo Claude abre só com o gancho da conversa; um valor estranho vale ligada'`.
- Replace line 191, `assert.equal(await abrir(false), 'argumentos [] variável null');`, with:

```ts
  assert.match(await abrir(false), /^argumentos \["--settings",".+claude-sessao\.json"\] variável "ID"$/);
```

- Line 193 (`abrir('talvez')`) stays: its regex already accepts `claude-settings.json`.

- [ ] **Step 3: Run them to see them fail**

Run: `SC node --test test/sessao-captura.test.ts test/servico-subagentes.test.ts test/hooks-config.test.ts`

Expected: FAIL.
- `sessao-captura.test.ts` fails to load: `does not provide an export named 'EVENTOS_SESSAO'`.
- In `servico-subagentes.test.ts`, the new "opção desligada" test fails: `null` instead of `{ args: [...] }`.
- `ligacao.test.ts` is not run yet: it builds the whole app, so it runs in Step 8.

- [ ] **Step 4: Change `src/main/subagentes/hooks-config.ts`**

Replace lines 4-7:

```ts
// Gera <userData>/hooks/: hook.cjs (cópia de dist/main/hook.cjs) e claude-settings.json, que o app passa ao
// Claude com --settings. Nada em ~/.claude é lido ou alterado.
export const EVENTOS_HOOK = ['SubagentStart', 'SubagentStop', 'SessionEnd'] as const;
export const VAR_TERMINAL = 'TERMINAL_IA_TERMINAL_ID';
```

with:

```ts
// Gera <userData>/hooks/: hook.cjs (cópia de dist/main/hook.cjs), claude-settings.json (com os painéis de subagente) e
// claude-sessao.json (sem eles), que o app passa ao Claude com --settings. Nada em ~/.claude é lido ou alterado.
// SessionStart traz o código da conversa de cada aba, que volta ao reabrir o app (src/shared/retomada.ts).
export const EVENTOS_HOOK = ['SubagentStart', 'SubagentStop', 'SessionEnd', 'SessionStart'] as const;
export type EventoHook = typeof EVENTOS_HOOK[number];
/** Sem os painéis de subagente: só o gancho que guarda o código da conversa. */
export const EVENTOS_SESSAO: readonly EventoHook[] = ['SessionStart'];
export const VAR_TERMINAL = 'TERMINAL_IA_TERMINAL_ID';
```

Replace `montarConfigHooks` (lines 16-22) with:

```ts
export function montarConfigHooks(arquivoHookSeguro: string, eventos: readonly EventoHook[] = EVENTOS_HOOK): string {
  const hooks: Record<string, unknown> = {};
  for (const ev of eventos) {
    hooks[ev] = [{ hooks: [{ type: 'command', command: `node "${arquivoHookSeguro}" ${ev}`, async: true }] }];
  }
  return JSON.stringify({ hooks }, null, 2) + '\n';
}
```

Replace `ResultadoHooks` (lines 25-27) with:

```ts
export type ResultadoHooks =
  | { ok: true; pastaHooks: string; arquivoSettings: string; arquivoSessao: string; arquivoHook: string; pastaFila: string }
  | { ok: false; motivo: string };
```

Replace `prepararHooks` (lines 48-66) with:

```ts
export function prepararHooks(o: OpcoesHooks): ResultadoHooks {
  if (!o.nodeDisponivel) return { ok: false, motivo: 'Node.js não encontrado no PATH.' };
  const pastaHooks = path.join(o.pastaUserData, 'hooks');
  const arquivoHook = path.join(pastaHooks, 'hook.cjs');
  const arquivoSettings = path.join(pastaHooks, 'claude-settings.json');
  const arquivoSessao = path.join(pastaHooks, 'claude-sessao.json');
  const pastaFila = pastaDaFila(o.pastaUserData);
  const seguro = caminhoSeguroParaComando(arquivoHook);
  if (!seguro || !caminhoSeguroParaComando(arquivoSettings) || !caminhoSeguroParaComando(arquivoSessao)) {
    return { ok: false, motivo: 'A pasta de dados do app tem um caractere que o Windows não aceita num comando.' };
  }
  try {
    mkdirSync(pastaFila, { recursive: true });
    gravarSeMudou(arquivoHook, readFileSync(o.fonteHook, 'utf8'));
    gravarSeMudou(arquivoSettings, montarConfigHooks(seguro));
    gravarSeMudou(arquivoSessao, montarConfigHooks(seguro, EVENTOS_SESSAO));
  } catch (e) {
    return { ok: false, motivo: `Não foi possível preparar os hooks: ${(e as Error).message}` };
  }
  return { ok: true, pastaHooks, arquivoSettings, arquivoSessao, arquivoHook, pastaFila };
}
```

- [ ] **Step 5: Change `src/main/subagentes/hook.cjs`**

- Line 2: change `// Hook do Terminal IA para o Claude Code: SubagentStart, SubagentStop e SessionEnd.` to `// Hook do Terminal IA para o Claude Code: SubagentStart, SubagentStop, SessionEnd e SessionStart (o código da conversa da aba).`.
- Line 12: change `const EVENTOS = ['SubagentStart', 'SubagentStop', 'SessionEnd'];` to `const EVENTOS = ['SubagentStart', 'SubagentStop', 'SessionEnd', 'SessionStart'];`.
- `CAMPOS` stays as it is: `session_id` is already in it.

- [ ] **Step 6: Change `src/main/subagentes/fila.ts`**

After line 3 (`import { ID_AGENTE, … } from '../../shared/eventos.ts';`), add:

```ts
import { conversaValida } from '../../shared/retomada.ts';
```

Replace lines 9-11 (`export type ResultadoFila = …`) with:

```ts
export type ResultadoFila =
  | { tipo: 'sinal'; sinal: SinalSubagente }
  | { tipo: 'conversa'; terminalId: string; conversa: string; ts: number }
  | { tipo: 'invalido'; motivo: string };
```

In `interpretarLinhaFila`, right after line 25 (`const ts = r.ts;`), insert:

```ts
  // SessionStart: o código da conversa que o Claude desta aba abriu (início, /clear, /resume, compactação). Só UUID.
  if (r.evento === 'SessionStart') {
    if (!conversaValida(r.session_id)) return invalido('session_id');
    return { tipo: 'conversa', terminalId: idArquivo, conversa: r.session_id, ts };
  }
```

Replace `OpcoesFila` (lines 49-54) with:

```ts
export interface OpcoesFila {
  pasta: string;
  aoSinal: (s: SinalSubagente) => void;
  /** SessionStart: o código da conversa deste terminal (troca a cada /clear ou /resume). */
  aoConversa?: (terminalId: string, conversa: string) => void;
  aoDescartar?: (motivo: string) => void;
  intervaloMs?: number;
}
```

Replace `tratarLinha` (lines 214-223) with:

```ts
  private tratarLinha(id: string, linha: string): void {
    const r = interpretarLinhaFila(linha, id);
    if (r.tipo === 'invalido') { this.descartar(r.motivo); return; }
    if (r.tipo === 'conversa') {
      try { this.o.aoConversa?.(r.terminalId, r.conversa); } catch { /* o consumidor não pode perder as linhas seguintes */ }
      return;
    }
    const chave = chaveDe(r.sinal);
    if (chave !== null) {
      if (this.vistos.has(chave)) return;
      this.vistos.add(chave);
    }
    try { this.o.aoSinal(r.sinal); } catch { /* o consumidor não pode perder as linhas seguintes */ }
  }
```

- [ ] **Step 7: Change `src/main/subagentes/servico.ts`**

In `OpcoesServico` (lines 12-25), after `aoDados: (d: DadosSubagente) => void;`, add:

```ts
  /** SessionStart de um Claude aberto pelo app, com ou sem os painéis: o código da conversa daquele terminal. */
  aoConversa?: (terminalId: string, conversa: string) => void;
```

In `iniciar()`, replace the `new ObservadorFila({…})` call (lines 105-108) with:

```ts
      const f = new ObservadorFila({
        pasta: pastaFila, intervaloMs: o.intervaloFilaMs, aoSinal: (s) => c.receber(s),
        aoConversa: (id, conversa) => {
          try { o.aoConversa?.(id, conversa); } catch (e) { registrar(`falha ao guardar a conversa (código ${codigoDe(e)})`); }
        },
        aoDescartar: (m) => registrar(`linha da fila descartada (${m})`),
      });
```

Replace line 120 (`if (ligado()) iniciar();`) with:

```ts
  // Sempre, com ou sem os painéis: o SessionStart de cada Claude guarda o código da conversa da aba (retomada ao reabrir).
  iniciar();
```

In `extrasClaude`, replace lines 125-127:

```ts
        if (parado || !ligado()) return null; // desligada: o Claude abre como abria antes do recurso, e nada é preparado
        if (!fila) iniciar(); // uma falha passageira (pasta ocupada, antivírus) não dura até o app reiniciar
        if (!fila || !central) return null;
```

with:

```ts
        if (parado) return null;
        // Desligada: sem os painéis, mas com o gancho que guarda o código da conversa (claude-sessao.json).
        const paineis = ligado();
        if (!fila) iniciar(); // uma falha passageira (pasta ocupada, antivírus) não dura até o app reiniciar
        if (!fila || !central) return null;
```

Replace line 142 (`const args = ['--settings', h.arquivoSettings];`) with:

```ts
        const args = ['--settings', paineis ? h.arquivoSettings : h.arquivoSessao];
```

- [ ] **Step 8: Run the tests to see them pass**

Run: `SC node --test --test-timeout=150000 test/sessao-captura.test.ts test/servico-subagentes.test.ts test/hooks-config.test.ts test/hook-script.test.ts test/fila.test.ts test/fixtures-subagente.test.ts test/subagente-ponta-a-ponta.test.ts test/subagentes-saida.test.ts test/ligacao.test.ts && SC npm run typecheck`

Expected: PASS: `# fail 0` and typecheck silent.

If a file named above does not exist in the worktree, drop it from the command. Check with `ls test/*.test.ts`.

- [ ] **Step 9: Commit**

```bash
git add src/main/subagentes/hooks-config.ts src/main/subagentes/hook.cjs src/main/subagentes/fila.ts src/main/subagentes/servico.ts test/fixtures/subagente/hook-session-start.json test/sessao-captura.test.ts test/servico-subagentes.test.ts test/hooks-config.test.ts test/ligacao.test.ts
SC git commit -m "feat(sessao): gancho SessionStart guarda o código da conversa do Claude, com ou sem os painéis" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Resuming in the PTY manager, ready signal and "a IA terminou sozinha"

**Files:**
- Create: `src/main/sinal-pronto.ts`, `test/apoio/relogio-falso.ts`
- Modify: `src/main/pty-manager.ts:1-12` (imports), `:14-27` (`Entrada`), `:29-30` (`OpcoesCriar`), `:36-46` (`OpcoesGerenciador`), `:76-94` (fields, constructor), `:121-127` (`falhar`), `:129-187` (`criar` up to `onExit`), `:238-245` (`fechar`), after `:261-265` (new methods)
- Test: `test/sinal-pronto.test.ts` (new), `test/pty-retomada.test.ts` (new)

**Interfaces:**
- Consumes: `argumentosDeRetomada`, `MAX_ULTIMA_LINHA` (Task 1).
- Produces (`src/main/sinal-pronto.ts`):
  - `interface Relogio { agora(): number; agendar(fn: () => void, ms: number): unknown; cancelar(t: unknown): void }`;
  - `RELOGIO_REAL: Relogio`;
  - `SILENCIO_PRONTO_MS = 500`, `TETO_PRONTO_MS = 15_000`, `JANELA_FALHA_MS = 10_000`;
  - `temTexto(dados: string): boolean`;
  - `ultimaLinha(saida: string): string | null`;
  - `type ResultadoPronto = 'pronto' | 'falhou' | null`;
  - `class SinalPronto`, built with `{ aoPronto(): void; aoFalhou(): void; processoVivo?(): boolean; relogio?: Relogio }`, with methods `saida(dados)`, `terminou()`, `parar()` and getter `resultado`;
  - `pidVivo(pid: number): boolean`.
- Produces (`GerenciadorPty`):
  - `OpcoesCriar.retomar?: string`;
  - `OpcoesGerenciador`: `aoSairSozinho?(id)`, `aoPronto?(id)`, `aoRetomadaFalhou?(id, linha: string | null)`, `relogio?: Relogio`, `pidVivo?(pid): boolean`;
  - methods `existe(id): boolean`, `estaVivo(id): boolean`, `marcarSaidaDoApp(sim: boolean): void`.
- Produces (`test/apoio/relogio-falso.ts`): `relogioFalso(): { relogio: Relogio; andar(ms: number): void; agora(): number }`.

Why the PID check: on Windows, `@lydell/node-pty-win32-x64/lib/windowsPtyAgent.js` delays `exit` by `FLUSH_DATA_INTERVAL = 1000` ms after the process ends. Suppose the CLI prints "No conversation found…" and exits after 100 ms. Without asking about the PID, the 500 ms silence would declare "pronto" before `exit` arrived, and the failure would never show. The first output that counts is the first chunk with visible text: ConPTY's start-up escape sequences do not count.

- [ ] **Step 1: Write the fake clock helper**

`test/apoio/relogio-falso.ts`:

```ts
// Relógio dos testes: o tempo só anda com andar(ms), e cada tarefa roda na hora marcada, na ordem (empate: a mais antiga).
import type { Relogio } from '../../src/main/sinal-pronto.ts';

export function relogioFalso(): { relogio: Relogio; andar(ms: number): void; agora(): number } {
  let agora = 0;
  let seq = 0;
  const tarefas = new Map<number, { quando: number; fn: () => void }>();
  const relogio: Relogio = {
    agora: () => agora,
    agendar: (fn, ms) => { const id = ++seq; tarefas.set(id, { quando: agora + ms, fn }); return id; },
    cancelar: (t) => { tarefas.delete(t as number); },
  };
  const andar = (ms: number): void => {
    const fim = agora + ms;
    for (;;) {
      let proxima: [number, { quando: number; fn: () => void }] | undefined;
      for (const par of tarefas) if (par[1].quando <= fim && (!proxima || par[1].quando < proxima[1].quando)) proxima = par;
      if (!proxima) break;
      tarefas.delete(proxima[0]);
      agora = proxima[1].quando;
      proxima[1].fn();
    }
    agora = fim;
  };
  return { relogio, andar, agora: () => agora };
}
```

- [ ] **Step 2: Write the failing tests**

`test/sinal-pronto.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { JANELA_FALHA_MS, pidVivo, SILENCIO_PRONTO_MS, SinalPronto, TETO_PRONTO_MS, temTexto, ultimaLinha } from '../src/main/sinal-pronto.ts';
import { relogioFalso } from './apoio/relogio-falso.ts';

function montar(vivo: () => boolean = () => true) {
  const r = relogioFalso();
  const fatos: string[] = [];
  const s = new SinalPronto({
    relogio: r.relogio, processoVivo: vivo,
    aoPronto: () => { fatos.push(`pronto ${r.agora()}`); }, aoFalhou: () => { fatos.push(`falhou ${r.agora()}`); },
  });
  return { s, r, fatos };
}

test('tempos da spec', () => {
  assert.deepEqual([SILENCIO_PRONTO_MS, TETO_PRONTO_MS, JANELA_FALHA_MS], [500, 15_000, 10_000]);
});

test('temTexto: as sequências do ConPTY ao abrir não contam como a CLI escrevendo', () => {
  assert.equal(temTexto('\x1b[?9001h\x1b[?1004h'), false);
  assert.equal(temTexto('\x1b]0;C:\\WINDOWS\\system32\\cmd.exe\x07\x1b[?25l\x1b[2J\x1b[m\x1b[H'), false);
  assert.equal(temTexto('\r\n  \t'), false);
  assert.equal(temTexto('\x1b[32mmensagem\x1b[0m'), true);
});

test('ultimaLinha: a última linha com texto, sem cores, cursor nem título; null sem texto; no máximo 300 caracteres', () => {
  assert.equal(ultimaLinha('\x1b[?25l\x1b[2J\x1b[m\x1b[HNo conversation found with session ID: abc\r\n\x1b[?25h'), 'No conversation found with session ID: abc');
  assert.equal(ultimaLinha('um\r\ndois\r\n\r\n   \r\n'), 'dois');
  assert.equal(ultimaLinha('\x1b]0;título\x07\x1b[31mvermelho\x1b[0m'), 'vermelho');
  assert.equal(ultimaLinha('\x1b[1;1Hprimeira\x1b[2;1Hsegunda'), 'segunda', 'o ConPTY muda de linha movendo o cursor');
  assert.equal(ultimaLinha('a\x1b[3Cb'), 'a   b', 'e troca espaços por "anda N colunas"');
  assert.equal(ultimaLinha('a\x07b\x00c'), 'abc');
  assert.equal(ultimaLinha('\x1b[?9001h\x1b[?1004h'), null);
  assert.equal(ultimaLinha(''), null);
  assert.equal(ultimaLinha('x'.repeat(500))?.length, 300);
});

test('pronto: 500 ms de silêncio depois da primeira saída com texto; cada saída recomeça a contagem; uma vez só', () => {
  const { s, r, fatos } = montar();
  r.andar(1000);
  s.saida('\x1b[?9001h\x1b[?1004h'); // o ConPTY abrindo: ainda não é a CLI
  r.andar(600);
  assert.deepEqual(fatos, []);
  s.saida('mensagem 1');
  r.andar(400);
  s.saida('mensagem 2');
  r.andar(499);
  assert.deepEqual(fatos, []);
  r.andar(1);
  assert.deepEqual(fatos, ['pronto 2500']);
  s.saida('mais');
  r.andar(1000);
  s.terminou();
  assert.deepEqual([fatos, s.resultado], [['pronto 2500'], 'pronto']);
});

test('teto: aos 15 s sem o sinal, pronto mesmo assim (sem saída nenhuma, ou com saída sem parar)', () => {
  const a = montar();
  a.r.andar(14_999);
  assert.deepEqual(a.fatos, []);
  a.r.andar(1);
  assert.deepEqual(a.fatos, ['pronto 15000']);
  const b = montar();
  for (let t = 0; t < 15_000; t += 100) { b.s.saida('x'); b.r.andar(100); }
  assert.deepEqual(b.fatos, ['pronto 15000']);
});

test('conversa sumida: o processo termina em até 10 s sem o sinal → falhou; depois dos 10 s → pronto', () => {
  const a = montar();
  a.s.saida('No conversation found');
  a.r.andar(200);
  a.s.terminou();
  a.r.andar(20_000);
  assert.deepEqual([a.fatos, a.s.resultado], [['falhou 200'], 'falhou']);
  const b = montar();
  b.r.andar(10_000);
  b.s.terminou();
  assert.deepEqual(b.fatos, ['falhou 10000']);
  const c = montar();
  c.r.andar(10_001);
  c.s.terminou();
  assert.deepEqual(c.fatos, ['pronto 10001']);
});

test('Windows: com o processo já morto no fim do silêncio, quem decide é o "exit" (que chega 1 s depois)', () => {
  let vivo = true;
  const { s, r, fatos } = montar(() => vivo);
  s.saida('No conversation found with session ID: x\r\n');
  r.andar(100);
  vivo = false;
  r.andar(400);
  assert.deepEqual(fatos, []);
  r.andar(700);
  s.terminou();
  assert.deepEqual(fatos, ['falhou 1200']);
});

test('parar(): nada mais é avisado; quem ouve e lança não derruba', () => {
  const { s, r, fatos } = montar();
  s.saida('x');
  s.parar();
  r.andar(20_000);
  s.terminou();
  assert.deepEqual([fatos, s.resultado], [[], null]);
  const t = new SinalPronto({ relogio: r.relogio, aoPronto: () => { throw new Error('x'); }, aoFalhou: () => {} });
  assert.doesNotThrow(() => { t.saida('x'); r.andar(500); });
  assert.equal(t.resultado, 'pronto');
});

test('pidVivo: só consulta; o próprio processo vive, um filho que já saiu não, e pid inválido conta como vivo', () => {
  assert.equal(pidVivo(process.pid), true);
  const filho = spawnSync(process.execPath, ['-e', '']); // nosso filho, que já terminou
  assert.equal(typeof filho.pid, 'number');
  assert.equal(pidVivo(filho.pid!), false);
  for (const p of [0, -5, 1.5, Number.NaN]) assert.equal(pidVivo(p), true, String(p));
});
```

`test/pty-retomada.test.ts`:

```ts
// Retomar a conversa no GerenciadorPty: argumentos, sinal de pronto, conversa sumida e quando o fim do processo apaga a
// conversa. PTY e relógio falsos: nenhum processo e nenhuma espera de verdade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import type { IPty } from '@lydell/node-pty';
import { GerenciadorPty, type ContextoLancamento, type ExtrasLancamento } from '../src/main/pty-manager.ts';
import type { TipoCli } from '../src/shared/eventos.ts';
import { relogioFalso } from './apoio/relogio-falso.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
const SETTINGS = 'C:/dados/hooks/claude-settings.json';

function ptyFalso(pid: number) {
  let aoSair: ((e: { exitCode: number }) => void) | null = null;
  let aoDados: ((d: string) => void) | null = null;
  const pty = {
    pid,
    onData(cb: (d: string) => void) { aoDados = cb; return { dispose() {} }; },
    onExit(cb: (e: { exitCode: number }) => void) { aoSair = cb; return { dispose() {} }; },
    write() {}, resize() {},
    kill() { setImmediate(() => aoSair?.({ exitCode: 0 })); },
  };
  return { pty: pty as unknown as IPty, dados: (d: string) => aoDados?.(d), sair: () => aoSair?.({ exitCode: 1 }) };
}

interface Opcoes { resolver?: (t: TipoCli) => string | null; extras?: (c: ContextoLancamento) => ExtrasLancamento | null; vivo?: (pid: number) => boolean }
function montar(o: Opcoes = {}) {
  const r = relogioFalso();
  const fatos: string[] = [];
  const chamadas: { arquivo: string; args: string[] | string }[] = [];
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const g = new GerenciadorPty((e) => { if (e.tipo === 'terminal.estado') fatos.push(`estado ${e.terminalId} ${e.estado}`); }, () => {}, {
    resolverComando: o.resolver ?? ((t) => (t === 'comum' ? 'cmd.exe' : `C:\\bin\\${t}.exe`)),
    spawn: ((arquivo: string, args: string[] | string) => {
      chamadas.push({ arquivo, args });
      const f = ptyFalso(100 + falsos.length);
      falsos.push(f);
      return f.pty;
    }) as never,
    extrasClaude: o.extras ?? ((c) => ({ args: ['--settings', SETTINGS], env: { TERMINAL_IA_TERMINAL_ID: c.terminalId } })),
    aoSairSozinho: (id) => { fatos.push(`saiu ${id}`); },
    aoPronto: (id) => { fatos.push(`pronto ${id}`); },
    aoRetomadaFalhou: (id, linha) => { fatos.push(`falhou ${id} ${linha}`); },
    relogio: r.relogio,
    pidVivo: o.vivo ?? (() => true),
  });
  const abrir = (id: string, tipo: TipoCli, retomar?: string): void => {
    g.criar({ id, tipo, cwd: tmpdir(), cols: 80, rows: 24, ...(retomar === undefined ? {} : { retomar }) });
  };
  return { g, r, fatos, chamadas, falsos, abrir };
}
const ciclo = () => new Promise((r) => setImmediate(r));

test('retomar: --resume <código> antes do --settings, num array, sem shell; sem retomar, como antes', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.abrir('t2', 'claude');
  assert.deepEqual(m.chamadas, [
    { arquivo: 'C:\\bin\\claude.exe', args: ['--resume', K1, '--settings', SETTINGS] },
    { arquivo: 'C:\\bin\\claude.exe', args: ['--settings', SETTINGS] },
  ]);
  m.g.encerrarTodos();
});

test('retomar com código inválido, num tipo que não retoma ou sem a CLI: nada abre, a falha vem sem linha e o terminal fica indisponível', async () => {
  const m = montar();
  m.abrir('a', 'claude', 'nao-e-uuid');
  m.abrir('b', 'codex', K1);
  const semCli = montar({ resolver: () => null });
  semCli.abrir('c', 'claude', K1);
  assert.deepEqual([m.chamadas, semCli.chamadas], [[], []]);
  await ciclo();
  assert.deepEqual(m.fatos, ['falhou a null', 'estado a indisponivel', 'falhou b null', 'estado b indisponivel']);
  assert.deepEqual(semCli.fatos, ['falhou c null', 'estado c indisponivel'], 'falha ao abrir não é a IA terminando: a conversa fica');
  assert.deepEqual([m.g.existe('a'), m.g.estaVivo('a')], [true, false]);
});

test('sinal de pronto: só depois da primeira saída com texto e 500 ms de silêncio, uma vez; terminal novo não tem sinal', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.abrir('t2', 'claude');
  const [p, novo] = m.falsos;
  p!.dados('\x1b[?9001h\x1b[?1004h');
  novo!.dados('conversa nova');
  m.r.andar(2000);
  assert.deepEqual(m.fatos, []);
  p!.dados('mensagem 1 da conversa\r\n');
  m.r.andar(300);
  p!.dados('mensagem 2 da conversa\r\n');
  m.r.andar(499);
  assert.deepEqual(m.fatos, []);
  m.r.andar(1);
  assert.deepEqual(m.fatos, ['pronto t1']);
  p!.dados('mais');
  m.r.andar(20_000);
  assert.deepEqual(m.fatos, ['pronto t1']);
  m.g.encerrarTodos();
});

test('teto: aos 15 s sem o sinal, pronto', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.r.andar(15_000);
  assert.deepEqual(m.fatos, ['pronto t1']);
  m.g.encerrarTodos();
});

test('conversa sumida: o processo sai em até 10 s sem o sinal; primeiro a conversa é apagada, depois a falha com a última linha, depois o estado', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados(`\x1b[?25l\x1b[HNo conversation found with session ID: ${K1}\r\n\x1b[?25h`);
  m.r.andar(200);
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['saiu t1', `falhou t1 No conversation found with session ID: ${K1}`, 'estado t1 encerrado']);
  m.g.encerrarTodos();
});

test('Windows: com o processo já morto no fim do silêncio, o sinal espera o "exit", que chega 1 s depois', () => {
  let vivo = true;
  const m = montar({ vivo: () => vivo });
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados('No conversation found with session ID: x\r\n');
  m.r.andar(100);
  vivo = false;
  m.r.andar(1000);
  assert.deepEqual(m.fatos, []);
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['saiu t1', 'falhou t1 No conversation found with session ID: x', 'estado t1 encerrado']);
  m.g.encerrarTodos();
});

test('saída depois de 10 s sem o sinal: o terminal aparece (pronto); não é falha', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.r.andar(10_500);
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['saiu t1', 'pronto t1', 'estado t1 indisponivel']);
  m.g.encerrarTodos();
});

test('a IA que termina sozinha com o app aberto avisa aoSairSozinho, também sem retomar', () => {
  const m = montar();
  m.abrir('x', 'claude');
  m.falsos[0]!.dados('oi');
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['saiu x', 'estado x encerrado']);
  m.g.encerrarTodos();
});

test('fechar a aba e o app saindo (ou instalando uma atualização) não contam como a IA terminar sozinha', async () => {
  const m = montar();
  m.abrir('a', 'claude', K1);
  m.abrir('b', 'claude');
  m.abrir('c', 'comum');
  m.g.fechar('a');
  await ciclo(); // o kill do PTY falso sai no próximo ciclo
  m.g.marcarSaidaDoApp(true);
  m.falsos[1]!.sair(); // o Windows fechou o Claude antes do app
  m.g.encerrarTodos();
  await ciclo();
  m.r.andar(20_000);
  assert.deepEqual(m.fatos.filter((f) => !f.startsWith('estado')), [], 'nem "saiu", nem pronto/falha da aba fechada');
  const n = montar();
  n.abrir('x', 'claude');
  n.g.marcarSaidaDoApp(true);
  n.g.marcarSaidaDoApp(false); // a instalação falhou: o app continua aberto
  n.falsos[0]!.sair();
  assert.deepEqual(n.fatos.filter((f) => f.startsWith('saiu')), ['saiu x']);
  n.g.encerrarTodos();
});

test('existe e estaVivo: o terminal desta execução existe até fechar; vivo só enquanto o processo roda', () => {
  const m = montar();
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [false, false]);
  m.abrir('t1', 'claude', K1);
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [true, true]);
  m.falsos[0]!.sair();
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [true, false]);
  m.g.fechar('t1');
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [false, false]);
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `SC node --test test/sinal-pronto.test.ts test/pty-retomada.test.ts`

Expected: FAIL. Both files fail to load: `Cannot find module '…/src/main/sinal-pronto.ts'`.

- [ ] **Step 4: Create `src/main/sinal-pronto.ts`**

```ts
// Sinal de pronto da conversa retomada (terminal:pronto), conversa sumida (terminal:retomada-falhou) e a última linha que a
// CLI escreveu. O relógio é injetado: os testes não esperam de verdade.
import { MAX_ULTIMA_LINHA } from '../shared/retomada.ts';

export interface Relogio { agora(): number; agendar(fn: () => void, ms: number): unknown; cancelar(t: unknown): void }
export const RELOGIO_REAL: Relogio = {
  agora: () => Date.now(),
  agendar: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  cancelar: (t) => { clearTimeout(t as ReturnType<typeof setTimeout>); },
};

/** Silêncio depois da primeira saída com texto: a CLI acabou de redesenhar a conversa. */
export const SILENCIO_PRONTO_MS = 500;
/** Sem o sinal até aqui, o terminal aparece mesmo assim. */
export const TETO_PRONTO_MS = 15_000;
/** O processo retomado que termina até aqui sem o sinal: a conversa não existe mais. */
export const JANELA_FALHA_MS = 10_000;

// OSC (título), CSI (cores, cursor, modos), conjunto de caracteres e os escapes de dois caracteres.
const ESCAPES = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[()#][0-9A-Za-z]|\x1b[@-_]/g;
// O ConPTY muda de linha movendo o cursor (CUP, CNL, CPL) e troca espaços por "anda N colunas" (CUF).
const MUDA_LINHA = /\x1b\[[0-9;]*[HfEF]/g;
const ANDA = /\x1b\[(\d*)C/g;
const CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** Há algo além de sequências de controle (as do ConPTY ao abrir não contam como a CLI escrevendo). */
export function temTexto(dados: string): boolean {
  return /[^\s\x00-\x1f\x7f]/.test(dados.replace(ESCAPES, ''));
}

/** A última linha com texto que a CLI escreveu, sem cores nem controles, com no máximo MAX_ULTIMA_LINHA caracteres. */
export function ultimaLinha(saida: string): string | null {
  const texto = saida
    .replace(MUDA_LINHA, '\n')
    .replace(ANDA, (_m: string, n: string) => ' '.repeat(Math.min(Number(n || '1'), 200)))
    .replace(ESCAPES, '');
  const linhas = texto.split(/\r\n|\r|\n/).map((l) => l.replace(CONTROLES, '').trim()).filter((l) => l !== '');
  const ultima = linhas.at(-1);
  return ultima === undefined ? null : ultima.slice(0, MAX_ULTIMA_LINHA);
}

export type ResultadoPronto = 'pronto' | 'falhou' | null;
export interface OpcoesSinal {
  aoPronto: () => void;
  aoFalhou: () => void;
  /**
   * O processo ainda roda? No Windows o 'exit' do node-pty chega 1 s ou mais depois de o processo sair (ele espera a saída
   * que falta): sem esta pergunta, a CLI que recusa a conversa e sai daria o sinal de pronto antes do 'exit'.
   */
  processoVivo?: () => boolean;
  relogio?: Relogio;
}

/** Um por terminal retomado, do spawn até o fim. Avisa uma vez só: pronto ou falhou. */
export class SinalPronto {
  private readonly o: OpcoesSinal;
  private readonly relogio: Relogio;
  private readonly inicio: number;
  private viuTexto = false;
  private silencio: unknown = null;
  private teto: unknown = null;
  private fim: ResultadoPronto = null;
  private parado = false;

  constructor(o: OpcoesSinal) {
    this.o = o;
    this.relogio = o.relogio ?? RELOGIO_REAL;
    this.inicio = this.relogio.agora();
    this.teto = this.relogio.agendar(() => { this.teto = null; this.concluir('pronto'); }, TETO_PRONTO_MS);
  }

  get resultado(): ResultadoPronto { return this.fim; }

  /** Cada pedaço da saída do processo. */
  saida(dados: string): void {
    if (this.fim !== null || this.parado) return;
    if (!this.viuTexto) {
      if (!temTexto(dados)) return;
      this.viuTexto = true;
    }
    if (this.silencio !== null) this.relogio.cancelar(this.silencio);
    this.silencio = this.relogio.agendar(() => { this.silencio = null; this.silenciou(); }, SILENCIO_PRONTO_MS);
  }

  /** O 'exit' do processo chegou. */
  terminou(): void {
    if (this.fim !== null || this.parado) return;
    this.concluir(this.relogio.agora() - this.inicio <= JANELA_FALHA_MS ? 'falhou' : 'pronto');
  }

  /** A aba fechou: nada mais é avisado. */
  parar(): void {
    this.parado = true;
    this.limpar();
  }

  private silenciou(): void {
    if (this.fim !== null || this.parado) return;
    let vivo = true;
    try { vivo = this.o.processoVivo?.() ?? true; } catch { vivo = true; }
    if (vivo) this.concluir('pronto');
    // Já saiu: o 'exit' vem a seguir, e terminou() decide entre falha e pronto. O teto continua valendo.
  }

  private limpar(): void {
    if (this.silencio !== null) this.relogio.cancelar(this.silencio);
    if (this.teto !== null) this.relogio.cancelar(this.teto);
    this.silencio = null;
    this.teto = null;
  }

  private concluir(r: 'pronto' | 'falhou'): void {
    if (this.fim !== null || this.parado) return;
    this.fim = r;
    this.limpar();
    try {
      if (r === 'pronto') this.o.aoPronto(); else this.o.aoFalhou();
    } catch { /* quem ouve nunca derruba o main */ }
  }
}

/**
 * Pergunta ao sistema se o processo existe. process.kill com o sinal 0 só consulta: nenhum processo é encerrado (no Windows,
 * o libuv lê o código de saída dele). Sem pid válido, ou sem permissão para consultar, conta como vivo: o 'exit' decide.
 */
export function pidVivo(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: unknown }).code === 'EPERM';
  }
}
```

- [ ] **Step 5: Change `src/main/pty-manager.ts`**

After line 12 (`import type { NomesDoClaude } from './nome-claude.ts';`), add:

```ts
import { argumentosDeRetomada } from '../shared/retomada.ts';
import { pidVivo, RELOGIO_REAL, SinalPronto, ultimaLinha, type Relogio } from './sinal-pronto.ts';
```

In `interface Entrada`, after `avisouFim: boolean;` (line 26), add:

```ts
  /** Só no terminal retomado: o sinal de pronto e o de conversa sumida. */
  sinal: SinalPronto | null;
```

Replace lines 29-30 (`OpcoesCriar`) with:

```ts
/**
 * `pedido`: o primeiro pedido à IA (Claude ou Codex), como último argumento (o "Resolver com a IA" do painel Commit).
 * `retomar`: o código da conversa guardada, para --resume. Só o main o tem: vem do banco, nunca da tela.
 */
export interface OpcoesCriar { id: string; tipo: TipoCli; cwd: string; cols: number; rows: number; pedido?: string; retomar?: string }
```

In `OpcoesGerenciador`, after `aoTerminalEncerrado?: (id: string) => void;` (line 45), add:

```ts
  /** O processo terminou sem o app pedir. Não contam: fechar a aba, sair do app, instalar uma atualização. */
  aoSairSozinho?: (id: string) => void;
  /** Terminal retomado: a CLI terminou de redesenhar a conversa, ou passaram 15 s (src/main/sinal-pronto.ts). */
  aoPronto?: (id: string) => void;
  /** Terminal retomado que terminou em até 10 s sem o sinal de pronto, ou que nem abriu. `linha`: a última que a CLI escreveu. */
  aoRetomadaFalhou?: (id: string, linha: string | null) => void;
  relogio?: Relogio;
  /** O processo ainda existe? Padrão: pidVivo, que só consulta. */
  pidVivo?: (pid: number) => boolean;
```

In the class, after `private nomes: NomesDoClaude | undefined;` (line 84), add:

```ts
  private aoSairSozinho: ((id: string) => void) | undefined;
  private aoPronto: ((id: string) => void) | undefined;
  private aoRetomadaFalhou: ((id: string, linha: string | null) => void) | undefined;
  private relogio: Relogio;
  private pidVivo: (pid: number) => boolean;
  /** O app está saindo (ou instalando uma atualização): o fim dos processos não apaga a conversa de ninguém. */
  private saindoDoApp = false;
```

In the constructor, after `this.aoTerminalEncerrado = opcoes.aoTerminalEncerrado;` (line 93), add:

```ts
    this.aoSairSozinho = opcoes.aoSairSozinho;
    this.aoPronto = opcoes.aoPronto;
    this.aoRetomadaFalhou = opcoes.aoRetomadaFalhou;
    this.relogio = opcoes.relogio ?? RELOGIO_REAL;
    this.pidVivo = opcoes.pidVivo ?? pidVivo;
```

Replace `falhar` (lines 121-127) with:

```ts
  private falhar(id: string, e: Entrada, retomando: boolean): void {
    e.vivo = false;
    this.pararMonitores(e);
    this.avisarFim(id, e);
    // setImmediate: a resposta do invoke (com o id) precisa chegar ao renderer antes do evento.
    setImmediate(() => {
      if (e.fechado) return;
      // Não abriu: não é a IA terminando, e a conversa fica guardada. A tela mostra o aviso de conversa que não voltou.
      if (retomando) { try { this.aoRetomadaFalhou?.(id, null); } catch { /* callback nunca derruba o main */ } }
      this.emitirEstado(id, e, 'indisponivel');
    });
  }
```

Replace the whole of `criar` from its first line through the end of `pty.onExit(…)` (lines 129-187) with the code below. The `setInterval` and the observer block (lines 188-203) stay as they are.

```ts
  criar(o: OpcoesCriar): void {
    const t = limitarTamanho(o.cols, o.rows) ?? { cols: 80, rows: 24 };
    const status = new StatusTerminal(t.cols, t.rows);
    const e: Entrada = {
      pty: null, status, observador: null, timer: null, buffer: '', ultimoEstado: null, vivo: false, recebeu: false, fechado: false, avisouFim: false,
      sinal: null,
    };
    this.terminais.set(o.id, e);
    const retomando = o.retomar !== undefined;
    let pty: IPty;
    try {
      const comando = this.resolver(o.tipo);
      if (!comando) throw new Error('CLI não encontrada');
      if (!statSync(o.cwd).isDirectory()) throw new Error('Pasta inexistente');
      // Nunca abre uma conversa nova no lugar da guardada: sem os argumentos de retomada, o terminal não abre.
      const retomada = o.retomar === undefined ? [] : argumentosDeRetomada(o.tipo, o.retomar);
      if (retomada === null) throw new Error('Conversa inválida');
      const env = { ...process.env } as { [k: string]: string };
      // Só para as CLIs (não procurar o executável na pasta do projeto); o terminal comum fica como o do usuário.
      if (process.platform === 'win32' && o.tipo !== 'comum') env.NoDefaultCurrentDirectoryInExePath = '1';
      let lista: string[] = [];
      if (o.tipo === 'claude' && this.extrasClaude) {
        try {
          const extras = this.extrasClaude({ terminalId: o.id, comando, cwd: o.cwd });
          if (extras && extrasValidos(extras) && prepararArgumentos(comando, [...extras.args]) !== null) {
            lista = [...extras.args];
            const protegida = env.NoDefaultCurrentDirectoryInExePath;
            Object.assign(env, extras.env);
            if (protegida !== undefined) env.NoDefaultCurrentDirectoryInExePath = protegida;
          }
        } catch {
          lista = []; // painéis de subagente são opcionais: o Claude abre normalmente
        }
      }
      const base = [...retomada, ...lista];
      // O pedido só vai se chegar intacto; se não, a IA abre sem ele (e com os extras).
      const comPedido = o.pedido !== undefined && (o.tipo === 'claude' || o.tipo === 'codex') ? prepararArgumentos(comando, [...base, o.pedido]) : null;
      const preparados = prepararArgumentos(comando, base);
      if (preparados === null && retomada.length > 0) throw new Error('Argumentos da retomada');
      const args: string[] | string = comPedido ?? preparados ?? [];
      pty = this.spawn(comando, args, { name: 'xterm-256color', cwd: o.cwd, cols: t.cols, rows: t.rows, env });
    } catch {
      this.falhar(o.id, e, retomando);
      return;
    }
    e.pty = pty;
    e.vivo = true;
    if (retomando) {
      const pid = pty.pid;
      e.sinal = new SinalPronto({
        relogio: this.relogio,
        processoVivo: () => this.pidVivo(pid),
        aoPronto: () => { if (!e.fechado) this.aoPronto?.(o.id); },
        aoFalhou: () => { if (!e.fechado) this.aoRetomadaFalhou?.(o.id, ultimaLinha(e.buffer)); },
      });
    }
    if (nomeAutomatico(o.tipo)) this.nomes?.abrir(o.id);
    pty.onData((dados) => {
      try {
        e.recebeu = true;
        e.buffer = aparar(e.buffer + dados);
        e.sinal?.saida(dados);
        void e.status.escrever(dados);
        this.aoDados(o.id, dados);
        this.nomes?.receber(o.id, dados);
      } catch {
        /* ignora */
      }
    });
    pty.onExit(() => {
      e.vivo = false;
      this.pararMonitores(e);
      this.avisarFim(o.id, e);
      if (e.fechado) return; // fechado pelo app: o terminal já saiu da tela e do banco
      // A IA terminou dentro da aba com o app aberto: a conversa dela não volta. Com o app saindo, o fim é do app.
      if (!this.saindoDoApp) { try { this.aoSairSozinho?.(o.id); } catch { /* callback nunca derruba o main */ } }
      e.sinal?.terminou(); // antes do estado: a tela recebe a falha (ou o pronto) antes do "encerrado"
      this.nomes?.encerrar(o.id);
      this.emitirEstado(o.id, e, e.recebeu ? 'encerrado' : 'indisponivel');
    });
```

In `fechar` (line 241), right after `e.fechado = true;`, add:

```ts
    e.sinal?.parar();
```

After `quantosVivos()` (lines 261-265), add:

```ts
  /** Há (ou houve, nesta execução do app) um processo para este terminal: a aba não está pausada. */
  existe(id: string): boolean {
    return this.terminais.has(id);
  }

  estaVivo(id: string): boolean {
    return this.terminais.get(id)?.vivo === true;
  }

  /**
   * true: daqui em diante o fim dos processos é do app (saída, instalação de atualização, Windows desligando) e a conversa de
   * cada aba fica guardada. false: a instalação falhou e o app continua aberto.
   */
  marcarSaidaDoApp(sim: boolean): void {
    this.saindoDoApp = sim;
  }
```

- [ ] **Step 6: Run the tests to see them pass**

Run: `SC node --test test/sinal-pronto.test.ts test/pty-retomada.test.ts test/pty-ciclo.test.ts test/pty-extras.test.ts test/pty-extras-real.test.ts test/nome-claude.test.ts test/argumentos-shim.test.ts test/subagentes-saida.test.ts && SC npm run typecheck`

Expected: PASS: `# fail 0`, typecheck silent.

- [ ] **Step 7: Commit**

```bash
git add src/main/sinal-pronto.ts src/main/pty-manager.ts test/apoio/relogio-falso.ts test/sinal-pronto.test.ts test/pty-retomada.test.ts
SC git commit -m "feat(sessao): retomar com --resume, sinal de pronto, conversa sumida e fim do processo que apaga a conversa" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 4: IPC: resume, start a new one, list paused tabs, save the active tab

**Files:**
- Create: `src/main/terminais-ipc.ts`
- Modify: `src/main/ipc.ts:1-33` (imports, `criarTerminal` moves out), `:63-67` (`config:salvar`), `:112-118` (`terminal:criar`, `terminal:listar`), `:157-169` (`criarCallbacks`)
- Modify: `src/shared/api.ts:1-2`, `:48`, after `:54`
- Modify: `src/preload/preload.ts:3`, `:23-24`, after `:30`
- Test: `test/terminais-ipc.test.ts` (new), `test/ipc-terminais.test.ts` (new)

**Interfaces:**
- Consumes:
  - `Banco.obterConversa`, `Banco.substituirTerminal` (Task 1);
  - `GerenciadorPty.criar/fechar/existe/estaVivo` (Task 3);
  - `OpcaoCriar`, `TerminalLista`, `podeRetomar`, `CHAVE_TERMINAL_ATIVO`, `MAX_ULTIMA_LINHA` (Task 1);
  - `JanelaRemover` (`src/main/remover-projeto.ts`).
- Produces (`src/main/terminais-ipc.ts`):
  - `criarTerminal(banco, gerenciador, projetoId: number, tipo: TipoCli, pedido?: string): Resp<TerminalReg>` (moved unchanged; `ipc.ts` re-exports it for `main.ts`);
  - `lerOpcao(bruto: unknown): OpcaoCriar | undefined | null`;
  - `tratarCriarTerminal(banco, gerenciador, janela: JanelaRemover | null, remetente: unknown, args: unknown[]): Resp<TerminalReg>`;
  - `listarTerminais(banco, gerenciador, nomes, janela: JanelaRemover | null, remetente: unknown, projetoId: unknown): TerminalLista[]`;
  - `configRecusada(chave: string, valor: unknown): string | null`.
- Produces (`criarCallbacks`): `aoPronto(id: string): void` sends `'terminal:pronto', id`; `aoRetomadaFalhou(id: string, linha: string | null): void` sends `'terminal:retomada-falhou', id, linha`.
- Produces (`Api.terminais`):
  - `criar(projetoId, tipo, opcao?: OpcaoCriar): Promise<Resp<TerminalReg>>`;
  - `listar(projetoId): Promise<TerminalLista[]>`;
  - `aoPronto(cb: (id: string) => void): () => void`;
  - `aoRetomadaFalhou(cb: (id: string, linha: string | null) => void): () => void`.
- Error texts (PT-BR):
  - 'Janela inválida.', 'Pedido inválido.', 'Projeto inválido.', 'Tipo de terminal inválido.';
  - 'Projeto não encontrado.', 'Terminal não encontrado.';
  - 'Este terminal não retoma conversas.', 'Esta aba não tem conversa para retomar.';
  - 'Este terminal já está aberto.', 'Este terminal ainda está rodando.', 'Terminal inválido.'
- `terminal:listar` stays an array (an existing channel). On a bad sender or a bad id it returns `[]`, as the other list channels do.

- [ ] **Step 1: Write the failing tests**

`test/terminais-ipc.test.ts`:

```ts
// terminal:criar (novo, retomar, substituir) e terminal:listar, sem electron: banco de verdade em memória e um gerenciador que anota.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Banco, type TerminalReg } from '../src/main/db.ts';
import type { OpcoesCriar } from '../src/main/pty-manager.ts';
import { configRecusada, lerOpcao, listarTerminais, tratarCriarTerminal } from '../src/main/terminais-ipc.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';
const pagina = {};
const janela = { isDestroyed: () => false, webContents: pagina };

function montar() {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  const q = b.adicionarProjeto('C:\\dev\\y', 2);
  const novo = (id: string, tipo: TipoCli, n: number, conversa: string | null = null, projetoId = p.id): void => {
    b.criarTerminal({ id, projetoId, tipo, titulo: `${n} · x` }, n);
    if (conversa) b.gravarConversa(id, conversa);
  };
  const criados: OpcoesCriar[] = [];
  const fechados: string[] = [];
  const existem = new Set<string>();
  const vivos = new Set<string>();
  const g = {
    criar: (o: OpcoesCriar) => { criados.push(o); existem.add(o.id); vivos.add(o.id); },
    fechar: (id: string) => { fechados.push(id); existem.delete(id); vivos.delete(id); },
    existe: (id: string) => existem.has(id),
    estaVivo: (id: string) => vivos.has(id),
  };
  const criar = (...args: unknown[]) => tratarCriarTerminal(b, g as never, janela, pagina, args);
  return { b, p, q, novo, criados, fechados, existem, vivos, g, criar };
}

test('lerOpcao: nada, retomar ou substituir, com um id de terminal; o resto é pedido inválido', () => {
  assert.equal(lerOpcao(undefined), undefined);
  assert.deepEqual(lerOpcao({ retomar: 't1' }), { retomar: 't1' });
  assert.deepEqual(lerOpcao({ substituir: 't-2' }), { substituir: 't-2' });
  for (const ruim of [null, 'x', 7, [], {}, { retomar: 't1', substituir: 't2' }, { retomar: '' }, { retomar: 'a b' }, { retomar: 7 },
    { conversa: K1 }, { retomar: 'x'.repeat(65) }, { retomar: '../t1' }]) {
    assert.equal(lerOpcao(ruim), null, JSON.stringify(ruim));
  }
});

test('terminal:criar sem opção: terminal novo, como antes', () => {
  const m = montar();
  const r = m.criar(m.p.id, 'claude');
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(m.criados, [{ id: r.dados.id, tipo: 'claude', cwd: 'C:\\dev\\x', cols: 80, rows: 24 }]);
  assert.equal(m.b.obterTerminal(r.dados.id)?.titulo, '1 · Claude Code');
});

test('retomar: abre com o código guardado no banco; recusa sem conversa, já aberto, de outro projeto ou tipo, e quem não retoma', () => {
  const m = montar();
  m.novo('c1', 'claude', 1, K1);
  m.novo('c2', 'claude', 2);
  m.novo('x1', 'codex', 3);
  m.novo('o1', 'claude', 4, K2, m.q.id);
  assert.deepEqual(m.criar(m.p.id, 'claude', { retomar: 'c1' }), { ok: true, dados: m.b.obterTerminal('c1') });
  assert.deepEqual(m.criados, [{ id: 'c1', tipo: 'claude', cwd: 'C:\\dev\\x', cols: 80, rows: 24, retomar: K1 }]);
  assert.deepEqual(m.criar(m.p.id, 'claude', { retomar: 'c1' }), { ok: false, erro: 'Este terminal já está aberto.' });
  assert.deepEqual(m.criar(m.p.id, 'claude', { retomar: 'c2' }), { ok: false, erro: 'Esta aba não tem conversa para retomar.' });
  assert.deepEqual(m.criar(m.p.id, 'codex', { retomar: 'x1' }), { ok: false, erro: 'Este terminal não retoma conversas.' });
  assert.deepEqual(m.criar(m.p.id, 'claude', { retomar: 'o1' }), { ok: false, erro: 'Terminal não encontrado.' }, 'de outro projeto');
  assert.deepEqual(m.criar(m.p.id, 'codex', { retomar: 'c2' }), { ok: false, erro: 'Terminal não encontrado.' }, 'outro tipo');
  assert.deepEqual(m.criar(m.p.id, 'claude', { retomar: 'nao-existe' }), { ok: false, erro: 'Terminal não encontrado.' });
  assert.deepEqual(m.criar(999, 'claude', { retomar: 'c1' }), { ok: false, erro: 'Projeto não encontrado.' });
  assert.equal(m.criados.length, 1);
});

test('substituir ("Começar uma nova"): só com o processo parado; fecha o antigo e abre a CLI sem --resume, no mesmo lugar e com o mesmo título', () => {
  const m = montar();
  m.novo('a', 'claude', 1, K1);
  m.novo('b', 'claude', 2, K2);
  m.novo('c', 'claude', 3);
  m.g.criar({ id: 'b', tipo: 'claude', cwd: 'C:\\dev\\x', cols: 80, rows: 24, retomar: K2 });
  assert.deepEqual(m.criar(m.p.id, 'claude', { substituir: 'b' }), { ok: false, erro: 'Este terminal ainda está rodando.' });
  m.vivos.delete('b'); // a conversa não voltou: o processo terminou
  const r = m.criar(m.p.id, 'claude', { substituir: 'b' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.notEqual(r.dados.id, 'b');
  assert.deepEqual({ ...r.dados, id: 'novo' }, { id: 'novo', projetoId: m.p.id, tipo: 'claude', titulo: '2 · x', criadoEm: 2, nome: null });
  assert.deepEqual(m.fechados, ['b']);
  assert.deepEqual(m.criados.at(-1), { id: r.dados.id, tipo: 'claude', cwd: 'C:\\dev\\x', cols: 80, rows: 24 });
  assert.deepEqual(m.b.listarTerminais(m.p.id).map((t) => t.id), ['a', r.dados.id, 'c']);
  assert.equal(m.b.obterTerminal('b'), null);
  assert.deepEqual(m.criar(m.p.id, 'claude', { substituir: 'b' }), { ok: false, erro: 'Terminal não encontrado.' });
});

test('pedido inválido: outra página, janela fechada, argumentos a mais ou de tipo errado; nada abre', () => {
  const m = montar();
  const criar = (j: unknown, s: unknown, ...a: unknown[]) => tratarCriarTerminal(m.b, m.g as never, j as never, s, a);
  assert.deepEqual(criar(janela, {}, m.p.id, 'claude'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(criar({ isDestroyed: () => true, webContents: pagina }, pagina, m.p.id, 'claude'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(criar(null, pagina, m.p.id, 'claude'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(m.criar(m.p.id), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(m.criar(m.p.id, 'claude', { retomar: 't1' }, 'x'), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(m.criar('1', 'claude'), { ok: false, erro: 'Projeto inválido.' });
  assert.deepEqual(m.criar(1.5, 'claude'), { ok: false, erro: 'Projeto inválido.' });
  assert.deepEqual(m.criar(m.p.id, 'bash'), { ok: false, erro: 'Tipo de terminal inválido.' });
  assert.deepEqual(m.criar(m.p.id, 'claude', { retomar: '../t1' }), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(m.criar(m.p.id, 'claude', null), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(m.criados, []);
});

test('terminal:listar: pausada é a aba do Claude com conversa e sem processo nesta execução; o código nunca vai junto', () => {
  const m = montar();
  m.novo('a', 'claude', 1, K1);
  m.novo('b', 'claude', 2);
  m.novo('c', 'comum', 3);
  m.novo('d', 'claude', 4, K2);
  m.existem.add('d');
  const nomes = { atualizado: (t: TerminalReg) => (t.id === 'a' ? { ...t, nome: 'Conversa' } : t) };
  const lista = listarTerminais(m.b, m.g as never, nomes as never, janela, pagina, m.p.id);
  assert.deepEqual(lista.map((t) => [t.id, t.nome, t.pausada]), [['a', 'Conversa', true], ['b', null, false], ['c', null, false], ['d', null, false]]);
  assert.equal(JSON.stringify(lista).includes(K1), false);
  assert.deepEqual(listarTerminais(m.b, m.g as never, nomes as never, janela, {}, m.p.id), []);
  assert.deepEqual(listarTerminais(m.b, m.g as never, nomes as never, janela, pagina, '1'), []);
});

test('configRecusada: terminais.ativo só aceita um id de terminal ou null; as outras chaves passam', () => {
  assert.equal(configRecusada('terminais.ativo', 't1'), null);
  assert.equal(configRecusada('terminais.ativo', null), null);
  for (const ruim of [7, '', 'a b', '../x', { id: 't1' }, 'x'.repeat(65), undefined]) {
    assert.equal(configRecusada('terminais.ativo', ruim), 'Terminal inválido.', JSON.stringify(ruim));
  }
  assert.equal(configRecusada('tema', { qualquer: 1 }), null);
});
```

`test/ipc-terminais.test.ts`:

```ts
// Os canais terminal:criar, terminal:listar e config:salvar de verdade, de ipc.ts, com um 'electron' de mentira: remetente,
// a aba pausada que retoma e o que vai para a página.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { Banco } from '../src/main/db.ts';
import type { OpcoesCriar } from '../src/main/pty-manager.ts';

type Tratador = (e: { sender: unknown }, ...a: unknown[]) => unknown;
const canais = new Map<string, Tratador>();
(globalThis as unknown as Record<string, unknown>).canaisFalsos = canais;
const ELECTRON = 'export const ipcMain = { handle: (c, f) => { globalThis.canaisFalsos.set(c, f); }, on() {} }; export const dialog = {};';
registerHooks({
  resolve: (nome, contexto, seguir) =>
    (nome === 'electron' ? { url: `data:text/javascript,${encodeURIComponent(ELECTRON)}`, shortCircuit: true } : seguir(nome, contexto)),
});
const { criarCallbacks, registrarIpc } = await import('../src/main/ipc.ts');

const K1 = '11111111-1111-4111-8111-111111111111';
const banco = new Banco(':memory:');
const projeto = banco.adicionarProjeto('C:\\dev\\x', 1);
banco.criarTerminal({ id: 't1', projetoId: projeto.id, tipo: 'claude', titulo: '1 · Claude Code' }, 1);
banco.gravarConversa('t1', K1);
const criados: OpcoesCriar[] = [];
const g = { criar: (o: OpcoesCriar) => { criados.push(o); }, existe: (id: string) => criados.some((o) => o.id === id), estaVivo: () => false, fechar() {} };
const pagina = {};
const janela = { isDestroyed: () => false, webContents: pagina };
registrarIpc(banco, g as never, { atualizado: (t: unknown) => t } as never, () => janela as never, null);
const pedir = (canal: string, sender: unknown, ...a: unknown[]): unknown => canais.get(canal)!({ sender }, ...a);

test('terminal:criar, terminal:listar e config:salvar recusam outra página', () => {
  assert.deepEqual(pedir('terminal:criar', {}, projeto.id, 'claude'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(pedir('terminal:listar', {}, projeto.id), []);
  assert.deepEqual(pedir('config:salvar', {}, 'tema', 'x'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(criados, []);
});

test('terminal:listar diz quais abas estão pausadas; terminal:criar retoma pelo id da aba', () => {
  assert.deepEqual((pedir('terminal:listar', pagina, projeto.id) as { id: string; pausada: boolean }[]).map((x) => [x.id, x.pausada]), [['t1', true]]);
  assert.deepEqual(pedir('terminal:criar', pagina, projeto.id, 'claude', { retomar: 't1' }), { ok: true, dados: banco.obterTerminal('t1') });
  assert.equal(criados.at(-1)?.retomar, K1);
  assert.deepEqual((pedir('terminal:listar', pagina, projeto.id) as { pausada: boolean }[]).map((x) => x.pausada), [false]);
});

test('config:salvar: terminais.ativo só aceita um id de terminal ou null', () => {
  assert.deepEqual(pedir('config:salvar', pagina, 'terminais.ativo', 't1'), { ok: true, dados: null });
  assert.equal(banco.obterConfig('terminais.ativo', null), 't1');
  for (const ruim of [7, '', 'a b', '../x', { id: 't1' }]) {
    assert.deepEqual(pedir('config:salvar', pagina, 'terminais.ativo', ruim), { ok: false, erro: 'Terminal inválido.' }, JSON.stringify(ruim));
  }
  assert.equal(banco.obterConfig('terminais.ativo', null), 't1');
  assert.deepEqual(pedir('config:salvar', pagina, 'terminais.ativo', null), { ok: true, dados: null });
  assert.equal(banco.obterConfig('terminais.ativo', 'x'), null);
});

test('criarCallbacks: terminal:pronto e terminal:retomada-falhou vão para a página', () => {
  const enviados: unknown[][] = [];
  const cb = criarCallbacks(banco, () => ({ isDestroyed: () => false, webContents: { send: (...a: unknown[]) => { enviados.push(a); } } }) as never);
  cb.aoPronto('t1');
  cb.aoRetomadaFalhou('t1', 'No conversation found');
  cb.aoRetomadaFalhou('t1', null);
  assert.deepEqual(enviados, [['terminal:pronto', 't1'], ['terminal:retomada-falhou', 't1', 'No conversation found'], ['terminal:retomada-falhou', 't1', null]]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `SC node --test test/terminais-ipc.test.ts test/ipc-terminais.test.ts`

Expected: FAIL.
- `terminais-ipc.test.ts` fails with `Cannot find module '…/src/main/terminais-ipc.ts'`.
- `ipc-terminais.test.ts` fails on the first test: `terminal:criar` from `{}` returns `{ ok: true, … }` instead of 'Janela inválida.'.

- [ ] **Step 3: Create `src/main/terminais-ipc.ts`**

```ts
// terminal:criar e terminal:listar: abrir um terminal novo, retomar a conversa de uma aba pausada ou começar uma nova no lugar
// da que não voltou. O código da conversa nunca vem da tela nem vai para ela: o main o lê do banco.
import { randomUUID } from 'node:crypto';
import type { Banco, TerminalReg } from './db.ts';
import type { GerenciadorPty } from './pty-manager.ts';
import type { NomesDoClaude } from './nome-claude.ts';
import type { JanelaRemover } from './remover-projeto.ts';
import type { Resp } from '../shared/api.ts';
import { ID_TERMINAL, TIPOS_CLI, type TipoCli } from '../shared/eventos.ts';
import { ROTULO_CLI } from '../shared/nome-terminal.ts';
import { CHAVE_TERMINAL_ATIVO, podeRetomar, type OpcaoCriar, type TerminalLista } from '../shared/retomada.ts';
import { tituloNovoTerminal } from './titulo-terminal.ts';

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const janelaInvalida = (janela: JanelaRemover | null, remetente: unknown): boolean =>
  !janela || janela.isDestroyed() || janela.webContents !== remetente;

/** Registro e PTY de um terminal novo no projeto. `pedido`: o primeiro pedido à IA (o "Resolver com a IA" do painel Commit). */
export function criarTerminal(banco: Banco, gerenciador: GerenciadorPty, projetoId: number, tipo: TipoCli, pedido?: string): Resp<TerminalReg> {
  const projeto = banco.listarProjetos().find((p) => p.id === projetoId);
  if (!projeto) return falha('Projeto não encontrado.');
  const titulo = tituloNovoTerminal(banco.listarTerminais(projetoId).map((x) => x.titulo), ROTULO_CLI[tipo]);
  const reg = banco.criarTerminal({ id: randomUUID(), projetoId, tipo, titulo });
  gerenciador.criar({ id: reg.id, tipo, cwd: projeto.caminho, cols: 80, rows: 24, ...(pedido === undefined ? {} : { pedido }) });
  return ok(reg);
}

/** Terceiro argumento de terminal:criar. undefined: terminal novo; null: pedido inválido. */
export function lerOpcao(bruto: unknown): OpcaoCriar | undefined | null {
  if (bruto === undefined) return undefined;
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return null;
  const chaves = Object.keys(bruto);
  if (chaves.length !== 1) return null;
  const chave = chaves[0]!;
  const valor = (bruto as Record<string, unknown>)[chave];
  if ((chave !== 'retomar' && chave !== 'substituir') || typeof valor !== 'string' || !ID_TERMINAL.test(valor)) return null;
  return chave === 'retomar' ? { retomar: valor } : { substituir: valor };
}

export function tratarCriarTerminal(
  banco: Banco, gerenciador: GerenciadorPty, janela: JanelaRemover | null, remetente: unknown, args: unknown[],
): Resp<TerminalReg> {
  if (janelaInvalida(janela, remetente)) return falha('Janela inválida.');
  if (args.length < 2 || args.length > 3) return falha('Pedido inválido.');
  const [projetoId, tipo, bruto] = args;
  if (typeof projetoId !== 'number' || !Number.isInteger(projetoId)) return falha('Projeto inválido.');
  if (typeof tipo !== 'string' || !TIPOS_CLI.includes(tipo as TipoCli)) return falha('Tipo de terminal inválido.');
  const opcao = lerOpcao(bruto);
  if (opcao === null) return falha('Pedido inválido.');
  if (opcao === undefined) return criarTerminal(banco, gerenciador, projetoId, tipo as TipoCli);
  const projeto = banco.listarProjetos().find((p) => p.id === projetoId);
  if (!projeto) return falha('Projeto não encontrado.');
  const id = 'retomar' in opcao ? opcao.retomar : opcao.substituir;
  const reg = banco.obterTerminal(id);
  if (!reg || reg.projetoId !== projetoId || reg.tipo !== tipo) return falha('Terminal não encontrado.');
  if (!podeRetomar(reg.tipo)) return falha('Este terminal não retoma conversas.');
  if ('retomar' in opcao) {
    const conversa = banco.obterConversa(reg.id);
    if (conversa === null) return falha('Esta aba não tem conversa para retomar.');
    if (gerenciador.existe(reg.id)) return falha('Este terminal já está aberto.');
    gerenciador.criar({ id: reg.id, tipo: reg.tipo, cwd: projeto.caminho, cols: 80, rows: 24, retomar: conversa });
    return ok(reg);
  }
  // "Começar uma nova": a conversa não voltou e o processo já terminou. Outro id deixa para trás o processo antigo e a fila
  // de ganchos dele (que o serviço de subagentes ainda limpa uns segundos depois).
  if (gerenciador.estaVivo(reg.id)) return falha('Este terminal ainda está rodando.');
  gerenciador.fechar(reg.id);
  const novo = banco.substituirTerminal(reg.id, randomUUID());
  if (!novo) return falha('Terminal não encontrado.');
  gerenciador.criar({ id: novo.id, tipo: novo.tipo, cwd: projeto.caminho, cols: 80, rows: 24 });
  return ok(novo);
}

/** As abas do projeto; `pausada`: aba que retoma conversa, com uma guardada e sem processo nesta execução do app. */
export function listarTerminais(
  banco: Banco, gerenciador: GerenciadorPty, nomes: NomesDoClaude, janela: JanelaRemover | null, remetente: unknown, projetoId: unknown,
): TerminalLista[] {
  if (janelaInvalida(janela, remetente)) return [];
  if (typeof projetoId !== 'number' || !Number.isInteger(projetoId)) return [];
  return banco.listarTerminais(projetoId).map((t) => ({
    ...nomes.atualizado(t),
    pausada: podeRetomar(t.tipo) && !gerenciador.existe(t.id) && banco.obterConversa(t.id) !== null,
  }));
}

/** Valor que config:salvar recusa (null: aceita). A aba ativa precisa ser um id de terminal, ou null. */
export function configRecusada(chave: string, valor: unknown): string | null {
  if (chave !== CHAVE_TERMINAL_ATIVO) return null;
  return valor === null || (typeof valor === 'string' && ID_TERMINAL.test(valor)) ? null : 'Terminal inválido.';
}
```

- [ ] **Step 4: Change `src/main/ipc.ts`**

Replace lines 1-33, from the imports down to the end of the old `criarTerminal`, with:

```ts
import { dialog, ipcMain } from 'electron';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import type { Banco, Projeto } from './db.ts';
import type { GerenciadorPty } from './pty-manager.ts';
import type { NomesDoClaude } from './nome-claude.ts';
import type { CliInfo, Reproducao, Resp } from '../shared/api.ts';
import { dadosSubagenteValidos } from '../shared/eventos.ts';
import type { DadosSubagente, Evento } from '../shared/eventos.ts';
import type { EventoChat } from '../shared/chat.ts';
import { detectarClis } from './clis.ts';
import { tratarColar } from './colar.ts';
import { lerRamoGit } from './git.ts';
import { verificarPastaProjeto } from './pasta-projeto.ts';
import { limitarTamanho } from '../shared/tamanho.ts';
import { tratarRenomear } from './renomear-terminal.ts';
import { tratarRemoverProjeto } from './remover-projeto.ts';
import { dispensarSubagente, responderEstadoSubagentes, type FonteDispensar, type FonteEstado } from './subagentes/resposta.ts';
import { configRecusada, listarTerminais, tratarCriarTerminal } from './terminais-ipc.ts';

export { criarTerminal } from './terminais-ipc.ts';

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
```

Replace `config:salvar` (lines 63-67) with:

```ts
  ipcMain.handle('config:salvar', proteger('Não foi possível salvar a configuração.', (e: IpcMainInvokeEvent, chave: unknown, valor: unknown) => {
    const j = janela();
    if (!j || j.isDestroyed() || j.webContents !== e.sender) return falha('Janela inválida.');
    if (typeof chave !== 'string' || !chave) return falha('Chave de configuração inválida.');
    const recusa = configRecusada(chave, valor);
    if (recusa !== null) return falha(recusa);
    banco.salvarConfig(chave, valor);
    return ok(null);
  }));
```

Replace `terminal:criar` and `terminal:listar` (lines 112-118) with:

```ts
  // Terminal novo, retomar a conversa de uma aba pausada ou começar uma nova no lugar da que não voltou (terminais-ipc.ts).
  ipcMain.handle('terminal:criar', proteger('Não foi possível criar o terminal.',
    (e: IpcMainInvokeEvent, ...args: unknown[]) => tratarCriarTerminal(banco, gerenciador, janela(), e.sender, args)));
  ipcMain.handle('terminal:listar', lista((e: IpcMainInvokeEvent, projetoId: unknown) =>
    listarTerminais(banco, gerenciador, nomes, janela(), e.sender, projetoId)));
```

In `criarCallbacks`, after `aoEventoChat: (e: EventoChat) => enviar('chat:evento', e),`, add:

```ts
    /** Terminal retomado: a CLI terminou de redesenhar a conversa (ou passaram 15 s). */
    aoPronto: (id: string) => enviar('terminal:pronto', id),
    /** A conversa não voltou; `linha`: a última que a CLI escreveu. */
    aoRetomadaFalhou: (id: string, linha: string | null) => enviar('terminal:retomada-falhou', id, linha),
```

- [ ] **Step 5: Change `src/shared/api.ts`**

After line 2 (`import type { Projeto, TerminalReg } from '../main/db.ts';`), add:

```ts
import type { OpcaoCriar, TerminalLista } from './retomada.ts';
```

Replace line 48 (`terminais: { criar(projetoId: number, tipo: TipoCli): Promise<Resp<TerminalReg>>; listar(projetoId: number): Promise<TerminalReg[]>;`) with:

```ts
  terminais: { /**
                * Sem opção: terminal novo. `retomar`: a conversa guardada da aba pausada (o main lê o código no banco; a tela nunca o
                * tem). `substituir`: "Começar uma nova" no lugar da aba cuja conversa não voltou; devolve a aba nova (outro id, mesmo
                * título e lugar).
                */
               criar(projetoId: number, tipo: TipoCli, opcao?: OpcaoCriar): Promise<Resp<TerminalReg>>;
               /** `pausada`: aba de IA com conversa guardada e sem processo nesta execução do app; abrir a aba a retoma. */
               listar(projetoId: number): Promise<TerminalLista[]>;
```

After line 54 (`colar(): Promise<Resp<null>>;`), add:

```ts
               /** Terminal retomado: a CLI terminou de redesenhar a conversa (500 ms sem saída) ou passaram 15 s. */
               aoPronto(cb: (id: string) => void): () => void;
               /** A conversa não voltou: o processo retomado terminou em até 10 s sem o sinal, ou nem abriu. `linha`: a última que a CLI escreveu. */
               aoRetomadaFalhou(cb: (id: string, linha: string | null) => void): () => void;
```

- [ ] **Step 6: Change `src/preload/preload.ts`**

Replace line 3 (`import { dadosSubagenteValidos } from '../shared/eventos.ts';`) with:

```ts
import { dadosSubagenteValidos, ID_TERMINAL } from '../shared/eventos.ts';
import { MAX_ULTIMA_LINHA } from '../shared/retomada.ts';
```

Replace line 23 (`criar: (projetoId, tipo) => ipcRenderer.invoke('terminal:criar', projetoId, tipo),`) with:

```ts
    criar: (projetoId, tipo, opcao) => (opcao === undefined
      ? ipcRenderer.invoke('terminal:criar', projetoId, tipo)
      : ipcRenderer.invoke('terminal:criar', projetoId, tipo, opcao)),
```

After line 30 (`colar: () => ipcRenderer.invoke('terminal:colar'),`), add:

```ts
    aoPronto: (cb) => {
      const h = (_e: unknown, id: unknown) => { if (typeof id === 'string' && ID_TERMINAL.test(id)) cb(id); };
      ipcRenderer.on('terminal:pronto', h);
      return () => { ipcRenderer.removeListener('terminal:pronto', h); };
    },
    aoRetomadaFalhou: (cb) => {
      const h = (_e: unknown, id: unknown, linha: unknown) => {
        if (typeof id !== 'string' || !ID_TERMINAL.test(id)) return;
        if (linha !== null && (typeof linha !== 'string' || linha.length > MAX_ULTIMA_LINHA)) return;
        cb(id, linha);
      };
      ipcRenderer.on('terminal:retomada-falhou', h);
      return () => { ipcRenderer.removeListener('terminal:retomada-falhou', h); };
    },
```

- [ ] **Step 7: Run the tests to see them pass**

Run: `SC node --test test/terminais-ipc.test.ts test/ipc-terminais.test.ts test/ipc-remover-projeto.test.ts && SC npm run typecheck && SC npm run build`

Expected:
- PASS with `# fail 0`;
- typecheck silent;
- build ends without errors.

The renderer still compiles: `TerminalLista` is a `TerminalReg`.

- [ ] **Step 8: Commit**

```bash
git add src/main/terminais-ipc.ts src/main/ipc.ts src/shared/api.ts src/preload/preload.ts test/terminais-ipc.test.ts test/ipc-terminais.test.ts
SC git commit -m "feat(sessao): canais para retomar, começar uma nova e listar as abas pausadas; aba ativa validada no main" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Main wiring, the fake Claude that resumes, and the end-to-end test

**Files:**
- Create: `test/fixtures/subagente/claude-sessao.cjs`, `test/ligacao-retomada.test.ts`
- Modify: `src/main/main.ts:56-84` (`criarJanela`), `:118-119` (startup cleanup), `:126-134` (service and manager options), `:183` (`aoFalharInstalacao`), `:187` (6th argument), `:200` (`before-quit`)
- Modify: `test/fixtures/subagente/claude-falso.cjs:15`
- Modify: `test/ligacao/app-falso.ts:52`, `:60-64`, `:73`
- Modify: `test/atualizacao.test.ts:219-223`

**Interfaces:**
- Consumes:
  - `Banco.limparAoAbrir/gravarConversa` (Task 1);
  - `OpcoesServico.aoConversa` (Task 2);
  - `OpcoesGerenciador.aoSairSozinho/aoPronto/aoRetomadaFalhou`, `GerenciadorPty.estaVivo/marcarSaidaDoApp` (Task 3);
  - `criarCallbacks(...).aoPronto/aoRetomadaFalhou` and `Api.terminais.aoPronto/aoRetomadaFalhou/criar(…, opcao)` (Task 4).
- Produces:
  - `Pastas.conversas: string` (app-falso), exported to the fake Claude as `FAKE_CONVERSAS`;
  - fake Claude mode `FAKE_MODO=sessao`.
- When the conversation id is cleared:
  - **Cleared** (`gravarConversa(id, null)`): the CLI ends while the app is open.
  - **Kept**: `before-quit`, the 6th argument of `registrarIpcAtualizacao` (installing an update), Windows `session-end`, and `terminal:fechar`. `terminal:fechar` deletes the row anyway.

- [ ] **Step 1: Add the fake Claude that resumes**

`test/fixtures/subagente/claude-sessao.cjs`:

```js
'use strict';
// Claude falso das conversas que voltam ao reabrir o app (FAKE_MODO=sessao, chamado por claude-falso.cjs). Finge abrir,
// retomar e trocar de conversa como o Claude Code e roda o gancho SessionStart do --settings como ele (shell, JSON no stdin).
// FAKE_CONVERSAS: arquivo com os códigos que "existem", um por linha. --resume com um código fora dele: a mensagem do Claude
// e sai com 1, na hora. Digitado na aba: /clear começa outra conversa; /exit sai com 0. Nunca roda uma CLI de verdade.
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const passo = (nome) => { if (process.env.FAKE_PASSOS) fs.appendFileSync(process.env.FAKE_PASSOS, `${Date.now()} ${nome}\n`); };
const arquivo = process.env.FAKE_CONVERSAS;
const existentes = () => { try { return fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const settings = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8'));

/** Como o Claude: o gancho SessionStart recebe o código da conversa e de onde ela veio. */
function inicio(conversa, source) {
  const cmd = settings.hooks?.SessionStart?.[0]?.hooks?.[0]?.command;
  if (!cmd) { passo(`SessionStart ${source} ${conversa} (sem gancho)`); return; }
  const payload = {
    session_id: conversa, cwd: process.cwd(), hook_event_name: 'SessionStart', source,
    transcript_path: path.join(process.env.FAKE_RAIZ_PROJETOS ?? '', 'C--dev-projeto-demo', `${conversa}.jsonl`),
  };
  const r = spawnSync(cmd, { shell: true, input: JSON.stringify(payload), encoding: 'utf8' });
  passo(`SessionStart ${source} ${conversa} (${r.status})`);
}

function nova(source) {
  const conversa = randomUUID();
  fs.appendFileSync(arquivo, `${conversa}\n`);
  process.stdout.write(`conversa nova ${conversa}\r\n`);
  inicio(conversa, source);
  process.stdout.write('> ');
}

function ouvirTeclado() {
  let linha = '';
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    for (const c of d) {
      if (c !== '\r' && c !== '\n') { linha += c; continue; }
      const comando = linha.trim();
      linha = '';
      if (comando === '/exit') { passo('fim pelo /exit'); process.exit(0); }
      if (comando === '/clear') { process.stdout.write('\r\n'); nova('clear'); }
    }
  });
}

const retomar = arg('--resume');
if (retomar !== undefined && !existentes().includes(retomar)) {
  passo(`conversa ${retomar} não existe`);
  process.stdout.write(`No conversation found with session ID: ${retomar}\r\n`, () => { process.exit(1); });
} else if (retomar !== undefined) {
  for (let i = 1; i <= 3; i++) process.stdout.write(`mensagem ${i} da conversa ${retomar}\r\n`);
  inicio(retomar, 'resume');
  process.stdout.write('> ');
  ouvirTeclado();
} else {
  nova('startup');
  ouvirTeclado();
}
```

In `test/fixtures/subagente/claude-falso.cjs`, insert right after line 15 (the `passo(\`argumentos …\`)` line):

```js
// Conversas que voltam ao reabrir o app: outro Claude falso, que finge abrir, retomar e trocar de conversa.
if (process.env.FAKE_MODO === 'sessao') { require('./claude-sessao.cjs'); return; }
```

A top-level `return` is valid in a CommonJS module.

In `test/ligacao/app-falso.ts`:
- Line 52: change the `Pastas` interface to:

```ts
export interface Pastas { raiz: string; dados: string; fila: string; projeto: string; projetosClaude: string; painelAberto: string; passos: string; conversas: string }
```

- Lines 60-64: add `conversas: path.join(raiz, 'conversas'),` after `passos: path.join(raiz, 'passos'),`.
- Line 73: add `FAKE_CONVERSAS: pastas.conversas,` before `...o.env`. The line becomes:

```ts
    FAKE_RAIZ_PROJETOS: pastas.projetosClaude, FAKE_PAINEL_ABERTO: pastas.painelAberto, FAKE_PASSOS: pastas.passos, FAKE_CONVERSAS: pastas.conversas, ...o.env,
```

- [ ] **Step 2: Write the failing tests**

`test/ligacao-retomada.test.ts`:

```ts
// Conversas que voltam ao reabrir o app, de ponta a ponta: main, ipc e preload construídos; banco, PTY e ganchos de verdade; o
// Claude falso das conversas (test/fixtures/subagente/claude-sessao.cjs) no PATH. Nenhuma CLI de verdade roda.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco } from '../src/main/db.ts';
import type { Api } from '../src/shared/api.ts';
import type { TipoCli } from '../src/shared/eventos.ts';
import { CONVERSA_VALIDA } from '../src/shared/retomada.ts';
import { abrirApp, construirApp, type AppFalso, type Construido, type Pastas } from './ligacao/app-falso.ts';

const NO_WINDOWS = { skip: process.platform !== 'win32', timeout: 90_000 };
const PRAZO_MS = 30_000;
const SESSAO = { FAKE_MODO: 'sessao' };
const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';
const K3 = '33333333-3333-4333-8333-333333333333';

let construido: Construido;
before(async () => { if (!NO_WINDOWS.skip) construido = await construirApp(); });
after(() => construido?.apagar());

async function ate(oQue: string, cond: () => boolean, contexto: () => string): Promise<void> {
  const fim = Date.now() + PRAZO_MS;
  while (!cond()) {
    assert.ok(Date.now() < fim, `não aconteceu: ${oQue}. ${contexto()}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const linhas = (arquivo: string): string[] => { try { return readFileSync(arquivo, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
/** Como o Claude falso foi aberto, do mais antigo ao mais novo: os argumentos e a variável do terminal. */
const aberturas = (p: Pastas): string[] => linhas(p.passos).filter((l) => l.includes(' argumentos ')).map((l) => l.replace(/^\d+ /, ''));
const contexto = (app: AppFalso) => (): string => `passos=${JSON.stringify(linhas(app.pastas.passos))} log=${JSON.stringify(app.avisos)}`;

/** A coluna conversa da aba, por outra conexão (só leitura de fato: só SELECT). undefined: a aba não está no banco. */
function conversaNoBanco(app: AppFalso, id: string): string | null | undefined {
  const db = new DatabaseSync(app.caminhoBanco);
  try {
    const r = db.prepare('SELECT conversa FROM terminais WHERE id = ?').get(id) as { conversa: string | null } | undefined;
    return r === undefined ? undefined : r.conversa;
  } finally { db.close(); }
}

function ouvir(api: Api) {
  const p = { estados: [] as string[], prontos: [] as string[], falhas: [] as [string, string | null][] };
  api.aoEvento((e) => { if (e.tipo === 'terminal.estado') p.estados.push(`${e.terminalId} ${e.estado}`); });
  api.terminais.aoPronto((id) => { p.prontos.push(id); });
  api.terminais.aoRetomadaFalhou((id, linha) => { p.falhas.push([id, linha]); });
  return p;
}

/** O banco e as conversas que uma execução anterior do app deixou, gravados antes de o main carregar. */
function semear(p: Pastas): void {
  mkdirSync(p.dados, { recursive: true });
  const b = new Banco(path.join(p.dados, 'terminal-ia.db'));
  try {
    const projeto = b.adicionarProjeto(p.projeto);
    const aba = (id: string, tipo: TipoCli, n: number, titulo: string, conversa: string | null): void => {
      b.criarTerminal({ id, projetoId: projeto.id, tipo, titulo: `${n} · ${titulo}` }, n);
      if (conversa) b.gravarConversa(id, conversa);
    };
    aba('t-claude', 'claude', 1, 'Claude Code', K1);
    aba('t-sumida', 'claude', 2, 'Claude Code', K2); // a conversa não existe mais no Claude
    aba('t-sem', 'claude', 3, 'Claude Code', null);
    aba('t-codex', 'codex', 4, 'Codex', K3); // gravada por fora do app: o Codex nunca guarda conversa
    aba('t-comum', 'comum', 5, 'Terminal', null);
  } finally { b.fechar(); }
  writeFileSync(p.conversas, `${K1}\n`);
}

test('a conversa do Claude vai para o banco pelo SessionStart; o /clear troca o código; sair do app guarda o último', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO });
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const r = await app.api.terminais.criar(projeto.dados.id, 'claude');
  assert.ok(r.ok, JSON.stringify(r));
  const id = r.dados.id;
  const ultima = (): string | undefined => linhas(app.pastas.conversas).at(-1);
  await ate('a primeira conversa no banco', () => ultima() !== undefined && conversaNoBanco(app, id) === ultima(), contexto(app));
  const primeira = ultima()!;
  assert.match(primeira, CONVERSA_VALIDA);
  app.api.terminais.escrever(id, '/clear\r');
  await ate('a conversa do /clear no banco', () => linhas(app.pastas.conversas).length === 2 && conversaNoBanco(app, id) === ultima(), contexto(app));
  assert.notEqual(ultima(), primeira);
  const segunda = ultima();
  await app.sair();
  assert.equal(conversaNoBanco(app, id), segunda, 'sair do app não apaga a conversa');
});

test('a IA que termina sozinha (/exit) apaga a conversa; fechar a aba tira a aba do banco', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO });
  const p = ouvir(app.api);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const abrir = async (): Promise<string> => {
    const n = linhas(app.pastas.conversas).length;
    const r = await app.api.terminais.criar(projeto.dados.id, 'claude');
    assert.ok(r.ok, JSON.stringify(r));
    await ate('a conversa no banco', () => linhas(app.pastas.conversas).length > n
      && conversaNoBanco(app, r.dados.id) === linhas(app.pastas.conversas).at(-1), contexto(app));
    return r.dados.id;
  };
  const sai = await abrir();
  app.api.terminais.escrever(sai, '/exit\r');
  await ate('o fim do Claude', () => p.estados.includes(`${sai} encerrado`), contexto(app));
  assert.equal(conversaNoBanco(app, sai), null);
  assert.deepEqual([p.prontos, p.falhas], [[], []], 'terminal novo não tem sinal de retomada');
  const fica = await abrir();
  assert.deepEqual(await app.api.terminais.fechar(fica), { ok: true, dados: null });
  assert.equal(conversaNoBanco(app, fica), undefined, 'aba fechada nunca volta');
  assert.deepEqual(await app.api.terminais.fechar(sai), { ok: true, dados: null });
  assert.equal(conversaNoBanco(app, sai), undefined);
});

test('ao reabrir: só as abas do Claude com conversa voltam, pausadas (o Codex e o terminal comum saem); retomar usa --resume e dá o sinal de pronto', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO, antes: semear });
  const p = ouvir(app.api);
  const [projeto] = await app.api.projetos.listar();
  assert.ok(projeto);
  const lista = await app.api.terminais.listar(projeto.id);
  assert.deepEqual(lista.map((x) => [x.id, x.pausada]), [['t-claude', true], ['t-sumida', true]]);
  assert.equal(JSON.stringify(lista).includes(K1), false, 'o código da conversa não vai para a página');
  for (const id of ['t-sem', 't-codex', 't-comum']) assert.equal(conversaNoBanco(app, id), undefined, id);
  const r = await app.api.terminais.criar(projeto.id, 'claude', { retomar: 't-claude' });
  assert.deepEqual(r, { ok: true, dados: { id: 't-claude', projetoId: projeto.id, tipo: 'claude', titulo: '1 · Claude Code', criadoEm: 1, nome: null } });
  await ate('o sinal de pronto', () => p.prontos.includes('t-claude'), contexto(app));
  assert.match(aberturas(app.pastas).at(-1) ?? '', /^argumentos \["--resume","11111111-1111-4111-8111-111111111111","--settings",".+claude-settings\.json"\] variável "t-claude"$/);
  assert.deepEqual((await app.api.terminais.listar(projeto.id)).map((x) => [x.id, x.pausada]), [['t-claude', false], ['t-sumida', true]]);
  assert.deepEqual(await app.api.terminais.criar(projeto.id, 'claude', { retomar: 't-claude' }), { ok: false, erro: 'Este terminal já está aberto.' });
  assert.deepEqual(await app.api.terminais.criar(projeto.id, 'codex', { retomar: 't-codex' }), { ok: false, erro: 'Terminal não encontrado.' });
  await ate('o SessionStart da conversa retomada', () => linhas(app.pastas.passos).some((l) => l.includes(`SessionStart resume ${K1}`)), contexto(app));
  assert.equal(conversaNoBanco(app, 't-claude'), K1);
  assert.deepEqual(p.falhas, []);
});

test('conversa que não existe mais: a falha traz a última linha e apaga a conversa; "Começar uma nova" abre sem --resume no mesmo lugar', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO, antes: semear });
  const p = ouvir(app.api);
  const [projeto] = await app.api.projetos.listar();
  assert.ok(projeto);
  const r = await app.api.terminais.criar(projeto.id, 'claude', { retomar: 't-sumida' });
  assert.ok(r.ok, JSON.stringify(r));
  await ate('a falha', () => p.falhas.length > 0, contexto(app));
  assert.deepEqual(p.falhas, [['t-sumida', `No conversation found with session ID: ${K2}`]]);
  await ate('o estado depois da falha', () => p.estados.includes('t-sumida encerrado'), contexto(app));
  assert.deepEqual(p.prontos, []);
  assert.equal(conversaNoBanco(app, 't-sumida'), null, 'a IA terminou sozinha: a conversa não volta mais');
  const n = await app.api.terminais.criar(projeto.id, 'claude', { substituir: 't-sumida' });
  assert.ok(n.ok, JSON.stringify(n));
  assert.notEqual(n.dados.id, 't-sumida');
  assert.deepEqual({ ...n.dados, id: 'novo' }, { id: 'novo', projetoId: projeto.id, tipo: 'claude', titulo: '2 · Claude Code', criadoEm: 2, nome: null });
  assert.deepEqual((await app.api.terminais.listar(projeto.id)).map((x) => x.id), ['t-claude', n.dados.id]);
  assert.equal(conversaNoBanco(app, 't-sumida'), undefined);
  await ate('a conversa nova no banco', () => CONVERSA_VALIDA.test(conversaNoBanco(app, n.dados.id) ?? ''), contexto(app));
  assert.match(aberturas(app.pastas).at(-1) ?? '', new RegExp(`^argumentos \\["--settings",".+claude-settings\\.json"\\] variável "${n.dados.id}"$`));
});
```

In `test/atualizacao.test.ts`, replace lines 219-223 with:

```ts
test('main.ts liga o aviso de instalação que falhou ao retomar() do Chat, o mesmo que o encerrar() antes do instalador; e a saída marcada volta atrás', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main/main.ts', import.meta.url), 'utf8');
  assert.match(main, /aoFalharInstalacao: \(\) => \{ c\.retomar\(\); g\.marcarSaidaDoApp\(false\); \},/);
  assert.match(main, /\(\) => \{ g\.marcarSaidaDoApp\(true\); return c\.encerrar\(\); \}\);/);
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `SC node --test --test-timeout=150000 test/ligacao-retomada.test.ts test/atualizacao.test.ts`

Expected: FAIL.
- Test 1 ends with `não aconteceu: a primeira conversa no banco` (main does not pass `aoConversa` yet).
- Test 3 fails because `listar` returns all 5 rows.
- `atualizacao.test.ts` fails on the two `main.ts` regexes.

- [ ] **Step 4: Wire `src/main/main.ts`**

In `criarJanela`, right after `w.on('closed', () => { if (win === w) win = null; });` (line 82), add:

```ts
  // Windows desligando ou reiniciando: o fim dos terminais é do app, e a conversa de cada aba fica guardada para voltar.
  w.on('session-end', () => { gerenciador.marcarSaidaDoApp(true); });
```

After `banco = b;` (line 119), add:

```ts
    // Antes de a tela listar: só ficam as abas cuja conversa da IA volta (src/shared/retomada.ts). O Codex e o terminal comum saem.
    try { b.limparAoAbrir(); } catch { console.warn('[retomada] não foi possível limpar as abas que não voltam'); }
```

In `criarServicoSubagentes({…})`, after `aoEvento: cb.aoEvento, aoDados: cb.aoDadosSubagente, log: (m) => console.warn(\`[subagentes] ${m}\`),` (line 131), add:

```ts
      // Só de um terminal desta execução que ainda roda: a linha atrasada de um processo que já terminou não traz a conversa de volta.
      aoConversa: (id, conversa) => { if (gerenciador?.estaVivo(id)) b.gravarConversa(id, conversa); },
```

Replace line 134 (`const g = new GerenciadorPty(cb.aoEvento, cb.aoDados, { nomes, extrasClaude: sub.extrasClaude, aoTerminalEncerrado: sub.aoTerminalEncerrado });`) with:

```ts
    const g = new GerenciadorPty(cb.aoEvento, cb.aoDados, {
      nomes, extrasClaude: sub.extrasClaude, aoTerminalEncerrado: sub.aoTerminalEncerrado,
      // A IA terminou dentro da aba com o app aberto: a conversa dela não volta mais.
      aoSairSozinho: (id) => { b.gravarConversa(id, null); },
      aoPronto: cb.aoPronto, aoRetomadaFalhou: cb.aoRetomadaFalhou,
    });
```

Replace line 183 (`aoFalharInstalacao: () => { c.retomar(); },`) with:

```ts
      aoFalharInstalacao: () => { c.retomar(); g.marcarSaidaDoApp(false); },
```

Replace line 187 with:

```ts
    registrarIpcAtualizacao(ipcMain, atualizador, () => win, () => g.quantosVivos(), undefined, () => { g.marcarSaidaDoApp(true); return c.encerrar(); });
```

Replace line 200 (`app.on('before-quit', () => { saindo = true; });`) with:

```ts
  // Daqui em diante o fim dos terminais é do app: a conversa de cada aba fica guardada para voltar na próxima abertura.
  app.on('before-quit', () => { saindo = true; gerenciador?.marcarSaidaDoApp(true); });
```

The source-pinning tests in `test/saida.test.ts:79-92` still pass:
- `encerrarTodos(` still appears once;
- `.parar()` still appears three times;
- the bandeja line and the `depois` line are unchanged.

- [ ] **Step 5: Run the tests to see them pass**

Run: `SC node --test --test-timeout=150000 test/ligacao-retomada.test.ts test/ligacao.test.ts test/ligacao-atualizacao.test.ts test/atualizacao.test.ts test/saida.test.ts test/versao.test.ts test/temas.test.ts && SC npm run typecheck`

Expected: PASS: `# fail 0`, typecheck silent.

If one ligação test times out under load, rerun only that file before concluding anything, and note it in the report.

- [ ] **Step 6: Commit**

```bash
git add src/main/main.ts test/fixtures/subagente/claude-sessao.cjs test/fixtures/subagente/claude-falso.cjs test/ligacao/app-falso.ts test/ligacao-retomada.test.ts test/atualizacao.test.ts
SC git commit -m "feat(sessao): main limpa as abas que não voltam, guarda a conversa e só a apaga quando a IA termina sozinha" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Screen: paused tabs, the "Retomando a conversa…" cover, and the notice when a conversation does not come back

**Files:**
- Modify: `src/renderer/telas/abas-logica.ts:8-35`
- Modify: `src/renderer/componentes/barra-abas.ts:37-40`, `:73-89`, `:91-106`, `:116-127`
- Modify: `src/renderer/componentes/corpo-terminal.ts:1-35` (imports, `GanchosCorpo`), `:37-63` (`CorpoTerminal`), `:99-127`, `:137-147`, `:156-160`, `:162-171`, `:191-199`, `:267-296`, `:299-346`
- Modify: `src/renderer/telas/terminais.ts:1-27` (imports), `:64-66`, `:96-105`, `:247-272`, `:294-304`, `:331-355`, `:408-413`, `:485-519`, `:530-544`, `:549-562`
- Modify: `src/renderer/app.css:262-269` (after the status rules), `:323` (`.ct-corpo`), after `:332` (`.ct-nota[hidden]`)
- Modify: `test/tela/preload-falso.cjs:29`, `:408-415`, `:436`, `:461-541`
- Modify: `test/tela/apoio.cjs:18-19`
- Modify: `test/tela/janela.cjs:534-536`
- Test: `test/retomada-abas.test.ts` (new), `test/tela/retomada.cjs` (new)

**Interfaces:**
- Consumes:
  - `Api.terminais.criar(projetoId, tipo, opcao?: OpcaoCriar)`, `listar → TerminalLista[]`, `aoPronto`, `aoRetomadaFalhou` (Task 4);
  - `CHAVE_TERMINAL_ATIVO`, `TerminalLista` (Task 1).
- Produces (`abas-logica.ts`):
  - `type Retomada = 'pausada' | 'retomando' | 'falhou' | null`;
  - `Aba.retomada: Retomada`;
  - `modeloAbas(regs, estadoDe, retomadaDe?: (id: string) => Retomada)`;
  - `rotuloDaAba` texts:
    - `"<título>, pausada, retoma ao abrir"`;
    - `"<título>, retomando a conversa"`;
    - `"<título>, não deu para retomar"`.
- Produces (`GanchosCorpo` / `CorpoTerminal`):
  - `GanchosCorpo.pausada?: boolean`, `GanchosCorpo.aoComecarNova?: () => void`;
  - `CorpoTerminal.retomada(): Retomada`, `iniciarRetomada(): void`, `processoAberto(): void`, `pronto(): void`, `falhouRetomada(linha: string | null): void`.
- Produces (fake api, `preload-falso.cjs`):
  - `window.falso.pronto(id)`, `window.falso.retomadaFalhou(id, linha = null)`;
  - `falhar('retomar')` makes the main refuse the resume;
  - `{ substituir: id }` creates the tab `<id>r`.
- Produces (`apoio.cjs`): `term(n, tipo, { pausada: true })`. A paused term has estado `null`.
- PT-BR copy, exactly:
  - "pausada" (visible in the tab);
  - "Retomando a conversa…" (the cover);
  - "Não deu para retomar esta conversa." (the notice title);
  - "Começar uma nova" (primary button, gets the focus);
  - "Fechar aba";
  - spoken: "Retomando a conversa de <título>…" and "Não deu para retomar a conversa de <título>."

- [ ] **Step 1: Write the failing tests**

`test/retomada-abas.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TerminalReg } from '../src/main/db.ts';
import { modeloAbas, rotuloDaAba, type Retomada } from '../src/renderer/telas/abas-logica.ts';

const reg = (id: string, n: number, nome: string | null): TerminalReg => ({ id, projetoId: 1, tipo: 'claude', titulo: `${n} · Claude Code`, criadoEm: n, nome });

test('rótulo da aba: pausada, retomando ou sem a conversa de volta, no lugar do status', () => {
  const retomadas: Record<string, Retomada> = { a: 'pausada', b: 'retomando', c: 'falhou' };
  const abas = modeloAbas([reg('a', 1, 'Login'), reg('b', 2, 'Testes'), reg('c', 3, 'Docs'), reg('d', 4, 'Notas')], () => 'ocioso', (id) => retomadas[id] ?? null);
  assert.deepEqual(abas.map((a) => a.retomada), ['pausada', 'retomando', 'falhou', null]);
  assert.deepEqual(abas.map(rotuloDaAba), [
    'Claude Code - Login, pausada, retoma ao abrir', 'Claude Code - Testes, retomando a conversa',
    'Claude Code - Docs, não deu para retomar', 'Claude Code - Notas, Aguardando',
  ]);
});

test('sem quem diga a retomada (o medidor de CPU), nenhuma aba está pausada', () => {
  assert.deepEqual(modeloAbas([reg('a', 1, null)], () => null).map((a) => a.retomada), [null]);
});
```

`test/tela/retomada.cjs`:

```js
// Conversas das IAs que voltam ao reabrir o app (src/shared/retomada.ts): abas pausadas, a capa "Retomando a conversa…", o sinal
// de pronto e o aviso da conversa que não voltou. Com a window.api falsa: window.falso.pronto e retomadaFalhou fazem o papel do main.
const assert = require('node:assert/strict');
const { aba, MAIS, ruins, term } = require('./apoio.cjs');

const TEMAS = ['classico', 'grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];
const claude = (n, nome, o = {}) => term(n, 'claude', { nome, ...o });
const pausada = (n, nome) => claude(n, nome, { pausada: true });
const CAPA = (id) => `#ct-${id}-corpo .ct-capa`;
const AVISO = (id) => `#ct-${id}-corpo .ct-retomada`;
const visivel = (j, seletor) => j.js(`document.querySelector(${JSON.stringify(seletor)})?.checkVisibility({ visibilityProperty: true }) ?? false`);
const falas = (j) => j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((e) => e.textContent)`);
const criados = async (j) => (await j.pedidos()).criar;
const pequenos = (j, raiz) => j.js(`[...document.querySelectorAll(${JSON.stringify(raiz)})].filter((e) => e.checkVisibility())
  .map((e) => { const b = e.getBoundingClientRect(); return [e.className || e.tagName, Math.round(b.width), Math.round(b.height)]; }).filter(([, l, a]) => l < 32 || a < 32)`);

const cenarios = {
  async 'retomada: ao abrir, só a aba ativa retoma (a capa fica até o sinal de pronto); as outras ficam pausadas, com a palavra à vista'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes'), claude(3, 'Docs')], { config: { 'terminais.ativo': 't2' } });
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't2' }]], 'só a ativa');
    assert.equal(await j.vista(), 't2');
    assert.deepEqual([await j.rotulo('t1'), await j.rotulo('t2'), await j.rotulo('t3')],
      ['Claude Code - Login, pausada, retoma ao abrir', 'Claude Code - Testes, retomando a conversa', 'Claude Code - Docs, Aguardando']);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ab-pausa')].filter((e) => e.checkVisibility()).map((e) => [e.closest('.ab-item').dataset.id, e.textContent])`),
      [['t1', 'pausada']]);
    assert.equal(await j.js(`document.querySelector('${aba('t1')} .ab-status').dataset.estado`), 'pausada');
    assert.deepEqual([await visivel(j, CAPA('t2')), await j.js(`document.querySelector('${CAPA('t2')}').textContent`)], [true, 'Retomando a conversa…']);
    assert.equal(await visivel(j, '#ct-t2-corpo .xterm-screen'), false, 'o xterm fica coberto enquanto a CLI redesenha');
    assert.ok((await falas(j)).includes('Retomando a conversa de Claude Code - Testes…'), JSON.stringify(await falas(j)));
    const tamanhos = (await j.pedidos()).redimensionar.map(([id]) => id);
    assert.ok(tamanhos.includes('t2') && !tamanhos.includes('t1'), `só quem tem processo recebe o tamanho: ${tamanhos}`);
    await j.clicar(aba('t2')); // o foco espera na aba enquanto a capa cobre o terminal
    assert.equal(await j.foco(), 'Claude Code - Testes, retomando a conversa');
    await j.js(`window.falso.pronto('t2')`);
    await j.ate(`!document.querySelector('${CAPA('t2')}').checkVisibility()`, 'a capa sai');
    assert.deepEqual([await j.rotulo('t2'), await j.foco(), await visivel(j, '#ct-t2-corpo .xterm-screen')],
      ['Claude Code - Testes, Aguardando', 'Entrada do terminal Claude Code - Testes', true]);
    await j.js(`window.falso.pronto('t2')`);
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't2' }]], 'nada abre de novo');
  },

  async 'retomada: sem a aba ativa gravada neste projeto, retoma a última; o sinal de pronto não tira o foco de quem foi para outro lugar'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { config: { 'terminais.ativo': 'de-outro-projeto' } });
    assert.deepEqual([await criados(j), await j.vista()], [[[1, 'claude', { retomar: 't2' }]], 't2']);
    await j.focar(MAIS);
    await j.js(`window.falso.pronto('t2')`);
    await j.ate(`!document.querySelector('${CAPA('t2')}').checkVisibility()`, 'a capa sai');
    assert.equal(await j.foco(), 'Novo terminal');
  },

  async 'retomada: abrir a aba pausada retoma a conversa dela, uma vez só; a aba à vista fica gravada para a próxima abertura'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { config: { 'terminais.ativo': 't2' } });
    await j.js(`window.falso.pronto('t2')`);
    await j.clicar(aba('t1'));
    await j.ate(`document.querySelector('${CAPA('t1')}').checkVisibility({ visibilityProperty: true })`, 'a capa da t1');
    assert.ok((await falas(j)).includes('Retomando a conversa de Claude Code - Login…'));
    await j.js(`window.falso.pronto('t1')`);
    await j.clicar(aba('t2'));
    await j.clicar(aba('t1'));
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't2' }], [1, 'claude', { retomar: 't1' }]]);
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k === 'terminais.ativo').map(([, v]) => v), ['t1', 't2', 't1']);
    assert.equal(await j.rotulo('t1'), 'Claude Code - Login, Sem status ainda');
  },

  async 'retomada: conversa que não voltou: o aviso no lugar do terminal, com a última linha e o foco em "Começar uma nova"; Enter abre uma nova no mesmo lugar'(abre) {
    const j = await abre([pausada(1, 'Login'), claude(2, 'Docs')], { config: { 'terminais.ativo': 't1' } });
    await j.js(`window.falso.retomadaFalhou('t1', 'No conversation found with session ID: 2222')`);
    await j.ate(`document.querySelector('${AVISO('t1')}').checkVisibility()`, 'o aviso');
    assert.deepEqual(await j.js(`(() => { const a = document.querySelector('${AVISO('t1')}');
      return [a.getAttribute('role'), document.getElementById(a.getAttribute('aria-labelledby')).textContent, a.querySelector('.ct-retomada-linha').textContent,
        [...a.querySelectorAll('button')].map((b) => b.textContent)]; })()`),
    ['group', 'Não deu para retomar esta conversa.', 'No conversation found with session ID: 2222', ['Começar uma nova', 'Fechar aba']]);
    assert.deepEqual([await visivel(j, CAPA('t1')), await j.foco(), await j.rotulo('t1'), await j.avisos()],
      [false, 'Começar uma nova', 'Claude Code - Login, não deu para retomar', []]);
    assert.ok((await falas(j)).includes('Não deu para retomar a conversa de Claude Code - Login.'));
    await j.estado('t1', 'encerrado'); // o main manda o estado depois da falha: o aviso já disse tudo, sem a nota de encerrado
    assert.deepEqual([await j.foco(), await visivel(j, '#ct-t1-corpo .ct-nota'), await j.rotulo('t1')],
      ['Começar uma nova', false, 'Claude Code - Login, não deu para retomar']);
    await j.tecla('Enter');
    await j.ate(`!!document.getElementById('ct-t1r-corpo') && document.querySelectorAll('.xterm-screen').length === 2`, 'a aba nova');
    assert.deepEqual((await criados(j)).at(-1), [1, 'claude', { substituir: 't1' }]);
    assert.deepEqual([await j.vista(), await j.abas()], ['t1r', ['Claude Code', 'Claude - Docs']]);
    await j.ate(`document.activeElement?.getAttribute('aria-label') === 'Entrada do terminal Claude Code'`, 'o foco no terminal novo');
  },

  async 'retomada: "Fechar aba" fecha sem perguntar e a vizinha pausada retoma; o main recusar a retomada mostra o erro e o aviso'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes'), pausada(3, 'Docs')], { config: { 'terminais.ativo': 't1' } });
    await j.js(`window.falso.retomadaFalhou('t1', null)`);
    await j.ate(`document.querySelector('${AVISO('t1')}').checkVisibility()`, 'o aviso');
    assert.equal(await visivel(j, `${AVISO('t1')} .ct-retomada-linha`), false, 'sem a última linha, nada no lugar dela');
    await j.clicar(`${AVISO('t1')} .ct-retomada-fechar`);
    await j.ate(`!document.getElementById('ct-t1-corpo')`, 'a aba fechou');
    assert.deepEqual([await j.modal(), (await j.pedidos()).fechar, await j.vista()], [null, ['t1'], 't2']);
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't1' }], [1, 'claude', { retomar: 't2' }]]);
    await j.js(`window.falso.pronto('t2')`);
    await j.falhar('retomar');
    await j.clicar(aba('t3'));
    await j.ate(`document.querySelector('${AVISO('t3')}').checkVisibility()`, 'o aviso da t3');
    assert.deepEqual([await j.avisos(), await j.rotulo('t3'), await j.foco()],
      [['Esta aba não tem conversa para retomar.'], 'Claude Code - Docs, não deu para retomar', 'Começar uma nova']);
  },

  async 'retomada: a aba ativa gravada vale depois de recarregar a página, como ao reabrir o app'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { lembrar: true });
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't2' }]], 'sem nada gravado: a última');
    await j.js(`window.falso.pronto('t2')`);
    await j.clicar(aba('t1'));
    await j.ate(`window.falso.pedidos().salvar.some(([k, v]) => k === 'terminais.ativo' && v === 't1')`, 'gravou a t1');
    const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
    j.pagina.reload();
    await pronta;
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 2 && !document.querySelector('.tt-rodape').textContent.includes('Carregando')`, 'recarregada');
    assert.deepEqual([await criados(j), await j.vista()], [[[1, 'claude', { retomar: 't1' }]], 't1']);
  },

  async 'retomada: textos de 12px ou mais, alvos de 32px, foco visível e contraste AA nos 13 temas (capa, aviso e aba pausada)'(abre) {
    for (const tema of TEMAS) {
      const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { tema, config: { 'terminais.ativo': 't1' } });
      assert.deepEqual(await ruins(j, `${CAPA('t1')} *, .ab-pausa`), [], `${tema}: capa e aba pausada`);
      await j.js(`window.falso.retomadaFalhou('t1', 'No conversation found with session ID: 2222')`);
      await j.ate(`document.querySelector('${AVISO('t1')}').checkVisibility()`, 'o aviso');
      assert.deepEqual(await ruins(j, `${AVISO('t1')} *`), [], `${tema}: aviso`);
      assert.deepEqual(await pequenos(j, `${AVISO('t1')} button`), [], `${tema}: botões`);
      await j.tecla('Tab');
      assert.deepEqual([await j.foco(), await j.js(`document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'`)],
        ['Fechar aba', true], `${tema}: foco visível`);
      j.fechar();
    }
  },

  async 'retomada: com "reduzir movimento", o ponto da capa fica parado e à vista'(abre) {
    const j = await abre([pausada(1, 'Login')], { config: { 'terminais.ativo': 't1' } });
    const ponto = () => j.js(`(() => { const p = document.querySelector('${CAPA('t1')} .ct-capa-ponto'); return [p.checkVisibility(), p.getAnimations().length]; })()`);
    assert.deepEqual(await ponto(), [true, 1]);
    const d = j.pagina.debugger;
    d.attach('1.3');
    await d.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.deepEqual(await ponto(), [true, 0]);
    d.detach();
  },
};

module.exports = cenarios;
```

In `test/tela/janela.cjs`, change the end of the `Object.assign` (line 536) from `require('./git.cjs'));` to:

```js
  require('./git.cjs'), require('./retomada.cjs'));
```

In `test/tela/apoio.cjs`, replace `term` (lines 18-19) with:

```js
/** `pausada`: aba de IA que o main listou com conversa guardada e sem processo (ao reabrir o app); ela não tem estado. */
const term = (n, tipo, { estado = 'ocioso', nome = null, projetoId = 1, pausada = false } = {}) =>
  ({ id: `t${n}`, projetoId, tipo, titulo: `${n} · ${NOMES[tipo]}`, nome, criadoEm: n, estado: pausada ? null : estado, ...(pausada ? { pausada: true } : {}) });
```

In `test/tela/preload-falso.cjs`:
- Line 29: add `pronto: new Set(), retomadaFalhou: new Set()` to `ouvintes`:

```js
const ouvintes = { dados: new Set(), eventos: new Set(), subagentes: new Set(), cpu: new Set(), chat: new Set(), arquivos: new Set(), pronto: new Set(), retomadaFalhou: new Set() };
```

- Replace `criar` (lines 408-415) with:

```js
    // Como o main: { retomar } abre a CLI da aba pausada, na hora (falhar('retomar'): o main recusa); { substituir } troca a aba
    // pela de uma conversa nova, no mesmo lugar, com outro id (o de antes + "r").
    criar: async (projetoId, tipo, opcao) => {
      pedidos.criar.push(opcao === undefined ? [projetoId, tipo] : [projetoId, tipo, opcao]);
      if (opcao?.retomar !== undefined) {
        const t = terminais.find((x) => x.id === opcao.retomar);
        const recusa = falhas.has('retomar') || !t;
        if (!recusa) { t.pausada = false; t.estado = 'ocioso'; }
        await demora('criar');
        return recusa ? { ok: false, erro: 'Esta aba não tem conversa para retomar.' } : ok(registro(t));
      }
      if (opcao?.substituir !== undefined) {
        await demora('criar');
        const i = terminais.findIndex((x) => x.id === opcao.substituir);
        if (i < 0) return { ok: false, erro: 'Terminal não encontrado.' };
        const t = { ...terminais[i], id: `${opcao.substituir}r`, nome: null, pausada: false, estado: 'ocioso' };
        terminais.splice(i, 1, t);
        return ok(registro(t));
      }
      await demora('criar');
      const n = 1 + Math.max(0, ...terminais.filter((t) => t.projetoId === projetoId).map((t) => parseInt(t.titulo, 10)));
      const t = { id: `p${projetoId}n${n}`, projetoId, tipo, titulo: `${n} · ${NOMES[tipo]}`, nome: null, criadoEm: Date.now(), estado: 'ocioso' };
      terminais.push(t);
      return ok(registro(t));
    },
```

- After `colar: …` (line 436), add:

```js
    aoPronto: ouvir(ouvintes.pronto),
    aoRetomadaFalhou: ouvir(ouvintes.retomadaFalhou),
```

- In `window.falso` (after `dados: …`, line 481), add:

```js
  /** O main mandou terminal:pronto: a CLI retomada terminou de redesenhar a conversa. */
  pronto: (id) => { for (const cb of ouvintes.pronto) cb(id); },
  /** O main mandou terminal:retomada-falhou, com a última linha que a CLI escreveu (ou null). */
  retomadaFalhou: (id, linha = null) => { for (const cb of ouvintes.retomadaFalhou) cb(id, linha); },
```

- [ ] **Step 2: Run them to see them fail**

Run:

```bash
SC node --test test/retomada-abas.test.ts
TERMINAL_IA_ELECTRON='C:\GitHub\terminal_ia\node_modules\electron\dist\electron.exe' TELA_SO='retomada:' bash /c/Users/Altis/AppData/Local/Temp/claude/s/845361886079/scratchpad/sem-clis.sh npm run test:tela
```

Expected: FAIL.
- `retomada-abas.test.ts` fails: `retomada` is `undefined`, and the labels have no "pausada".
- test:tela prints `FALHOU retomada: …` for the scenarios and ends with `fim: 0 de 8 passaram`. The first scenario fails at `só a ativa`, because `criar` is never called.

- [ ] **Step 3: Change `src/renderer/telas/abas-logica.ts`**

Replace lines 8-15 (`interface Aba`) with:

```ts
/** A conversa da IA da aba ao reabrir o app: sem processo ainda, voltando, ou não voltou. null: nada disso. */
export type Retomada = 'pausada' | 'retomando' | 'falhou' | null;

export interface Aba {
  id: string;
  tipo: TipoCli;
  texto: TextoAba;
  /** Nome completo ("Claude Code - Corrigir login"): dica, leitor de tela, avisos e perguntas. */
  titulo: string;
  estado: EstadoTerminal | null;
  retomada: Retomada;
}
```

Replace `modeloAbas` and `rotuloDaAba` (lines 22-35) with:

```ts
/** Uma aba por terminal do projeto, na ordem de criação. O número só entra quando dois teriam o mesmo nome. */
export function modeloAbas(
  regs: TerminalReg[], estadoDe: (id: string) => EstadoTerminal | null, retomadaDe: (id: string) => Retomada = () => null,
): Aba[] {
  const ordenados = [...regs].sort((a, b) => a.criadoEm - b.criadoEm); // estável: empate mantém a ordem do banco
  const nomes = ordenados.map((t) => tituloCompleto(t, false));
  return ordenados.map((t, i) => {
    const repetido = nomes.some((n, j) => j !== i && n === nomes[i]);
    return {
      id: t.id, tipo: t.tipo, texto: textoDaAba(t, repetido), titulo: tituloCompleto(t, repetido), estado: estadoDe(t.id), retomada: retomadaDe(t.id),
    };
  });
}

const TEXTO_RETOMADA = { pausada: 'pausada, retoma ao abrir', retomando: 'retomando a conversa', falhou: 'não deu para retomar' } as const;

/** "Claude Code - Corrigir login, Aguardando": nome acessível e dica da aba, onde o status é só um sinal. */
export function rotuloDaAba(a: Aba): string {
  if (a.retomada !== null) return `${a.titulo}, ${TEXTO_RETOMADA[a.retomada]}`;
  return temStatus(a.tipo) ? `${a.titulo}, ${a.estado ? textoDoEstado(a.estado) : TEXTO_SEM_ESTADO}` : a.titulo;
}
```

- [ ] **Step 4: Change `src/renderer/componentes/barra-abas.ts`**

Replace `interface Item` (lines 37-40) with:

```ts
interface Item {
  el: HTMLElement; aba: HTMLButtonElement; x: HTMLButtonElement; status: HTMLElement | null;
  inicio: HTMLElement; nome: HTMLElement; numero: HTMLElement; pausa: HTMLElement | null; pintado: string;
}
```

In `criar` (lines 80-88), replace:

```ts
    const numero = el('span', 'ab-numero');
    aba.append(logoCli(a.tipo, 'ab-logo'), ...(status ? [status] : []), inicio, nome, numero);
    const x = botao('ab-x', '', ICONES.fechar);
    item.append(aba, x);
    return { el: item, aba, x, status, inicio, nome, numero, pintado: '' };
```

with:

```ts
    const numero = el('span', 'ab-numero');
    // Aba pausada: a palavra à vista, além do sinal (o leitor de tela ouve o rótulo da aba).
    const pausa = temStatus(a.tipo) ? el('span', 'ab-pausa', 'pausada') : null;
    if (pausa) pausa.hidden = true;
    aba.append(logoCli(a.tipo, 'ab-logo'), ...(status ? [status] : []), inicio, nome, numero, ...(pausa ? [pausa] : []));
    const x = botao('ab-x', '', ICONES.fechar);
    item.append(aba, x);
    return { el: item, aba, x, status, inicio, nome, numero, pausa, pintado: '' };
```

In `criarArquivo` (line 105), change the return to:

```ts
    return { el: item, aba, x, status: null, inicio: el('span'), nome, numero: el('span'), pausa: null, pintado: '' };
```

In `pintarItem` (line 123), replace `if (i.status) i.status.dataset.estado = a.estado ?? 'nenhum';` with:

```ts
    if (i.status) i.status.dataset.estado = a.retomada === 'pausada' ? 'pausada' : a.estado ?? 'nenhum';
    if (i.pausa) i.pausa.hidden = a.retomada !== 'pausada';
```

Replace line 118 (`const chave = JSON.stringify([rotulo, a.texto]);`) with:

```ts
    // Retomando, o rótulo não diz o estado, mas o sinal mostra: o estado entra na chave.
    const chave = JSON.stringify([rotulo, a.texto, a.estado]);
```

- [ ] **Step 5: Change `src/renderer/componentes/corpo-terminal.ts`**

Imports: after line 15 (`import { idDaAba, idDoCorpo } from './barra-abas.ts';`), add:

```ts
import { botao } from './pecas.ts';
import type { Retomada } from '../telas/abas-logica.ts';
```

In `GanchosCorpo`, after `focarAba: () => void;` (line 34), add:

```ts
  /** Aba de IA com conversa guardada e sem processo nesta execução do app: coberta pela capa até a tela pedir para retomar. */
  pausada?: boolean;
  /** "Começar uma nova", no aviso da conversa que não voltou. */
  aoComecarNova?: () => void;
```

In `CorpoTerminal`, after `pedirFechar(): Promise<void>;` (line 61), add:

```ts
  /** A conversa desta aba ao reabrir o app (telas/abas-logica.ts). */
  retomada(): Retomada;
  /** A tela pediu para retomar a conversa: a capa diz "Retomando a conversa…". */
  iniciarRetomada(): void;
  /** O main abriu o processo retomado (com 80x24): o tamanho de agora vai para ele. */
  processoAberto(): void;
  /** A CLI terminou de redesenhar a conversa: a capa sai, e o foco que esperava na aba vai para o xterm. */
  pronto(): void;
  /** A conversa não voltou: o aviso com a última linha da CLI, "Começar uma nova" e "Fechar aba". */
  falhouRetomada(linha: string | null): void;
```

After line 99 (`let teclou = false; …`), add:

```ts
  let retomada: Retomada = ganchos.pausada === true ? 'pausada' : null;
```

After line 127 (`el.append(nota, linha);`), add:

```ts
  // Conversa que volta ao reabrir o app: a capa cobre o xterm enquanto a CLI redesenha; o aviso, quando ela não volta. Os dois
  // ficam por cima do corpo, que não muda de tamanho: o PTY nunca é redimensionado por eles.
  const capa = document.createElement('div');
  capa.className = 'ct-capa';
  const ponto = document.createElement('span');
  ponto.className = 'ct-capa-ponto';
  ponto.setAttribute('aria-hidden', 'true');
  const capaTexto = document.createElement('p');
  capaTexto.className = 'ct-capa-texto';
  capaTexto.textContent = 'Retomando a conversa…';
  capa.append(ponto, capaTexto);
  const aviso = document.createElement('div');
  aviso.className = 'ct-retomada';
  aviso.setAttribute('role', 'group');
  const avisoTitulo = document.createElement('p');
  avisoTitulo.className = 'ct-retomada-titulo';
  avisoTitulo.id = `${base}-retomada`;
  avisoTitulo.textContent = 'Não deu para retomar esta conversa.';
  aviso.setAttribute('aria-labelledby', avisoTitulo.id);
  const avisoLinha = document.createElement('p');
  avisoLinha.className = 'ct-retomada-linha';
  avisoLinha.dir = 'auto'; // a última linha da CLI pode vir em qualquer escrita
  avisoLinha.hidden = true;
  const botoes = document.createElement('div');
  botoes.className = 'ct-retomada-botoes';
  const btnNova = botao('btn btn-primario ct-retomada-nova', 'Começar uma nova');
  const btnFecharAba = botao('btn ct-retomada-fechar', 'Fechar aba');
  btnNova.addEventListener('click', () => { ganchos.aoComecarNova?.(); });
  btnFecharAba.addEventListener('click', () => { void pedirFechar(); });
  botoes.append(btnNova, btnFecharAba);
  aviso.append(avisoTitulo, avisoLinha, botoes);
  el.append(capa, aviso);
  const pintarRetomada = (): void => {
    if (retomada === null) delete el.dataset.retomada; else el.dataset.retomada = retomada;
    capa.hidden = retomada !== 'pausada' && retomada !== 'retomando';
    aviso.hidden = retomada !== 'falhou';
  };
  pintarRetomada();
```

In `pintarEstado`, replace line 140 (`nota.hidden = explicacao === null;`) with:

```ts
    nota.hidden = explicacao === null || retomada !== null; // a capa e o aviso de retomada já explicam
```

In the `mousedown` handler, replace line 157 with:

```ts
    if (!term || e.button !== 0 || retomada !== null || (e.target instanceof Element && e.target.closest('.xterm, .sa'))) return;
```

In `ajustar`, replace line 166 (`if (!aceitaEntrada(estadoAtual)) return; …`) with:

```ts
    // A nota acima do xterm tira linhas dele, mas o processo já não existe; pausada, ele ainda não existe.
    if (!aceitaEntrada(estadoAtual) || retomada === 'pausada') return;
```

In `pedirFechar`, replace line 193 (`if (precisaConfirmarFechar(estadoAtual)) {`) with:

```ts
    // Pausada ou sem a conversa de volta, não há processo a encerrar: fecha sem perguntar.
    if (precisaConfirmarFechar(estadoAtual) && retomada !== 'pausada' && retomada !== 'falhou') {
```

In the xterm IIFE, replace lines 267-270:

```ts
    ajustar();
    // Pedido de foco feito enquanto carregava: só se o foco ainda espera na mesma aba.
    if (esperaFoco && !el.inert && document.activeElement === esperaFoco) novoTerm.focus();
    esperaFoco = null;
```

with:

```ts
    ajustar();
    // Pedido de foco feito enquanto carregava: só se o foco ainda espera na mesma aba. Coberto pela capa, ele espera o pronto.
    if (retomada === null) {
      if (esperaFoco && !el.inert && document.activeElement === esperaFoco) novoTerm.focus();
      esperaFoco = null;
    }
    if (retomada === 'pausada') {
      // Sem processo nesta execução do app: nada a reproduzir. O que chegar depois de retomar vai direto ao xterm.
      for (const p of pendentes) novoTerm.write(p);
      pendentes = [];
      vivo = true;
      return;
    }
```

Replace line 291 (`if (ganchos.novo) novoTerm.write(reproducao);`) with:

```ts
      if (ganchos.novo || retomada !== null) novoTerm.write(reproducao); // processo novo (ou retomado): as respostas vão para ele
```

In the returned object, replace `focar() { … }` (lines 321-325) with:

```ts
    focar() {
      if (retomada === 'falhou') { btnNova.focus(); return; }
      if (retomada !== null) { ganchos.focarAba(); esperaFoco = document.activeElement; return; } // coberto: espera o pronto
      if (term) { term.focus(); return; }
      ganchos.focarAba();
      if (!falhou) esperaFoco = document.activeElement;
    },
```

After `pedirFechar,` (line 330), add:

```ts
    retomada: () => retomada,
    iniciarRetomada() {
      if (retomada !== 'pausada') return;
      retomada = 'retomando';
      pintarRetomada();
      pintarEstado();
    },
    processoAberto() {
      ultimoTamanho = null; // o processo abriu com 80x24: o tamanho de agora vai para ele
      ajustar();
    },
    pronto() {
      if (retomada !== 'retomando') return;
      retomada = null;
      pintarRetomada();
      pintarEstado();
      // Sem o xterm ainda (carregando), o foco que espera fica para o fim da carga, como sem retomada.
      if (term) {
        if (esperaFoco && !el.inert && document.activeElement === esperaFoco) term.focus();
        esperaFoco = null;
      }
    },
    falhouRetomada(linha) {
      if (retomada === 'falhou') return;
      retomada = 'falhou';
      avisoLinha.textContent = linha ?? '';
      avisoLinha.hidden = !linha;
      esperaFoco = null;
      pintarRetomada();
      pintarEstado();
    },
```

- [ ] **Step 6: Change `src/renderer/telas/terminais.ts`**

Imports: after line 8 (`import { nomeAutomatico } from '../../shared/nome-terminal.ts';`), add:

```ts
import { CHAVE_TERMINAL_ATIVO, type TerminalLista } from '../../shared/retomada.ts';
```

After line 65 (`const vistos = new Map<number, string>();`), add:

```ts
/** A aba ativa gravada (terminais.ativo), para não gravar de novo a mesma. undefined: ainda não lida nesta página. */
let ativoGravado: string | null | undefined;
```

After line 103 (`let quantidadeAvisada = -1;`), add:

```ts
  const substituindo = new Set<string>(); // "Começar uma nova" em andamento, por aba
```

Replace line 105 (`const modelo = …`) with:

```ts
  const modelo = (): Aba[] => modeloAbas([...terminais.values()].map((t) => t.reg()), (id) => terminais.get(id)!.estado(),
    (id) => terminais.get(id)!.retomada());
```

At the end of `atualizar()` (after the `if (carregado && abas.length !== quantidadeAvisada) { … }` block, before the closing `}` at line 272), add:

```ts
    cuidarDaVista();
```

After `segurarFoco` (line 304), add:

```ts
  /** O foco está nesta aba (na aba ou no corpo) ou perdido, e ela está à vista: o que muda nela pode levar o foco junto. */
  const focoAcompanha = (id: string): boolean => {
    if (!montada || modalAberto() || terminalVisto() !== id || !lugar.naTela()) return false;
    const ativo = document.activeElement;
    return barra.contem(id, ativo) || (terminais.get(id)?.el.contains(ativo) ?? false) || focoPerdido();
  };

  /** A aba à vista: grava qual é (para voltar a ela ao reabrir o app) e, se está pausada, retoma a conversa dela. */
  function cuidarDaVista(): void {
    if (!carregado || !montada) return;
    const id = terminalVisto();
    if (id === null) return;
    if (lugar.emUso() && id !== ativoGravado) {
      ativoGravado = id;
      void api.config.salvar(CHAVE_TERMINAL_ATIVO, id).catch(() => {});
    }
    if (lugar.naTela() && terminais.get(id)?.retomada() === 'pausada') retomarSePausada(id);
  }

  /** A conversa da aba pausada volta: o main abre a CLI com o código que guardou. Uma vez por aba. */
  function retomarSePausada(id: string): void {
    const t = terminais.get(id);
    if (!t || t.retomada() !== 'pausada') return;
    t.iniciarRetomada();
    avisar(`Retomando a conversa de ${abaDe(id).titulo}…`, 'fala');
    atualizar();
    const tipo = t.reg().tipo;
    void api.terminais.criar(projeto.id, tipo, { retomar: id })
      .catch((): Resp<TerminalReg> => ({ ok: false, erro: 'Não foi possível retomar a conversa.' }))
      .then((r) => {
        if (!montada || terminais.get(id) !== t) return;
        if (!r.ok) { avisar(r.erro, 'erro'); naoRetomou(id, null, false); return; }
        if (tipo === 'claude') subagentes.aposCriar(id);
        t.processoAberto();
      });
  }

  /** A conversa não voltou: o aviso no lugar do terminal e, se o foco estava nesta aba, nele. */
  function naoRetomou(id: string, linha: string | null, falar = true): void {
    const t = terminais.get(id);
    if (!t || t.retomada() === 'falhou') return;
    const acompanha = focoAcompanha(id);
    t.falhouRetomada(linha);
    if (falar) avisar(`Não deu para retomar a conversa de ${abaDe(id).titulo}.`, 'fala');
    atualizar();
    if (acompanha) t.focar();
  }

  /** "Começar uma nova": a CLI abre sem a conversa antiga, no lugar da aba (o main dá outro id a ela). */
  async function comecarNova(id: string): Promise<void> {
    const antigo = terminais.get(id);
    if (!antigo || substituindo.has(id)) return;
    substituindo.add(id);
    let r: Resp<TerminalReg>;
    try { r = await api.terminais.criar(projeto.id, antigo.reg().tipo, { substituir: id }); }
    catch { r = { ok: false, erro: 'Não foi possível começar uma nova conversa.' }; }
    substituindo.delete(id);
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    if (r.dados.tipo === 'claude') subagentes.aposCriar(r.dados.id);
    if (!montada) { avisarQuantidade(); return; }
    if (terminais.get(id) !== antigo) { void api.terminais.fechar(r.dados.id).catch(() => {}); return; } // a aba fechou enquanto isso
    const acompanha = focoAcompanha(id);
    const eraVista = vistos.get(projeto.id) === id;
    subagentes.fecharTerminal(id);
    terminais.delete(id);
    estados.esquecer(id);
    antigo.destruir();
    antigo.el.remove();
    adicionar(r.dados, true);
    if (eraVista) vistos.set(projeto.id, r.dados.id);
    atualizar();
    if (acompanha) terminais.get(r.dados.id)?.focar();
  }
```

`avisarQuantidade` is a `const` declared after these functions, at line 327. It is only called after an `await`, so it is already initialised by then.

Replace the signature of `adicionar` and the hooks object (lines 331-348):

```ts
  function adicionar(reg: TerminalReg, novo: boolean, pausada = false): void {
    if (terminais.has(reg.id) || reg.projetoId !== projeto.id) return;
    const inicial = estados.obter(reg.id);
    const corpo = montarCorpo(reg, api, {
      estadoInicial: inicial,
      novo,
      pausada,
      aoSincronizarEstado: (e) => {
        estados.aplicar({ tipo: 'terminal.estado', terminalId: reg.id, estado: e, ts: Date.now() });
        atualizar();
      },
      aoRenomear: (focar) => {
        if (!terminais.has(reg.id)) return; // fechou, ou a tela saiu, com a gravação em andamento
        atualizar();
        if (focar) naVista()?.focar();
      },
      aoFechar: () => { if (montada) remover(reg.id); else avisarQuantidade(); },
      aoComecarNova: () => { void comecarNova(reg.id); },
      focarAba: barra.focar,
    });
```

In `foco()`, replace line 411 with:

```ts
    // A coluna dos painéis fica dentro da linha do xterm; o aviso de retomada, fora dela (os botões dele não são o terminal).
    if (naVista()?.linha.contains(ativo) && !ativo?.closest('.sa')) return 'xterm';
```

In the `api.aoEvento` handler, right after `terminal.atualizarEstado(e.estado);` (line 510), add:

```ts
    if (terminal.retomada() !== null) { atualizar(); return; } // a capa e o aviso de retomada já dizem o que acontece
```

After the `pararEventos` handler (after line 519), add:

```ts
  // Conversa retomada: o sinal de pronto tira a capa; a falha põe o aviso no lugar do terminal.
  const pararPronto = api.terminais.aoPronto((id) => {
    const t = terminais.get(id);
    if (!t || t.retomada() !== 'retomando') return;
    t.pronto();
    atualizar();
  });
  const pararFalha = api.terminais.aoRetomadaFalhou((id, linha) => { naoRetomou(id, linha); });
```

Replace the initial-load IIFE (lines 530-544) with:

```ts
  void (async () => {
    // Junto com a lista: as colunas já estão na tela quando cada xterm mede o seu primeiro tamanho.
    const emAndamento = subagentes.lerEstado();
    let regs: TerminalLista[] = [];
    try { regs = await api.terminais.listar(projeto.id); }
    catch { avisar('Não foi possível listar os terminais deste projeto.', 'erro'); }
    let ativo: unknown = null;
    try { ativo = await api.config.obter<unknown>(CHAVE_TERMINAL_ATIVO, null); } catch { ativo = null; }
    const estadoSubagentes = await emAndamento;
    await arq.pronto; // o painel lembrado já ocupa o lugar dele quando cada xterm mede o primeiro tamanho
    if (!montada) return;
    if (ativoGravado === undefined) ativoGravado = typeof ativo === 'string' ? ativo : null;
    for (const reg of regs) adicionar(reg, false, reg.pausada === true);
    // Ao abrir o app, a aba que estava ativa, se é deste projeto; senão, a de sempre (a última).
    if (!vistos.has(projeto.id) && typeof ativo === 'string' && terminais.has(ativo)) vistos.set(projeto.id, ativo);
    carregado = true;
    atualizar(); // a aba à vista, se pausada, retoma aqui (cuidarDaVista)
    subagentes.repor(estadoSubagentes);
    if (focarAoCarregar) segurarFoco(); // a pessoa pode ter ido para outro lugar enquanto carregava
  })();
```

In the cleanup (lines 549-562), after `pararEventos();`, add:

```ts
    pararPronto();
    pararFalha();
```

- [ ] **Step 7: Change `src/renderer/app.css`**

After line 269 (the `.ab-status[data-estado="pergunta"]::before` rule), add:

```css
/* Aba pausada (a conversa da IA volta quando ela for aberta): duas barras no lugar do status, e a palavra à vista. */
.ab-status[data-estado="pausada"] { --forma: polygon(0 0, 3px 0, 3px 100%, 0 100%, 0 0, 5px 0, 100% 0, 100% 100%, 5px 100%, 5px 0); color: var(--suave); } /* pausa */
.ab-pausa { flex: none; margin-left: 6px; padding: 0 4px; border: 1px solid var(--borda-campo); border-radius: 4px; color: var(--texto); font-size: var(--fs-xs); line-height: 16px; }
```

Replace line 323 (`.ct-corpo { … }`) with the same rule plus `position: relative;`:

```css
.ct-corpo { position: relative; grid-area: 1 / 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; container: ct-corpo / inline-size; }
```

After line 332 (`.ct-nota[hidden] { display: none; }`), add:

```css
/* Conversa que volta ao reabrir o app: a capa cobre o xterm enquanto a CLI redesenha; o aviso, quando ela não volta. Por cima
   do corpo, sem mudar o tamanho de nada (o PTY não é redimensionado). */
.ct-corpo[data-retomada] > .ct-linha { visibility: hidden; }
.ct-capa, .ct-retomada { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; background: var(--fundo); color: var(--texto); text-align: center; }
.ct-capa[hidden], .ct-retomada[hidden] { display: none; }
.ct-capa-texto, .ct-retomada-titulo { margin: 0; font-size: var(--fs-base); }
.ct-retomada-titulo { font-weight: 600; }
.ct-capa-ponto { width: 10px; height: 10px; border-radius: 50%; background: var(--acento-texto); animation: ct-pulso 1.6s ease-in-out infinite; }
@keyframes ct-pulso { 50% { opacity: .35; } }
/* A regra geral só encurta as animações: uma que nunca acaba ficaria piscando. */
@media (prefers-reduced-motion: reduce) {
  .ct-capa-ponto { animation: none; }
}
.ct-retomada-linha { max-width: min(640px, 100%); margin: 0; padding: 6px 10px; border: 1px solid var(--borda); border-radius: var(--raio-btn); background: var(--painel); color: var(--texto); font-family: var(--fonte-mono); font-size: var(--fs-xs); overflow-wrap: anywhere; }
.ct-retomada-linha[hidden] { display: none; }
.ct-retomada-botoes { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
```

How this fits `test/css-tokens.test.ts`:
- no literal colours;
- the new `--forma` for "pausada" (two bars) differs from the 5 forms that `css-tokens.test.ts:138-146` checks;
- every `var()` is already defined;
- weights 600 and 500 are already in use;
- no rule whose selector has `.ct-corpo` uses `display: none`;
- nothing scrolls, so no `position` is needed for overflow.

- [ ] **Step 8: Run the tests to see them pass**

Run:

```bash
SC node --test test/retomada-abas.test.ts test/abas-logica.test.ts test/css-tokens.test.ts test/sem-innerhtml.test.ts test/html-acessibilidade.test.ts test/terminais-logica.test.ts && SC npm run typecheck && SC npm run build
TERMINAL_IA_ELECTRON='C:\GitHub\terminal_ia\node_modules\electron\dist\electron.exe' TELA_SO='retomada:' bash /c/Users/Altis/AppData/Local/Temp/claude/s/845361886079/scratchpad/sem-clis.sh npm run test:tela
```

Expected:
- the node tests pass with `# fail 0`;
- typecheck is silent and the build is clean;
- test:tela prints `ok     retomada: …` for each scenario and ends with `fim: 8 de 8 passaram`.

Then rerun the screens touched by the shared changes:

```bash
TERMINAL_IA_ELECTRON='C:\GitHub\terminal_ia\node_modules\electron\dist\electron.exe' TELA_SO='' bash /c/Users/Altis/AppData/Local/Temp/claude/s/845361886079/scratchpad/sem-clis.sh npm run test:tela
```

Expected: `fim: N de N passaram`. These scenarios use `lembrar: true` or count saved config, so check that they still pass:
- arquivos.cjs:108, git.cjs:142, lados.cjs:427, pastas.cjs:92 and :199;
- atalhos.cjs:227, chat.cjs:735, configuracoes.cjs:92, subagentes.cjs:420;
- the subscription-leak check at janela.cjs:520-530.

If a timing-sensitive scenario fails, rerun it alone (`TELA_SO='<part of its name>'`) before concluding anything, and say so in the report.

- [ ] **Step 9: Commit**

```bash
git add src/renderer/telas/abas-logica.ts src/renderer/componentes/barra-abas.ts src/renderer/componentes/corpo-terminal.ts src/renderer/telas/terminais.ts src/renderer/app.css test/retomada-abas.test.ts test/tela/retomada.cjs test/tela/janela.cjs test/tela/apoio.cjs test/tela/preload-falso.cjs
SC git commit -m "feat(sessao): abas pausadas, capa \"Retomando a conversa…\" e aviso da conversa que não voltou" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Checklist, release notes and the full run

**Files:**
- Modify: `docs/superpowers/etapa-a-checklist.md:91-92` (names after reopening), `:115-116` (section 7, reopening), and a new section right before `:512` (`## Varredura antes da 0.2.0`)
- Modify: `notas-da-versao/0.2.0.md:6-20`

**Interfaces:**
- Consumes: the behaviour from Tasks 1-6.
- Produces: no code.
- The new checklist section has no ```` ```json ```` block. `test/temas.test.ts:86-95` reads the *first* json block of the checklist, and that block must stay the theme example in section 8.

- [ ] **Step 1: See what is missing**

Run: `grep -c "Conversas das IAs que voltam ao reabrir" docs/superpowers/etapa-a-checklist.md; grep -c "abas do Codex" notas-da-versao/0.2.0.md`

Expected: `0` and `0`. Each grep exits 1 because there is no match; that is expected, not a failure.

- [ ] **Step 2: Update the checklist**

In `docs/superpowers/etapa-a-checklist.md`, replace lines 91-92:

```markdown
- [ ] Com um Claude e um Codex com nome, saia por completo (bandeja > "Sair") e abra de novo.
  Esperado: os dois nomes continuam lá.
```

with:

```markdown
- [ ] Com um Claude (com uma conversa) e um Codex com nome, saia por completo (bandeja > "Sair") e abra de novo.
  Esperado: o Claude volta com o nome dele. O Codex não volta: as abas do Codex não voltam nesta versão (ver a seção 26).
```

Replace lines 115-116:

```markdown
- [ ] Saia por completo (menu da bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: os terminais antigos aparecem como "Encerrado", com uma faixa compacta acima do terminal explicando como continuar e a área do terminal vazia (o texto anterior não é guardado entre execuções). Digitar dentro de um terminal encerrado não faz nada.
```

with:

```markdown
- [ ] Saia por completo (menu da bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: só voltam as abas do Claude Code que tinham conversa (ver a seção 26). Os terminais comuns e as abas do Codex e das outras IAs não voltam. A aba do Claude que estava à vista retoma a conversa; as outras ficam com "pausada" até você abri-las. O texto antigo do terminal não é guardado: é o Claude que redesenha a conversa.
```

Right before `## Varredura antes da 0.2.0` (line 512), add:

```markdown
## 26. Conversas das IAs que voltam ao reabrir

Use o Claude Code de verdade num projeto de teste. Saia sempre por completo (bandeja > "Sair"); fechar só a janela no X deixa tudo rodando na bandeja.

- [ ] Abra um Claude Code, faça uma pergunta curta e espere a resposta. Saia por completo e abra o app de novo.
  Esperado: o app volta à mesma pasta e à mesma aba. No lugar do terminal aparece "Retomando a conversa…", com um ponto que pulsa. Quando a conversa termina de aparecer, o terminal fica à vista com a mesma conversa e o foco vai para ele. O comando `claude --resume …` nunca aparece na tela.
- [ ] Repita com três abas do Claude, cada uma com uma conversa, deixando a do meio à vista ao sair.
  Esperado: só a do meio retoma ao abrir. As outras mostram "pausada" na aba, e o leitor de tela lê "pausada, retoma ao abrir". Cada uma retoma quando você a abre, uma vez só.
- [ ] Numa conversa longa, observe a troca de "Retomando a conversa…" para o terminal.
  Esperado: a capa só sai depois que a conversa inteira foi desenhada.
  - Se a capa sair cedo (dá para ver a conversa sendo redesenhada) ou demorar bem mais que o desenho, anote quanto tempo levou.
  - Depois de 15 segundos sem terminar, o terminal aparece de qualquer jeito.
- [ ] Numa aba do Claude, digite `/clear`, faça outra pergunta, saia por completo e abra de novo.
  Esperado: volta a conversa de depois do `/clear`, não a antiga.
- [ ] Feche uma aba do Claude pelo X (confirmando), saia por completo e abra de novo.
  Esperado: ela não volta.
- [ ] Numa aba do Claude, digite `/exit`. Saia por completo e abra de novo.
  Esperado: essa aba não volta, porque a IA terminou dentro dela.
- [ ] Abra um Codex, um PowerShell e um Claude, e converse no Codex. Antes de sair, olhe a linha de comando do Codex: Gerenciador de Tarefas > "Detalhes" > clique direito no cabeçalho > "Selecionar colunas" > "Linha de comando". Saia por completo e abra de novo.
  Esperado:
  - Só o Claude volta. As abas do Codex não voltam nesta versão, e o terminal comum também não.
  - O Codex foi aberto sem `--dangerously-bypass-hook-trust`, sem `resume` e sem `--last`.
  - O app nunca pede para confiar em ganchos do Codex.
- [ ] Com uma conversa do Claude aberta, reinicie o Windows (Iniciar > Reiniciar) sem sair do app.
  Esperado: ao abrir o app depois, a conversa volta, como ao sair pela bandeja. Se não voltar, anote: o Windows pode fechar o app antes de ele marcar a saída, e esse caso é só "melhor esforço".
- [ ] Com uma atualização pronta, clique em "Reiniciar agora" com uma conversa do Claude aberta.
  Esperado: depois de instalar, o app abre com a conversa de volta.
- [ ] Ao reabrir, use só o teclado e o leitor de tela (NVDA ou Narrador): ouça a aba à vista e as pausadas, e abra uma pausada pelas abas. Repita num tema escuro, no Claro e com "Mostrar animações" desligado no Windows (Configurações > Acessibilidade > Efeitos visuais).
  Esperado:
  - O leitor fala "Retomando a conversa de <nome>…".
  - Se a conversa não voltar, ele fala "Não deu para retomar a conversa de <nome>." e o foco vai para "Começar uma nova".
  - O foco espera na aba e vai para o terminal quando a conversa aparece.
  - Sem animações, o ponto da capa fica parado.
  - Os textos se leem bem nos dois temas.
```

- [ ] **Step 3: Update the release notes**

In `notas-da-versao/0.2.0.md`, after line 9 (`- Terminais em abas, um conjunto por pasta, e dois projetos lado a lado.`), add:

```markdown
- Ao abrir o app de novo, as conversas do Claude Code voltam: a aba que estava à vista retoma na hora, e as outras quando
  você as abre. Terminais comuns e abas do Codex (e das outras IAs) não voltam; aba fechada também não.
```

After line 20 (the end of the bullet that starts `- Os dados da versão nova ficam em`), add:

```markdown
- Abas abertas antes desta versão não têm conversa guardada: elas não voltam na primeira abertura.
```

- [ ] **Step 4: Check the docs**

Run: `grep -c "Conversas das IAs que voltam ao reabrir" docs/superpowers/etapa-a-checklist.md; grep -c "abas do Codex" notas-da-versao/0.2.0.md; SC node --test test/temas.test.ts`

Expected:
- `1`;
- `1`;
- `# fail 0`: the checklist's first json block is still the theme example.

- [ ] **Step 5: Full run (rules: "run npm test, typecheck, build and test:tela" before the final commit)**

Run:

```bash
SC npm test
SC npm run typecheck
SC npm run build
TERMINAL_IA_ELECTRON='C:\GitHub\terminal_ia\node_modules\electron\dist\electron.exe' bash /c/Users/Altis/AppData/Local/Temp/claude/s/845361886079/scratchpad/sem-clis.sh npm run test:tela
```

Expected:
- `npm test` ends with `# fail 0`;
- typecheck has no output;
- build is clean;
- test:tela ends with `fim: N de N passaram`.

Other worktrees run test:tela at the same time. If a timing-sensitive scenario fails:
- rerun it alone with `TELA_SO='<part of its name>'` before concluding anything;
- write both runs in the report.

- [ ] **Step 6: Commit**

```bash
git add docs/superpowers/etapa-a-checklist.md notas-da-versao/0.2.0.md
SC git commit -m "docs(sessao): checklist das conversas que voltam (o Codex não volta) e notas da 0.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 7: Report**

Write the full report to the path given in the dispatch, as the rules require:
- what was built;
- RED and GREEN commands with their output, per task;
- the test results;
- files changed;
- self-review;
- concerns.

The concerns must include the "Deviations from the spec" list below.

Then reply in under 15 lines: Status, commits (short SHA and subject), a one-line test summary, concerns, and the report path.

---

## Spec coverage

| Spec point | Where |
|---|---|
| Coluna `conversa`, v4 → v5 sem perder linhas | Task 1 (`db.ts`, `test/sessao-banco.test.ts`) |
| `terminais.ativo` gravada quando a aba ativa muda | Task 4 (`configRecusada`), Task 6 (`cuidarDaVista`, `test/tela/retomada.cjs`) |
| `SessionStart` grava o `session_id`; `/clear` troca | Task 2 (`fila.ts`, `servico.ts`, `hook.cjs`), Task 5 (ligação test 1) |
| Validação do código (UUID) | Task 1 (`conversaValida`), Task 2 (`interpretarLinhaFila`) |
| IA que termina sozinha apaga; sair, atualizar, fechar, Windows não | Task 3 (`aoSairSozinho`, `marcarSaidaDoApp`), Task 5 (`main.ts`, ligação test 2) |
| Abertura: apaga comuns e IA sem conversa | Task 1 (`limparAoAbrir`), Task 5 (`main.ts`, ligação test 3) |
| Codex: não volta (controller ruling) | Task 1 (`TIPOS_COM_CONVERSA`, `test/sessao-banco.test.ts` codex row), Task 4 (`'Este terminal não retoma conversas.'`), Task 5 (ligação test 3, `t-codex`), Task 7 (checklist, notes) |
| Pasta de `ultimo_uso` e aba de `terminais.ativo` | Unchanged folder rule; Task 6 (initial load) |
| Só a ativa retoma; as outras pausadas ("pausada", "pausada, retoma ao abrir") | Task 4 (`listar` → `pausada`), Task 6 |
| `terminal:criar` com retomar, argumentos em array, a tela nunca manda o código | Task 1 (`argumentosDeRetomada`), Task 3, Task 4 |
| `terminal:pronto`: 500 ms de silêncio após a primeira saída, teto 15 s, só retomados | Task 3 (`SinalPronto`, `test/sinal-pronto.test.ts`) |
| Conversa sumida em até 10 s: aviso, última linha, "Começar uma nova", "Fechar aba" | Task 3 (`aoRetomadaFalhou`), Task 4 (`substituir`), Task 5 (ligação test 4), Task 6 |
| Capa "Retomando a conversa…" sem mostrar o comando | Task 6 (`.ct-capa`, `.ct-linha` hidden) |
| `aria-live`, reduzir movimento, 32 px, foco, 12 px, AA nos 13 temas, `var(--…)`, `textContent` | Task 6 (CSS, `test/tela/retomada.cjs` themes and reduced motion) |
| Tela com falsos no PATH, recusa de código desconhecido | Task 5 (`claude-sessao.cjs` + ligação), Task 6 (fake api) |
| Checklist e notas da versão | Task 7 |

## Deviations from the spec (decided in this plan; repeat them in the report)

1. **Codex.**
   - It does not come back: its hooks need trust stored in `~/.codex`, or the `--dangerously-bypass-hook-trust` flag.
   - Controller ruling: no flag, no writing to `~/.codex`, no `codex resume --last`.
2. **Launch flags.**
   - With the subagent panels off, Claude still gets `--settings` with only the `SessionStart` hook (`claude-sessao.json`) and the `TERMINAL_IA_TERMINAL_ID` variable.
   - The service starts even with the panels off.
3. **"Começar uma nova"** gives the tab a new id (`{ substituir }`): the old row goes and a new one takes its place and its number.
4. **Process exit on Windows.**
   - Because ConPTY reports exit late, the ready check also asks whether the PID is alive (`process.kill(pid, 0)`, which only asks).
   - Output made only of escape sequences does not count as "first output".
5. **Fake CLIs on PATH.**
   - The fake Claude on PATH runs in the ligação test (built main, real PTY).
   - The Electron screen test uses the fake `window.api`, as all screen tests do.
6. **Sender check.**
   - Added only to the channels this feature touches (`config:salvar`, `terminal:criar`, `terminal:listar`).
   - `terminal:listar` still returns a bare array, as the screen expects; only the sender check is new.
7. **`SessionStart` `source`.** Not confirmed in the binary and not used. Every `SessionStart` records the id.
8. **Spawn failure.** A resume whose spawn fails keeps the conversation (the CLI never ran), and the tab shows the notice.
9. **Spoken messages.** They go through the app's global `#avisos` live region (`avisar(…, 'fala')`), not a new region inside the tab.
10. **No capture.** An invalid hooks folder or a missing `node` means no capture, as with the panels: the tab just does not come back.
11. **Windows shutdown.** `session-end` is best effort: Windows may end the app first.
12. **Side-by-side projects.** With two projects side by side, the visible tab of each side resumes.
13. **Release notes.** 0.2.0 is not published yet, so the notes go in `notas-da-versao/0.2.0.md`. There is no 0.2.1 file.
