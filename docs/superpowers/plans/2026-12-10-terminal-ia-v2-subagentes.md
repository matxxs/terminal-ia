# Terminal IA v2 — Painéis de subagente Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quando um Claude Code aberto pelo app lança um subagente, abrir ao lado um painel somente leitura com o que ele está fazendo, que fecha sozinho, na hora, quando o subagente termina.

**Architecture:** Hooks assíncronos do Claude (`--settings` gerado em `<userData>/hooks/`) gravam uma linha por evento numa fila por terminal; o main observa a fila (`ObservadorFila`), converte em sinais tipados, e a `CentralSubagentes` abre um `LeitorTranscript` por subagente que lê `agent-<id>.jsonl` aos poucos, formata em ANSI simples e manda ao renderer (`subagente:dados`), sempre antes do `subagente.encerrado`. O renderer mostra cada subagente como um cartão `ct-sub` na mesma grade (`layoutGrade`), com no máximo 4 visíveis por projeto e uma faixa "+N subagentes". Se a verificação da Task 1 mostrar que hooks de `--settings` SUBSTITUEM os do usuário, o caminho muda para o Plano B (Tasks B1/B2: pasta `subagents/` observada, sem hooks), mantendo central, leitor e renderer.

**Tech Stack:** Electron 43.3.0, TypeScript 7.0.2, esbuild 0.28.2, `@lydell/node-pty` 1.2.0-beta.18, `@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0, `node:fs` (`watch`, leitura síncrona por offset), `node:child_process` (só nos testes), `node --test` (Node 24 executa `.ts` direto), Claude Code 2.1.341 (`claude.exe` nativo nesta máquina).

**Spec:** `docs/superpowers/specs/2026-12-10-terminal-ia-v2-subagentes-design.md` (aprovado; vinculante). Evidência do spike: `$env:TEMP\claude\s\845361886079\scratchpad\spike-hooks\FINDINGS.md`.

## Global Constraints

- Branch `v2` em `C:\GitHub\terminal_ia_v2`. **Nada** do app 0.1.9 (`C:\GitHub\terminal_ia`) é lido, copiado ou alterado.
- Dados do app em `userData` com nome `terminal-ia-v2`.
- **Nada em `~/.claude` (nem no `CLAUDE_CONFIG_DIR` do usuário) é criado ou alterado** pelo app, pelos testes ou pelas verificações. O app só LÊ arquivos sob a raiz de projetos do Claude e sob `<userData>/hooks/`; caminhos lidos são derivados de campos validados (sem `..`, mesma raiz). Nenhum caminho vem do renderer.
- Claude Code de verdade só roda na Task 1: no máximo 2 execuções pagas, `--model haiku --max-budget-usd 0.30`, nunca `--dangerously-skip-permissions`.
- Módulos testáveis são puros (sem importar `electron`); testes `.ts` em `test/*.test.ts`, rodando com `npm test` (a partir da Task 1: `node --test --test-force-exit test/*.test.ts`).
- Compatível com type stripping do Node 24: sem `enum`, sem parameter properties, `import type` para tipos, imports relativos com extensão `.ts`.
- Ao fim de cada task: `npm test` sem falhas, `npm run typecheck` sem erros e `npm run build` sem erros.
- `tokens.css` é a única fonte de cor/tipografia/forma; CSS dos componentes só usa `var(--…)`, sem hex/rgb literal (`test/css-tokens.test.ts`, `test/fonte-inline.test.ts`).
- Acessibilidade: AA (texto 4,5:1, controles 3:1), `:focus-visible`, alvos ≥ 32px, status sempre também em texto (nunca só cor), `prefers-reduced-motion`, foco devolvido.
- Nenhum texto abaixo de 12px.
- Nada de `innerHTML`/`outerHTML`/`insertAdjacentHTML`: conteúdo só por `textContent` ou xterm.
- Respostas de canais IPC NOVOS: `{ ok: true, dados } | { ok: false, erro: string }`, argumentos validados no main.
- Mensagens ao usuário em português (PT-BR); commits em português, com a última linha exatamente `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (use `git commit -m "<assunto>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`).
- Verificação manual (teclado, leitor de tela, subagente real) não é feita por subagentes: vira checklist (Task 12).
- `git add` sempre com os arquivos da task; nunca `git add -A` nem `git add .`.

## Pré-requisito: nomes de terminal e barra lateral por CLI

Outra mudança entra no `v2` ANTES das tasks deste plano: barra lateral com terminais agrupados por CLI, coluna `nome` em `terminais` (`user_version` 2), canal `terminal:renomear` e cabeçalho novo em `cartao-terminal.ts`. Por isso:

- Não comece enquanto `git log` não mostrar essa mudança commitada e `git status --short` não estiver vazio. Confira: `src/shared/nome-terminal.ts` exporta `partesTitulo` e `tituloExibicao`, e `VERSAO_SCHEMA` em `src/main/db.ts` é 2.
- Este plano NÃO muda o schema: nenhuma migração e nenhum `user_version` (a versão 2 já é da outra mudança). Os eventos de subagente usam a tabela `eventos` que já existe.
- Antes de editar, RELEIA a versão commitada de `src/renderer/componentes/lateral.ts`, `src/renderer/componentes/cartao-terminal.ts` e `src/renderer/telas/terminais.ts` (e `ipc.ts`, `preload.ts` e `api.ts` na Task 9). Os trechos deste plano localizam o ponto de edição pelo nome da função, não pela linha. Se um trecho não bater, preserve o que a outra mudança fez e aplique só o acréscimo descrito.

## Seleção do caminho (HOOKS ou PLANO-B)

A Task 1 grava em `docs/superpowers/subagentes-verificacao.md` uma linha exata `Caminho escolhido: HOOKS` ou `Caminho escolhido: PLANO-B`. O executor lê essa linha depois da Task 1 e segue a ordem correspondente:

| Caminho | Ordem das tasks |
|---|---|
| HOOKS (verificação 1 = MERGE e argumentos chegam ao Claude instalado) | 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 (B1 e B2 não são executadas) |
| PLANO-B (verificação 1 = REPLACE) | 1 → 2 → 5 → 6 → 7 → B1 → B2 → 9 (com as notas "Plano B") → 10 → 11 → 12 (3, 4 e 8 não são executadas) |

Resultado `INCONCLUSIVO` ou `SEM-LOGIN` depois das 2 execuções permitidas: PARE e devolva ao controlador (decisão do usuário; recomendação: PLANO-B, porque hooks não comprovadamente somados podem desligar a telemetria do usuário).

Por que B1/B2 substituem 3, 4 e 8 (e não 3, 4 e 5): o spec diz que o Plano B usa "os mesmos componentes 5 e 6" (leitor do transcript e renderer); o que muda é a ORIGEM dos sinais (hook+fila → pasta `subagents/`) e o lançamento (`--settings`+env → `--session-id`). Por isso a Task 5 (leitor/formatador), a 6 (central), a 7 (opções de lançamento do `GerenciadorPty`) e todo o renderer são comuns; B1 troca 3+4 e B2 troca 8, com a mesma interface `ServicoSubagentes`, de modo que 10–12 não mudam e a 9 só muda na criação do serviço e no build.

## Decisões deste plano (sobre o código atual)

- `subagente.dados` **não** entra na união `Evento`: todo `Evento` é gravado no SQLite (`criarCallbacks.aoEvento` → `banco.gravarEvento`). O texto vai num tipo próprio `DadosSubagente`, por canal próprio `subagente:dados`. `subagente.iniciado`/`subagente.encerrado` entram na união (como o spec pede) e ficam no histórico.
- `npm test` ganha `--test-force-exit` (Task 1): um teste que usa o `node-pty` real deixa alças do ConPTY abertas e o arquivo de teste nunca termina (medido: travou até o timeout de 25 s; com a flag terminou em 1,2 s).
- O comando do hook é `node "<hook.cjs>" <Evento>` (spec). Se `node` não estiver no PATH, os hooks não são ativados e o cartão do Claude mostra "Painéis de subagente indisponíveis".
- Linha da fila: `{ evento, ts, <campos permitidos do payload> }` em vez de `{ ev, ts, terminalId, payload }` do spec. O `terminalId` é o nome do arquivo (validado), e a lista de campos permitidos já exclui `background_tasks`/`session_crons` e qualquer campo novo.
- Com um cartão maximizado, os painéis de subagente ficam escondidos como os outros cartões (o aviso falado continua); ao restaurar, aparecem.
- `extrasClaude` recebe `{ terminalId, comando, cwd }` desde a Task 7: o Plano B precisa do `cwd` para saber qual pasta observar.
- A faixa "+N subagentes" é um botão que passa de página (4 por página, circular): é focável e tem ação.
- Painel de subagente deixa Tab sair (não há o que digitar nele); F6/Shift+F6 continuam valendo.

## Mapa de arquivos

```
scripts/verificar-hooks-claude.mjs          (T1)  verificação com o Claude real
scripts/fixtures-subagente.mjs              (T1)  gera fixtures anonimizadas
scripts/captura/{build.mjs,preload-falso.cjs,main.cjs}   (T11) harness de capturas
src/shared/eventos.ts                       (T2)  tipos/validadores novos
src/shared/api.ts                           (T9)
src/main/subagentes/sinais.ts               (T2)  SinalSubagente (interno do main)
src/main/subagentes/hook.cjs                (T3)  hook sem dependências
src/main/subagentes/hooks-config.ts         (T3)  gera <userData>/hooks/
src/main/subagentes/fila.ts                 (T4)  ObservadorFila
src/main/subagentes/transcript.ts           (T5)  caminho + formatador (puro)
src/main/subagentes/leitor-transcript.ts    (T5)  LeitorTranscript
src/main/subagentes/central.ts              (T6)  CentralSubagentes
src/main/pty-manager.ts                     (T7)  extrasClaude / aoTerminalEncerrado
src/main/subagentes/servico.ts              (T8 ou B2)  criarServicoSubagentes
src/main/subagentes/pasta-subagentes.ts     (B1)  só no Plano B
src/main/subagentes/resposta.ts, ipc.ts, main.ts, preload.ts, scripts/build.mjs   (T9)
src/renderer/telas/subagentes-logica.ts     (T10)
src/renderer/componentes/{painel-subagente,xterm-util,botao-icone}.ts, cartao-terminal.ts, telas/terminais.ts, app.css   (T11)
test/fixtures/subagente/*                   (T1, T8/B2)
docs/superpowers/subagentes-verificacao.md  (T1)   docs/superpowers/subagentes-checklist.md (T12)
```

## Tarefas

1. Verificação com o Claude real, argumentos pelo shim e fixtures anonimizadas
2. Tipos de evento e validadores
3. `hook.cjs` e gerador da configuração de hooks
4. Observador da fila
5. Caminho, formatador e leitor incremental do transcript
6. Central de subagentes
7. Opções de lançamento no `GerenciadorPty`
8. Serviço de subagentes (hooks) e teste ponta a ponta com "claude de mentira"
9. IPC, preload, Api, ligação no `main.ts` e build
10. Lógica pura dos painéis no renderer
11. Painel de subagente na tela de terminais e capturas de tela
12. Checklist manual, verificação final e status do spec
- B1. (Plano B) Observador da pasta `subagents/` — substitui 3 e 4
- B2. (Plano B) Serviço por pasta, `--session-id` e ponta a ponta — substitui 8

---

### Task 1: Verificação com o Claude real, argumentos pelo shim e fixtures anonimizadas

**Files:**
- Create: `scripts/verificar-hooks-claude.mjs`, `scripts/fixtures-subagente.mjs`, `test/argumentos-shim.test.ts`, `test/fixtures-subagente.test.ts`, `test/fixtures/subagente/{hook-session-start.json,hook-subagent-start.json,hook-subagent-stop.json,hook-session-end.json,transcript-agente.jsonl,agente.meta.json,tempos.json}` (geradas), `docs/superpowers/subagentes-verificacao.md`
- Modify: `package.json` (script `test`)

**Interfaces:**
- Consumes: `acharNoPath(nome, env, plataforma)` de `src/main/clis.ts` (já existe).
- Produces:
  - `docs/superpowers/subagentes-verificacao.md` com as linhas exatas `Resultado: <MERGE|REPLACE|INCONCLUSIVO|SEM-LOGIN>`, `Shim .cmd: <PASSA|FALHA>`, `Executável nativo: <PASSA|FALHA>` e `Caminho escolhido: <HOOKS|PLANO-B>`.
  - Fixtures em `test/fixtures/subagente/`: os 4 payloads reais de hook (JSON, com `hook_event_name`), `transcript-agente.jsonl` (linhas reais reduzidas: `user` com prompt string, `assistant` com `thinking`/`tool_use`/`text`, `user` com `tool_result`, e linhas internas `attachment`, `api-request-blob`, `api-request`, `api-request-shape`, `data-flow-records` só com o tipo), `agente.meta.json`, `tempos.json`. Todos os caminhos sob `C:\Users\usuario` e `C:\dev\projeto-demo` (pasta codificada `C--dev-projeto-demo`).
  - `npm test` = `node --test --test-force-exit test/*.test.ts`.

**Fontes reais (somente leitura):**
- Payloads do spike: `$env:TEMP\claude\s\845361886079\scratchpad\spike-hooks\events.jsonl` (linhas `{ts, argv:[Evento], stdin}` da 3ª execução).
- Tempos: `$env:TEMP\claude\s\845361886079\scratchpad\spike-hooks\watch3.jsonl`.
- Transcript e meta do subagente do spike (descubra a pasta com PowerShell, sem escrever nada):
  ```powershell
  $proj = (Get-ChildItem "$env:USERPROFILE\.claude\projects" -Directory -Filter '*spike-hooks-work3').FullName
  $sub = "$proj\3b51410b-cbf0-44db-afa0-9a01e6e5cf32\subagents"
  Get-ChildItem $sub   # agent-a720f47516b25d720.jsonl e agent-a720f47516b25d720.meta.json
  ```
- Se essas fontes não existirem mais, use as da própria verificação (Step 4): `logs\app.jsonl` (linhas `{ts, origem, evento, stdin}`) e o `agent-*.jsonl`/`.meta.json` listados em `resultado.json` → `transcripts`.

Regras de anonimização (implementadas no script do Step 6 e conferidas pelo teste do Step 7): `cwd` real → `C:\dev\projeto-demo`; pasta codificada do projeto → `C--dev-projeto-demo`; raiz de projetos → `C:\Users\usuario\.claude\projects`; pasta pessoal → `C:\Users\usuario`; qualquer `X:\Users\<nome>` restante → `X:\Users\usuario`; o nome do usuário do Windows em qualquer texto → `usuario`; valores das chaves `content`, `text`, `thinking`, `last_assistant_message`, `prompt`, `description` com mais de 200 caracteres → 200 primeiros + `…`; `thinking` → `…`; `signature`, `usage`, `requestId` e demais chaves não listadas são removidas; linhas internas do transcript (tudo que não é `user`/`assistant`) ficam só com `type`, `uuid`, `timestamp` (+ `attachment.type`; `api-request-blob` ganha um texto fixo `<system-reminder>conteúdo removido da fixture</system-reminder>`), no máximo 2 por tipo. O script falha se o nome do usuário, a pasta pessoal, o `cwd` real ou a pasta codificada real sobrarem em qualquer arquivo.

- [ ] **Step 1: `--test-force-exit` no `npm test`**

Em `package.json`, troque a linha do script:
```json
    "test": "node --test --test-force-exit test/*.test.ts",
```
Run: `npm test`
Expected: mesma contagem de antes, `ℹ fail 0`.

- [ ] **Step 2: teste de argumentos pelo shim `.cmd` e por executável nativo (é a verificação 2 do spec: registra um fato, não guia implementação; não há código de produção a escrever antes dele)**

`test/argumentos-shim.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as nodePty from '@lydell/node-pty';

// Verificação 2 do spec: o argumento --settings, com espaço no caminho, chega intacto ao processo
// lançado pelo node-pty, seja por um shim .cmd (como os do npm) ou por um executável nativo.
const WIN = process.platform === 'win32';
const BARRA_INVERTIDA = 'C:\\Users\\Ana Souza\\AppData\\Roaming\\terminal-ia-v2\\hooks\\claude-settings.json';
const BARRA_NORMAL = 'C:/Users/Ana Souza/AppData/Roaming/terminal-ia-v2/hooks/claude-settings.json';
const ESPERADO = ['--settings', BARRA_INVERTIDA, '--outro', BARRA_NORMAL];
const ECO = "require('fs').writeFileSync(require('path').join(__dirname, 'argv.json'), JSON.stringify(process.argv.slice(2)))";

function rodar(arquivo: string, args: string[], cwd: string): Promise<number> {
  return new Promise((resolve) => {
    const p = nodePty.spawn(arquivo, args, { name: 'xterm-256color', cols: 120, rows: 10, cwd, env: process.env as Record<string, string> });
    p.onData(() => {});
    p.onExit((e) => resolve(e.exitCode));
  });
}

test('shim .cmd repassa --settings com espaço e barras intactos', { skip: !WIN, timeout: 20000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'shim com espaco '));
  try {
    writeFileSync(join(dir, 'eco.cjs'), ECO);
    writeFileSync(join(dir, 'claude.cmd'), '@echo off\r\nnode "%~dp0eco.cjs" %*\r\n');
    assert.equal(await rodar(join(dir, 'claude.cmd'), ESPERADO, dir), 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'argv.json'), 'utf8')), ESPERADO);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('executável nativo (.exe) recebe --settings com espaço e barras intactos', { skip: !WIN, timeout: 20000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'exe com espaco '));
  try {
    writeFileSync(join(dir, 'eco.cjs'), ECO);
    assert.equal(await rodar(process.execPath, [join(dir, 'eco.cjs'), ...ESPERADO], dir), 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'argv.json'), 'utf8')), ESPERADO);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
```
Run: `node --test --test-force-exit test/argumentos-shim.test.ts`
Expected: `ℹ pass 2` (num teste exploratório antes deste plano o shim passou). Se algum FALHAR, não "conserte" o teste: anote `FALHA` no documento do Step 5 (a Task 8 desliga os extras para shims com `SHIM_ACEITA_ARGUMENTOS = false`).

- [ ] **Step 3: script da verificação 1 (hooks somam ou substituem)**

`scripts/verificar-hooks-claude.mjs`:
```js
// Verificações 1 e 2 do spec dos painéis de subagente com o Claude Code de verdade (haiku, centavos).
// Nunca toca no ~/.claude real: o Claude roda com CLAUDE_CONFIG_DIR numa pasta temporária, cujo
// settings.json tem um hook "do usuário" inofensivo; o hook "do app" vem por --settings, num caminho com
// espaço, passado pelo node-pty como o app faz. Uso: node scripts/verificar-hooks-claude.mjs
// Saída: resumo JSON no console e em %TEMP%\terminal-ia-v2-verificacao\resultado.json. Sempre sai com 0.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';
import { acharNoPath } from '../src/main/clis.ts';

const require = createRequire(import.meta.url);
const pty = require('@lydell/node-pty');

const BASE = join(tmpdir(), 'terminal-ia-v2-verificacao');
const COM_ESPACO = join(BASE, 'pasta com espaco');
const TRABALHO = join(COM_ESPACO, 'trabalho');
const CONFIG = join(BASE, 'config-claude');
const LOGS = join(BASE, 'logs');
const MARCA = join(COM_ESPACO, 'marca.cjs');
const APP_SETTINGS = join(COM_ESPACO, 'app-settings.json');
const EVENTOS = ['SessionStart', 'SubagentStart', 'SubagentStop', 'SessionEnd'];
// Sem aspas duplas, %, &, |, <, > ou ^: passa igual por exe e por shim .cmd.
const PROMPT = "Use the Agent tool exactly once to launch a general-purpose subagent with this task: 'Use the Glob tool with the pattern * in the current directory and report how many files you found.' After it finishes, reply with one short sentence.";

for (const d of [TRABALHO, CONFIG, LOGS]) mkdirSync(d, { recursive: true });
for (const f of readdirSync(LOGS)) rmSync(join(LOGS, f), { force: true });
writeFileSync(join(TRABALHO, 'exemplo.txt'), 'arquivo de exemplo\n');
writeFileSync(MARCA, [
  "const fs = require('node:fs'); const path = require('node:path');",
  "let s = ''; process.stdin.setEncoding('utf8');",
  "process.stdin.on('data', (d) => { s += d; });",
  `process.stdin.on('end', () => { fs.appendFileSync(path.join(${JSON.stringify(LOGS)}, process.argv[2] + '.jsonl'), JSON.stringify({ ts: Date.now(), origem: process.argv[2], evento: process.argv[3], stdin: s }) + '\\n'); });`,
].join('\n'));
const config = (origem) => ({
  hooks: Object.fromEntries(EVENTOS.map((ev) => [ev, [{ hooks: [{ type: 'command', command: `node "${MARCA.replaceAll('\\', '/')}" ${origem} ${ev}`, async: true }] }]])),
});
// settings.json do CLAUDE_CONFIG_DIR temporário = "hooks do usuário" (o ~/.claude real não é lido nem escrito).
writeFileSync(join(CONFIG, 'settings.json'), JSON.stringify(config('usuario'), null, 2));
writeFileSync(APP_SETTINGS, JSON.stringify(config('app'), null, 2));

const claude = acharNoPath('claude', process.env, process.platform);
if (!claude) {
  console.log(JSON.stringify({ resultado: 'SEM-CLAUDE' }));
  process.exit(0);
}
const args = ['-p', PROMPT, '--settings', APP_SETTINGS, '--model', 'haiku', '--max-budget-usd', '0.30', '--permission-mode', 'acceptEdits'];
const env = { ...process.env, CLAUDE_CONFIG_DIR: CONFIG };
delete env.TERMINAL_IA_TERMINAL_ID;
let saida = '';
const p = pty.spawn(claude, args, { name: 'xterm-256color', cols: 200, rows: 50, cwd: TRABALHO, env });
p.onData((d) => { saida += d; });
const codigo = await new Promise((resolve) => {
  const t = setTimeout(() => { try { p.kill(); } catch { /* já saiu */ } resolve('timeout'); }, 180000);
  p.onExit((e) => { clearTimeout(t); resolve(e.exitCode); });
});
await new Promise((r) => setTimeout(r, 4000)); // hooks assíncronos terminam depois do processo

const ler = (origem) => {
  const f = join(LOGS, `${origem}.jsonl`);
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const app = ler('app');
const usuario = ler('usuario');
const tem = (lista, ev) => lista.some((x) => x.evento === ev);
const limpa = saida.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');
let resultado;
if (app.length === 0 && usuario.length === 0 && /login|log in|api key|authenticat|oauth|credential/i.test(limpa)) resultado = 'SEM-LOGIN';
else if (tem(app, 'SubagentStart') && tem(usuario, 'SubagentStart')) resultado = 'MERGE';
else if (tem(app, 'SubagentStart') && usuario.length === 0) resultado = 'REPLACE';
else resultado = 'INCONCLUSIVO';

const transcripts = [];
const varrer = (d, n) => {
  let itens = [];
  try { itens = readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const i of itens) {
    const c = join(d, i.name);
    if (i.isDirectory() && n < 4) varrer(c, n + 1);
    else if (/^agent-.*\.(jsonl|meta\.json)$/.test(i.name)) transcripts.push(c);
  }
};
varrer(join(CONFIG, 'projects'), 0);
const resumo = {
  resultado, claude, extensao: extname(claude).toLowerCase(), codigo, settingsComEspaco: APP_SETTINGS,
  eventos: { app: app.map((x) => x.evento), usuario: usuario.map((x) => x.evento) },
  logApp: join(LOGS, 'app.jsonl'), transcripts, fimDaSaida: limpa.slice(-600),
};
writeFileSync(join(BASE, 'resultado.json'), JSON.stringify(resumo, null, 2));
console.log(JSON.stringify(resumo, null, 2));
process.exit(0); // o node-pty deixa alças do ConPTY abertas
```

- [ ] **Step 4: rodar a verificação (no máximo 2 execuções pagas)**

Run: `node scripts/verificar-hooks-claude.mjs`
Expected: JSON com `"resultado"`. Regras:
- `SEM-LOGIN` (o Claude pede login na pasta de configuração temporária; não gasta nada e não conta como execução paga): PARE e devolva ao controlador. O usuário escolhe: (a) fazer login UMA vez na pasta temporária (`$env:CLAUDE_CONFIG_DIR = "$env:TEMP\terminal-ia-v2-verificacao\config-claude"; claude` e `/login`; depois `exit`) ou (b) definir `ANTHROPIC_API_KEY` só para essa execução. **Nunca** copie `.credentials.json` do `~/.claude` real (cópia de token OAuth pode invalidar o login real quando o token é renovado).
- `MERGE`: hooks de `--settings` somam aos do usuário → caminho HOOKS (se o executável instalado também recebeu os argumentos: o hook "app" disparou, então recebeu).
- `REPLACE`: caminho PLANO-B.
- `INCONCLUSIVO`: pode rodar mais uma vez (segunda e última execução paga). Se repetir, PARE e devolva ao controlador.
Anote o custo (a saída de `-p` mostra; se não mostrar, "~US$ 0,01 por execução, haiku").

- [ ] **Step 5: registrar o resultado**

Crie `docs/superpowers/subagentes-verificacao.md` (preencha os `<…>` com os valores reais; as linhas `Resultado:`, `Shim .cmd:`, `Executável nativo:` e `Caminho escolhido:` têm de existir exatamente assim):
```markdown
# Verificação dos hooks do Claude Code para os painéis de subagente

Data: <AAAA-MM-DD>. Claude Code <versão de `claude --version`>, instalado como <exe|cmd>.

## 1. Hooks de `--settings` somam ou substituem os do usuário?

Resultado: <MERGE|REPLACE|INCONCLUSIVO>

Como: `node scripts/verificar-hooks-claude.mjs` rodou o Claude real com `CLAUDE_CONFIG_DIR` numa pasta
temporária (hook "usuario" no `settings.json` dela) e o hook "app" por `--settings` num caminho com espaço.
Eventos do hook "usuario": <lista>. Eventos do hook "app": <lista>.
Execuções pagas: <1|2> (máximo 2). Custo: <valor>. O `~/.claude` real não foi lido nem escrito.

## 2. Argumentos até o Claude

Executável instalado (<caminho sem o nome do usuário, ex.: %USERPROFILE%\.local\bin\claude.exe>): `--settings "<caminho com espaço>"` chegou: <SIM|NÃO>.
Shim .cmd: <PASSA|FALHA>
Executável nativo: <PASSA|FALHA>
(`test/argumentos-shim.test.ts`, via `@lydell/node-pty`.)

## 3. Fixtures

Fonte: <spike de 2026-12-10 | esta verificação>. Geradas por `node scripts/fixtures-subagente.mjs …` (Task 1, Step 6).

Caminho escolhido: <HOOKS|PLANO-B>
```
Regra: `HOOKS` se `Resultado: MERGE` e o executável instalado recebeu os argumentos; `PLANO-B` se `REPLACE`.

- [ ] **Step 6: script das fixtures anonimizadas**

`scripts/fixtures-subagente.mjs`:
```js
// Gera test/fixtures/subagente/ a partir de dados reais (spike ou verificação), anonimizados. Uso:
// node scripts/fixtures-subagente.mjs --eventos <events.jsonl> --transcript <agent-*.jsonl>
//   [--meta <agent-*.meta.json>] [--tempos <watch3.jsonl>] [--saida test/fixtures/subagente]
// Falha se o nome do usuário, a pasta pessoal ou o cwd real sobrarem em qualquer arquivo gerado.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';

const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const EVENTOS = arg('eventos');
const TRANSCRIPT = arg('transcript');
const META = arg('meta');
const TEMPOS = arg('tempos');
const SAIDA = arg('saida') ?? 'test/fixtures/subagente';
if (!EVENTOS || !TRANSCRIPT) {
  console.error('uso: --eventos <arquivo> --transcript <arquivo> [--meta <arquivo>] [--tempos <arquivo>] [--saida <pasta>]');
  process.exit(2);
}

const NOMES = {
  SessionStart: 'hook-session-start.json', SubagentStart: 'hook-subagent-start.json',
  SubagentStop: 'hook-subagent-stop.json', SessionEnd: 'hook-session-end.json',
};
const CWD_DEMO = 'C:\\dev\\projeto-demo';
const ENC_DEMO = 'C--dev-projeto-demo';
const HOME_DEMO = 'C:\\Users\\usuario';
const MAX_TEXTO = 200;
const CHAVES_TEXTO = new Set(['content', 'text', 'thinking', 'last_assistant_message', 'prompt', 'description']);

// 1. Payloads: o primeiro de cada evento (spike: {ts, argv:[ev], stdin}; verificação: {ts, origem, evento, stdin}).
const registros = readFileSync(EVENTOS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const payloads = {};
for (const r of registros) {
  const ev = r.argv?.[0] ?? r.evento;
  if (NOMES[ev] && !payloads[ev]) payloads[ev] = JSON.parse(r.stdin);
}
for (const ev of Object.keys(NOMES)) if (!payloads[ev]) throw new Error(`evento ausente na fonte: ${ev}`);

// 2. Trocas de caminho (mais longas primeiro), nas formas com \ e com /.
const ref = payloads.SubagentStart;
const cwdOrig = ref.cwd;
const pastaProj = path.win32.dirname(ref.transcript_path);
const encOrig = path.win32.basename(pastaProj);
const projetosOrig = path.win32.dirname(pastaProj);
const homeOrig = homedir();
const usuario = userInfo().username;
const variantes = (de, para) => [[de, para], [de.replaceAll('\\', '/'), para.replaceAll('\\', '/')]];
const trocas = [
  ...variantes(cwdOrig, CWD_DEMO),
  [encOrig, ENC_DEMO],
  ...variantes(projetosOrig, `${HOME_DEMO}\\.claude\\projects`),
  ...variantes(homeOrig, HOME_DEMO),
].sort((a, b) => b[0].length - a[0].length);
// Nome curto ou comum ("user", "admin") estragaria valores como "type":"user": aí só os caminhos são trocados.
const trocarNome = usuario.length >= 4 && !/^(user|users|admin|assistant|tool|text|type)$/i.test(usuario);
const reUsuario = new RegExp(usuario.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

function limparTexto(s) {
  let t = s;
  for (const [de, para] of trocas) t = t.split(de).join(para);
  t = t.replace(/([A-Za-z]:[\\/]+Users[\\/]+)(?!usuario\b)[^\\/\s"'`]+/gi, '$1usuario');
  return trocarNome ? t.replace(reUsuario, 'usuario') : t;
}
function anonimizar(v, chave) {
  if (typeof v === 'string') {
    const t = limparTexto(v);
    return CHAVES_TEXTO.has(chave) && t.length > MAX_TEXTO ? t.slice(0, MAX_TEXTO) + '…' : t;
  }
  if (Array.isArray(v)) return v.map((x) => anonimizar(x, chave));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, anonimizar(x, k)]));
  return v;
}

// 3. Transcript reduzido: user/assistant com as chaves que importam; linhas internas só com o tipo.
const LINHA_CHAVES = ['parentUuid', 'isSidechain', 'promptId', 'agentId', 'type', 'message', 'uuid', 'timestamp', 'cwd', 'sessionId', 'version', 'gitBranch'];
const MSG_CHAVES = ['role', 'content', 'model', 'stop_reason'];
const pegar = (o, chaves) => Object.fromEntries(chaves.filter((k) => k in o).map((k) => [k, o[k]]));
const bloco = (b) => {
  if (b?.type === 'thinking') return { type: 'thinking', thinking: '…' };
  if (b?.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
  if (b?.type === 'tool_result') return { type: 'tool_result', tool_use_id: b.tool_use_id, content: b.content, ...(b.is_error ? { is_error: true } : {}) };
  if (b?.type === 'text') return { type: 'text', text: b.text };
  return { type: b?.type ?? 'desconhecido' };
};
const porTipo = new Map();
const linhas = [];
for (const o of readFileSync(TRANSCRIPT, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) {
  if (o.type === 'user' || o.type === 'assistant') {
    const msg = pegar(o.message ?? {}, MSG_CHAVES);
    if (Array.isArray(msg.content)) msg.content = msg.content.map(bloco);
    linhas.push({ ...pegar(o, LINHA_CHAVES), message: msg });
    continue;
  }
  const n = porTipo.get(o.type) ?? 0;
  if (n >= 2) continue;
  porTipo.set(o.type, n + 1);
  const minima = { type: o.type, uuid: o.uuid, timestamp: o.timestamp };
  if (o.type === 'attachment') minima.attachment = { type: o.attachment?.type ?? 'desconhecido' };
  if (o.message?.role) minima.message = { role: o.message.role, content: [{ type: 'text', text: '<system-reminder>conteúdo removido da fixture</system-reminder>' }] };
  linhas.push(minima);
}

// 4. Arquivos de saída.
const arquivos = {};
for (const [ev, nome] of Object.entries(NOMES)) arquivos[nome] = JSON.stringify(anonimizar(payloads[ev], ''), null, 2) + '\n';
arquivos['transcript-agente.jsonl'] = linhas.map((o) => JSON.stringify(anonimizar(o, ''))).join('\n') + '\n';
if (META) arquivos['agente.meta.json'] = JSON.stringify(anonimizar(JSON.parse(readFileSync(META, 'utf8')), ''), null, 2) + '\n';
if (TEMPOS && existsSync(TEMPOS)) {
  const t = readFileSync(TEMPOS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const base = t[0].mtimeMs;
  const hookInicio = registros.find((r) => (r.argv?.[0] ?? r.evento) === 'SubagentStart')?.ts;
  arquivos['tempos.json'] = JSON.stringify({
    fonte: 'spike claude 2.1.341, amostragem de 300 ms do agent-*.jsonl',
    crescimentosMs: t.map((x) => Math.round(x.mtimeMs - base)),
    tamanhos: t.map((x) => x.size),
    primeiroBlocoAntesDoHookMs: hookInicio ? Math.round(hookInicio - base) : null,
  }, null, 2) + '\n';
}

// 5. Guarda: nada pessoal sobra (forma literal e forma com \ escapada do JSON).
const proibidos = [homeOrig, homeOrig.replaceAll('\\', '/'), cwdOrig, encOrig, ...(trocarNome ? [usuario] : [])].map((s) => s.toLowerCase());
mkdirSync(SAIDA, { recursive: true });
for (const [nome, conteudo] of Object.entries(arquivos)) {
  const baixo = conteudo.toLowerCase();
  for (const p of proibidos) {
    if (baixo.includes(p) || baixo.includes(JSON.stringify(p).slice(1, -1))) throw new Error(`${nome} ainda contém dado pessoal`);
  }
  writeFileSync(path.join(SAIDA, nome), conteudo);
}
console.log('fixtures geradas em', SAIDA, Object.keys(arquivos));
```

Gere as fixtures (PowerShell, na raiz do repositório; com as fontes do spike):
```powershell
$spike = "$env:TEMP\claude\s\845361886079\scratchpad\spike-hooks"
$proj = (Get-ChildItem "$env:USERPROFILE\.claude\projects" -Directory -Filter '*spike-hooks-work3').FullName
$sub = "$proj\3b51410b-cbf0-44db-afa0-9a01e6e5cf32\subagents"
node scripts/fixtures-subagente.mjs --eventos "$spike\events.jsonl" --transcript "$sub\agent-a720f47516b25d720.jsonl" --meta "$sub\agent-a720f47516b25d720.meta.json" --tempos "$spike\watch3.jsonl"
```
(Sem as fontes do spike: `--eventos "$env:TEMP\terminal-ia-v2-verificacao\logs\app.jsonl"` e o `agent-*.jsonl`/`.meta.json` listados em `resultado.json`; sem `--tempos`.)
Expected: `fixtures geradas em test/fixtures/subagente [ 'hook-session-start.json', … ]`. Abra `transcript-agente.jsonl` e confira a olho: nenhum caminho pessoal, nenhum texto de instrução do usuário.

- [ ] **Step 7: teste-guarda das fixtures**

`test/fixtures-subagente.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const dir = new URL('./fixtures/subagente/', import.meta.url);
const ler = (n: string): string => readFileSync(new URL(n, dir), 'utf8');
const json = (n: string) => JSON.parse(ler(n));
const transcript = () => ler('transcript-agente.jsonl').split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('os 4 payloads reais de hook estão lá', () => {
  const pares: [string, string][] = [
    ['hook-session-start.json', 'SessionStart'], ['hook-subagent-start.json', 'SubagentStart'],
    ['hook-subagent-stop.json', 'SubagentStop'], ['hook-session-end.json', 'SessionEnd'],
  ];
  for (const [n, ev] of pares) assert.equal(json(n).hook_event_name, ev, n);
});

test('fato do spike: o caminho derivado no início é o que o Claude informa no fim', () => {
  const ini = json('hook-subagent-start.json');
  const fim = json('hook-subagent-stop.json');
  assert.equal(ini.agent_id, fim.agent_id);
  assert.equal(
    path.win32.join(path.win32.dirname(ini.transcript_path), ini.session_id, 'subagents', `agent-${ini.agent_id}.jsonl`),
    fim.agent_transcript_path,
  );
});

test('transcript tem prompt, ferramenta, resultado, resposta final e linhas internas', () => {
  const l = transcript();
  assert.ok(l.some((o) => o.type === 'user' && typeof o.message?.content === 'string'), 'prompt');
  assert.ok(l.some((o) => o.type === 'assistant' && o.message.content.some((b: { type: string }) => b.type === 'tool_use')), 'tool_use');
  assert.ok(l.some((o) => o.type === 'user' && Array.isArray(o.message?.content) && o.message.content.some((b: { type: string }) => b.type === 'tool_result')), 'tool_result');
  assert.ok(l.some((o) => o.type === 'attachment'), 'attachment');
  assert.ok(l.some((o) => o.type === 'api-request-blob'), 'api-request-blob');
  const ultimaAssistente = [...l].reverse().find((o) => o.type === 'assistant');
  assert.ok(ultimaAssistente.message.content.some((b: { type: string }) => b.type === 'text'), 'resposta final');
});

test('nada pessoal e nenhum texto longo nas fixtures', () => {
  const home = homedir().toLowerCase();
  const longos: string[] = [];
  const andar = (v: unknown, chave: string): void => {
    if (typeof v === 'string') {
      if (['content', 'text', 'thinking', 'last_assistant_message', 'prompt', 'description'].includes(chave) && v.length > 201) longos.push(chave);
      return;
    }
    if (Array.isArray(v)) { for (const x of v) andar(x, chave); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) andar(x, k);
  };
  for (const n of readdirSync(dir).filter((x) => /\.(json|jsonl)$/.test(x))) {
    const t = ler(n);
    assert.doesNotMatch(t, /[A-Za-z]:(\\\\|\/)+Users(\\\\|\/)+(?!usuario)/i, n);
    assert.equal(t.toLowerCase().includes(home.replaceAll('\\', '\\\\')), false, n);
    for (const linha of t.split('\n').filter(Boolean)) {
      try { andar(JSON.parse(linha), ''); } catch { /* arquivo .json com várias linhas: lido inteiro abaixo */ }
    }
    if (n.endsWith('.json')) andar(JSON.parse(t), '');
  }
  assert.deepEqual(longos, []);
});
```
Run: `node --test --test-force-exit test/fixtures-subagente.test.ts`
Expected: `ℹ pass 4`.

- [ ] **Step 8: limpar e verificar tudo**

Depois das fixtures geradas: `Remove-Item -Recurse -Force "$env:TEMP\terminal-ia-v2-verificacao"` (apaga também o login temporário, se houve).
Run: `npm test`, `npm run typecheck`, `npm run build`
Expected: `ℹ fail 0`; typecheck e build sem erros.

- [ ] **Step 9: Commit**

```bash
git add package.json scripts/verificar-hooks-claude.mjs scripts/fixtures-subagente.mjs test/argumentos-shim.test.ts test/fixtures-subagente.test.ts test/fixtures/subagente docs/superpowers/subagentes-verificacao.md
git commit -m "test: verificação dos hooks do Claude, argumentos pelo shim e fixtures anonimizadas" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Tipos de evento e validadores

**Files:**
- Modify: `src/shared/eventos.ts`
- Create: `src/main/subagentes/sinais.ts`
- Test: `test/eventos.test.ts` (acrescentar), `test/db.test.ts` (acrescentar)

**Interfaces:**
- Consumes: nada novo.
- Produces (em `src/shared/eventos.ts`):
  ```ts
  export type MotivoFimSubagente = 'fim' | 'sessao' | 'terminal';
  // União Evento ganha:
  //   | { tipo: 'subagente.iniciado'; terminalId: string; sessionId: string; agentId: string; agentType: string; transcriptPath: string; ts: number }
  //   | { tipo: 'subagente.encerrado'; terminalId: string; agentId: string; motivo: MotivoFimSubagente; ts: number }
  export interface DadosSubagente { terminalId: string; agentId: string; texto: string }
  export interface SubagenteAtivo { terminalId: string; sessionId: string; agentId: string; agentType: string; texto: string; iniciadoEm: number }
  export interface EstadoSubagentes { disponivel: boolean; motivo: string | null; ativos: SubagenteAtivo[] }
  export const ID_TERMINAL: RegExp;   // /^[A-Za-z0-9-]{1,64}$/
  export const ID_SESSAO: RegExp;     // /^[A-Za-z0-9-]{1,64}$/
  export const ID_AGENTE: RegExp;     // /^[A-Za-z0-9_-]{1,128}$/
  export function tipoDeAgenteValido(v: unknown): v is string;     // 1..100 caracteres, sem controle
  export function dadosSubagenteValidos(x: unknown): x is DadosSubagente;
  export function subagenteAtivoValido(x: unknown): x is SubagenteAtivo;
  ```
  Em `src/main/subagentes/sinais.ts`:
  ```ts
  export type SinalSubagente =
    | { tipo: 'inicio'; terminalId: string; sessionId: string; agentId: string; agentType: string; transcriptPath: string; ts: number }
    | { tipo: 'fim'; terminalId: string; sessionId: string; agentId: string; ts: number }
    | { tipo: 'sessao-fim'; terminalId: string; sessionId: string; ts: number };
  ```
  (`transcriptPath` do sinal `inicio` é o transcript da SESSÃO pai, como vem no hook; o do subagente é derivado na Task 5.)

- [ ] **Step 1: testes que falham**

Acrescente ao fim de `test/eventos.test.ts` (e troque a linha de import do topo pela abaixo):
```ts
import { randomUUID } from 'node:crypto';
import {
  dadosSubagenteValidos, eventoValido, ID_TERMINAL, subagenteAtivoValido, tipoDeAgenteValido, TIPOS_CLI,
} from '../src/shared/eventos.ts';

const INI = {
  tipo: 'subagente.iniciado', terminalId: 't1', sessionId: '3b51410b-cbf0-44db-afa0-9a01e6e5cf32',
  agentId: 'a720f47516b25d720', agentType: 'general-purpose', transcriptPath: 'C:\\x\\s.jsonl', ts: 1,
};

test('subagente.iniciado e subagente.encerrado bem formados', () => {
  assert.ok(eventoValido(INI));
  for (const motivo of ['fim', 'sessao', 'terminal']) {
    assert.ok(eventoValido({ tipo: 'subagente.encerrado', terminalId: 't1', agentId: 'a1', motivo, ts: 2 }), motivo);
  }
});

test('subagente: ids com barra, ponto-ponto ou controle e motivo desconhecido são rejeitados', () => {
  assert.equal(eventoValido({ ...INI, agentId: '../x' }), false);
  assert.equal(eventoValido({ ...INI, sessionId: 'a/b' }), false);
  assert.equal(eventoValido({ ...INI, terminalId: 't 1' }), false);
  assert.equal(eventoValido({ ...INI, agentType: 'tipo\u001b[31m' }), false);
  assert.equal(eventoValido({ ...INI, agentType: 'x'.repeat(101) }), false);
  assert.equal(eventoValido({ ...INI, transcriptPath: '' }), false);
  assert.equal(eventoValido({ tipo: 'subagente.encerrado', terminalId: 't1', agentId: 'a1', motivo: 'sumiu', ts: 1 }), false);
});

test('tipoDeAgenteValido', () => {
  assert.equal(tipoDeAgenteValido('superpowers:code-reviewer'), true);
  assert.equal(tipoDeAgenteValido(''), false);
  assert.equal(tipoDeAgenteValido('a\nb'), false);
  assert.equal(tipoDeAgenteValido(3), false);
});

test('dadosSubagenteValidos exige ids válidos e texto não vazio', () => {
  assert.equal(dadosSubagenteValidos({ terminalId: 't1', agentId: 'a1', texto: 'oi' }), true);
  assert.equal(dadosSubagenteValidos({ terminalId: 't1', agentId: 'a1', texto: '' }), false);
  assert.equal(dadosSubagenteValidos({ terminalId: 't1', agentId: '..', texto: 'x' }), false);
  assert.equal(dadosSubagenteValidos(null), false);
});

test('subagenteAtivoValido', () => {
  const a = { terminalId: 't1', sessionId: 's-1', agentId: 'a1', agentType: 'Explore', texto: '', iniciadoEm: 5 };
  assert.equal(subagenteAtivoValido(a), true);
  assert.equal(subagenteAtivoValido({ ...a, iniciadoEm: 'x' }), false);
  assert.equal(subagenteAtivoValido({ ...a, texto: 1 }), false);
});

test('ID_TERMINAL aceita o randomUUID usado pelo main', () => {
  assert.ok(ID_TERMINAL.test(randomUUID()));
});
```
Acrescente ao fim de `test/db.test.ts`:
```ts
test('eventos de subagente voltam do banco validados', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  b.gravarEvento({ tipo: 'subagente.iniciado', terminalId: 't1', sessionId: 's-1', agentId: 'a1', agentType: 'Explore', transcriptPath: 'C:\\x\\s-1.jsonl', ts: 1 });
  b.gravarEvento({ tipo: 'subagente.encerrado', terminalId: 't1', agentId: 'a1', motivo: 'fim', ts: 2 });
  assert.deepEqual(b.listarEventos('t1').map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado']);
  b.fechar();
});
```
Run: `node --test --test-force-exit test/eventos.test.ts test/db.test.ts`
Expected: FAIL (`dadosSubagenteValidos` não exportado / eventos de subagente descartados por `eventoValido`).

- [ ] **Step 2: implementação**

`src/shared/eventos.ts` completo:
```ts
export type TipoCli = 'claude' | 'codex' | 'gemini' | 'opencode' | 'comum';
export type EstadoTerminal = 'ocupado' | 'ocioso' | 'pergunta' | 'encerrado' | 'indisponivel';
/** Por que o painel de um subagente fechou: fim do subagente, fim da sessão do Claude ou terminal encerrado. */
export type MotivoFimSubagente = 'fim' | 'sessao' | 'terminal';
export type Evento =
  | { tipo: 'terminal.estado'; terminalId: string; estado: EstadoTerminal; ts: number }
  | { tipo: 'agente.iniciou'; terminalId: string; agenteId: string; descricao: string; ts: number }
  | { tipo: 'agente.terminou'; terminalId: string; agenteId: string; ts: number }
  | { tipo: 'agente.tokens'; terminalId: string; entrada: number; saida: number; ts: number }
  | { tipo: 'arquivo.alterado'; terminalId: string; caminho: string; ts: number }
  | { tipo: 'subagente.iniciado'; terminalId: string; sessionId: string; agentId: string; agentType: string; transcriptPath: string; ts: number }
  | { tipo: 'subagente.encerrado'; terminalId: string; agentId: string; motivo: MotivoFimSubagente; ts: number };

/** Texto já formatado (ANSI simples) do transcript de um subagente. Não é Evento: não vai para o banco. */
export interface DadosSubagente { terminalId: string; agentId: string; texto: string }
/** Subagente em andamento com o texto entregue até agora (reidrata o painel depois de recarregar a tela). */
export interface SubagenteAtivo { terminalId: string; sessionId: string; agentId: string; agentType: string; texto: string; iniciadoEm: number }
/** Estado dos painéis no main; `motivo` diz por que estão indisponíveis (null quando disponíveis). */
export interface EstadoSubagentes { disponivel: boolean; motivo: string | null; ativos: SubagenteAtivo[] }

export const TIPOS_CLI: TipoCli[] = ['claude', 'codex', 'gemini', 'opencode', 'comum'];

/** Id de terminal (randomUUID). O mesmo padrão está repetido em src/main/subagentes/hook.cjs. */
export const ID_TERMINAL = /^[A-Za-z0-9-]{1,64}$/;
export const ID_SESSAO = /^[A-Za-z0-9-]{1,64}$/;
/** Vira parte de um nome de arquivo (agent-<id>.jsonl): sem barra, ponto ou espaço. */
export const ID_AGENTE = /^[A-Za-z0-9_-]{1,128}$/;

const ESTADOS = ['ocupado', 'ocioso', 'pergunta', 'encerrado', 'indisponivel'];
const MOTIVOS = ['fim', 'sessao', 'terminal'];
const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/;
const str = (v: unknown) => typeof v === 'string' && v.length > 0;
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const casa = (re: RegExp, v: unknown): boolean => typeof v === 'string' && re.test(v);

export function tipoDeAgenteValido(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 100 && !CONTROLE.test(v);
}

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
    case 'subagente.iniciado':
      return casa(ID_TERMINAL, e.terminalId) && casa(ID_SESSAO, e.sessionId) && casa(ID_AGENTE, e.agentId)
        && tipoDeAgenteValido(e.agentType) && str(e.transcriptPath);
    case 'subagente.encerrado':
      return casa(ID_TERMINAL, e.terminalId) && casa(ID_AGENTE, e.agentId) && typeof e.motivo === 'string' && MOTIVOS.includes(e.motivo);
    default: return false;
  }
}

export function dadosSubagenteValidos(x: unknown): x is DadosSubagente {
  if (typeof x !== 'object' || x === null) return false;
  const d = x as Record<string, unknown>;
  return casa(ID_TERMINAL, d.terminalId) && casa(ID_AGENTE, d.agentId) && typeof d.texto === 'string' && d.texto.length > 0;
}

export function subagenteAtivoValido(x: unknown): x is SubagenteAtivo {
  if (typeof x !== 'object' || x === null) return false;
  const a = x as Record<string, unknown>;
  return casa(ID_TERMINAL, a.terminalId) && casa(ID_SESSAO, a.sessionId) && casa(ID_AGENTE, a.agentId)
    && tipoDeAgenteValido(a.agentType) && typeof a.texto === 'string' && num(a.iniciadoEm);
}
```
`src/main/subagentes/sinais.ts`:
```ts
// Sinais internos do main sobre o ciclo de vida de subagentes: vêm da fila de hooks (Task 4) ou, no plano B,
// da pasta subagents/ (Task B1). A CentralSubagentes (Task 6) os transforma em Evento + DadosSubagente.
// transcriptPath do 'inicio' é o transcript da SESSÃO pai, como o hook informa.
export type SinalSubagente =
  | { tipo: 'inicio'; terminalId: string; sessionId: string; agentId: string; agentType: string; transcriptPath: string; ts: number }
  | { tipo: 'fim'; terminalId: string; sessionId: string; agentId: string; ts: number }
  | { tipo: 'sessao-fim'; terminalId: string; sessionId: string; ts: number };
```

- [ ] **Step 3: testes passam**

Run: `node --test --test-force-exit test/eventos.test.ts test/db.test.ts` → PASS. Depois `npm test`, `npm run typecheck`, `npm run build` → sem falhas.

- [ ] **Step 4: Commit**

```bash
git add src/shared/eventos.ts src/main/subagentes/sinais.ts test/eventos.test.ts test/db.test.ts
git commit -m "feat: eventos tipados de subagente e validadores" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: `hook.cjs` e gerador da configuração de hooks (caminho HOOKS)

**Files:**
- Create: `src/main/subagentes/hook.cjs`, `src/main/subagentes/hooks-config.ts`
- Test: `test/hooks-config.test.ts`, `test/hook-script.test.ts`

**Interfaces:**
- Consumes: fixtures `test/fixtures/subagente/hook-*.json` (Task 1).
- Produces:
  ```ts
  export const EVENTOS_HOOK: readonly ['SessionStart', 'SubagentStart', 'SubagentStop', 'SessionEnd'];
  export const VAR_TERMINAL = 'TERMINAL_IA_TERMINAL_ID';
  export function caminhoSeguroParaComando(p: string): string | null;   // barras normais; null se tiver " % ^ & | < > ou controle
  export function montarConfigHooks(arquivoHookSeguro: string): string; // JSON estável (2 espaços + \n)
  export interface OpcoesHooks { pastaUserData: string; fonteHook: string; nodeDisponivel: boolean }
  export type ResultadoHooks =
    | { ok: true; pastaHooks: string; arquivoSettings: string; arquivoHook: string; pastaFila: string }
    | { ok: false; motivo: string };
  export function prepararHooks(o: OpcoesHooks): ResultadoHooks;
  ```
  `hook.cjs`: `node "<pastaHooks>/hook.cjs" <Evento>` com `TERMINAL_IA_TERMINAL_ID` no ambiente acrescenta UMA linha JSON `{ evento, ts, ...campos permitidos }` em `<pastaHooks>/fila/<id>.jsonl`; nunca escreve em stdout/stderr; sai sempre com 0.

- [ ] **Step 1: testes que falham**

`test/hooks-config.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { caminhoSeguroParaComando, EVENTOS_HOOK, montarConfigHooks, prepararHooks } from '../src/main/subagentes/hooks-config.ts';

test('caminhoSeguroParaComando troca \\ por / e recusa caracteres que o cmd interpreta', () => {
  assert.equal(caminhoSeguroParaComando('C:\\Users\\Ana Souza\\AppData\\hook.cjs'), 'C:/Users/Ana Souza/AppData/hook.cjs');
  for (const ruim of ['C:\\a"b\\h.cjs', 'C:\\100%\\h.cjs', 'C:\\a&b\\h.cjs', 'C:\\a|b', 'C:\\a<b', 'C:\\a>b', 'C:\\a^b', 'C:\\a\nb', '']) {
    assert.equal(caminhoSeguroParaComando(ruim), null, JSON.stringify(ruim));
  }
});

test('montarConfigHooks: os 4 eventos, assíncronos, com o caminho entre aspas', () => {
  const cfg = JSON.parse(montarConfigHooks('C:/a b/hook.cjs'));
  assert.deepEqual(Object.keys(cfg.hooks), [...EVENTOS_HOOK]);
  for (const ev of EVENTOS_HOOK) {
    assert.deepEqual(cfg.hooks[ev], [{ hooks: [{ type: 'command', command: `node "C:/a b/hook.cjs" ${ev}`, async: true }] }]);
  }
  assert.equal(montarConfigHooks('C:/a b/hook.cjs'), montarConfigHooks('C:/a b/hook.cjs'));
});

test('prepararHooks cria hook.cjs, claude-settings.json e fila/ e não regrava o que não mudou', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dados com espaco '));
  try {
    const fonte = join(dir, 'fonte-hook.cjs');
    writeFileSync(fonte, '// hook\n');
    const r = prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: true });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.arquivoHook, join(dir, 'hooks', 'hook.cjs'));
    assert.equal(r.arquivoSettings, join(dir, 'hooks', 'claude-settings.json'));
    assert.equal(r.pastaFila, join(dir, 'hooks', 'fila'));
    assert.equal(readFileSync(r.arquivoHook, 'utf8'), '// hook\n');
    assert.ok(statSync(r.pastaFila).isDirectory());
    const cfg = JSON.parse(readFileSync(r.arquivoSettings, 'utf8'));
    assert.equal(cfg.hooks.SubagentStart[0].hooks[0].command, `node "${r.arquivoHook.replaceAll('\\', '/')}" SubagentStart`);
    const antes = statSync(r.arquivoSettings).mtimeMs;
    await new Promise((res) => setTimeout(res, 30));
    prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: true });
    assert.equal(statSync(r.arquivoSettings).mtimeMs, antes);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('prepararHooks recusa sem node no PATH e com caminho inseguro', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dados-'));
  try {
    const fonte = join(dir, 'h.cjs');
    writeFileSync(fonte, '');
    const semNode = prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: false });
    assert.equal(semNode.ok, false);
    if (!semNode.ok) assert.match(semNode.motivo, /Node\.js/);
    const ruim = prepararHooks({ pastaUserData: join(dir, '100%'), fonteHook: fonte, nodeDisponivel: true });
    assert.equal(ruim.ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('prepararHooks devolve ok:false (sem lançar) se a fonte do hook não existe', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dados-'));
  try {
    const r = prepararHooks({ pastaUserData: dir, fonteHook: join(dir, 'nao-existe.cjs'), nodeDisponivel: true });
    assert.equal(r.ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
```
`test/hook-script.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FONTE = new URL('../src/main/subagentes/hook.cjs', import.meta.url);
const fixture = (n: string): string => readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8');

function preparar(): { dir: string; hook: string; fila: (id: string) => string } {
  const dir = mkdtempSync(join(tmpdir(), 'hook com espaco '));
  const hook = join(dir, 'hook.cjs');
  copyFileSync(FONTE, hook);
  return { dir, hook, fila: (id) => join(dir, 'fila', `${id}.jsonl`) };
}
const linhas = (arquivo: string) => readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const rodar = (hook: string, evento: string, entrada: string, id?: string) =>
  spawnSync(process.execPath, [hook, evento], {
    input: entrada, encoding: 'utf8', timeout: 10000,
    env: { ...process.env, TERMINAL_IA_TERMINAL_ID: id ?? '' },
  });

test('grava uma linha só com os campos permitidos', () => {
  const p = preparar();
  try {
    const entrada = JSON.stringify({ ...JSON.parse(fixture('hook-subagent-start.json')), segredo: 'não copiar' });
    const r = rodar(p.hook, 'SubagentStart', entrada, 't-1');
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
    const [l] = linhas(p.fila('t-1'));
    const orig = JSON.parse(fixture('hook-subagent-start.json'));
    assert.equal(l.evento, 'SubagentStart');
    assert.equal(typeof l.ts, 'number');
    assert.equal(l.session_id, orig.session_id);
    assert.equal(l.agent_id, orig.agent_id);
    assert.equal(l.agent_type, orig.agent_type);
    assert.equal(l.transcript_path, orig.transcript_path);
    assert.equal('segredo' in l, false);
    assert.equal('prompt_id' in l, false);
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('sem id, id inválido, evento desconhecido ou JSON quebrado: não grava nada e sai com 0', () => {
  const p = preparar();
  try {
    const ok = fixture('hook-subagent-start.json');
    for (const [ev, entrada, id] of [
      ['SubagentStart', ok, undefined], ['SubagentStart', ok, '../x'], ['SubagentStart', ok, 'a b'],
      ['Outro', ok, 't-1'], ['SubagentStart', '{quebrado', 't-1'], ['SubagentStart', '[]', 't-1'],
    ] as [string, string, string | undefined][]) {
      const r = rodar(p.hook, ev, entrada, id);
      assert.equal(r.status, 0);
      assert.equal(r.stdout + r.stderr, '');
    }
    assert.equal(existsSync(join(p.dir, 'fila', 't-1.jsonl')), false);
    assert.equal(existsSync(join(p.dir, 'fila', '..', 'x.jsonl')), false);
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('last_assistant_message acima de 4096 bytes é descartado; abaixo é mantido', () => {
  const p = preparar();
  try {
    const base = JSON.parse(fixture('hook-subagent-stop.json'));
    rodar(p.hook, 'SubagentStop', JSON.stringify({ ...base, last_assistant_message: 'x'.repeat(5000) }), 't-1');
    rodar(p.hook, 'SubagentStop', JSON.stringify({ ...base, last_assistant_message: 'pronto' }), 't-1');
    const [grande, pequeno] = linhas(p.fila('t-1'));
    assert.equal('last_assistant_message' in grande, false);
    assert.equal(pequeno.last_assistant_message, 'pronto');
    assert.equal(pequeno.agent_id, base.agent_id);
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('pelo cmd, como o Claude chama: node "<caminho com espaço>" Evento', { skip: process.platform !== 'win32' }, () => {
  const p = preparar();
  try {
    const r = spawnSync(`node "${p.hook.replaceAll('\\', '/')}" SessionEnd`, {
      shell: true, input: fixture('hook-session-end.json'), encoding: 'utf8', timeout: 10000,
      env: { ...process.env, TERMINAL_IA_TERMINAL_ID: 't-2' },
    });
    assert.equal(r.status, 0);
    assert.equal(linhas(p.fila('t-2'))[0].evento, 'SessionEnd');
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('stdin que nunca fecha: grava o que recebeu e sai sozinho em ~3 s', { timeout: 10000 }, async () => {
  const p = preparar();
  try {
    const filho = spawn(process.execPath, [p.hook, 'SubagentStart'], {
      env: { ...process.env, TERMINAL_IA_TERMINAL_ID: 't-3' }, stdio: ['pipe', 'ignore', 'ignore'],
    });
    filho.stdin.write(fixture('hook-subagent-start.json'));
    const inicio = Date.now();
    const codigo = await new Promise<number | null>((res) => filho.on('exit', res));
    assert.equal(codigo, 0);
    assert.ok(Date.now() - inicio < 6000);
    assert.equal(linhas(p.fila('t-3'))[0].evento, 'SubagentStart');
    filho.stdin.destroy();
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});
```
Run: `node --test --test-force-exit test/hooks-config.test.ts test/hook-script.test.ts`
Expected: FAIL (módulo e `hook.cjs` não existem).

- [ ] **Step 2: `src/main/subagentes/hook.cjs`**

```js
'use strict';
// Hook do Terminal IA v2 para o Claude Code: SessionStart, SubagentStart, SubagentStop e SessionEnd.
// O Claude o chama como `node "<userData>/hooks/hook.cjs" <Evento>` (assíncrono) e manda o JSON do evento
// no stdin. Guardamos só os campos permitidos e acrescentamos UMA linha em fila/<terminalId>.jsonl.
// Não escreve em stdout/stderr e sempre sai com 0: um erro aqui nunca pode atrapalhar o Claude do usuário.
// Sem dependências: roda com o node do PATH do usuário, fora do Electron.
const fs = require('node:fs');
const path = require('node:path');

// Mesmo padrão de ID_TERMINAL em src/shared/eventos.ts.
const ID_TERMINAL = /^[A-Za-z0-9-]{1,64}$/;
const EVENTOS = ['SessionStart', 'SubagentStart', 'SubagentStop', 'SessionEnd'];
const CAMPOS = [
  'session_id', 'transcript_path', 'cwd', 'hook_event_name', 'agent_id', 'agent_type',
  'agent_transcript_path', 'last_assistant_message', 'stop_hook_active', 'source', 'reason',
];
const MAX_ENTRADA = 16 * 1024 * 1024;
const MAX_MENSAGEM = 4096;
const ESPERA_MS = 3000;

let feito = false;
const partes = [];
let tamanho = 0;

function gravar() {
  try {
    const id = process.env.TERMINAL_IA_TERMINAL_ID;
    const evento = process.argv[2];
    if (!id || !ID_TERMINAL.test(id) || !EVENTOS.includes(evento)) return;
    const dados = JSON.parse(Buffer.concat(partes).toString('utf8'));
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return;
    const linha = { evento, ts: Date.now() };
    for (const campo of CAMPOS) {
      const valor = dados[campo];
      if (valor === undefined) continue;
      if (campo === 'last_assistant_message' && (typeof valor !== 'string' || Buffer.byteLength(valor) > MAX_MENSAGEM)) continue;
      linha[campo] = valor;
    }
    const pasta = path.join(__dirname, 'fila');
    fs.mkdirSync(pasta, { recursive: true });
    fs.appendFileSync(path.join(pasta, `${id}.jsonl`), JSON.stringify(linha) + '\n');
  } catch {
    // nunca atrapalha o Claude
  }
}

function terminar(comGravacao) {
  if (feito) return;
  feito = true;
  clearTimeout(limite);
  if (comGravacao) gravar();
  process.exit(0);
}

const limite = setTimeout(() => terminar(true), ESPERA_MS);
process.stdin.on('data', (d) => {
  tamanho += d.length;
  if (tamanho > MAX_ENTRADA) { terminar(false); return; }
  partes.push(d);
});
process.stdin.on('end', () => terminar(true));
process.stdin.on('error', () => terminar(false));
```

- [ ] **Step 3: `src/main/subagentes/hooks-config.ts`**

```ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Gera <userData>/hooks/: hook.cjs (cópia de dist/main/hook.cjs) e claude-settings.json, que o app passa ao
// Claude com --settings. Nada em ~/.claude é lido ou alterado.
export const EVENTOS_HOOK = ['SessionStart', 'SubagentStart', 'SubagentStop', 'SessionEnd'] as const;
export const VAR_TERMINAL = 'TERMINAL_IA_TERMINAL_ID';
// O comando do hook passa pelo shell (cmd no Windows) e o caminho do settings pode passar por um shim .cmd.
const PROIBIDOS = /["%^&|<>\u0000-\u001f\u007f]/;

export function caminhoSeguroParaComando(p: string): string | null {
  if (!p || PROIBIDOS.test(p)) return null;
  return p.replaceAll('\\', '/');
}

export function montarConfigHooks(arquivoHookSeguro: string): string {
  const hooks: Record<string, unknown> = {};
  for (const ev of EVENTOS_HOOK) {
    hooks[ev] = [{ hooks: [{ type: 'command', command: `node "${arquivoHookSeguro}" ${ev}`, async: true }] }];
  }
  return JSON.stringify({ hooks }, null, 2) + '\n';
}

export interface OpcoesHooks { pastaUserData: string; fonteHook: string; nodeDisponivel: boolean }
export type ResultadoHooks =
  | { ok: true; pastaHooks: string; arquivoSettings: string; arquivoHook: string; pastaFila: string }
  | { ok: false; motivo: string };

function gravarSeMudou(arquivo: string, conteudo: string): void {
  if (existsSync(arquivo) && readFileSync(arquivo, 'utf8') === conteudo) return;
  writeFileSync(arquivo, conteudo);
}

export function prepararHooks(o: OpcoesHooks): ResultadoHooks {
  if (!o.nodeDisponivel) return { ok: false, motivo: 'Node.js não encontrado no PATH.' };
  const pastaHooks = path.join(o.pastaUserData, 'hooks');
  const arquivoHook = path.join(pastaHooks, 'hook.cjs');
  const arquivoSettings = path.join(pastaHooks, 'claude-settings.json');
  const pastaFila = path.join(pastaHooks, 'fila');
  const seguro = caminhoSeguroParaComando(arquivoHook);
  if (!seguro || !caminhoSeguroParaComando(arquivoSettings)) {
    return { ok: false, motivo: 'A pasta de dados do app tem um caractere que o Windows não aceita num comando.' };
  }
  try {
    mkdirSync(pastaFila, { recursive: true });
    gravarSeMudou(arquivoHook, readFileSync(o.fonteHook, 'utf8'));
    gravarSeMudou(arquivoSettings, montarConfigHooks(seguro));
  } catch (e) {
    return { ok: false, motivo: `Não foi possível preparar os hooks: ${(e as Error).message}` };
  }
  return { ok: true, pastaHooks, arquivoSettings, arquivoHook, pastaFila };
}
```

- [ ] **Step 4: testes passam**

Run: `node --test --test-force-exit test/hooks-config.test.ts test/hook-script.test.ts` → `ℹ pass 10` (no Windows; fora dele, 1 skip). Depois `npm test`, `npm run typecheck`, `npm run build`.
Se o typecheck reclamar de `hook.cjs`: ele está fora do `include` do tsconfig (só `.ts`); não o converta para TS (precisa rodar sem dependências no node do usuário).

- [ ] **Step 5: Commit**

```bash
git add src/main/subagentes/hook.cjs src/main/subagentes/hooks-config.ts test/hooks-config.test.ts test/hook-script.test.ts
git commit -m "feat: hook do Claude para subagentes e geração do settings do app" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Observador da fila (caminho HOOKS)

**Files:**
- Create: `src/main/subagentes/fila.ts`
- Test: `test/fila.test.ts`

**Interfaces:**
- Consumes: `SinalSubagente` (Task 2), `ID_TERMINAL`, `ID_SESSAO`, `ID_AGENTE`, `tipoDeAgenteValido` (Task 2); linhas gravadas por `hook.cjs` (Task 3).
- Produces:
  ```ts
  export type ResultadoFila =
    | { tipo: 'sinal'; sinal: SinalSubagente }
    | { tipo: 'ignorado' }
    | { tipo: 'invalido'; motivo: string };
  export function interpretarLinhaFila(linha: string, idArquivo: string): ResultadoFila;
  export interface OpcoesFila { pasta: string; aoSinal: (s: SinalSubagente) => void; aoDescartar?: (motivo: string) => void; intervaloMs?: number }
  export class ObservadorFila {
    constructor(o: OpcoesFila);
    iniciar(): void;                     // cria a pasta, apaga filas órfãs, fs.watch + varredura a cada intervaloMs (500)
    varrerAgora(): void;                 // lê, de forma síncrona, o que chegou em todas as filas
    esquecerTerminal(id: string): void;  // apaga fila/<id>.jsonl e o estado dele
    limparOrfaos(): void;
    parar(): void;
    get ativo(): boolean;
    get descartados(): number;
  }
  ```

- [ ] **Step 1: testes que falham**

`test/fila.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { interpretarLinhaFila, ObservadorFila } from '../src/main/subagentes/fila.ts';
import type { SinalSubagente } from '../src/main/subagentes/sinais.ts';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8'));
// Linha como o hook.cjs grava: { evento, ts, ...campos permitidos }.
const linhaDe = (evento: string, n: string, extra: Record<string, unknown> = {}) => JSON.stringify({ evento, ts: 100, ...fx(n), ...extra });
const ini = fx('hook-subagent-start.json');

test('SubagentStart vira inicio com o transcript da sessão pai', () => {
  const r = interpretarLinhaFila(linhaDe('SubagentStart', 'hook-subagent-start.json'), 't1');
  assert.deepEqual(r, { tipo: 'sinal', sinal: {
    tipo: 'inicio', terminalId: 't1', sessionId: ini.session_id, agentId: ini.agent_id,
    agentType: ini.agent_type, transcriptPath: ini.transcript_path, ts: 100,
  } });
});

test('SubagentStop vira fim; SessionEnd vira sessao-fim; SessionStart é ignorado', () => {
  const fim = interpretarLinhaFila(linhaDe('SubagentStop', 'hook-subagent-stop.json'), 't1');
  assert.equal(fim.tipo === 'sinal' && fim.sinal.tipo, 'fim');
  const sessao = interpretarLinhaFila(linhaDe('SessionEnd', 'hook-session-end.json'), 't1');
  assert.equal(sessao.tipo === 'sinal' && sessao.sinal.tipo, 'sessao-fim');
  assert.deepEqual(interpretarLinhaFila(linhaDe('SessionStart', 'hook-session-start.json'), 't1'), { tipo: 'ignorado' });
});

test('linhas inválidas viram invalido com motivo', () => {
  const casos: [string, string][] = [
    ['{quebrado', 'json'],
    ['[1]', 'objeto'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { ts: 'x' }), 'ts'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { session_id: '../x' }), 'session_id'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { agent_id: 'a/b' }), 'agent_id'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { agent_type: '' }), 'agent_type'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { transcript_path: 3 }), 'transcript_path'],
    [linhaDe('Outro', 'hook-subagent-start.json'), 'evento'],
  ];
  for (const [linha, motivo] of casos) assert.deepEqual(interpretarLinhaFila(linha, 't1'), { tipo: 'invalido', motivo }, motivo);
});

function montar() {
  const pasta = mkdtempSync(join(tmpdir(), 'fila-'));
  const sinais: SinalSubagente[] = [];
  const descartes: string[] = [];
  const obs = new ObservadorFila({ pasta, aoSinal: (s) => sinais.push(s), aoDescartar: (m) => descartes.push(m), intervaloMs: 20 });
  return { pasta, sinais, descartes, obs, limpar: () => { obs.parar(); rmSync(pasta, { recursive: true, force: true }); } };
}
const esperar = async (cond: () => boolean, ms = 3000) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};

test('iniciar apaga filas órfãs de uma execução anterior', () => {
  const m = montar();
  try {
    writeFileSync(join(m.pasta, 'velho.jsonl'), linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.iniciar();
    assert.equal(existsSync(join(m.pasta, 'velho.jsonl')), false);
    assert.equal(m.obs.ativo, true);
    assert.deepEqual(m.sinais, []);
  } finally { m.limpar(); }
});

test('lê linhas novas, guarda linha parcial até o \\n e não repete sinal', async () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    const l = linhaDe('SubagentStart', 'hook-subagent-start.json');
    appendFileSync(arq, l.slice(0, 40));
    m.obs.varrerAgora();
    assert.equal(m.sinais.length, 0);
    appendFileSync(arq, l.slice(40) + '\n' + l + '\n');
    await esperar(() => m.sinais.length >= 1);
    m.obs.varrerAgora();
    assert.equal(m.sinais.length, 1, 'a linha repetida não gera segundo inicio');
    appendFileSync(arq, linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio', 'fim']);
  } finally { m.limpar(); }
});

test('arquivo com nome inválido é ignorado; linha inválida conta como descartada', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    writeFileSync(join(m.pasta, 'nome com espaco.jsonl'), linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    writeFileSync(join(m.pasta, 't1.jsonl'), '{quebrado\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais, []);
    assert.equal(m.obs.descartados, 1);
    assert.deepEqual(m.descartes, ['json']);
  } finally { m.limpar(); }
});

test('linha gigante (> 64 KB) é descartada sem travar as próximas', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    appendFileSync(arq, 'x'.repeat(70 * 1024));
    m.obs.varrerAgora();
    appendFileSync(arq, 'y'.repeat(10) + '\n' + linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio']);
    assert.equal(m.obs.descartados, 1);
  } finally { m.limpar(); }
});

test('fila apagada ou recriada menor é lida do começo', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    appendFileSync(arq, linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    rmSync(arq);
    m.obs.varrerAgora();
    writeFileSync(arq, linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n');
    m.obs.varrerAgora();
    writeFileSync(arq, linhaDe('SessionEnd', 'hook-session-end.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio', 'fim', 'sessao-fim']);
  } finally { m.limpar(); }
});

test('esquecerTerminal apaga a fila e libera o estado; parar desliga', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    writeFileSync(arq, linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    m.obs.esquecerTerminal('t1');
    assert.equal(existsSync(arq), false);
    m.obs.parar();
    assert.equal(m.obs.ativo, false);
    mkdirSync(m.pasta, { recursive: true });
  } finally { m.limpar(); }
});
```
Run: `node --test --test-force-exit test/fila.test.ts` → FAIL (módulo não existe).

- [ ] **Step 2: implementação**

`src/main/subagentes/fila.ts`:
```ts
import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, rmSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { ID_AGENTE, ID_SESSAO, ID_TERMINAL, tipoDeAgenteValido } from '../../shared/eventos.ts';
import type { SinalSubagente } from './sinais.ts';

// Lê <userData>/hooks/fila/<terminalId>.jsonl, escrita pelo hook.cjs, e converte cada linha em SinalSubagente.
// Leitura síncrona por offset (as linhas são pequenas), fs.watch para reagir rápido e varredura periódica
// porque fs.watch no Windows pode perder eventos.
export type ResultadoFila =
  | { tipo: 'sinal'; sinal: SinalSubagente }
  | { tipo: 'ignorado' }
  | { tipo: 'invalido'; motivo: string };

const MAX_LINHA = 64 * 1024;
const MAX_POR_LEITURA = 1024 * 1024;
const MAX_CAMINHO = 4096;
const invalido = (motivo: string): ResultadoFila => ({ tipo: 'invalido', motivo });

export function interpretarLinhaFila(linha: string, idArquivo: string): ResultadoFila {
  let o: unknown;
  try { o = JSON.parse(linha); } catch { return invalido('json'); }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return invalido('objeto');
  const r = o as Record<string, unknown>;
  if (typeof r.ts !== 'number' || !Number.isFinite(r.ts)) return invalido('ts');
  const ts = r.ts;
  if (typeof r.session_id !== 'string' || !ID_SESSAO.test(r.session_id)) return invalido('session_id');
  const sessionId = r.session_id;
  switch (r.evento) {
    case 'SessionStart':
      return { tipo: 'ignorado' };
    case 'SessionEnd':
      return { tipo: 'sinal', sinal: { tipo: 'sessao-fim', terminalId: idArquivo, sessionId, ts } };
    case 'SubagentStart': {
      if (typeof r.agent_id !== 'string' || !ID_AGENTE.test(r.agent_id)) return invalido('agent_id');
      if (!tipoDeAgenteValido(r.agent_type)) return invalido('agent_type');
      if (typeof r.transcript_path !== 'string' || !r.transcript_path || r.transcript_path.length > MAX_CAMINHO) return invalido('transcript_path');
      return { tipo: 'sinal', sinal: {
        tipo: 'inicio', terminalId: idArquivo, sessionId, agentId: r.agent_id, agentType: r.agent_type,
        transcriptPath: r.transcript_path, ts,
      } };
    }
    case 'SubagentStop':
      if (typeof r.agent_id !== 'string' || !ID_AGENTE.test(r.agent_id)) return invalido('agent_id');
      return { tipo: 'sinal', sinal: { tipo: 'fim', terminalId: idArquivo, sessionId, agentId: r.agent_id, ts } };
    default:
      return invalido('evento');
  }
}

export interface OpcoesFila {
  pasta: string;
  aoSinal: (s: SinalSubagente) => void;
  aoDescartar?: (motivo: string) => void;
  intervaloMs?: number;
}

interface EstadoArquivo { offset: number; resto: Buffer; pulando: boolean }

function chaveDe(s: SinalSubagente): string {
  return s.tipo === 'sessao-fim' ? `${s.terminalId}|${s.sessionId}|sessao-fim` : `${s.terminalId}|${s.agentId}|${s.tipo}`;
}

export class ObservadorFila {
  private readonly o: OpcoesFila;
  private readonly arquivos = new Map<string, EstadoArquivo>();
  private readonly vistos = new Set<string>();
  private observador: FSWatcher | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private contagemDescartes = 0;

  constructor(o: OpcoesFila) { this.o = o; }

  get ativo(): boolean { return this.timer !== null; }
  get descartados(): number { return this.contagemDescartes; }

  iniciar(): void {
    if (this.timer) return;
    mkdirSync(this.o.pasta, { recursive: true });
    this.limparOrfaos();
    try {
      this.observador = watch(this.o.pasta, () => this.varrerAgora());
      this.observador.on('error', () => { this.observador?.close(); this.observador = null; });
    } catch { this.observador = null; } // a varredura periódica cobre
    this.timer = setInterval(() => this.varrerAgora(), this.o.intervaloMs ?? 500);
  }

  /** No início nenhum terminal está vivo: toda fila que sobrou é de uma execução anterior. */
  limparOrfaos(): void {
    let nomes: string[] = [];
    try { nomes = readdirSync(this.o.pasta); } catch { return; }
    for (const n of nomes) if (n.endsWith('.jsonl')) rmSync(path.join(this.o.pasta, n), { force: true });
    this.arquivos.clear();
    this.vistos.clear();
  }

  varrerAgora(): void {
    let nomes: string[] = [];
    try { nomes = readdirSync(this.o.pasta); } catch { return; }
    // Fila que sumiu: esquece o offset, para ler do começo se ela voltar.
    for (const id of [...this.arquivos.keys()]) if (!nomes.includes(`${id}.jsonl`)) this.arquivos.delete(id);
    for (const n of nomes) {
      if (!n.endsWith('.jsonl')) continue;
      const id = n.slice(0, -'.jsonl'.length);
      if (!ID_TERMINAL.test(id)) continue;
      this.lerArquivo(id);
    }
  }

  esquecerTerminal(id: string): void {
    if (!ID_TERMINAL.test(id)) return;
    rmSync(path.join(this.o.pasta, `${id}.jsonl`), { force: true });
    this.arquivos.delete(id);
    for (const k of [...this.vistos]) if (k.startsWith(`${id}|`)) this.vistos.delete(k);
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.observador?.close();
    this.observador = null;
  }

  private descartar(motivo: string): void {
    this.contagemDescartes++;
    this.o.aoDescartar?.(motivo);
  }

  private lerArquivo(id: string): void {
    const arquivo = path.join(this.o.pasta, `${id}.jsonl`);
    let fd: number;
    try { fd = openSync(arquivo, 'r'); } catch { return; } // sumiu ou está travado: a próxima varredura tenta de novo
    try {
      let est = this.arquivos.get(id);
      if (!est) { est = { offset: 0, resto: Buffer.alloc(0), pulando: false }; this.arquivos.set(id, est); }
      const tamanho = fstatSync(fd).size;
      if (tamanho < est.offset) { est.offset = 0; est.resto = Buffer.alloc(0); est.pulando = false; }
      while (est.offset < tamanho) {
        const bloco = Buffer.alloc(Math.min(MAX_POR_LEITURA, tamanho - est.offset));
        const lidos = readSync(fd, bloco, 0, bloco.length, est.offset);
        if (lidos <= 0) break;
        est.offset += lidos;
        this.processar(id, est, bloco.subarray(0, lidos));
      }
    } finally { closeSync(fd); }
  }

  private processar(id: string, est: EstadoArquivo, bloco: Buffer): void {
    let dados = est.resto.length ? Buffer.concat([est.resto, bloco]) : bloco;
    let nl = dados.indexOf(0x0a);
    while (nl >= 0) {
      const linha = dados.subarray(0, nl).toString('utf8').trim();
      dados = dados.subarray(nl + 1);
      if (est.pulando) { est.pulando = false; }
      else if (linha) this.tratarLinha(id, linha);
      nl = dados.indexOf(0x0a);
    }
    if (!est.pulando && dados.length > MAX_LINHA) { est.pulando = true; this.descartar('linha-grande'); dados = Buffer.alloc(0); }
    if (est.pulando) dados = Buffer.alloc(0);
    est.resto = Buffer.from(dados);
  }

  private tratarLinha(id: string, linha: string): void {
    const r = interpretarLinhaFila(linha, id);
    if (r.tipo === 'invalido') { this.descartar(r.motivo); return; }
    if (r.tipo === 'ignorado') return;
    const chave = chaveDe(r.sinal);
    if (this.vistos.has(chave)) return;
    this.vistos.add(chave);
    this.o.aoSinal(r.sinal);
  }
}
```
Atenção ao teste da linha gigante: ela é descartada UMA vez (`linha-grande`) e o pedaço `yyyy…\n` que fecha a linha gigante também é jogado fora (`pulando`); `descartados` fica 1.

- [ ] **Step 3: testes passam**

Run: `node --test --test-force-exit test/fila.test.ts` → `ℹ pass 9`. Depois `npm test`, `npm run typecheck`, `npm run build`.

- [ ] **Step 4: Commit**

```bash
git add src/main/subagentes/fila.ts test/fila.test.ts
git commit -m "feat: observador da fila de hooks de subagente" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Caminho, formatador e leitor incremental do transcript (comum aos dois caminhos)

**Files:**
- Create: `src/main/subagentes/transcript.ts`, `src/main/subagentes/leitor-transcript.ts`
- Test: `test/transcript.test.ts`, `test/leitor-transcript.test.ts`

**Interfaces:**
- Consumes: `ID_SESSAO`, `ID_AGENTE` (Task 2); fixtures `hook-subagent-start.json`, `hook-subagent-stop.json`, `transcript-agente.jsonl` (Task 1).
- Produces (`transcript.ts`, puro):
  ```ts
  export function raizProjetosClaude(env: NodeJS.ProcessEnv, home: string): string;  // <CLAUDE_CONFIG_DIR ou home/.claude>/projects
  export function pastaProjetoClaude(raiz: string, cwd: string): string;             // raiz/<cwd com não-alfanuméricos trocados por '-'>
  export function caminhoTranscriptSubagente(transcriptPath: string, sessionId: string, agentId: string, raiz: string, plataforma: NodeJS.Platform): string | null;
  export const SGR: { negrito: string; fimNegrito: string; ciano: string; cinza: string; vermelho: string; fimCor: string };
  export const MAX_LINHA_TEXTO = 4096; export const MAX_RESULTADO = 600; export const MAX_RESUMO = 120;
  export function textoSeguro(s: string, max?: number): string;   // sem ESC/controles, quebras \r\n, linhas cortadas
  export function resumoArgumentos(input: unknown): string;       // 1 linha, até MAX_RESUMO
  export function formatarLinhaTranscript(linha: string): string; // '' para o que não se mostra
  ```
  (`leitor-transcript.ts`):
  ```ts
  export interface Leitor { iniciar(): void; finalizar(): void; parar(): void }
  export interface OpcoesLeitor { arquivo: string; aoTexto: (texto: string) => void; intervaloMs?: number; esperaArquivoMs?: number; limiteBytes?: number; maxLinhaBruta?: number; agora?: () => number }
  export const AVISO_TRUNCADO: string; export const AVISO_SEM_TRANSCRIPT: string;
  export class LeitorTranscript implements Leitor { constructor(o: OpcoesLeitor) }
  ```
  `finalizar()` é SÍNCRONO: lê tudo o que falta (inclusive a última linha sem `\n`) e entrega antes de voltar. É o que garante "dados antes do encerrado" na Task 6.

Formato no painel (ANSI simples; o tema do xterm dá as cores com contraste): prompt do subagente em negrito sob o título "Tarefa"; cada ferramenta em ciano `Ferramenta <nome>: <resumo dos argumentos>`; resultado em cinza recuado `  Resultado: <até 600 caracteres numa linha>` (erro em vermelho `  Erro: …`); texto do assistente como veio. Não aparecem: `thinking`, blocos de texto que começam com `<system-reminder>`, e qualquer linha cujo `type` não seja `user` ou `assistant` (`attachment`, `api-request*`, `data-flow-records`…: o `api-request-blob` tem `message.role` mas é a requisição inteira, com CLAUDE.md e lembretes do sistema).

- [ ] **Step 1: testes que falham**

`test/transcript.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  caminhoTranscriptSubagente, formatarLinhaTranscript, MAX_RESULTADO, pastaProjetoClaude, raizProjetosClaude, resumoArgumentos, textoSeguro,
} from '../src/main/subagentes/transcript.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8');
const ini = JSON.parse(fx('hook-subagent-start.json'));
const fim = JSON.parse(fx('hook-subagent-stop.json'));
const RAIZ = 'C:\\Users\\usuario\\.claude\\projects';
const j = (o: unknown) => JSON.stringify(o);

test('raizProjetosClaude respeita CLAUDE_CONFIG_DIR', () => {
  assert.equal(raizProjetosClaude({ CLAUDE_CONFIG_DIR: path.join('x', 'cfg') }, 'h'), path.join('x', 'cfg', 'projects'));
  assert.equal(raizProjetosClaude({}, 'h'), path.join('h', '.claude', 'projects'));
  assert.equal(raizProjetosClaude({ CLAUDE_CONFIG_DIR: '  ' }, 'h'), path.join('h', '.claude', 'projects'));
});

test('pastaProjetoClaude codifica o cwd como o Claude', () => {
  assert.equal(pastaProjetoClaude('R', 'C:\\dev\\projeto-demo'), path.join('R', 'C--dev-projeto-demo'));
});

test('caminho derivado no início é o que o Claude informa no fim (fixture real)', () => {
  assert.equal(caminhoTranscriptSubagente(ini.transcript_path, ini.session_id, ini.agent_id, RAIZ, 'win32'), fim.agent_transcript_path);
  assert.equal(caminhoTranscriptSubagente(ini.transcript_path, ini.session_id, ini.agent_id, RAIZ.toUpperCase(), 'win32'), fim.agent_transcript_path);
});

test('caminhoTranscriptSubagente recusa o que sai da raiz ou não bate com a sessão', () => {
  const sid = ini.session_id;
  const proj = `${RAIZ}\\C--dev-projeto-demo`;
  const casos: [string, string, string, string][] = [
    [`${proj}\\..\\..\\x\\${sid}.jsonl`, sid, 'a1', 'ponto-ponto'],
    [`${proj}\\outro.jsonl`, sid, 'a1', 'nome diferente da sessão'],
    [`C:\\outra\\raiz\\p\\${sid}.jsonl`, sid, 'a1', 'outra raiz'],
    [`${RAIZ}\\a\\b\\${sid}.jsonl`, sid, 'a1', 'fundo demais'],
    [`p\\${sid}.jsonl`, sid, 'a1', 'relativo'],
    [`${proj}\\${sid}.jsonl`, sid, 'a/1', 'agentId com barra'],
    [`${proj}\\x.jsonl`, 'x/..', 'a1', 'sessionId inválido'],
  ];
  for (const [tp, s, a, nome] of casos) assert.equal(caminhoTranscriptSubagente(tp, s, a, RAIZ, 'win32'), null, nome);
});

test('textoSeguro tira sequências de escape e controles e normaliza quebras', () => {
  assert.equal(textoSeguro('a\x1b[2Jb\x07c\x1b]0;titulo\x07d'), 'abcd');
  assert.equal(textoSeguro('l1\nl2\r\nl3\rl4'), 'l1\r\nl2\r\nl3\r\nl4');
  assert.equal(textoSeguro('x'.repeat(10), 4), 'xxxx…');
});

test('resumoArgumentos escolhe o campo mais útil e cabe numa linha', () => {
  assert.equal(resumoArgumentos({ pattern: '*' }), '*');
  assert.equal(resumoArgumentos({ file_path: 'C:\\a\\b.ts', limit: 3 }), 'C:\\a\\b.ts');
  assert.equal(resumoArgumentos({ command: 'git status\ngit log' }), 'git status git log');
  assert.equal(resumoArgumentos({ outro: 1 }), '{"outro":1}');
  assert.equal(resumoArgumentos('x'.repeat(200)).length, 121);
  assert.equal(resumoArgumentos(undefined), '');
});

test('formatarLinhaTranscript: prompt, ferramenta, resultado, erro e texto', () => {
  assert.equal(formatarLinhaTranscript(j({ type: 'user', message: { role: 'user', content: 'Conte os arquivos' } })),
    '\x1b[1mTarefa\x1b[22m\r\nConte os arquivos\r\n\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'assistant', message: { role: 'assistant', content: [
    { type: 'thinking', thinking: 'hum' }, { type: 'tool_use', id: 'x', name: 'Glob', input: { pattern: '*' } },
  ] } })), '\x1b[36mFerramenta Glob\x1b[39m: *\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'user', message: { role: 'user', content: [
    { type: 'tool_result', tool_use_id: 'x', content: 'No files found' },
  ] } })), '\x1b[90m  Resultado: No files found\x1b[39m\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'user', message: { role: 'user', content: [
    { type: 'tool_result', tool_use_id: 'x', content: [{ type: 'text', text: 'falhou' }], is_error: true },
  ] } })), '\x1b[31m  Erro: falhou\x1b[39m\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'assistant', message: { role: 'assistant', content: [
    { type: 'text', text: 'Encontrei 3 arquivos.' },
  ] } })), 'Encontrei 3 arquivos.\r\n');
});

test('formatarLinhaTranscript esconde o que não é do subagente', () => {
  const ocultas = [
    j({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'x' }] } }),
    j({ type: 'user', message: { content: [{ type: 'text', text: '<system-reminder>CLAUDE.md…</system-reminder>' }] } }),
    j({ type: 'user', message: { content: '<system-reminder>x</system-reminder>' } }),
    j({ type: 'api-request-blob', message: { role: 'user', content: [{ type: 'text', text: 'segredo do CLAUDE.md' }] } }),
    j({ type: 'attachment', attachment: { type: 'x' } }),
    j({ type: 'data-flow-records' }),
    '{quebrado',
    '',
  ];
  for (const l of ocultas) assert.equal(formatarLinhaTranscript(l), '', l);
});

test('resultado longo é cortado em MAX_RESULTADO', () => {
  const s = formatarLinhaTranscript(j({ type: 'user', message: { content: [{ type: 'tool_result', content: 'y'.repeat(2000) }] } }));
  assert.ok(s.includes('y'.repeat(MAX_RESULTADO) + '…'));
  assert.ok(!s.includes('y'.repeat(MAX_RESULTADO + 1)));
});

test('transcript real (fixture): mostra tarefa, ferramenta, resultado e nada interno', () => {
  const saida = fx('transcript-agente.jsonl').split('\n').map(formatarLinhaTranscript).join('');
  assert.match(saida, /Tarefa/);
  assert.match(saida, /Ferramenta /);
  assert.match(saida, /Resultado: |Erro: /);
  assert.doesNotMatch(saida, /system-reminder|conteúdo removido da fixture/);
  const semSgrPermitido = saida.replace(/\x1b\[(1|22|36|90|31|39)m/g, '');
  assert.equal(semSgrPermitido.includes('\x1b'), false);
});
```
`test/leitor-transcript.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AVISO_SEM_TRANSCRIPT, AVISO_TRUNCADO, LeitorTranscript } from '../src/main/subagentes/leitor-transcript.ts';
import { formatarLinhaTranscript } from '../src/main/subagentes/transcript.ts';

const linhasFx = readFileSync(new URL('./fixtures/subagente/transcript-agente.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
const esperar = async (cond: () => boolean, ms = 3000) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};
function montar(extra: Partial<ConstructorParameters<typeof LeitorTranscript>[0]> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  const leitor = new LeitorTranscript({ arquivo, aoTexto: (t) => partes.push(t), intervaloMs: 20, ...extra });
  return { dir, arquivo, partes, leitor, texto: () => partes.join(''), limpar: () => { leitor.parar(); rmSync(dir, { recursive: true, force: true }); } };
}

test('lê aos poucos, sem repetir, e finalizar entrega o resto na hora', async () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, linhasFx.slice(0, 2).join('\n') + '\n');
    m.leitor.iniciar();
    await esperar(() => m.texto().includes('Tarefa'));
    appendFileSync(m.arquivo, linhasFx.slice(2).join('\n') + '\n');
    m.leitor.finalizar();
    const esperado = linhasFx.map(formatarLinhaTranscript).join('');
    assert.equal(m.texto(), esperado);
    assert.equal(m.texto().split('Tarefa').length, 2, 'Tarefa aparece uma vez');
  } finally { m.limpar(); }
});

test('linha cortada no meio só sai quando completa; finalizar aproveita a última sem \\n', async () => {
  const m = montar();
  try {
    const l = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'olá, mundo' }] } });
    writeFileSync(m.arquivo, l.slice(0, 30));
    m.leitor.iniciar();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(m.texto(), '');
    appendFileSync(m.arquivo, l.slice(30));
    m.leitor.finalizar();
    assert.equal(m.texto(), 'olá, mundo\r\n');
  } finally { m.limpar(); }
});

test('arquivo que demora a aparecer: avisa uma vez e depois lê', async () => {
  const m = montar({ esperaArquivoMs: 50 });
  try {
    m.leitor.iniciar();
    await esperar(() => m.texto().includes(AVISO_SEM_TRANSCRIPT));
    await new Promise((r) => setTimeout(r, 80));
    writeFileSync(m.arquivo, linhasFx[0] + '\n');
    await esperar(() => m.texto().includes('Tarefa'));
    assert.equal(m.texto().split(AVISO_SEM_TRANSCRIPT).length, 2);
  } finally { m.limpar(); }
});

test('passou do limite: avisa uma vez e para de entregar', () => {
  const m = montar({ limiteBytes: 100 });
  try {
    const l = (t: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } });
    writeFileSync(m.arquivo, [l('a'.repeat(60)), l('b'.repeat(60)), l('c'.repeat(10))].join('\n') + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    assert.ok(m.texto().startsWith('a'.repeat(60)));
    assert.ok(m.texto().endsWith(AVISO_TRUNCADO));
    assert.equal(m.texto().includes('c'.repeat(10)), false);
  } finally { m.limpar(); }
});

test('linha bruta maior que o limite é pulada e a seguinte sai', () => {
  const m = montar({ maxLinhaBruta: 1000 });
  try {
    const grande = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'z'.repeat(5000) }] } });
    const ok = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'depois' }] } });
    writeFileSync(m.arquivo, grande + '\n' + ok + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    assert.equal(m.texto(), 'depois\r\n');
  } finally { m.limpar(); }
});

test('parar não lê mais nada', async () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, '');
    m.leitor.iniciar();
    m.leitor.parar();
    appendFileSync(m.arquivo, linhasFx[0] + '\n');
    await new Promise((r) => setTimeout(r, 80));
    m.leitor.finalizar();
    assert.equal(m.texto(), '');
  } finally { m.limpar(); }
});
```
Run: `node --test --test-force-exit test/transcript.test.ts test/leitor-transcript.test.ts` → FAIL (módulos não existem).

- [ ] **Step 2: `src/main/subagentes/transcript.ts`**

```ts
import path from 'node:path';
import { ID_AGENTE, ID_SESSAO } from '../../shared/eventos.ts';

// Onde fica e como se mostra o transcript de um subagente do Claude Code. Funções puras.
// Fato do spike (Claude 2.1.341): <pasta do projeto>/<session_id>/subagents/agent-<agent_id>.jsonl,
// com <pasta do projeto> = dirname(transcript_path da sessão pai).

export function raizProjetosClaude(env: NodeJS.ProcessEnv, home: string): string {
  const cfg = env.CLAUDE_CONFIG_DIR?.trim();
  return path.join(cfg ? cfg : path.join(home, '.claude'), 'projects');
}

export function pastaProjetoClaude(raiz: string, cwd: string): string {
  return path.join(raiz, cwd.replace(/[^A-Za-z0-9]/g, '-'));
}

export function caminhoTranscriptSubagente(
  transcriptPath: string, sessionId: string, agentId: string, raiz: string, plataforma: NodeJS.Platform,
): string | null {
  if (!ID_SESSAO.test(sessionId) || !ID_AGENTE.test(agentId)) return null;
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  if (!p.isAbsolute(transcriptPath) || transcriptPath.split(/[\\/]/).includes('..')) return null;
  const arquivo = p.normalize(transcriptPath);
  if (p.basename(arquivo) !== `${sessionId}.jsonl`) return null;
  const pastaProjeto = p.dirname(arquivo);
  const igual = (a: string, b: string) => (plataforma === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const semBarraFinal = (s: string) => s.replace(/[\\/]+$/, '');
  if (!igual(semBarraFinal(p.dirname(pastaProjeto)), semBarraFinal(p.normalize(raiz)))) return null;
  return p.join(pastaProjeto, sessionId, 'subagents', `agent-${agentId}.jsonl`);
}

export const SGR = {
  negrito: '\x1b[1m', fimNegrito: '\x1b[22m', ciano: '\x1b[36m', cinza: '\x1b[90m', vermelho: '\x1b[31m', fimCor: '\x1b[39m',
} as const;
export const MAX_LINHA_TEXTO = 4096;
export const MAX_RESULTADO = 600;
export const MAX_RESUMO = 120;

const cortar = (s: string, max: number) => (s.length > max ? s.slice(0, max) + '…' : s);

/** Texto vindo do transcript pronto para o xterm: sem sequências de escape nem controles, quebras \r\n. */
export function textoSeguro(s: string, max = MAX_LINHA_TEXTO): string {
  const limpo = s
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)?/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');
  return limpo.split('\n').map((l) => cortar(l, max)).join('\r\n');
}

const umaLinha = (s: string, max: number) => cortar(textoSeguro(s, Number.MAX_SAFE_INTEGER).replace(/\s+/g, ' ').trim(), max);

const CAMPOS_RESUMO = ['pattern', 'file_path', 'path', 'command', 'url', 'query', 'description', 'prompt'];

export function resumoArgumentos(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input === 'string') return umaLinha(input, MAX_RESUMO);
  if (typeof input === 'object' && !Array.isArray(input)) {
    const o = input as Record<string, unknown>;
    for (const c of CAMPOS_RESUMO) if (typeof o[c] === 'string' && o[c]) return umaLinha(o[c] as string, MAX_RESUMO);
  }
  return umaLinha(JSON.stringify(input) ?? '', MAX_RESUMO);
}

// Lembretes do sistema (CLAUDE.md, avisos do Claude) podem vir em qualquer texto, até dentro de um
// tool_result, e nunca aparecem no painel.
const semLembretes = (t: string) => t.replace(/<system-reminder>[\s\S]*?(?:<\/system-reminder>|$)/g, '');

function textoDoResultado(c: unknown): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    return c.map((b) => (b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' ? String((b as { text?: unknown }).text ?? '') : '')).join(' ');
  }
  return '';
}

export function formatarLinhaTranscript(linha: string): string {
  if (!linha.trim()) return '';
  let o: unknown;
  try { o = JSON.parse(linha); } catch { return ''; }
  if (!o || typeof o !== 'object') return '';
  const r = o as { type?: unknown; message?: { content?: unknown } };
  if (r.type !== 'user' && r.type !== 'assistant') return '';
  const conteudo = r.message?.content;
  if (typeof conteudo === 'string') {
    const tarefa = semLembretes(conteudo).trim();
    if (r.type !== 'user' || !tarefa) return '';
    return `${SGR.negrito}Tarefa${SGR.fimNegrito}\r\n${textoSeguro(tarefa)}\r\n\r\n`;
  }
  if (!Array.isArray(conteudo)) return '';
  let saida = '';
  for (const b of conteudo) {
    if (!b || typeof b !== 'object') continue;
    const bloco = b as Record<string, unknown>;
    if (bloco.type === 'text' && typeof bloco.text === 'string') {
      const texto = semLembretes(bloco.text).trim();
      if (texto) saida += `${textoSeguro(texto)}\r\n`;
    } else if (bloco.type === 'tool_use' && r.type === 'assistant') {
      const nome = umaLinha(typeof bloco.name === 'string' ? bloco.name : '?', 100);
      const resumo = resumoArgumentos(bloco.input);
      saida += `${SGR.ciano}Ferramenta ${nome}${SGR.fimCor}${resumo ? `: ${resumo}` : ''}\r\n`;
    } else if (bloco.type === 'tool_result') {
      const texto = umaLinha(semLembretes(textoDoResultado(bloco.content)), MAX_RESULTADO) || '(vazio)';
      saida += bloco.is_error === true
        ? `${SGR.vermelho}  Erro: ${texto}${SGR.fimCor}\r\n`
        : `${SGR.cinza}  Resultado: ${texto}${SGR.fimCor}\r\n`;
    }
    // thinking e outros tipos de bloco não aparecem
  }
  return saida;
}
```

- [ ] **Step 3: `src/main/subagentes/leitor-transcript.ts`**

```ts
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { formatarLinhaTranscript } from './transcript.ts';

// Lê o agent-<id>.jsonl de UM subagente enquanto ele cresce (o Claude escreve em blocos; o primeiro, de
// ~95 KB, chega ~46 ms antes do hook SubagentStart) e entrega o texto formatado. Só lê; nunca escreve.
export interface Leitor { iniciar(): void; finalizar(): void; parar(): void }
export interface OpcoesLeitor {
  arquivo: string;
  aoTexto: (texto: string) => void;
  intervaloMs?: number;
  esperaArquivoMs?: number;
  limiteBytes?: number;
  maxLinhaBruta?: number;
  agora?: () => number;
}

export const AVISO_TRUNCADO = '\r\n\x1b[90m[Saída longa: o painel mostra só o começo. O registro completo continua no disco.]\x1b[39m\r\n';
export const AVISO_SEM_TRANSCRIPT = '\x1b[90m[Aguardando o registro do subagente…]\x1b[39m\r\n';
const BLOCO = 1024 * 1024;
const MAX_FINALIZAR = 32 * 1024 * 1024;

export class LeitorTranscript implements Leitor {
  private readonly arquivo: string;
  private readonly aoTexto: (texto: string) => void;
  private readonly intervaloMs: number;
  private readonly esperaArquivoMs: number;
  private readonly limiteBytes: number;
  private readonly maxLinhaBruta: number;
  private readonly agora: () => number;
  private offset = 0;
  private resto = Buffer.alloc(0);
  private pulando = false;
  private entregue = 0;
  private truncado = false;
  private avisouAusente = false;
  private encerrado = false;
  private iniciadoEm = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(o: OpcoesLeitor) {
    this.arquivo = o.arquivo;
    this.aoTexto = o.aoTexto;
    this.intervaloMs = o.intervaloMs ?? 250;
    this.esperaArquivoMs = o.esperaArquivoMs ?? 5000;
    this.limiteBytes = o.limiteBytes ?? 200 * 1024;
    this.maxLinhaBruta = o.maxLinhaBruta ?? 8 * 1024 * 1024;
    this.agora = o.agora ?? Date.now;
  }

  iniciar(): void {
    if (this.timer || this.encerrado) return;
    this.iniciadoEm = this.agora();
    this.timer = setInterval(() => this.ler(BLOCO, false), this.intervaloMs);
    this.ler(BLOCO, false);
  }

  /** Síncrono: entrega tudo o que falta (inclusive a última linha sem \n) antes de voltar. */
  finalizar(): void {
    if (this.encerrado) return;
    this.pararTimer();
    this.ler(MAX_FINALIZAR, true);
    this.encerrado = true;
  }

  parar(): void {
    this.pararTimer();
    this.encerrado = true;
  }

  private pararTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private emitir(texto: string): void {
    if (!texto || this.truncado) return;
    if (this.entregue + texto.length > this.limiteBytes) {
      this.truncado = true;
      this.pararTimer();
      this.aoTexto(AVISO_TRUNCADO);
      return;
    }
    this.entregue += texto.length;
    this.aoTexto(texto);
  }

  private ler(maximo: number, final: boolean): void {
    if (this.truncado) return;
    let fd: number;
    try { fd = openSync(this.arquivo, 'r'); } catch {
      if (!this.avisouAusente && this.agora() - this.iniciadoEm >= this.esperaArquivoMs) {
        this.avisouAusente = true;
        this.emitir(AVISO_SEM_TRANSCRIPT);
      }
      return;
    }
    try {
      const tamanho = fstatSync(fd).size;
      let restante = Math.min(maximo, tamanho - this.offset);
      while (restante > 0 && !this.truncado) {
        const buf = Buffer.alloc(Math.min(BLOCO, restante));
        const lidos = readSync(fd, buf, 0, buf.length, this.offset);
        if (lidos <= 0) break;
        this.offset += lidos;
        restante -= lidos;
        this.processar(buf.subarray(0, lidos));
      }
    } finally { closeSync(fd); }
    if (final && !this.pulando && this.resto.length > 0) {
      const ultima = this.resto.toString('utf8');
      this.resto = Buffer.alloc(0);
      this.emitir(formatarLinhaTranscript(ultima));
    }
  }

  /** Junta as linhas de um bloco numa entrega só; perto do limite, entrega antes para o começo aparecer. */
  private processar(bloco: Buffer): void {
    let dados = this.resto.length ? Buffer.concat([this.resto, bloco]) : bloco;
    let saida = '';
    let nl = dados.indexOf(0x0a);
    while (nl >= 0 && !this.truncado) {
      if (this.pulando) this.pulando = false;            // fim de uma linha grande demais: descarta
      else if (nl <= this.maxLinhaBruta) {
        const t = formatarLinhaTranscript(dados.subarray(0, nl).toString('utf8'));
        if (this.entregue + saida.length + t.length > this.limiteBytes) { this.emitir(saida); saida = ''; this.emitir(t); }
        else saida += t;
      }
      dados = dados.subarray(nl + 1);
      nl = dados.indexOf(0x0a);
    }
    if (!this.pulando && dados.length > this.maxLinhaBruta) this.pulando = true;
    this.resto = this.pulando || this.truncado ? Buffer.alloc(0) : Buffer.from(dados);
    this.emitir(saida);
  }
}
```

- [ ] **Step 4: testes passam**

Run: `node --test --test-force-exit test/transcript.test.ts test/leitor-transcript.test.ts` → `ℹ pass 16`. Depois `npm test`, `npm run typecheck`, `npm run build`.

- [ ] **Step 5: Commit**

```bash
git add src/main/subagentes/transcript.ts src/main/subagentes/leitor-transcript.ts test/transcript.test.ts test/leitor-transcript.test.ts
git commit -m "feat: leitura e formatação incremental do transcript de subagente" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Central de subagentes (comum aos dois caminhos)

**Files:**
- Create: `src/main/subagentes/central.ts`
- Test: `test/central.test.ts`

**Interfaces:**
- Consumes: `SinalSubagente` (Task 2); `Evento`, `DadosSubagente`, `SubagenteAtivo` (Task 2); `caminhoTranscriptSubagente` (Task 5); `Leitor`, `OpcoesLeitor`, `LeitorTranscript` (Task 5).
- Produces:
  ```ts
  export interface OpcoesCentral {
    raizProjetos: string;
    aoEvento: (e: Evento) => void;
    aoDados: (d: DadosSubagente) => void;
    aoDescartar?: (motivo: string) => void;
    criarLeitor?: (o: OpcoesLeitor) => Leitor;   // padrão: new LeitorTranscript(o)
    intervaloLeitorMs?: number;
    agora?: () => number;
    plataforma?: NodeJS.Platform;
  }
  export class CentralSubagentes {
    constructor(o: OpcoesCentral);
    receber(s: SinalSubagente): void;
    encerrarTerminal(terminalId: string): void;
    listarAtivos(): SubagenteAtivo[];
    parar(): void;
  }
  ```
  Garantias: `subagente.iniciado` sai ANTES de qualquer dado daquele agente; todo dado sai ANTES do `subagente.encerrado` (o leitor é finalizado de forma síncrona antes do evento); cada agente gera no máximo um iniciado e um encerrado; depois de `encerrarTerminal(id)` nada mais daquele terminal é aceito.

- [ ] **Step 1: testes que falham**

`test/central.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CentralSubagentes } from '../src/main/subagentes/central.ts';
import type { Leitor, OpcoesLeitor } from '../src/main/subagentes/leitor-transcript.ts';
import type { SinalSubagente } from '../src/main/subagentes/sinais.ts';
import type { DadosSubagente, Evento } from '../src/shared/eventos.ts';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8'));
const ini = fx('hook-subagent-start.json');
const fim = fx('hook-subagent-stop.json');
const RAIZ = 'C:\\Users\\usuario\\.claude\\projects';

class LeitorFalso implements Leitor {
  o: OpcoesLeitor;
  log: string[];
  constructor(o: OpcoesLeitor, log: string[]) { this.o = o; this.log = log; }
  iniciar(): void { this.log.push(`iniciar:${this.o.arquivo}`); }
  finalizar(): void { this.o.aoTexto('resto'); this.log.push('finalizar'); }
  parar(): void { this.log.push('parar'); }
}

function montar() {
  const log: string[] = [];
  const eventos: Evento[] = [];
  const dados: DadosSubagente[] = [];
  const descartes: string[] = [];
  const leitores: LeitorFalso[] = [];
  const central = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32', agora: () => 999,
    aoEvento: (e) => { eventos.push(e); log.push(`evento:${e.tipo}`); },
    aoDados: (d) => { dados.push(d); log.push(`dados:${d.texto}`); },
    aoDescartar: (m) => descartes.push(m),
    criarLeitor: (o) => { const l = new LeitorFalso(o, log); leitores.push(l); return l; },
  });
  return { central, log, eventos, dados, descartes, leitores };
}
const inicio = (extra: Partial<Extract<SinalSubagente, { tipo: 'inicio' }>> = {}): SinalSubagente => ({
  tipo: 'inicio', terminalId: 't1', sessionId: ini.session_id, agentId: ini.agent_id, agentType: ini.agent_type,
  transcriptPath: ini.transcript_path, ts: 10, ...extra,
});
const sinalFim = (agentId = ini.agent_id): SinalSubagente => ({ tipo: 'fim', terminalId: 't1', sessionId: ini.session_id, agentId, ts: 20 });

test('inicio: evento antes do leitor começar, com o caminho do transcript do subagente', () => {
  const m = montar();
  m.central.receber(inicio());
  assert.deepEqual(m.log, ['evento:subagente.iniciado', `iniciar:${fim.agent_transcript_path}`]);
  assert.deepEqual(m.eventos[0], {
    tipo: 'subagente.iniciado', terminalId: 't1', sessionId: ini.session_id, agentId: ini.agent_id,
    agentType: ini.agent_type, transcriptPath: fim.agent_transcript_path, ts: 10,
  });
});

test('texto do leitor vira dados e fica no snapshot de ativos', () => {
  const m = montar();
  m.central.receber(inicio());
  m.leitores[0]!.o.aoTexto('olá');
  assert.deepEqual(m.dados, [{ terminalId: 't1', agentId: ini.agent_id, texto: 'olá' }]);
  assert.deepEqual(m.central.listarAtivos(), [{
    terminalId: 't1', sessionId: ini.session_id, agentId: ini.agent_id, agentType: ini.agent_type, texto: 'olá', iniciadoEm: 10,
  }]);
});

test('fim: o resto do texto sai antes do encerrado; depois disso, nada do mesmo agente', () => {
  const m = montar();
  m.central.receber(inicio());
  m.central.receber(sinalFim());
  assert.deepEqual(m.log.slice(2), ['dados:resto', 'finalizar', 'evento:subagente.encerrado']);
  assert.deepEqual(m.eventos[1], { tipo: 'subagente.encerrado', terminalId: 't1', agentId: ini.agent_id, motivo: 'fim', ts: 999 });
  assert.deepEqual(m.central.listarAtivos(), []);
  m.central.receber(sinalFim());
  m.central.receber(inicio());
  assert.equal(m.eventos.length, 2);
});

test('inicio repetido é ignorado; fim sem inicio bloqueia um inicio atrasado', () => {
  const m = montar();
  m.central.receber(inicio());
  m.central.receber(inicio());
  assert.equal(m.leitores.length, 1);
  m.central.receber(sinalFim('outro'));
  m.central.receber(inicio({ agentId: 'outro' }));
  assert.equal(m.leitores.length, 1);
  assert.deepEqual(m.eventos.map((e) => e.tipo), ['subagente.iniciado']);
});

test('sessao-fim fecha só os subagentes daquela sessão, com motivo sessao', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.receber(inicio({ agentId: 'a2', sessionId: 'outra-sessao', transcriptPath: `${RAIZ}\\C--dev-projeto-demo\\outra-sessao.jsonl` }));
  m.central.receber({ tipo: 'sessao-fim', terminalId: 't1', sessionId: ini.session_id, ts: 30 });
  const encerrados = m.eventos.filter((e) => e.tipo === 'subagente.encerrado');
  assert.deepEqual(encerrados.map((e) => e.tipo === 'subagente.encerrado' && [e.agentId, e.motivo]), [['a1', 'sessao']]);
  assert.deepEqual(m.central.listarAtivos().map((a) => a.agentId), ['a2']);
});

test('encerrarTerminal para os leitores (sem ler mais), avisa motivo terminal e recusa o resto', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.encerrarTerminal('t1');
  assert.deepEqual(m.log.slice(-2), ['parar', 'evento:subagente.encerrado']);
  const ultimo = m.eventos.at(-1);
  assert.equal(ultimo?.tipo === 'subagente.encerrado' && ultimo.motivo, 'terminal');
  m.central.receber(inicio({ agentId: 'a3' }));
  assert.equal(m.leitores.length, 1);
  m.central.encerrarTerminal('t1');
  assert.equal(m.eventos.length, 2);
});

test('transcript fora da raiz é descartado sem evento', () => {
  const m = montar();
  m.central.receber(inicio({ transcriptPath: `C:\\outro\\lugar\\${ini.session_id}.jsonl` }));
  assert.deepEqual(m.eventos, []);
  assert.equal(m.descartes.length, 1);
});

test('parar desliga todos os leitores sem emitir eventos', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.parar();
  assert.equal(m.log.at(-1), 'parar');
  assert.equal(m.eventos.length, 1);
  assert.deepEqual(m.central.listarAtivos(), []);
});
```
Run: `node --test --test-force-exit test/central.test.ts` → FAIL (módulo não existe).

- [ ] **Step 2: implementação**

`src/main/subagentes/central.ts`:
```ts
import type { DadosSubagente, Evento, SubagenteAtivo } from '../../shared/eventos.ts';
import { LeitorTranscript, type Leitor, type OpcoesLeitor } from './leitor-transcript.ts';
import type { SinalSubagente } from './sinais.ts';
import { caminhoTranscriptSubagente } from './transcript.ts';

// Transforma sinais (fila de hooks ou pasta subagents/) em eventos e texto para o renderer.
// Ordem garantida: iniciado → dados… → encerrado, um de cada por agente.
export interface OpcoesCentral {
  raizProjetos: string;
  aoEvento: (e: Evento) => void;
  aoDados: (d: DadosSubagente) => void;
  aoDescartar?: (motivo: string) => void;
  criarLeitor?: (o: OpcoesLeitor) => Leitor;
  intervaloLeitorMs?: number;
  agora?: () => number;
  plataforma?: NodeJS.Platform;
}

interface Ativo { info: SubagenteAtivo; leitor: Leitor }

const LIMITE_TEXTO = 200 * 1024;

export class CentralSubagentes {
  private readonly o: OpcoesCentral;
  private readonly ativos = new Map<string, Ativo>();
  private readonly finalizados = new Set<string>();
  private readonly terminaisEncerrados = new Set<string>();

  constructor(o: OpcoesCentral) { this.o = o; }

  receber(s: SinalSubagente): void {
    if (this.terminaisEncerrados.has(s.terminalId)) return;
    if (s.tipo === 'inicio') this.iniciar(s);
    else if (s.tipo === 'fim') this.terminarAgente(s.terminalId, s.agentId);
    else {
      for (const a of [...this.ativos.values()]) {
        if (a.info.terminalId === s.terminalId && a.info.sessionId === s.sessionId) this.fechar(a, 'sessao', true);
      }
    }
  }

  encerrarTerminal(terminalId: string): void {
    if (this.terminaisEncerrados.has(terminalId)) return;
    this.terminaisEncerrados.add(terminalId);
    for (const a of [...this.ativos.values()]) if (a.info.terminalId === terminalId) this.fechar(a, 'terminal', false);
    for (const k of [...this.finalizados]) if (k.startsWith(`${terminalId}|`)) this.finalizados.delete(k);
  }

  listarAtivos(): SubagenteAtivo[] {
    return [...this.ativos.values()].map((a) => ({ ...a.info }));
  }

  parar(): void {
    for (const a of this.ativos.values()) a.leitor.parar();
    this.ativos.clear();
  }

  private iniciar(s: Extract<SinalSubagente, { tipo: 'inicio' }>): void {
    const chave = `${s.terminalId}|${s.agentId}`;
    if (this.ativos.has(chave) || this.finalizados.has(chave)) return;
    const arquivo = caminhoTranscriptSubagente(s.transcriptPath, s.sessionId, s.agentId, this.o.raizProjetos, this.o.plataforma ?? process.platform);
    if (!arquivo) { this.o.aoDescartar?.('transcript fora da pasta de projetos do Claude'); return; }
    const info: SubagenteAtivo = { terminalId: s.terminalId, sessionId: s.sessionId, agentId: s.agentId, agentType: s.agentType, texto: '', iniciadoEm: s.ts };
    const opcoes: OpcoesLeitor = {
      arquivo,
      intervaloMs: this.o.intervaloLeitorMs,
      aoTexto: (texto) => {
        if (info.texto.length < LIMITE_TEXTO) info.texto += texto;
        this.o.aoDados({ terminalId: s.terminalId, agentId: s.agentId, texto });
      },
    };
    const leitor = this.o.criarLeitor ? this.o.criarLeitor(opcoes) : new LeitorTranscript(opcoes);
    this.ativos.set(chave, { info, leitor });
    this.o.aoEvento({
      tipo: 'subagente.iniciado', terminalId: s.terminalId, sessionId: s.sessionId, agentId: s.agentId,
      agentType: s.agentType, transcriptPath: arquivo, ts: s.ts,
    });
    leitor.iniciar();
  }

  private terminarAgente(terminalId: string, agentId: string): void {
    const chave = `${terminalId}|${agentId}`;
    const a = this.ativos.get(chave);
    if (!a) { this.finalizados.add(chave); return; }
    this.fechar(a, 'fim', true);
  }

  private fechar(a: Ativo, motivo: 'fim' | 'sessao' | 'terminal', lerResto: boolean): void {
    const chave = `${a.info.terminalId}|${a.info.agentId}`;
    if (lerResto) a.leitor.finalizar(); else a.leitor.parar();
    this.ativos.delete(chave);
    this.finalizados.add(chave);
    this.o.aoEvento({ tipo: 'subagente.encerrado', terminalId: a.info.terminalId, agentId: a.info.agentId, motivo, ts: (this.o.agora ?? Date.now)() });
  }
}
```

- [ ] **Step 3: testes passam**

Run: `node --test --test-force-exit test/central.test.ts` → `ℹ pass 8`. Depois `npm test`, `npm run typecheck`, `npm run build`.

- [ ] **Step 4: Commit**

```bash
git add src/main/subagentes/central.ts test/central.test.ts
git commit -m "feat: central que liga sinais de subagente a eventos e texto" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Opções de lançamento no `GerenciadorPty` (comum aos dois caminhos)

**Files:**
- Modify: `src/main/pty-manager.ts`
- Test: `test/pty-extras.test.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces:
  ```ts
  export interface ExtrasLancamento { args: string[]; env: Record<string, string> }
  export interface ContextoLancamento { terminalId: string; comando: string; cwd: string }
  export interface OpcoesGerenciador {
    spawn?: typeof nodePty.spawn;
    resolverComando?: (tipo: TipoCli) => string | null;
    extrasClaude?: (ctx: ContextoLancamento) => ExtrasLancamento | null;   // só para tipo 'claude'
    aoTerminalEncerrado?: (id: string) => void;                            // uma vez por terminal: saiu, foi fechado ou não iniciou
  }
  ```
  Se `extrasClaude` lança ou devolve null, o Claude abre exatamente como hoje (sem argumentos extras).

- [ ] **Step 1: testes que falham**

`test/pty-extras.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import type { IPty } from '@lydell/node-pty';
import { GerenciadorPty, type ContextoLancamento, type ExtrasLancamento } from '../src/main/pty-manager.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

function ptyFalso() {
  let aoSair: ((e: { exitCode: number }) => void) | null = null;
  const pty = {
    onData() { return { dispose() {} }; },
    onExit(cb: (e: { exitCode: number }) => void) { aoSair = cb; return { dispose() {} }; },
    write() {}, resize() {},
    kill() { setImmediate(() => aoSair?.({ exitCode: 0 })); },
  };
  return { pty: pty as unknown as IPty, sair: () => aoSair?.({ exitCode: 0 }) };
}

function montar(
  extras: ((c: ContextoLancamento) => ExtrasLancamento | null) | undefined,
  resolver: (t: TipoCli) => string | null = (t) => (t === 'comum' ? 'cmd.exe' : `${t}.cmd`),
) {
  const chamadas: { arquivo: string; args: string[]; env: Record<string, string | undefined> }[] = [];
  const encerrados: string[] = [];
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const g = new GerenciadorPty(() => {}, () => {}, {
    resolverComando: resolver,
    spawn: ((arquivo: string, args: string[], opcoes: { env?: Record<string, string | undefined> }) => {
      chamadas.push({ arquivo, args, env: opcoes.env ?? {} });
      const f = ptyFalso();
      falsos.push(f);
      return f.pty;
    }) as never,
    extrasClaude: extras,
    aoTerminalEncerrado: (id) => { encerrados.push(id); },
  });
  return { g, chamadas, encerrados, falsos };
}
const criar = (g: GerenciadorPty, id: string, tipo: TipoCli) => g.criar({ id, tipo, cwd: tmpdir(), cols: 80, rows: 24 });
const ciclo = () => new Promise((r) => setImmediate(r));

test('só o claude recebe argumentos e variáveis extras, com o contexto do lançamento', () => {
  const ctxs: ContextoLancamento[] = [];
  const m = montar((c) => { ctxs.push(c); return { args: ['--settings', 'C:/x y/s.json'], env: { TERMINAL_IA_TERMINAL_ID: c.terminalId } }; });
  try {
    criar(m.g, 'c1', 'claude');
    criar(m.g, 'x1', 'codex');
    criar(m.g, 'p1', 'comum');
    assert.deepEqual(ctxs, [{ terminalId: 'c1', comando: 'claude.cmd', cwd: tmpdir() }]);
    assert.deepEqual(m.chamadas.map((c) => c.args), [['--settings', 'C:/x y/s.json'], [], []]);
    assert.equal(m.chamadas[0]!.env.TERMINAL_IA_TERMINAL_ID, 'c1');
    assert.equal(m.chamadas[1]!.env.TERMINAL_IA_TERMINAL_ID, process.env.TERMINAL_IA_TERMINAL_ID);
  } finally { m.g.encerrarTodos(); }
});

test('extras nulos ou com erro: o Claude abre como antes', () => {
  for (const extras of [() => null, () => { throw new Error('x'); }]) {
    const m = montar(extras as () => ExtrasLancamento | null);
    try {
      criar(m.g, 'c1', 'claude');
      assert.deepEqual(m.chamadas.map((c) => c.args), [[]]);
    } finally { m.g.encerrarTodos(); }
  }
});

test('aoTerminalEncerrado: uma vez quando o processo sai sozinho, mesmo se fechar depois', () => {
  const m = montar(undefined);
  criar(m.g, 'a', 'claude');
  m.falsos[0]!.sair();
  assert.deepEqual(m.encerrados, ['a']);
  m.g.fechar('a');
  assert.deepEqual(m.encerrados, ['a']);
});

test('aoTerminalEncerrado: uma vez ao fechar (a saída do processo depois não repete) e ao falhar', async () => {
  const m = montar(undefined);
  criar(m.g, 'a', 'comum');
  m.g.fechar('a');
  assert.deepEqual(m.encerrados, ['a']);
  await ciclo();
  await ciclo();
  assert.deepEqual(m.encerrados, ['a']);
  const f = montar(undefined, () => null);
  criar(f.g, 'b', 'claude');
  assert.deepEqual(f.encerrados, ['b']);
  f.g.encerrarTodos();
  assert.deepEqual(f.encerrados, ['b']);
});

test('erro no aoTerminalEncerrado não impede fechar', () => {
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const g = new GerenciadorPty(() => {}, () => {}, {
    resolverComando: () => 'cmd.exe',
    spawn: (() => { const f = ptyFalso(); falsos.push(f); return f.pty; }) as never,
    aoTerminalEncerrado: () => { throw new Error('x'); },
  });
  criar(g, 'a', 'comum');
  g.fechar('a');
  assert.equal(g.quantosVivos(), 0);
});
```
Run: `node --test --test-force-exit test/pty-extras.test.ts` → FAIL (tipos/opções não existem; encerrados vazio).

- [ ] **Step 2: implementação em `src/main/pty-manager.ts`**

1. Em `Entrada`, acrescente o campo:
```ts
  /** aoTerminalEncerrado já chamado para este terminal. */
  avisouFim: boolean;
```
2. Troque `OpcoesGerenciador` por:
```ts
/** Argumentos e variáveis a mais para lançar o Claude (painéis de subagente; ver src/main/subagentes/servico.ts). */
export interface ExtrasLancamento { args: string[]; env: Record<string, string> }
export interface ContextoLancamento { terminalId: string; comando: string; cwd: string }

/** Pontos de injeção para testes (sem processo real) e para os painéis de subagente. */
export interface OpcoesGerenciador {
  spawn?: typeof nodePty.spawn;
  resolverComando?: (tipo: TipoCli) => string | null;
  /** Só para tipo 'claude'. Null ou erro: abre sem extras. */
  extrasClaude?: (ctx: ContextoLancamento) => ExtrasLancamento | null;
  /** Uma vez por terminal: o processo saiu, o app fechou ou ele não iniciou. */
  aoTerminalEncerrado?: (id: string) => void;
}
```
3. Na classe, campos e construtor:
```ts
  private extrasClaude: ((ctx: ContextoLancamento) => ExtrasLancamento | null) | undefined;
  private aoTerminalEncerrado: ((id: string) => void) | undefined;
```
e, no fim do construtor:
```ts
    this.extrasClaude = opcoes.extrasClaude;
    this.aoTerminalEncerrado = opcoes.aoTerminalEncerrado;
```
4. Método novo (ao lado de `emitirEstado`):
```ts
  private avisarFim(id: string, e: Entrada): void {
    if (e.avisouFim) return;
    e.avisouFim = true;
    try { this.aoTerminalEncerrado?.(id); } catch { /* callback nunca derruba o main */ }
  }
```
5. Em `falhar`, depois de `this.pararMonitores(e);`: `this.avisarFim(id, e);`
6. Em `criar`: no objeto `Entrada`, acrescente `avisouFim: false`; troque a linha do `spawn` por:
```ts
      let args: string[] = [];
      if (o.tipo === 'claude' && this.extrasClaude) {
        try {
          const extras = this.extrasClaude({ terminalId: o.id, comando, cwd: o.cwd });
          if (extras) { args = extras.args; Object.assign(env, extras.env); }
        } catch {
          args = []; // painéis de subagente são opcionais: o Claude abre normalmente
        }
      }
      pty = this.spawn(comando, args, { name: 'xterm-256color', cwd: o.cwd, cols: t.cols, rows: t.rows, env });
```
7. Em `onExit`, depois de `this.pararMonitores(e);`: `this.avisarFim(o.id, e);` (antes do `if (e.fechado) return;`).
8. Em `fechar`, depois de `this.pararMonitores(e);`: `this.avisarFim(id, e);`

- [ ] **Step 3: testes passam**

Run: `node --test --test-force-exit test/pty-extras.test.ts test/pty-ciclo.test.ts` → sem falhas. Depois `npm test`, `npm run typecheck`, `npm run build`.

- [ ] **Step 4: Commit**

```bash
git add src/main/pty-manager.ts test/pty-extras.test.ts
git commit -m "feat: argumentos extras para o Claude e aviso único de fim do terminal" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Serviço de subagentes (hooks) e ponta a ponta com "claude de mentira" (caminho HOOKS)

**Files:**
- Create: `src/main/subagentes/servico.ts`, `test/fixtures/subagente/claude-falso.cjs`
- Test: `test/servico-subagentes.test.ts`, `test/subagente-ponta-a-ponta.test.ts`

**Interfaces:**
- Consumes: `prepararHooks`, `VAR_TERMINAL` (Task 3); `ObservadorFila` (Task 4); `CentralSubagentes` (Task 6); `ExtrasLancamento`, `ContextoLancamento`, `OpcoesGerenciador` (Task 7); linha `Shim .cmd:` de `docs/superpowers/subagentes-verificacao.md` (Task 1).
- Produces (`ServicoSubagentes` é igual na Task B2):
  ```ts
  export interface OpcoesServico {
    pastaUserData: string; fonteHook: string; raizProjetos: string; nodeDisponivel: boolean;
    aoEvento: (e: Evento) => void; aoDados: (d: DadosSubagente) => void;
    intervaloFilaMs?: number; intervaloLeitorMs?: number; shimAceitaArgumentos?: boolean; log?: (m: string) => void;
  }
  export interface ServicoSubagentes {
    extrasClaude(ctx: ContextoLancamento): ExtrasLancamento | null;   // passar direto a OpcoesGerenciador.extrasClaude
    aoTerminalEncerrado(id: string): void;                            // passar direto a OpcoesGerenciador.aoTerminalEncerrado
    estado(): EstadoSubagentes;
    parar(): void;
  }
  export const SHIM_ACEITA_ARGUMENTOS: boolean;   // true se `Shim .cmd: PASSA` na verificação; senão false
  export function criarServicoSubagentes(o: OpcoesServico): ServicoSubagentes;
  ```
  (Os métodos não usam `this`: podem ser passados soltos.)

- [ ] **Step 1: "claude de mentira"**

`test/fixtures/subagente/claude-falso.cjs`:
```js
'use strict';
// Simula o Claude Code para o teste ponta a ponta (Task 8): lê --settings, roda os hooks configurados como o
// Claude faz (shell, JSON no stdin) e escreve um transcript de subagente aos poucos, com as linhas reais
// anonimizadas. Pasta de projetos: FAKE_RAIZ_PROJETOS (nunca o ~/.claude real).
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const settings = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8'));
const raiz = process.env.FAKE_RAIZ_PROJETOS;
const fx = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, n), 'utf8'));
const inicio = fx('hook-subagent-start.json');
const sid = inicio.session_id;
const agente = inicio.agent_id;
const pastaProjeto = path.join(raiz, 'C--dev-projeto-demo');
const transcriptPai = path.join(pastaProjeto, `${sid}.jsonl`);
const pastaSub = path.join(pastaProjeto, sid, 'subagents');
const transcriptSub = path.join(pastaSub, `agent-${agente}.jsonl`);
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function hook(evento, fixture) {
  const payload = { ...fx(fixture), transcript_path: transcriptPai, cwd: process.cwd() };
  if (payload.agent_transcript_path) payload.agent_transcript_path = transcriptSub;
  const cmd = settings.hooks[evento][0].hooks[0].command;
  const r = spawnSync(cmd, { shell: true, input: JSON.stringify(payload), encoding: 'utf8' });
  process.stdout.write(`hook ${evento}: ${r.status}\r\n`);
}

process.stdout.write('claude falso\r\n');
fs.mkdirSync(pastaSub, { recursive: true });
fs.writeFileSync(transcriptPai, '');
hook('SessionStart', 'hook-session-start.json');
const linhas = fs.readFileSync(path.join(__dirname, 'transcript-agente.jsonl'), 'utf8').split('\n').filter(Boolean);
fs.writeFileSync(transcriptSub, linhas.slice(0, 2).join('\n') + '\n'); // o 1º bloco chega antes do hook
dormir(50);
hook('SubagentStart', 'hook-subagent-start.json');
for (let i = 2; i < linhas.length; i += 5) {
  dormir(150);
  fs.appendFileSync(transcriptSub, linhas.slice(i, i + 5).join('\n') + '\n');
}
hook('SubagentStop', 'hook-subagent-stop.json');
fs.writeFileSync(path.join(pastaSub, `agent-${agente}.meta.json`), JSON.stringify({ agentType: inicio.agent_type, finished: true }));
hook('SessionEnd', 'hook-session-end.json');
process.stdout.write('fim\r\n');
```

- [ ] **Step 2: testes que falham**

`test/servico-subagentes.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarServicoSubagentes, type OpcoesServico } from '../src/main/subagentes/servico.ts';
import type { DadosSubagente, Evento } from '../src/shared/eventos.ts';

const FONTE = fileURLToPath(new URL('../src/main/subagentes/hook.cjs', import.meta.url));
const ini = JSON.parse(readFileSync(new URL('./fixtures/subagente/hook-subagent-start.json', import.meta.url), 'utf8'));
const esperar = async (cond: () => boolean, ms = 3000) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};
function montar(extra: Partial<OpcoesServico> = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'servico com espaco '));
  const raiz = join(tmp, 'claude', 'projects');
  const eventos: Evento[] = [];
  const dados: DadosSubagente[] = [];
  const servico = criarServicoSubagentes({
    pastaUserData: join(tmp, 'dados'), fonteHook: FONTE, raizProjetos: raiz, nodeDisponivel: true,
    aoEvento: (e) => eventos.push(e), aoDados: (d) => dados.push(d), intervaloFilaMs: 20, intervaloLeitorMs: 20, ...extra,
  });
  return { tmp, raiz, eventos, dados, servico, limpar: () => { servico.parar(); rmSync(tmp, { recursive: true, force: true }); } };
}

test('extrasClaude passa --settings e o id do terminal no ambiente', () => {
  const m = montar();
  try {
    assert.deepEqual(m.servico.extrasClaude({ terminalId: 't1', comando: 'C:\\x\\claude.exe', cwd: m.tmp }), {
      args: ['--settings', join(m.tmp, 'dados', 'hooks', 'claude-settings.json')],
      env: { TERMINAL_IA_TERMINAL_ID: 't1' },
    });
    assert.deepEqual(m.servico.estado(), { disponivel: true, motivo: null, ativos: [] });
  } finally { m.limpar(); }
});

test('linha na fila abre o subagente; fim do terminal fecha com motivo terminal e apaga a fila', async () => {
  const m = montar();
  try {
    const fila = join(m.tmp, 'dados', 'hooks', 'fila', 't1.jsonl');
    const linha = { evento: 'SubagentStart', ts: 5, ...ini, transcript_path: join(m.raiz, 'C--dev-projeto-demo', `${ini.session_id}.jsonl`) };
    appendFileSync(fila, JSON.stringify(linha) + '\n');
    await esperar(() => m.eventos.length > 0);
    assert.equal(m.eventos[0]!.tipo, 'subagente.iniciado');
    assert.equal(m.servico.estado().ativos.length, 1);
    m.servico.aoTerminalEncerrado('t1');
    const ultimo = m.eventos.at(-1)!;
    assert.equal(ultimo.tipo === 'subagente.encerrado' && ultimo.motivo, 'terminal');
    assert.equal(existsSync(fila), false);
  } finally { m.limpar(); }
});

test('sem node no PATH: indisponível com motivo e o Claude abre sem extras', () => {
  const m = montar({ nodeDisponivel: false });
  try {
    const e = m.servico.estado();
    assert.equal(e.disponivel, false);
    assert.match(e.motivo ?? '', /Node\.js/);
    assert.equal(m.servico.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: m.tmp }), null);
  } finally { m.limpar(); }
});

test('shim que não repassa argumentos: .cmd fica sem extras e indisponível; .exe funciona', () => {
  const m = montar({ shimAceitaArgumentos: false });
  try {
    assert.notEqual(m.servico.extrasClaude({ terminalId: 't1', comando: 'C:\\x\\claude.exe', cwd: m.tmp }), null);
    assert.equal(m.servico.extrasClaude({ terminalId: 't2', comando: 'C:\\x\\claude.cmd', cwd: m.tmp }), null);
    assert.equal(m.servico.estado().disponivel, false);
  } finally { m.limpar(); }
});
```
`test/subagente-ponta-a-ponta.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GerenciadorPty } from '../src/main/pty-manager.ts';
import { criarServicoSubagentes } from '../src/main/subagentes/servico.ts';
import { formatarLinhaTranscript } from '../src/main/subagentes/transcript.ts';
import type { Evento } from '../src/shared/eventos.ts';

// Caminho completo no Windows: PTY real → shim claude.cmd → --settings → hooks → fila → central → leitor.
// Usa uma pasta de projetos temporária; o ~/.claude real não é tocado.
const FX = fileURLToPath(new URL('./fixtures/subagente/', import.meta.url));
const esperar = async (cond: () => boolean, ms: number) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 20)); }
};

test('subagente do Claude abre, mostra o transcript e fecha sozinho', { skip: process.platform !== 'win32', timeout: 40000 }, async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ponta a ponta '));
  const raiz = join(tmp, 'claude', 'projects');
  const bin = join(tmp, 'bin com espaco');
  mkdirSync(bin, { recursive: true });
  const shim = join(bin, 'claude.cmd');
  writeFileSync(shim, `@echo off\r\nnode "${join(FX, 'claude-falso.cjs')}" %*\r\n`);
  const eventos: Evento[] = [];
  const ordem: string[] = [];
  let texto = '';
  const servico = criarServicoSubagentes({
    pastaUserData: join(tmp, 'dados'), fonteHook: fileURLToPath(new URL('../src/main/subagentes/hook.cjs', import.meta.url)),
    raizProjetos: raiz, nodeDisponivel: true, intervaloFilaMs: 50, intervaloLeitorMs: 50,
    aoEvento: (e) => { eventos.push(e); if (e.tipo.startsWith('subagente.')) ordem.push(e.tipo); },
    aoDados: (d) => { ordem.push('dados'); texto += d.texto; },
  });
  const saida: string[] = [];
  const g = new GerenciadorPty((e) => eventos.push(e), (_id, d) => saida.push(d), {
    resolverComando: () => shim, extrasClaude: servico.extrasClaude, aoTerminalEncerrado: servico.aoTerminalEncerrado,
  });
  const antes = process.env.FAKE_RAIZ_PROJETOS;
  process.env.FAKE_RAIZ_PROJETOS = raiz;
  try {
    g.criar({ id: 't-e2e', tipo: 'claude', cwd: tmp, cols: 120, rows: 30 });
    await esperar(() => eventos.some((e) => e.tipo === 'terminal.estado' && e.estado === 'encerrado'), 30000);
    const sub = eventos.filter((e) => e.tipo === 'subagente.iniciado' || e.tipo === 'subagente.encerrado');
    assert.deepEqual(sub.map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado'], saida.join(''));
    const fim = sub[1]!;
    assert.equal(fim.tipo === 'subagente.encerrado' && fim.motivo, 'fim');
    assert.equal(ordem[0], 'subagente.iniciado');
    assert.equal(ordem.at(-1), 'subagente.encerrado');
    const esperado = readFileSync(join(FX, 'transcript-agente.jsonl'), 'utf8').split('\n').map(formatarLinhaTranscript).join('');
    assert.equal(texto, esperado);
    assert.doesNotMatch(texto, /system-reminder/);
    assert.equal(existsSync(join(tmp, 'dados', 'hooks', 'fila', 't-e2e.jsonl')), false, 'fila apagada ao fim do terminal');
  } finally {
    g.encerrarTodos();
    servico.parar();
    if (antes === undefined) delete process.env.FAKE_RAIZ_PROJETOS; else process.env.FAKE_RAIZ_PROJETOS = antes;
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
```
Run: `node --test --test-force-exit test/servico-subagentes.test.ts test/subagente-ponta-a-ponta.test.ts` → FAIL (módulo não existe).

- [ ] **Step 3: `src/main/subagentes/servico.ts`**

Leia `docs/superpowers/subagentes-verificacao.md`: `SHIM_ACEITA_ARGUMENTOS = true` se a linha for `Shim .cmd: PASSA`; `false` se `FALHA`.
```ts
import path from 'node:path';
import type { DadosSubagente, EstadoSubagentes, Evento } from '../../shared/eventos.ts';
import type { ContextoLancamento, ExtrasLancamento } from '../pty-manager.ts';
import { CentralSubagentes } from './central.ts';
import { ObservadorFila } from './fila.ts';
import { prepararHooks, VAR_TERMINAL } from './hooks-config.ts';

// Painéis de subagente por hooks: prepara <userData>/hooks/, passa --settings a cada Claude aberto pelo app,
// lê a fila e entrega eventos/texto. Nada em ~/.claude é criado ou alterado.
export interface OpcoesServico {
  pastaUserData: string;
  fonteHook: string;
  raizProjetos: string;
  nodeDisponivel: boolean;
  aoEvento: (e: Evento) => void;
  aoDados: (d: DadosSubagente) => void;
  intervaloFilaMs?: number;
  intervaloLeitorMs?: number;
  shimAceitaArgumentos?: boolean;
  log?: (m: string) => void;
}
export interface ServicoSubagentes {
  extrasClaude(ctx: ContextoLancamento): ExtrasLancamento | null;
  aoTerminalEncerrado(id: string): void;
  estado(): EstadoSubagentes;
  parar(): void;
}

/** Verificação 2 (docs/superpowers/subagentes-verificacao.md): o shim .cmd repassa --settings com espaço? */
export const SHIM_ACEITA_ARGUMENTOS = true;

export function criarServicoSubagentes(o: OpcoesServico): ServicoSubagentes {
  const log = o.log ?? (() => {});
  const shimOk = o.shimAceitaArgumentos ?? SHIM_ACEITA_ARGUMENTOS;
  const central = new CentralSubagentes({
    raizProjetos: o.raizProjetos, aoEvento: o.aoEvento, aoDados: o.aoDados, intervaloLeitorMs: o.intervaloLeitorMs,
    aoDescartar: (m) => log(`sinal descartado: ${m}`),
  });
  const hooks = prepararHooks({ pastaUserData: o.pastaUserData, fonteHook: o.fonteHook, nodeDisponivel: o.nodeDisponivel });
  let motivo: string | null = hooks.ok ? null : hooks.motivo;
  let fila: ObservadorFila | null = null;
  if (hooks.ok) {
    try {
      fila = new ObservadorFila({
        pasta: hooks.pastaFila, intervaloMs: o.intervaloFilaMs, aoSinal: (s) => central.receber(s),
        aoDescartar: (m) => log(`linha da fila descartada: ${m}`),
      });
      fila.iniciar();
    } catch (e) {
      fila = null;
      motivo = `Não foi possível observar a fila de hooks: ${(e as Error).message}`;
    }
  }
  if (motivo) log(`painéis de subagente indisponíveis: ${motivo}`);

  return {
    extrasClaude(ctx) {
      if (!hooks.ok || !fila) return null;
      const ext = path.extname(ctx.comando).toLowerCase();
      if (!shimOk && (ext === '.cmd' || ext === '.bat')) {
        motivo = 'O Claude instalado (atalho .cmd) não aceita argumentos com espaço.';
        return null;
      }
      return { args: ['--settings', hooks.arquivoSettings], env: { [VAR_TERMINAL]: ctx.terminalId } };
    },
    aoTerminalEncerrado(id) {
      // O fim do subagente pode ter chegado agora mesmo: lê antes de encerrar como "terminal".
      fila?.varrerAgora();
      central.encerrarTerminal(id);
      fila?.esquecerTerminal(id);
    },
    estado() {
      return { disponivel: motivo === null, motivo, ativos: central.listarAtivos() };
    },
    parar() {
      fila?.parar();
      central.parar();
    },
  };
}
```

- [ ] **Step 4: testes passam**

Run: `node --test --test-force-exit test/servico-subagentes.test.ts` → `ℹ pass 4`; `node --test --test-force-exit test/subagente-ponta-a-ponta.test.ts` → `ℹ pass 1` (~5 s no Windows). Depois `npm test`, `npm run typecheck`, `npm run build`.

- [ ] **Step 5: Commit**

```bash
git add src/main/subagentes/servico.ts test/fixtures/subagente/claude-falso.cjs test/servico-subagentes.test.ts test/subagente-ponta-a-ponta.test.ts
git commit -m "feat: serviço de subagentes por hooks com teste ponta a ponta" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: IPC, preload, Api, ligação no `main.ts` e build (comum aos dois caminhos)

**Files:**
- Create: `src/main/subagentes/resposta.ts`
- Modify: `src/shared/api.ts`, `src/main/ipc.ts`, `src/preload/preload.ts`, `src/main/main.ts`, `scripts/build.mjs` (só HOOKS), `test/esqueleto.test.ts` (só HOOKS)
- Test: `test/resposta-subagentes.test.ts`

**Interfaces:**
- Consumes: `criarServicoSubagentes`, `ServicoSubagentes` (Task 8 ou B2); `raizProjetosClaude` (Task 5); `dadosSubagenteValidos`, `DadosSubagente`, `EstadoSubagentes` (Task 2); `acharNoPath` (existente).
- Produces:
  ```ts
  // src/shared/api.ts (Api)
  subagentes: { estado(): Promise<Resp<EstadoSubagentes>> };
  aoDadosSubagente(cb: (d: DadosSubagente) => void): () => void;
  // src/main/subagentes/resposta.ts
  export interface FonteEstado { estado(): EstadoSubagentes }
  export function responderEstadoSubagentes(fonte: FonteEstado | null, args: unknown[]): Resp<EstadoSubagentes>;
  // src/main/ipc.ts
  export function registrarIpc(banco: Banco, gerenciador: GerenciadorPty, janela: () => BrowserWindow | null, subagentes: FonteEstado | null): void;
  // criarCallbacks(...) também devolve aoDadosSubagente: (d: DadosSubagente) => void
  ```
  Canais novos: `subagentes:estado` (invoke, sem argumentos) e `subagente:dados` (main → renderer, um objeto `DadosSubagente`). `subagente.iniciado`/`subagente.encerrado` vão pelo canal `evento` existente. O Electron entrega as mensagens do main ao renderer em ordem, também entre canais: o renderer recebe todo dado antes do `encerrado`.

- [ ] **Step 1: teste que falha**

`test/resposta-subagentes.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { responderEstadoSubagentes } from '../src/main/subagentes/resposta.ts';

test('subagentes:estado não aceita argumentos', () => {
  const fonte = { estado: () => ({ disponivel: true, motivo: null, ativos: [] }) };
  assert.deepEqual(responderEstadoSubagentes(fonte, ['C:\\x']), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(responderEstadoSubagentes(fonte, []), { ok: true, dados: { disponivel: true, motivo: null, ativos: [] } });
});

test('sem serviço: indisponível; serviço com erro: falha sem lançar', () => {
  const r = responderEstadoSubagentes(null, []);
  assert.equal(r.ok && r.dados.disponivel, false);
  assert.deepEqual(responderEstadoSubagentes({ estado: () => { throw new Error('x'); } }, []), { ok: false, erro: 'Não foi possível ler os subagentes.' });
});
```
Run: `node --test --test-force-exit test/resposta-subagentes.test.ts` → FAIL.

- [ ] **Step 2: `src/main/subagentes/resposta.ts`**

```ts
import type { Resp } from '../../shared/api.ts';
import type { EstadoSubagentes } from '../../shared/eventos.ts';

export interface FonteEstado { estado(): EstadoSubagentes }

/** Canal subagentes:estado. Sem argumentos: nenhum caminho ou id vem do renderer. */
export function responderEstadoSubagentes(fonte: FonteEstado | null, args: unknown[]): Resp<EstadoSubagentes> {
  if (args.length > 0) return { ok: false, erro: 'Pedido inválido.' };
  if (!fonte) return { ok: true, dados: { disponivel: false, motivo: 'Painéis de subagente não iniciados.', ativos: [] } };
  try {
    return { ok: true, dados: fonte.estado() };
  } catch {
    return { ok: false, erro: 'Não foi possível ler os subagentes.' };
  }
}
```

- [ ] **Step 3: Api, ipc e preload**

`src/shared/api.ts`: importe `DadosSubagente, EstadoSubagentes` de `./eventos.ts` e acrescente à interface `Api`:
```ts
  subagentes: { /** Disponibilidade dos painéis e subagentes em andamento (reidrata a tela). */ estado(): Promise<Resp<EstadoSubagentes>> };
  /** Texto novo do transcript de um subagente; sempre chega antes do evento subagente.encerrado. */
  aoDadosSubagente(cb: (d: DadosSubagente) => void): () => void;
```
`src/main/ipc.ts`:
```ts
import { dadosSubagenteValidos, TIPOS_CLI } from '../shared/eventos.ts';
import type { DadosSubagente, Evento, TipoCli } from '../shared/eventos.ts';
import { responderEstadoSubagentes, type FonteEstado } from './subagentes/resposta.ts';
```
Assinatura: `export function registrarIpc(banco: Banco, gerenciador: GerenciadorPty, janela: () => BrowserWindow | null, subagentes: FonteEstado | null): void {`. Acrescente, junto dos outros handlers:
```ts
  ipcMain.handle('subagentes:estado', (_e, ...args: unknown[]) => responderEstadoSubagentes(subagentes, args));
```
Em `criarCallbacks`, no objeto devolvido:
```ts
    aoDadosSubagente: (d: DadosSubagente) => { if (dadosSubagenteValidos(d)) enviar('subagente:dados', d); },
```
`src/preload/preload.ts`: importe `dadosSubagenteValidos` de `'../shared/eventos.ts'` e acrescente a `api`:
```ts
  subagentes: { estado: () => ipcRenderer.invoke('subagentes:estado') },
  aoDadosSubagente: (cb) => {
    const h = (_e: unknown, d: unknown) => { if (dadosSubagenteValidos(d)) cb(d); };
    ipcRenderer.on('subagente:dados', h);
    return () => { ipcRenderer.removeListener('subagente:dados', h); };
  },
```

- [ ] **Step 4: ligação no `main.ts`**

Imports novos:
```ts
import { homedir } from 'node:os';
import { acharNoPath } from './clis.ts';
import { criarServicoSubagentes, type ServicoSubagentes } from './subagentes/servico.ts';
import { raizProjetosClaude } from './subagentes/transcript.ts';
```
Ao lado de `let gerenciador…`: `let subagentes: ServicoSubagentes | null = null;`. No `whenReady`, troque as linhas de `const cb = …` até `registrarIpc(…)` por:
```ts
    const cb = criarCallbacks(banco, () => win);
    // Painéis de subagente do Claude: se algo faltar (ex.: node fora do PATH), o app segue sem eles.
    const sub = criarServicoSubagentes({
      pastaUserData: app.getPath('userData'), fonteHook: path.join(__dirname, 'hook.cjs'),
      raizProjetos: raizProjetosClaude(process.env, homedir()),
      nodeDisponivel: acharNoPath('node', process.env, process.platform) !== null,
      aoEvento: cb.aoEvento, aoDados: cb.aoDadosSubagente, log: (m) => console.warn(`[subagentes] ${m}`),
    });
    subagentes = sub;
    const g = new GerenciadorPty(cb.aoEvento, cb.aoDados, { extrasClaude: sub.extrasClaude, aoTerminalEncerrado: sub.aoTerminalEncerrado });
    gerenciador = g;
    registrarIpc(banco, g, () => win, sub);
```
Plano B: sem o import de `acharNoPath`, e a chamada é só
```ts
    const sub = criarServicoSubagentes({
      raizProjetos: raizProjetosClaude(process.env, homedir()),
      aoEvento: cb.aoEvento, aoDados: cb.aoDadosSubagente, log: (m) => console.warn(`[subagentes] ${m}`),
    });
```
No `will-quit`, antes de `gerenciador?.encerrarTodos()`:
```ts
    try { subagentes?.parar(); } catch { /* ignora */ }
```

- [ ] **Step 5: build (só caminho HOOKS)**

`scripts/build.mjs`, depois do build do main:
```js
  cpSync(r('src/main/subagentes/hook.cjs'), r('dist/main/hook.cjs')); // copiado para <userData>/hooks/ ao iniciar
```
`test/esqueleto.test.ts`: importe `readFileSync` e acrescente ao teste:
```ts
  assert.equal(readFileSync('dist/main/hook.cjs', 'utf8'), readFileSync('src/main/subagentes/hook.cjs', 'utf8'));
```
(Plano B: pule este step; não existe `hook.cjs`.)

- [ ] **Step 6: verificar**

Run: `node --test --test-force-exit test/resposta-subagentes.test.ts test/esqueleto.test.ts` → sem falhas. `npm test`, `npm run typecheck`, `npm run build` → sem erros (o typecheck garante que `Api`, preload e ipc batem).

- [ ] **Step 7: Commit**

```bash
git add src/shared/api.ts src/main/ipc.ts src/main/main.ts src/main/subagentes/resposta.ts src/preload/preload.ts scripts/build.mjs test/esqueleto.test.ts test/resposta-subagentes.test.ts
git commit -m "feat: canais de subagente entre main e renderer e ligação no app" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(Plano B: `git add` sem `scripts/build.mjs` e `test/esqueleto.test.ts`.)

---

### Task 10: Lógica pura dos painéis no renderer (comum aos dois caminhos)

**Files:**
- Create: `src/renderer/telas/subagentes-logica.ts`
- Test: `test/subagentes-logica.test.ts`

**Interfaces:**
- Consumes: `layoutGrade`, `destinoF6` (existentes, só nos testes).
- Produces:
  ```ts
  export const MAX_SUBAGENTES_VISIVEIS = 4;
  export const PREFIXO_SUB = 'sub:';
  export const AVISO_SUBAGENTES_INDISPONIVEIS = 'Painéis de subagente indisponíveis';
  export const DICA_SUBAGENTE: string;
  export function idDoPainel(terminalId: string, agentId: string): string;   // 'sub:<terminalId>:<agentId>' (vai em data-terminal)
  export function ehPainelSub(id: string): boolean;
  // numero e tituloPai vêm de partesTitulo/tituloExibicao do terminal pai (src/shared/nome-terminal.ts)
  export function tituloSubagente(agentType: string, numero: string | null, tituloPai: string): { visivel: string; falado: string };
  export function anuncioSubagenteIniciado(agentType: string): string;
  export function textoIndisponivel(motivo: string | null): string;
  export interface SubOrdem { id: string; terminalId: string; iniciadoEm: number }
  export function ordenarSubagentes<T extends SubOrdem>(subs: T[]): T[];
  export function dividirSubagentes<T>(ordenados: T[], pagina: number, max?: number): { visiveis: T[]; ocultos: number; pagina: number; paginas: number };
  export function textoFaixaSubagentes(ocultos: number): string;
  export function rotuloFaixaSubagentes(ocultos: number, pagina: number, paginas: number): string;
  export function ordemNaGrade(cartoes: string[], subs: SubOrdem[]): string[];
  export function focoAposFecharSubagente(tinhaFoco: boolean, paiNaTela: boolean): 'pai' | 'novo' | null;
  ```

- [ ] **Step 1: testes que falham**

`test/subagentes-logica.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anuncioSubagenteIniciado, AVISO_SUBAGENTES_INDISPONIVEIS, dividirSubagentes, ehPainelSub, focoAposFecharSubagente, idDoPainel,
  MAX_SUBAGENTES_VISIVEIS, ordemNaGrade, ordenarSubagentes, rotuloFaixaSubagentes, textoFaixaSubagentes,
  textoIndisponivel, tituloSubagente,
} from '../src/renderer/telas/subagentes-logica.ts';
import { destinoF6, layoutGrade } from '../src/renderer/telas/terminais-logica.ts';

const sub = (id: string, terminalId: string, iniciadoEm: number) => ({ id, terminalId, iniciadoEm });

test('ids de painel não se confundem com terminais', () => {
  assert.equal(idDoPainel('t1', 'a1'), 'sub:t1:a1');
  assert.equal(ehPainelSub('sub:t1:a1'), true);
  assert.equal(ehPainelSub('3b51410b-cbf0-44db-afa0-9a01e6e5cf32'), false);
});

test('título do painel: "de #N" à vista e o título inteiro do pai para o leitor de tela', () => {
  assert.deepEqual(tituloSubagente('general-purpose', '2', '2 · Claude Code'), {
    visivel: 'Subagente · general-purpose · de #2', falado: 'Subagente general-purpose de 2 · Claude Code',
  });
  assert.equal(tituloSubagente('Explore', '3', '3 · revisor').falado, 'Subagente Explore de 3 · revisor');
  assert.equal(tituloSubagente('Explore', null, 'Meu terminal').visivel, 'Subagente · Explore');
});

test('textos ao usuário', () => {
  assert.equal(anuncioSubagenteIniciado('Explore'), 'Subagente Explore iniciado');
  assert.equal(textoIndisponivel(null), AVISO_SUBAGENTES_INDISPONIVEIS);
  assert.equal(textoIndisponivel('Node.js não encontrado no PATH.'), 'Painéis de subagente indisponíveis: Node.js não encontrado no PATH.');
  assert.equal(textoFaixaSubagentes(1), '+1 subagente');
  assert.equal(textoFaixaSubagentes(3), '+3 subagentes');
  assert.equal(rotuloFaixaSubagentes(1, 0, 2), 'Mostrar outros subagentes: 1 oculto (página 1 de 2)');
  assert.equal(rotuloFaixaSubagentes(5, 1, 3), 'Mostrar outros subagentes: 5 ocultos (página 2 de 3)');
});

test('ordem de início e, empatados, pelo id', () => {
  assert.deepEqual(ordenarSubagentes([sub('c', 't1', 5), sub('b', 't1', 2), sub('a', 't1', 5)]).map((s) => s.id), ['b', 'a', 'c']);
});

test('até 4 visíveis; o resto em páginas circulares', () => {
  const n = (q: number) => Array.from({ length: q }, (_, i) => i);
  assert.deepEqual(dividirSubagentes(n(0), 0), { visiveis: [], ocultos: 0, pagina: 0, paginas: 1 });
  assert.deepEqual(dividirSubagentes(n(4), 0), { visiveis: [0, 1, 2, 3], ocultos: 0, pagina: 0, paginas: 1 });
  assert.deepEqual(dividirSubagentes(n(6), 0), { visiveis: [0, 1, 2, 3], ocultos: 2, pagina: 0, paginas: 2 });
  assert.deepEqual(dividirSubagentes(n(6), 1), { visiveis: [4, 5], ocultos: 4, pagina: 1, paginas: 2 });
  assert.deepEqual(dividirSubagentes(n(6), 2).pagina, 0);
  assert.equal(dividirSubagentes(n(6), 1).visiveis.length <= MAX_SUBAGENTES_VISIVEIS, true);
  assert.deepEqual(dividirSubagentes(n(4), 1), { visiveis: [0, 1, 2, 3], ocultos: 0, pagina: 0, paginas: 1 }, 'página que deixou de existir');
});

test('cada subagente fica logo depois do seu Claude; sem o pai na grade, no fim', () => {
  const subs = [sub('s1', 't1', 1), sub('s2', 't2', 2), sub('s3', 't1', 3), sub('s4', 't9', 4)];
  assert.deepEqual(ordemNaGrade(['t1', 't2', 't3'], subs), ['t1', 's1', 's3', 't2', 's2', 't3', 's4']);
  assert.deepEqual(ordemNaGrade([], subs), ['s1', 's2', 's3', 's4']);
});

test('foco ao fechar: só muda se estava no painel; vai para o pai, senão Novo terminal', () => {
  assert.equal(focoAposFecharSubagente(false, true), null);
  assert.equal(focoAposFecharSubagente(true, true), 'pai');
  assert.equal(focoAposFecharSubagente(true, false), 'novo');
});

test('composição com a grade e o F6: um Claude com 3 subagentes ocupa 2x2, e o F6 passa pelos painéis', () => {
  const ordem = ordemNaGrade(['t1'], [sub('sub:t1:a', 't1', 1), sub('sub:t1:b', 't1', 2), sub('sub:t1:c', 't1', 3)]);
  assert.equal(layoutGrade(ordem.length).areas, '"a b" "c d"');
  const cartoes = ordem.map((id) => ({ id, recolhido: false }));
  assert.deepEqual(destinoF6(cartoes, { tipo: 'xterm', id: 't1' }, false), { tipo: 'cab', id: 'sub:t1:a' });
  assert.deepEqual(destinoF6(cartoes, { tipo: 'xterm', id: 'sub:t1:c' }, false), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(cartoes, { tipo: 'pagina' }, true), { tipo: 'xterm', id: 'sub:t1:c' });
});
```
Run: `node --test --test-force-exit test/subagentes-logica.test.ts` → FAIL (módulo não existe).

- [ ] **Step 2: implementação**

`src/renderer/telas/subagentes-logica.ts`:
```ts
// Lógica pura (sem DOM) dos painéis de subagente: testada em test/subagentes-logica.test.ts.

/** Painéis de subagente à vista por projeto; os demais ficam atrás do botão "+N subagentes". */
export const MAX_SUBAGENTES_VISIVEIS = 4;
/** data-terminal do painel; o id de um terminal é um UUID e nunca começa assim. */
export const PREFIXO_SUB = 'sub:';
export const AVISO_SUBAGENTES_INDISPONIVEIS = 'Painéis de subagente indisponíveis';
export const DICA_SUBAGENTE =
  'Somente leitura: mostra o que o subagente está fazendo e fecha sozinho quando ele termina. Tab ou F6 saem do painel. Ctrl+Shift+C copia a seleção.';

export const idDoPainel = (terminalId: string, agentId: string): string => `${PREFIXO_SUB}${terminalId}:${agentId}`;
export const ehPainelSub = (id: string): boolean => id.startsWith(PREFIXO_SUB);

/**
 * À vista: "Subagente · general-purpose · de #2"; para o leitor de tela, com o título do pai
 * ("2 · Claude Code" ou o nome dado pelo usuário).
 */
export function tituloSubagente(agentType: string, numero: string | null, tituloPai: string): { visivel: string; falado: string } {
  return { visivel: `Subagente · ${agentType}${numero ? ` · de #${numero}` : ''}`, falado: `Subagente ${agentType} de ${tituloPai}` };
}

export const anuncioSubagenteIniciado = (agentType: string): string => `Subagente ${agentType} iniciado`;

export function textoIndisponivel(motivo: string | null): string {
  return motivo ? `${AVISO_SUBAGENTES_INDISPONIVEIS}: ${motivo}` : AVISO_SUBAGENTES_INDISPONIVEIS;
}

export interface SubOrdem { id: string; terminalId: string; iniciadoEm: number }

export function ordenarSubagentes<T extends SubOrdem>(subs: T[]): T[] {
  return [...subs].sort((a, b) => a.iniciadoEm - b.iniciadoEm || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Páginas de até `max`, circulares (a página pedida volta ao começo quando deixa de existir). */
export function dividirSubagentes<T>(ordenados: T[], pagina: number, max = MAX_SUBAGENTES_VISIVEIS): { visiveis: T[]; ocultos: number; pagina: number; paginas: number } {
  const paginas = Math.max(1, Math.ceil(ordenados.length / max));
  const p = ((Math.trunc(pagina) % paginas) + paginas) % paginas;
  const visiveis = ordenados.slice(p * max, p * max + max);
  return { visiveis, ocultos: ordenados.length - visiveis.length, pagina: p, paginas };
}

export const textoFaixaSubagentes = (ocultos: number): string => `+${ocultos} ${ocultos === 1 ? 'subagente' : 'subagentes'}`;
export const rotuloFaixaSubagentes = (ocultos: number, pagina: number, paginas: number): string =>
  `Mostrar outros subagentes: ${ocultos} ${ocultos === 1 ? 'oculto' : 'ocultos'} (página ${pagina + 1} de ${paginas})`;

/** Cada subagente logo depois do cartão do seu Claude; se o pai não está na grade (recolhido), no fim. */
export function ordemNaGrade(cartoes: string[], subs: SubOrdem[]): string[] {
  const naGrade = new Set(cartoes);
  const ordem: string[] = [];
  for (const c of cartoes) {
    ordem.push(c);
    for (const s of subs) if (s.terminalId === c) ordem.push(s.id);
  }
  for (const s of subs) if (!naGrade.has(s.terminalId)) ordem.push(s.id);
  return ordem;
}

/** Fechou o painel que tinha o foco: volta ao terminal do Claude pai (ou a Novo terminal se ele não está na tela). */
export function focoAposFecharSubagente(tinhaFoco: boolean, paiNaTela: boolean): 'pai' | 'novo' | null {
  if (!tinhaFoco) return null;
  return paiNaTela ? 'pai' : 'novo';
}
```

- [ ] **Step 3: testes passam**

Run: `node --test --test-force-exit test/subagentes-logica.test.ts` → `ℹ pass 8`. Depois `npm test`, `npm run typecheck`, `npm run build`.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/telas/subagentes-logica.ts test/subagentes-logica.test.ts
git commit -m "feat: regras dos painéis de subagente na grade" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Painel de subagente na tela de terminais e capturas de tela (comum aos dois caminhos)

**Files:**
- Create: `src/renderer/componentes/botao-icone.ts`, `src/renderer/componentes/xterm-util.ts`, `src/renderer/componentes/painel-subagente.ts`, `scripts/captura/build.mjs`, `scripts/captura/preload-falso.cjs`, `scripts/captura/main.cjs`
- Modify: `src/renderer/componentes/cartao-terminal.ts`, `src/renderer/telas/terminais.ts`, `src/renderer/app.css`
- Test: `test/sem-innerhtml.test.ts`, `scripts/captura/main.cjs` (verificações + PNG)

**Antes de editar:** releia `lateral.ts`, `cartao-terminal.ts` e `terminais.ts` como estão no HEAD (ver "Pré-requisito"). Nada nesta task muda `lateral.ts`: painéis de subagente não entram nos grupos nem na contagem da barra lateral, porque ficam fora do mapa `itens`.

**Interfaces:**
- Consumes: Task 10 inteira; `api.subagentes.estado()` e `api.aoDadosSubagente` (Task 9); `eventoValido`, `dadosSubagenteValidos`, `subagenteAtivoValido` (Task 2); `partesTitulo`, `tituloExibicao` (`src/shared/nome-terminal.ts`); `aposReproducao`, `destinoF6`, `layoutGrade` (existentes).
- Produces:
  ```ts
  // botao-icone.ts (movidos de cartao-terminal.ts, sem mudança)
  export function trocarIcone(b: HTMLButtonElement, d: string): void;
  export function rotular(b: HTMLButtonElement, rotulo: string): void;
  export function botaoIcone(rotulo: string, d: string): HTMLButtonElement;
  // xterm-util.ts (movidos de cartao-terminal.ts, sem mudança)
  export function copiarTexto(texto: string): void;
  export function temaAtual(): ITheme;
  // painel-subagente.ts
  export interface InfoPainelSubagente { id: string; visivel: string; falado: string }
  export interface PainelSubagente {
    el: HTMLElement; receber(texto: string): void; contemFoco(): boolean; focarCabecalho(): void; focarTerminal(): void;
    definirOculto(v: boolean): void; destruir(): void;
  }
  export function montarPainelSubagente(info: InfoPainelSubagente, textoInicial: string, aoFechar: () => void): PainelSubagente;
  // Cartao (cartao-terminal.ts) ganha
  mostrarAvisoSubagentes(texto: string): void;
  ```

- [ ] **Step 1: verificações que falham (harness com api falsa)**

`test/sem-innerhtml.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('renderer e preload nunca montam HTML a partir de texto', () => {
  for (const pasta of ['src/renderer', 'src/preload']) {
    for (const f of readdirSync(pasta, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts'))) {
      assert.doesNotMatch(readFileSync(`${pasta}/${f}`, 'utf8'), /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, f);
    }
  }
});
```
`scripts/captura/build.mjs`:
```js
// Monta o renderer real em .superpowers/capturas/app (ignorado pelo git) para o harness de capturas.
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { construir } from '../build.mjs';

const raiz = fileURLToPath(new URL('../..', import.meta.url));
await construir();
mkdirSync(raiz + '.superpowers/capturas', { recursive: true });
cpSync(raiz + 'dist/renderer', raiz + '.superpowers/capturas/app', { recursive: true });
console.log('renderer copiado para .superpowers/capturas/app');
```
`scripts/captura/preload-falso.cjs`:
```js
'use strict';
// Api falsa para scripts/captura/main.cjs: nenhum processo, banco ou arquivo real.
const { contextBridge } = require('electron');
const arg = process.argv.find((a) => a.startsWith('--cenario='));
const c = JSON.parse(decodeURIComponent(arg.slice('--cenario='.length)));
const ok = (dados) => ({ ok: true, dados });
const ouvintes = { evento: new Set(), dados: new Set(), sub: new Set() };
const assinar = (nome) => (cb) => { ouvintes[nome].add(cb); return () => { ouvintes[nome].delete(cb); }; };
const reg = ({ buffer, estado, ...r }) => r;

contextBridge.exposeInMainWorld('api', {
  config: { obter: async (k, p) => (k in c.config ? c.config[k] : p), salvar: async () => ok(null) },
  projetos: {
    escolher: async () => ok(null), adicionar: async () => ok(c.projetos[0]), listar: async () => c.projetos,
    remover: async () => ok(null), ramo: async () => ok('main'),
  },
  clis: { detectar: async () => [{ tipo: 'claude', nome: 'Claude Code', caminho: 'C:/claude.exe' }] },
  caminhoDoArquivo: () => '',
  terminais: {
    criar: async () => ({ ok: false, erro: 'Sem terminais novos na captura.' }),
    listar: async (id) => c.terminais.filter((t) => t.projetoId === id).map(reg),
    escrever: () => {}, redimensionar: () => {}, fechar: async () => ok(null),
    renomear: async () => ({ ok: false, erro: 'Sem renomear na captura.' }),
    reproduzir: async (id) => { const t = c.terminais.find((x) => x.id === id); return { dados: t?.buffer ?? '', estado: t?.estado ?? null }; },
  },
  subagentes: { estado: async () => ok(c.subagentes) },
  aoEvento: assinar('evento'), aoDados: assinar('dados'), aoDadosSubagente: assinar('sub'),
});
contextBridge.exposeInMainWorld('falso', {
  evento: (e) => { for (const cb of ouvintes.evento) cb(e); },
  dadosSub: (d) => { for (const cb of ouvintes.sub) cb(d); },
});
```
`scripts/captura/main.cjs`:
```js
'use strict';
// Painéis de subagente com api falsa, em 884x561: verificações (saída OK/FALHA, código 1 se falhar) e PNGs em
// .superpowers/capturas/subagentes/. Uso: node scripts/captura/build.mjs; npx electron scripts/captura/main.cjs
const { app, BrowserWindow, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const CAPTURAS = path.join(__dirname, '..', '..', '.superpowers', 'capturas');
const SAIDA = path.join(CAPTURAS, 'subagentes');
fs.mkdirSync(SAIDA, { recursive: true });
app.setPath('userData', path.join(CAPTURAS, 'perfil')); // nunca o userData do app
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {});

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
function conferir(nome, real, esperado) {
  const passou = JSON.stringify(real) === JSON.stringify(esperado);
  if (!passou) falhas++;
  console.log(`${passou ? 'OK   ' : 'FALHA'} ${nome}${passou ? '' : `: ${JSON.stringify(real)} (esperado ${JSON.stringify(esperado)})`}`);
}
const js = (w, codigo) => w.webContents.executeJavaScript(codigo);
async function tecla(w, keyCode, modifiers = []) {
  w.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  w.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  await esperar(150);
}
async function foto(w, nome) {
  // Janela escondida: a primeira captura pode trazer um quadro antigo; ela força a pintura e a segunda vale.
  w.webContents.invalidate();
  await w.webContents.capturePage();
  await esperar(400);
  fs.writeFileSync(path.join(SAIDA, `${nome}.png`), (await w.webContents.capturePage()).toPNG());
}

const TEXTO = '\x1b[1mTarefa\x1b[22m\r\nConte os arquivos da pasta atual e diga quantos são.\r\n\r\n'
  + '\x1b[36mFerramenta Glob\x1b[39m: *\r\n\x1b[90m  Resultado: exemplo.txt leia-me.md\x1b[39m\r\n'
  + '\x1b[36mFerramenta Read\x1b[39m: C:\\dev\\projeto-demo\\leia-me.md\r\n\x1b[31m  Erro: arquivo muito grande\x1b[39m\r\n'
  + 'Encontrei 2 arquivos na pasta.\r\n';
const PROJETO = { id: 1, caminho: 'C:\\dev\\projeto-demo', nome: 'projeto-demo', ultimoUso: 1 };
const TERMINAIS = [
  { id: 't1', projetoId: 1, tipo: 'claude', titulo: '1 · Claude Code', criadoEm: 1, nome: null, estado: 'ocupado', buffer: 'Claude Code\r\n\r\n> Conte os arquivos\r\n' },
  { id: 't2', projetoId: 1, tipo: 'codex', titulo: '2 · Codex', criadoEm: 2, nome: null, estado: 'ocioso', buffer: 'Codex\r\n\r\n> ' },
];
const LIVRE = { disponivel: true, motivo: null, ativos: [] };

async function abrir(tema, subagentes = LIVRE) {
  const cenario = { projetos: [PROJETO], terminais: TERMINAIS, subagentes, config: { 'usuario.nome': 'Ana', tema } };
  const w = new BrowserWindow({
    width: 884, height: 561, useContentSize: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-falso.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false,
      additionalArguments: ['--cenario=' + encodeURIComponent(JSON.stringify(cenario))],
    },
  });
  w.webContents.on('console-message', (e) => { if (!/Security Warning/.test(e.message)) console.log('console:', e.message); });
  await w.loadFile(path.join(CAPTURAS, 'app', 'index.html'));
  await esperar(900);
  w.webContents.focus();
  return w;
}
async function iniciar(w, n) {
  for (let i = 1; i <= n; i++) {
    const tipo = i === 2 ? 'Explore' : 'general-purpose';
    await js(w, `falso.evento(${JSON.stringify({ tipo: 'subagente.iniciado', terminalId: 't1', sessionId: 's-1', agentId: `a${i}`, agentType: tipo, transcriptPath: 'x', ts: i })});
      falso.dadosSub(${JSON.stringify({ terminalId: 't1', agentId: `a${i}`, texto: TEXTO })});`);
  }
  await esperar(700);
}
const encerrar = (w, i) => js(w, `falso.evento(${JSON.stringify({ tipo: 'subagente.encerrado', terminalId: 't1', agentId: `a${i}`, motivo: 'fim', ts: 99 })})`);
const naTela = (w) => js(w, `[...document.querySelectorAll('.tt-grade > .ct')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.dataset.terminal)`);
const faixa = (w) => js(w, `document.querySelector('.tt-mais-sub')?.textContent ?? null`);
const foco = (w) => js(w, `(() => { const a = document.activeElement; const c = a?.closest('.ct'); return c ? c.dataset.terminal + ':' + (a.closest('.ct-xterm') ? 'xterm' : 'cab') : a?.className || a?.tagName; })()`);
const focarXterm = (w, id) => js(w, `document.querySelector('[data-terminal="${id}"] .xterm-helper-textarea').focus()`);

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  for (const tema of ['grafite', 'claro']) {
    const w1 = await abrir(tema);
    await iniciar(w1, 1);
    conferir(`${tema}: 1 subagente ao lado do Claude`, await naTela(w1), ['t1', 'sub:t1:a1', 't2']);
    await foto(w1, `${tema}-1`);
    w1.destroy();
    const w3 = await abrir(tema);
    await iniciar(w3, 3);
    conferir(`${tema}: 3 subagentes`, await naTela(w3), ['t1', 'sub:t1:a1', 'sub:t1:a2', 'sub:t1:a3', 't2']);
    await foto(w3, `${tema}-3`);
    w3.destroy();
  }

  const w = await abrir('grafite');
  await focarXterm(w, 't1');
  await iniciar(w, 1);
  conferir('abrir não rouba o foco', await foco(w), 't1:xterm');
  conferir('aviso falado', await js(w, `document.getElementById('avisos').textContent`), 'Subagente general-purpose iniciado');
  conferir('título', await js(w, `document.querySelector('.ct-sub .ct-titulo [aria-hidden]').textContent`), 'Subagente · general-purpose · de #1');
  conferir('status em texto', await js(w, `document.querySelector('.ct-sub .ct-estado-texto').textContent`), 'Trabalhando · somente leitura');
  const voltas = [];
  for (let i = 0; i < 3; i++) { await tecla(w, 'F6'); voltas.push(await foco(w)); }
  conferir('F6 passa pelo painel', voltas, ['sub:t1:a1:cab', 'sub:t1:a1:xterm', 't2:cab']);
  await focarXterm(w, 'sub:t1:a1');
  await tecla(w, 'Tab');
  conferir('Tab sai do painel', (await foco(w)).startsWith('sub:'), false);
  await focarXterm(w, 'sub:t1:a1');
  await encerrar(w, 1);
  conferir('fim: o painel some na hora', await naTela(w), ['t1', 't2']);
  conferir('fim: o foco volta ao Claude pai', await foco(w), 't1:xterm');
  await focarXterm(w, 't2');
  await iniciar(w, 1);
  await encerrar(w, 1);
  conferir('fim sem foco no painel: o foco não muda', await foco(w), 't2:xterm');
  w.destroy();

  const w6 = await abrir('grafite');
  await iniciar(w6, 6);
  conferir('6 subagentes: 4 à vista', (await naTela(w6)).filter((i) => i.startsWith('sub:')), ['sub:t1:a1', 'sub:t1:a2', 'sub:t1:a3', 'sub:t1:a4']);
  conferir('faixa', await faixa(w6), '+2 subagentes');
  conferir('só a lista rola, nunca a página', await js(w6, 'document.scrollingElement.scrollHeight - innerHeight'), 0);
  await foto(w6, 'grafite-6');
  await js(w6, `document.querySelector('.tt-mais-sub').focus(); document.querySelector('.tt-mais-sub').click()`);
  conferir('página 2', (await naTela(w6)).filter((i) => i.startsWith('sub:')), ['sub:t1:a5', 'sub:t1:a6']);
  conferir('página 2: faixa', await faixa(w6), '+4 subagentes');
  conferir('página 2: foco fica no botão', (await foco(w6)).includes('tt-mais-sub'), true);
  await foto(w6, 'grafite-6-pagina-2');
  await js(w6, `document.querySelector('[data-terminal="sub:t1:a5"] .ct-btn').click()`);
  conferir('Fechar dispensa só aquele painel', (await naTela(w6)).filter((i) => i.startsWith('sub:')), ['sub:t1:a6']);
  for (const i of [1, 2, 3, 4, 5, 6]) await encerrar(w6, i);
  conferir('todos terminaram: sem faixa', [await naTela(w6), await faixa(w6)], [['t1', 't2'], null]);
  w6.destroy();

  const ativo = { terminalId: 't1', sessionId: 's-1', agentId: 'a1', agentType: 'Explore', texto: TEXTO, iniciadoEm: 1 };
  const wr = await abrir('grafite', { ...LIVRE, ativos: [ativo] });
  conferir('tela reaberta: o painel volta', await naTela(wr), ['t1', 'sub:t1:a1', 't2']);
  wr.destroy();

  const wi = await abrir('grafite', { disponivel: false, motivo: 'Node.js não encontrado no PATH.', ativos: [] });
  conferir('indisponível: nota só no Claude', await js(wi, `[...document.querySelectorAll('.ct-nota-sub')].map((e) => e.closest('.ct').dataset.terminal + ': ' + e.textContent)`),
    ['t1: Painéis de subagente indisponíveis: Node.js não encontrado no PATH.']);
  await foto(wi, 'grafite-indisponivel');
  wi.destroy();

  console.log(falhas ? `${falhas} falha(s)` : 'tudo OK');
  app.exit(falhas ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(1); });
```
Run: `node scripts/captura/build.mjs; npx electron scripts/captura/main.cjs`
Expected: sai com código 1; a primeira linha é `FALHA grafite: 1 subagente ao lado do Claude: ["t1","t2"] (esperado ["t1","sub:t1:a1","t2"])` (depois a execução pode parar com erro no primeiro seletor de `.ct-sub`).

- [ ] **Step 2: mover os utilitários do cartão**

Mova de `cartao-terminal.ts`, sem mudar o corpo, `NS`, `trocarIcone`, `rotular` e `botaoIcone` para `src/renderer/componentes/botao-icone.ts`:
```ts
// Botão só com ícone do cabeçalho dos cartões (terminais e subagentes).
const NS = 'http://www.w3.org/2000/svg';

export function trocarIcone(b: HTMLButtonElement, d: string): void {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'icone');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  b.replaceChildren(s);
}

/** Só ícone à vista: o nome vai no aria-label e, igual, na dica do mouse (title). */
export function rotular(b: HTMLButtonElement, rotulo: string): void {
  b.setAttribute('aria-label', rotulo);
  b.title = rotulo;
}

export function botaoIcone(rotulo: string, d: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ct-btn';
  rotular(b, rotulo);
  trocarIcone(b, d);
  return b;
}
```
e `copiarTexto` e `temaAtual` para `src/renderer/componentes/xterm-util.ts`:
```ts
// Partes comuns aos xterm dos cartões de terminal e dos painéis de subagente. Não importa o xterm em si
// (carregado com import() por quem monta): continua carregável em Node.
import type { ITheme } from '@xterm/xterm';
import { temaXterm } from './xterm-tema.ts';

/** Copia pelo evento copy (execCommand): funciona com as permissões web negadas, ao contrário de navigator.clipboard. */
export function copiarTexto(texto: string): void {
  if (!texto) return;
  const aoCopiar = (e: ClipboardEvent): void => {
    e.clipboardData?.setData('text/plain', texto);
    e.preventDefault();
  };
  document.addEventListener('copy', aoCopiar, true);
  try { document.execCommand('copy'); } catch { /* sem área de transferência: ignora */ }
  finally { document.removeEventListener('copy', aoCopiar, true); }
}

export function temaAtual(): ITheme {
  const css = getComputedStyle(document.documentElement);
  return temaXterm((token) => css.getPropertyValue(token), document.documentElement.style.colorScheme === 'light');
}
```
Em `cartao-terminal.ts`: apague `NS`, as cinco funções e o import de `temaXterm`; importe `{ botaoIcone, rotular, trocarIcone }` de `./botao-icone.ts` e `{ copiarTexto, temaAtual }` de `./xterm-util.ts`. Acrescente à interface `Cartao`:
```ts
  /** Nota discreta, uma vez: o app não conseguiu preparar os painéis de subagente deste Claude. */
  mostrarAvisoSubagentes(texto: string): void;
```
e ao objeto devolvido por `montarCartao` (`nota` é o `<p class="ct-nota">` que já existe no corpo):
```ts
    mostrarAvisoSubagentes(texto) {
      if (destruido || corpo.querySelector('.ct-nota-sub')) return;
      const p = document.createElement('p');
      p.className = 'ct-nota ct-nota-sub';
      p.textContent = texto;
      nota.after(p);
    },
```
Run: `npm run typecheck` → sem erros.

- [ ] **Step 3: o painel**

`src/renderer/componentes/painel-subagente.ts`:
```ts
// Painel somente leitura de um subagente do Claude: cabeçalho igual ao dos cartões e um xterm sem digitação
// que recebe o transcript já formatado pelo main. Quem monta o remove quando o subagente termina.
// O xterm é carregado com import(): este módulo continua carregável em Node.
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { EVENTO_TEMA } from '../tema.ts';
import { DICA_SUBAGENTE } from '../telas/subagentes-logica.ts';
import { atalhoAreaTransferencia } from '../telas/terminais-logica.ts';
import { botaoIcone } from './botao-icone.ts';
import { logoCli } from './logo-cli.ts';
import { copiarTexto, temaAtual } from './xterm-util.ts';

export interface InfoPainelSubagente { id: string; visivel: string; falado: string }
export interface PainelSubagente {
  el: HTMLElement;
  receber(texto: string): void;
  contemFoco(): boolean;
  focarCabecalho(): void;
  /** Foco no xterm (se ainda carrega, assim que abrir). */
  focarTerminal(): void;
  /** Fora da página à vista: fica no DOM, sem ocupar a grade, e continua recebendo texto. */
  definirOculto(v: boolean): void;
  destruir(): void;
}

const ICONE_FECHAR = 'M6 6l12 12M18 6L6 18';
const ATRASO_AJUSTE_MS = 100;

function elem<K extends keyof HTMLElementTagNameMap>(tag: K, classe: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

export function montarPainelSubagente(info: InfoPainelSubagente, textoInicial: string, aoFechar: () => void): PainelSubagente {
  let destruido = false;
  let falhou = false;
  let focarAoAbrir = false;
  let term: Terminal | null = null;
  let fit: FitAddon | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendentes: string[] = textoInicial ? [textoInicial] : [];

  const el = elem('div', 'ct ct-sub');
  el.setAttribute('role', 'listitem');
  el.dataset.terminal = info.id;

  const cab = elem('div', 'ct-cab');
  const dados = elem('div', 'ct-info');
  const titulo = elem('h2', 'ct-titulo');
  titulo.title = info.visivel; // inteiro, quando o CSS corta com reticências
  const aVista = elem('span', 'ct-sub-titulo', info.visivel);
  aVista.setAttribute('aria-hidden', 'true');
  titulo.append(aVista, elem('span', 'so-leitor', info.falado));
  const estado = elem('p', 'ct-estado ct-estado-ocupado');
  const ponto = elem('span', 'ct-ponto');
  ponto.setAttribute('aria-hidden', 'true');
  estado.append(ponto, elem('span', 'ct-estado-texto', 'Trabalhando · somente leitura'));
  dados.append(titulo, estado);
  const botoes = elem('div', 'ct-botoes');
  const btnFechar = botaoIcone(`Fechar painel: ${info.falado}`, ICONE_FECHAR);
  btnFechar.addEventListener('click', aoFechar);
  botoes.append(btnFechar);
  cab.append(logoCli('claude', 'ct-logo'), dados, botoes);

  const corpo = elem('div', 'ct-corpo');
  const caixa = elem('div', 'ct-xterm-caixa');
  const dica = elem('span', 'so-leitor', DICA_SUBAGENTE);
  dica.id = `${info.id.replaceAll(':', '-')}-dica`;
  const area = elem('div', 'ct-xterm');
  area.setAttribute('role', 'group');
  area.setAttribute('aria-label', `Saída: ${info.falado}`);
  area.setAttribute('aria-describedby', dica.id);
  caixa.append(dica, area);
  corpo.append(caixa);
  el.append(cab, corpo);

  const ajustar = (): void => {
    if (!fit || destruido || area.clientWidth === 0 || area.clientHeight === 0) return;
    try { fit.fit(); } catch { /* ainda sem medida: o próximo ajuste resolve */ }
  };
  const agendarAjuste = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; ajustar(); }, ATRASO_AJUSTE_MS);
  };
  const observador = new ResizeObserver(agendarAjuste);
  observador.observe(area);
  const aoTema = (): void => { if (term) term.options.theme = temaAtual(); };
  document.addEventListener(EVENTO_TEMA, aoTema);

  const falhar = (): void => {
    falhou = true;
    pendentes = [];
    area.replaceChildren(elem('p', 'ct-falha', 'Não foi possível carregar a saída do subagente.'));
  };

  void (async () => {
    try {
      const [xterm, addonFit] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
      if (destruido) return;
      const css = getComputedStyle(document.documentElement);
      // Sem windowsPty: não há PTY aqui, e assim o xterm refaz as quebras de linha ao mudar de largura.
      const novo = new xterm.Terminal({
        fontFamily: css.getPropertyValue('--fonte-mono').trim() || 'monospace',
        fontSize: 13, scrollback: 5000, cursorBlink: false, cursorInactiveStyle: 'none', disableStdin: true, theme: temaAtual(),
      });
      const f = new addonFit.FitAddon();
      novo.loadAddon(f);
      novo.open(area);
      novo.textarea?.setAttribute('aria-label', `Saída: ${info.falado}`);
      novo.textarea?.setAttribute('aria-describedby', dica.id);
      novo.textarea?.setAttribute('aria-readonly', 'true');
      // Não há o que digitar: Tab e F6 saem do painel; Shift+PageUp/PageDown rolam.
      novo.attachCustomKeyEventHandler((ev) => {
        if (ev.key === 'F6' || ev.key === 'Tab') return false;
        if (atalhoAreaTransferencia(ev) !== 'copiar') return true;
        if (ev.type === 'keydown') { ev.preventDefault(); copiarTexto(novo.getSelection()); }
        return false;
      });
      term = novo;
      fit = f;
      ajustar();
      novo.write('\x1b[?25l'); // sem cursor
      for (const p of pendentes) novo.write(p);
      pendentes = [];
      if (focarAoAbrir && document.activeElement === btnFechar) novo.focus();
      focarAoAbrir = false;
    } catch {
      if (!destruido) falhar();
    }
  })();

  return {
    el,
    receber(texto) {
      if (destruido || falhou) return;
      if (term) term.write(texto); else pendentes.push(texto);
    },
    contemFoco: () => el.contains(document.activeElement),
    focarCabecalho: () => btnFechar.focus(),
    focarTerminal() {
      if (term) { term.focus(); return; }
      focarAoAbrir = !falhou;
      btnFechar.focus();
    },
    definirOculto(v) {
      if (el.hidden === v) return;
      el.hidden = v;
      if (!v) agendarAjuste();
    },
    destruir() {
      if (destruido) return;
      destruido = true;
      pendentes = [];
      if (timer) clearTimeout(timer);
      observador.disconnect();
      document.removeEventListener(EVENTO_TEMA, aoTema);
      try { term?.dispose(); } catch { /* ignora */ }
      term = null;
      fit = null;
    },
  };
}
```

- [ ] **Step 4: integrar em `src/renderer/telas/terminais.ts`**

1. Imports: acrescente (juntando com os que já existem de cada módulo)
```ts
import type { DadosSubagente, EstadoSubagentes, Evento, SubagenteAtivo, TipoCli } from '../../shared/eventos.ts';
import { dadosSubagenteValidos, eventoValido, subagenteAtivoValido } from '../../shared/eventos.ts';
import { partesTitulo, tituloExibicao } from '../../shared/nome-terminal.ts';
import { montarPainelSubagente, type PainelSubagente } from '../componentes/painel-subagente.ts';
import {
  anuncioSubagenteIniciado, dividirSubagentes, focoAposFecharSubagente, idDoPainel, ordemNaGrade, ordenarSubagentes,
  rotuloFaixaSubagentes, textoFaixaSubagentes, textoIndisponivel, tituloSubagente,
} from './subagentes-logica.ts';
```
e `aposReproducao` ao import de `./terminais-logica.ts`.

2. No módulo, antes de `interface Item`:
```ts
// Painéis que o usuário fechou com o subagente ainda rodando: não voltam ao reabrir a tela.
const dispensados = new Set<string>();
```
3. Em `montarTerminais`, junto dos outros `let`:
```ts
  const subs = new Map<string, { info: SubagenteAtivo; painel: PainelSubagente }>();
  let paginaSub = 0;
  let avisoSubs: string | null = null;
  // O que chega de subagentes antes do instantâneo do main (lido depois da lista de terminais) espera aqui.
  let filaSubs: ({ tipo: 'evento'; e: Evento } | { tipo: 'dados'; d: DadosSubagente })[] | null = [];
```
e, depois de `lista.append(faixa, grade);`:
```ts
  // Mais de 4 subagentes: o botão fica no fim da faixa e troca os que estão à vista.
  const btnMaisSub = botao('', 'btn btn-compacto tt-mais-sub');
  btnMaisSub.addEventListener('click', () => { paginaSub++; atualizar(); });
```
4. `ordemDom`: troque o seletor `'.ct'` por `'.ct:not([hidden])'`.
5. `atualizar`: chame `posicionarSubagentes();` na linha anterior a `aplicarLayout();`.
6. `aplicarLayout`: troque a linha de `visiveis` por
```ts
    const visiveis = abertos.filter((e) => !e.hidden && (!maximizado || e.dataset.terminal === maximizado));
```
7. `inserir`: só cartões de terminal contam na ordem, e o botão da faixa fica no fim:
```ts
  const inserir = (destino: HTMLElement, item: Item): void => {
    const irmaos = ([...destino.children] as HTMLElement[]).filter((e) => itens.has(e.dataset.terminal ?? ''));
    const ordens = irmaos.map((e) => itens.get(e.dataset.terminal ?? '')?.reg.criadoEm ?? 0);
    const i = posicaoDeInsercao(ordens, item.reg.criadoEm);
    const fim = btnMaisSub.parentElement === destino ? btnMaisSub : null;
    destino.insertBefore(item.cartao.el, irmaos[i] ?? fim);
  };
```
8. Depois de `inserir`, as funções novas:
```ts
  // Cada painel logo depois do cartão do seu Claude, até 4 à vista. Só os painéis mudam de lugar: mover um
  // cartão de terminal tiraria o foco dele.
  const posicionarSubagentes = (): void => {
    const ordenados = ordenarSubagentes([...subs].map(([id, s]) => ({ id, terminalId: s.info.terminalId, iniciadoEm: s.info.iniciadoEm })));
    const d = dividirSubagentes(ordenados, paginaSub);
    paginaSub = d.pagina;
    const aVista = new Set(d.visiveis.map((s) => s.id));
    for (const [id, s] of subs) s.painel.definirOculto(!aVista.has(id));
    const cartoes = ([...grade.children] as HTMLElement[]).map((e) => e.dataset.terminal ?? '').filter((id) => itens.has(id));
    let anterior: HTMLElement | null = null;
    for (const id of ordemNaGrade(cartoes, ordenados)) {
      const painel: HTMLElement | undefined = subs.get(id)?.painel.el;
      if (!painel) { anterior = itens.get(id)?.cartao.el ?? anterior; continue; }
      const noLugar: Element | null = anterior ? anterior.nextElementSibling : grade.firstElementChild;
      if (noLugar !== painel) { if (anterior) anterior.after(painel); else grade.prepend(painel); }
      anterior = painel;
    }
    if (d.ocultos > 0) {
      const rotulo = rotuloFaixaSubagentes(d.ocultos, d.pagina, d.paginas);
      btnMaisSub.textContent = textoFaixaSubagentes(d.ocultos);
      btnMaisSub.setAttribute('aria-label', rotulo);
      btnMaisSub.title = rotulo;
      if (btnMaisSub.parentElement !== faixa) faixa.append(btnMaisSub);
    } else if (btnMaisSub.parentElement) {
      const tinhaFoco = document.activeElement === btnMaisSub;
      btnMaisSub.remove();
      const primeiro = d.visiveis[0] ? subs.get(d.visiveis[0].id) : undefined;
      if (tinhaFoco) { if (primeiro) primeiro.painel.focarCabecalho(); else btnNovo.focus(); }
    }
  };

  const abrirPainelSub = (a: SubagenteAtivo, anunciar: boolean): boolean => {
    const id = idDoPainel(a.terminalId, a.agentId);
    const pai = itens.get(a.terminalId);
    if (!pai || subs.has(id) || dispensados.has(id)) return false; // de outro projeto, repetido ou já fechado
    const t = tituloSubagente(a.agentType, partesTitulo(pai.reg).numero, tituloExibicao(pai.reg));
    const painel = montarPainelSubagente({ id, ...t }, a.texto, () => { dispensados.add(id); fecharPainelSub(id); });
    subs.set(id, { info: a, painel });
    if (anunciar) avisar(anuncioSubagenteIniciado(a.agentType));
    return true;
  };
  const fecharPainelSub = (id: string): void => {
    const s = subs.get(id);
    if (!s) return;
    const tinhaFoco = s.painel.contemFoco();
    subs.delete(id);
    s.painel.destruir();
    s.painel.el.remove();
    atualizar();
    const pai = itens.get(s.info.terminalId);
    const destino = focoAposFecharSubagente(tinhaFoco, pai !== undefined);
    if (destino === 'pai') pai?.cartao.focarTerminal();
    else if (destino === 'novo') (vazio.hidden ? btnNovo : btnNovoVazio).focus();
  };
  const tratarEventoSub = (e: Evento): void => {
    if (e.tipo === 'subagente.iniciado') {
      const { terminalId, sessionId, agentId, agentType, ts } = e;
      if (abrirPainelSub({ terminalId, sessionId, agentId, agentType, texto: '', iniciadoEm: ts }, true)) atualizar();
    } else if (e.tipo === 'subagente.encerrado') {
      const id = idDoPainel(e.terminalId, e.agentId);
      dispensados.delete(id);
      fecharPainelSub(id);
    }
  };
  const receberDadosSub = (d: DadosSubagente): void => { subs.get(idDoPainel(d.terminalId, d.agentId))?.painel.receber(d.texto); };

  const lerEstadoSubs = async (): Promise<EstadoSubagentes | null> => {
    try { const r = await api.subagentes.estado(); return r.ok ? r.dados : null; } catch { return null; }
  };
  const mostrarIndisponivel = (motivo: string | null): void => {
    avisoSubs = textoIndisponivel(motivo);
    for (const i of itens.values()) if (i.reg.tipo === 'claude') i.cartao.mostrarAvisoSubagentes(avisoSubs);
  };
  // Subagentes em andamento com o texto já entregue, mais o que chegou enquanto a resposta vinha (sem repetir).
  const aplicarInstantaneo = (estado: EstadoSubagentes | null): void => {
    const fila = filaSubs ?? [];
    filaSubs = null;
    const repostos = new Map<string, { texto: string; pendentes: string[] }>();
    for (const a of estado?.ativos ?? []) {
      if (subagenteAtivoValido(a) && abrirPainelSub(a, false)) repostos.set(idDoPainel(a.terminalId, a.agentId), { texto: a.texto, pendentes: [] });
    }
    for (const p of fila) {
      if (p.tipo === 'evento') { tratarEventoSub(p.e); continue; }
      const r = repostos.get(idDoPainel(p.d.terminalId, p.d.agentId));
      if (r) r.pendentes.push(p.d.texto); else receberDadosSub(p.d);
    }
    for (const [id, r] of repostos) for (const t of aposReproducao(r.texto, r.pendentes)) subs.get(id)?.painel.receber(t);
    if (estado && !estado.disponivel) mostrarIndisponivel(estado.motivo);
    atualizar();
  };
```
9. `remover`: troque a linha de `seguinte` por
```ts
    for (const [id, s] of [...subs]) if (s.info.terminalId === idTerm) fecharPainelSub(id);
    const seguinte = proximoFoco(ordemDom().filter((k) => itens.has(k)), idTerm);
```
10. `adicionar`, depois de `inserir(grade, item);`:
```ts
    if (avisoSubs !== null && reg.tipo === 'claude') cartao.mostrarAvisoSubagentes(avisoSubs);
```
11. `criar`, no fim (o motivo pode só aparecer ao lançar o primeiro Claude):
```ts
    if (tipo === 'claude') void lerEstadoSubs().then((e) => { if (montada && e && !e.disponivel) mostrarIndisponivel(e.motivo); });
```
12. `aoTeclarF6`, antes de `const item = itens.get(destino.id);`:
```ts
    const sub = subs.get(destino.id);
    if (sub) { if (destino.tipo === 'xterm') sub.painel.focarTerminal(); else sub.painel.focarCabecalho(); return; }
```
13. Assinaturas: em `api.aoEvento`, troque a primeira linha do callback por
```ts
    if (!eventoValido(e)) return;
    if (e.tipo === 'subagente.iniciado' || e.tipo === 'subagente.encerrado') {
      if (filaSubs) filaSubs.push({ tipo: 'evento', e }); else tratarEventoSub(e);
      return;
    }
    if (e.tipo !== 'terminal.estado') return;
```
e, depois dessa assinatura:
```ts
  const pararDadosSub = api.aoDadosSubagente((d) => {
    if (!dadosSubagenteValidos(d)) return;
    if (filaSubs) filaSubs.push({ tipo: 'dados', d }); else receberDadosSub(d);
  });
```
14. No carregamento (a função assíncrona que chama `api.terminais.listar`), no fim:
```ts
    const estadoSubs = await lerEstadoSubs();
    if (montada) aplicarInstantaneo(estadoSubs);
```
15. Na limpeza, depois de `pararEventos();`:
```ts
    pararDadosSub();
    for (const { painel } of subs.values()) painel.destruir();
    subs.clear();
```

- [ ] **Step 5: CSS**

Em `src/renderer/app.css`, depois das regras `.ct-nota`:
```css
/* Os textos .so-leitor (absolute) ficam presos ao cartão: sem isto, com a lista rolando, a página inteira
   ganhava uma segunda barra de rolagem (já acontecia com 6 terminais em 884x561). */
.ct { position: relative; }
/* Painel de subagente: a faixa à esquerda do cabeçalho acompanha o texto "Subagente" (nunca só a cor). */
.ct-sub[hidden] { display: none; }
.ct-sub .ct-cab { box-shadow: inset 3px 0 0 var(--acento-texto); }
.ct-nota-sub { color: var(--suave); }
.tt-mais-sub { align-self: center; }
.tt-mais-sub:focus-visible { outline-offset: -2px; } /* a lista corta o que passa da borda: anel por dentro */
```

- [ ] **Step 6: verificar**

Run: `npm test`, `npm run typecheck`, `npm run build` → sem falhas.
Run: `node scripts/captura/build.mjs; npx electron scripts/captura/main.cjs`
Expected: só linhas `OK`, última linha `tudo OK`, código 0, e 7 PNGs em `.superpowers/capturas/subagentes/`: `grafite-1`, `grafite-3`, `claro-1`, `claro-3`, `grafite-6`, `grafite-6-pagina-2`, `grafite-indisponivel`.
Abra cada PNG e confira: título e "Trabalhando · somente leitura" legíveis (o título pode cortar com reticências, o status não), texto do painel sem corte horizontal, nenhum cartão sobreposto, botão "+2 subagentes" inteiro, uma só barra de rolagem na área dos terminais. Os avisos "Subagente … iniciado" aparecem por cima dos painéis por 8 s (é o `avisar` pedido no spec; com 6 de uma vez, empilham). Se o título do painel empurrar o status para fora do cabeçalho em 884x561, corrija só em `.ct-sub` (as regras de `.ct-titulo`/`.ct-estado` são dos cartões de terminal).

- [ ] **Step 7: Commit** (as capturas ficam em `.superpowers/`, ignorado pelo git)

```bash
git add src/renderer/componentes/botao-icone.ts src/renderer/componentes/xterm-util.ts src/renderer/componentes/painel-subagente.ts src/renderer/componentes/cartao-terminal.ts src/renderer/telas/terminais.ts src/renderer/app.css scripts/captura test/sem-innerhtml.test.ts
git commit -m "feat: painéis somente leitura de subagente na grade de terminais" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Checklist manual, verificação final e status do spec (comum aos dois caminhos)

**Files:**
- Create: `docs/superpowers/subagentes-checklist.md`
- Modify: `docs/superpowers/specs/2026-12-10-terminal-ia-v2-subagentes-design.md` (só a linha `Data:`)

**Interfaces:**
- Consumes: app pronto (Tasks 1–11 do caminho escolhido); `docs/superpowers/subagentes-verificacao.md`.
- Produces: checklist para o usuário executar. Quem implementa NÃO marca itens nem roda o Claude real.

- [ ] **Step 1: checklist**

`docs/superpowers/subagentes-checklist.md`:
```markdown
# Checklist manual: painéis de subagente

Para uma pessoa executar no app (`npm start`), com o Claude Code logado. Caminho em uso: ver
`docs/superpowers/subagentes-verificacao.md`. Marque cada item e anote o que sair diferente.

## Antes de abrir o app

Nada em `~/.claude` pode mudar por causa do app. Guarde o resumo dos arquivos de configuração (PowerShell):

    $pasta = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { "$env:USERPROFILE\.claude" }
    Get-ChildItem $pasta -File -Filter 'settings*.json' | Get-FileHash | Select-Object Hash, Path

## Subagente real

- [ ] Num Claude do app, peça: "Use um subagente para contar os arquivos desta pasta". O painel abre ao lado em até 1 s.
- [ ] O conteúdo aparece aos poucos (tarefa, ferramentas, resultados, resposta) e dá para entender sem abrir o transcript.
- [ ] Quando o subagente termina, o painel fecha na hora e o Claude principal continua normal.
- [ ] Peça dois subagentes em paralelo: abrem dois painéis, cada um com o seu conteúdo.
- [ ] Peça seis em paralelo: quatro painéis à vista e o botão "+2 subagentes", que mostra os outros.
- [ ] Feche um painel pelo botão Fechar: o subagente continua no Claude e o painel não volta ao trocar de tela.
- [ ] Vá para Início e volte a Terminais com um subagente rodando: o painel volta com o texto já mostrado.

## Casos não verificados no spike (anote o que acontece)

- [ ] Interromper o subagente (Esc no Claude): o painel fecha? Em quanto tempo?
- [ ] `/clear` com um subagente rodando e, depois, um subagente novo.
- [ ] `/resume` de uma sessão antiga e, depois, um subagente novo. (No Plano B o app só acompanha a sessão inicial: é esperado que não abra painel depois de `/clear` ou `/resume`.)
- [ ] Subagente que lança outro subagente.
- [ ] Fechar o terminal do Claude com um subagente rodando: os painéis dele fecham.

## Teclado e leitor de tela (NVDA)

- [ ] Ao abrir, o leitor diz "Subagente <tipo> iniciado" e o foco não sai de onde estava.
- [ ] F6 e Shift+F6 passam pelos painéis; Tab sai do painel; Ctrl+Shift+C copia a seleção.
- [ ] Com o foco no painel, ao terminar, o foco volta ao terminal do Claude pai.
- [ ] O cabeçalho é lido como "Subagente <tipo> de <título do Claude>", e o status como texto.
- [ ] O anel de foco e os textos estão legíveis nos temas grafite e claro.

## Isolamento

- [ ] Os resumos de "Antes de abrir o app" continuam iguais.
- [ ] Os hooks do próprio usuário continuam disparando num Claude aberto pelo app.
- [ ] Só no caminho HOOKS: com o app aberto, troque o conteúdo de `%APPDATA%\terminal-ia-v2\hooks\hook.cjs` por `throw 1`. O Claude segue normal e nenhum painel abre; ao reabrir o app, o arquivo é refeito e os painéis voltam.
- [ ] Só no caminho HOOKS: com o `node` fora do PATH, o app abre e o cartão do Claude mostra "Painéis de subagente indisponíveis".
```

- [ ] **Step 2: status do spec**

No spec, acrescente ao fim da linha que começa com `Data: 2026-12-10.` (troque `<CAMINHO>` pelo valor de `Caminho escolhido:`):
```
 Status: implementado pelo caminho <CAMINHO> (ver `docs/superpowers/subagentes-verificacao.md`); falta o teste manual de `docs/superpowers/subagentes-checklist.md`.
```

- [ ] **Step 3: verificação final**

Run: `npm test` → `ℹ fail 0`. `npm run typecheck` → sem erros. `npm run build` → sem erros.
Run: `node scripts/captura/build.mjs; npx electron scripts/captura/main.cjs` → `tudo OK`.
Run: `git status --short` → só os dois arquivos desta task.
Run: `git grep -nE "Users[\\/]+[A-Za-z]" -- test/fixtures docs/superpowers/subagentes-verificacao.md` → só `Users\\usuario`.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/subagentes-checklist.md docs/superpowers/specs/2026-12-10-terminal-ia-v2-subagentes-design.md
git commit -m "docs: checklist manual dos painéis de subagente" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B1: (Plano B) Observador da pasta `subagents/` — substitui as Tasks 3 e 4

Só se `Caminho escolhido: PLANO-B`. Roda depois da Task 7.

**Files:**
- Create: `src/main/subagentes/pasta-subagentes.ts`
- Test: `test/pasta-subagentes.test.ts`

**Interfaces:**
- Consumes: `SinalSubagente`, `ID_AGENTE`, `tipoDeAgenteValido` (Task 2); fixture `transcript-agente.jsonl` (Task 1).
- Produces:
  ```ts
  export const SILENCIO_FIM_MS = 2000;
  export function ehRespostaFinal(linha: string): boolean;             // assistant com texto e sem tool_use
  export function ultimaMensagem(arquivo: string): string | null;      // última linha completa user/assistant
  export function lerMeta(arquivo: string): { agentType: string | null; finished: boolean };
  export interface OpcoesPasta {
    terminalId: string; sessionId: string; pastaProjeto: string; aoSinal: (s: SinalSubagente) => void;
    intervaloMs?: number; silencioMs?: number; agora?: () => number;
  }
  export class ObservadorPastaSubagentes { constructor(o: OpcoesPasta); iniciar(): void; varrerAgora(): void; parar(): void }
  ```
  Início: apareceu `agent-<id>.jsonl` (o tipo vem de `agent-<id>.meta.json`; sem ele em 500 ms, vale `subagente`). Fim: `"finished": true` no meta ou, como o spec pede, 2 s sem crescer com a última mensagem sendo a resposta final.

- [ ] **Step 1: testes que falham**

`test/pasta-subagentes.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ehRespostaFinal, lerMeta, ObservadorPastaSubagentes, SILENCIO_FIM_MS, ultimaMensagem } from '../src/main/subagentes/pasta-subagentes.ts';
import type { SinalSubagente } from '../src/main/subagentes/sinais.ts';

const REAL = readFileSync(new URL('./fixtures/subagente/transcript-agente.jsonl', import.meta.url), 'utf8');
const linha = (type: string, content: unknown, extra = {}) => JSON.stringify({ type, message: { role: type, content, ...extra } });
const TEXTO = linha('assistant', [{ type: 'text', text: 'Pronto.' }]);
const FERRAMENTA = linha('assistant', [{ type: 'tool_use', id: 'x', name: 'Glob', input: { pattern: '*' } }]);

function montar() {
  const projeto = mkdtempSync(join(tmpdir(), 'pasta-sub-'));
  const pasta = join(projeto, 's-1', 'subagents');
  const sinais: SinalSubagente[] = [];
  const relogio = { t: 1000 };
  const obs = new ObservadorPastaSubagentes({ terminalId: 't1', sessionId: 's-1', pastaProjeto: projeto, aoSinal: (s) => sinais.push(s), agora: () => relogio.t });
  const passar = (ms: number) => { relogio.t += ms; obs.varrerAgora(); };
  return { projeto, pasta, sinais, obs, passar, limpar: () => { obs.parar(); rmSync(projeto, { recursive: true, force: true }); } };
}

test('resposta final: texto do assistente sem ferramenta', () => {
  assert.equal(ehRespostaFinal(TEXTO), true);
  assert.equal(ehRespostaFinal(FERRAMENTA), false);
  assert.equal(ehRespostaFinal(linha('assistant', [{ type: 'text', text: 'vou ver' }], { stop_reason: 'tool_use' })), false);
  assert.equal(ehRespostaFinal(linha('assistant', [{ type: 'thinking', thinking: 'x' }])), false);
  assert.equal(ehRespostaFinal(linha('user', [{ type: 'text', text: 'x' }])), false);
  assert.equal(ehRespostaFinal('{quebrado'), false);
});

test('ultimaMensagem pula linhas internas e a linha incompleta', () => {
  const m = montar();
  try {
    const arq = join(m.projeto, 'x.jsonl');
    writeFileSync(arq, [FERRAMENTA, TEXTO, JSON.stringify({ type: 'api-request' })].join('\n') + '\n' + FERRAMENTA.slice(0, 20));
    assert.equal(ultimaMensagem(arq), TEXTO);
    assert.equal(ultimaMensagem(join(m.projeto, 'nao-existe')), null);
    writeFileSync(arq, REAL);
    assert.equal(ehRespostaFinal(ultimaMensagem(arq) ?? ''), true, 'o transcript real termina com a resposta final');
  } finally { m.limpar(); }
});

test('lerMeta tolera arquivo ausente, quebrado e tipo inválido', () => {
  const m = montar();
  try {
    const arq = join(m.projeto, 'm.json');
    assert.deepEqual(lerMeta(arq), { agentType: null, finished: false });
    writeFileSync(arq, '{"agentType":');
    assert.deepEqual(lerMeta(arq), { agentType: null, finished: false });
    writeFileSync(arq, JSON.stringify({ agentType: 'a\u001b[31m', finished: true }));
    assert.deepEqual(lerMeta(arq), { agentType: null, finished: true });
  } finally { m.limpar(); }
});

test('início com o tipo do meta e fim imediato quando o meta diz finished', () => {
  const m = montar();
  try {
    m.passar(0);
    assert.equal(m.sinais.length, 0);
    mkdirSync(m.pasta, { recursive: true });
    const meta = join(m.pasta, 'agent-a1.meta.json');
    writeFileSync(meta, JSON.stringify({ agentType: 'Explore' }));
    writeFileSync(join(m.pasta, 'agent-a1.jsonl'), FERRAMENTA + '\n');
    m.passar(10);
    assert.deepEqual(m.sinais, [{
      tipo: 'inicio', terminalId: 't1', sessionId: 's-1', agentId: 'a1', agentType: 'Explore',
      transcriptPath: join(m.projeto, 's-1.jsonl'), ts: 1010,
    }]);
    writeFileSync(meta, JSON.stringify({ agentType: 'Explore', finished: true }));
    m.passar(10);
    m.passar(5000);
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio', 'fim']);
  } finally { m.limpar(); }
});

test('sem meta: tipo genérico depois de 500 ms e fim só com resposta final e 2 s de silêncio', () => {
  const m = montar();
  try {
    mkdirSync(m.pasta, { recursive: true });
    const arq = join(m.pasta, 'agent-a1.jsonl');
    writeFileSync(arq, FERRAMENTA + '\n');
    m.passar(0);
    assert.equal(m.sinais.length, 0);
    m.passar(500);
    const inicio = m.sinais[0];
    assert.equal(inicio?.tipo === 'inicio' && inicio.agentType, 'subagente');
    m.passar(SILENCIO_FIM_MS * 5);
    assert.equal(m.sinais.length, 1, 'ferramenta pendente não é fim, mesmo parada');
    appendFileSync(arq, TEXTO + '\n');
    m.passar(10);
    m.passar(SILENCIO_FIM_MS - 1);
    assert.equal(m.sinais.length, 1);
    m.passar(1);
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio', 'fim']);
  } finally { m.limpar(); }
});

test('nomes fora do padrão são ignorados', () => {
  const m = montar();
  try {
    mkdirSync(m.pasta, { recursive: true });
    for (const n of ['agent-a b.jsonl', 'outro.jsonl', 'agent-.jsonl']) writeFileSync(join(m.pasta, n), TEXTO + '\n');
    m.passar(0);
    m.passar(5000);
    assert.deepEqual(m.sinais, []);
  } finally { m.limpar(); }
});
```
Run: `node --test --test-force-exit test/pasta-subagentes.test.ts` → FAIL (módulo não existe).

- [ ] **Step 2: implementação**

`src/main/subagentes/pasta-subagentes.ts`:
```ts
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { ID_AGENTE, tipoDeAgenteValido } from '../../shared/eventos.ts';
import type { SinalSubagente } from './sinais.ts';

// Plano B, sem hooks: acompanha <pasta do projeto>/<sessão>/subagents/ de UMA sessão (a que o app abriu com
// --session-id). Só leitura, por varredura: a pasta nem existe até o primeiro subagente.
export const SILENCIO_FIM_MS = 2000;
const ESPERA_META_MS = 500;
const CAUDA = 256 * 1024;
const TIPO_GENERICO = 'subagente';

interface Linha { type?: unknown; message?: { content?: unknown; stop_reason?: unknown } }

function interpretar(linha: string): Linha | null {
  try {
    const o: unknown = JSON.parse(linha);
    return o && typeof o === 'object' ? (o as Linha) : null;
  } catch { return null; }
}

/** Mensagem do assistente com texto e sem chamada de ferramenta. */
export function ehRespostaFinal(linha: string): boolean {
  const o = interpretar(linha);
  if (o?.type !== 'assistant' || !Array.isArray(o.message?.content) || o.message.stop_reason === 'tool_use') return false;
  const tipos = (o.message.content as ({ type?: unknown } | null)[]).map((b) => b?.type);
  return tipos.includes('text') && !tipos.includes('tool_use');
}

/** Última linha completa do tipo user/assistant (o Claude grava linhas internas depois das mensagens). */
export function ultimaMensagem(arquivo: string): string | null {
  let fd: number;
  try { fd = openSync(arquivo, 'r'); } catch { return null; }
  try {
    const tamanho = fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(CAUDA, tamanho));
    const lidos = readSync(fd, buf, 0, buf.length, tamanho - buf.length);
    const linhas = buf.subarray(0, lidos).toString('utf8').split('\n');
    linhas.pop(); // vazia, ou linha ainda sendo escrita
    for (const l of linhas.reverse()) {
      const tipo = interpretar(l)?.type;
      if (tipo === 'user' || tipo === 'assistant') return l;
    }
    return null;
  } catch { return null; } finally { closeSync(fd); }
}

export function lerMeta(arquivo: string): { agentType: string | null; finished: boolean } {
  try {
    const o = JSON.parse(readFileSync(arquivo, 'utf8')) as { agentType?: unknown; finished?: unknown } | null;
    return { agentType: tipoDeAgenteValido(o?.agentType) ? o.agentType : null, finished: o?.finished === true };
  } catch { return { agentType: null, finished: false }; }
}

export interface OpcoesPasta {
  terminalId: string;
  sessionId: string;
  pastaProjeto: string;
  aoSinal: (s: SinalSubagente) => void;
  intervaloMs?: number;
  silencioMs?: number;
  agora?: () => number;
}

interface Visto { vistoEm: number; iniciado: boolean; tamanho: number; mudouEm: number; conferido: number; terminou: boolean }

export class ObservadorPastaSubagentes {
  private readonly o: OpcoesPasta;
  private readonly pasta: string;
  private readonly vistos = new Map<string, Visto>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(o: OpcoesPasta) {
    this.o = o;
    this.pasta = path.join(o.pastaProjeto, o.sessionId, 'subagents');
  }

  iniciar(): void {
    if (!this.timer) this.timer = setInterval(() => this.varrerAgora(), this.o.intervaloMs ?? 250);
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  varrerAgora(): void {
    let nomes: string[];
    try { nomes = readdirSync(this.pasta); } catch { return; } // ainda sem subagentes
    for (const n of nomes) {
      const agentId = /^agent-(.+)\.jsonl$/.exec(n)?.[1];
      if (agentId && ID_AGENTE.test(agentId)) this.conferir(agentId, path.join(this.pasta, n));
    }
  }

  private conferir(agentId: string, arquivo: string): void {
    const agora = (this.o.agora ?? Date.now)();
    const { terminalId, sessionId } = this.o;
    let tamanho: number;
    try { tamanho = statSync(arquivo).size; } catch { return; }
    let v = this.vistos.get(agentId);
    if (!v) {
      v = { vistoEm: agora, iniciado: false, tamanho, mudouEm: agora, conferido: -1, terminou: false };
      this.vistos.set(agentId, v);
    }
    if (v.terminou) return;
    if (tamanho !== v.tamanho) { v.tamanho = tamanho; v.mudouEm = agora; }
    const meta = lerMeta(path.join(this.pasta, `agent-${agentId}.meta.json`));
    if (!v.iniciado) {
      if (!meta.agentType && agora - v.vistoEm < ESPERA_META_MS) return;
      v.iniciado = true;
      this.o.aoSinal({
        tipo: 'inicio', terminalId, sessionId, agentId, agentType: meta.agentType ?? TIPO_GENERICO,
        transcriptPath: path.join(this.o.pastaProjeto, `${sessionId}.jsonl`), ts: agora,
      });
    }
    let terminou = meta.finished;
    if (!terminou && agora - v.mudouEm >= (this.o.silencioMs ?? SILENCIO_FIM_MS) && v.conferido !== tamanho) {
      v.conferido = tamanho; // parado: relê o fim do arquivo só se ele voltar a crescer
      terminou = ehRespostaFinal(ultimaMensagem(arquivo) ?? '');
    }
    if (!terminou) return;
    v.terminou = true;
    this.o.aoSinal({ tipo: 'fim', terminalId, sessionId, agentId, ts: agora });
  }
}
```

- [ ] **Step 3: testes passam**

Run: `node --test --test-force-exit test/pasta-subagentes.test.ts` → `ℹ pass 6`. Depois `npm test`, `npm run typecheck`, `npm run build`.

- [ ] **Step 4: Commit**

```bash
git add src/main/subagentes/pasta-subagentes.ts test/pasta-subagentes.test.ts
git commit -m "feat: início e fim de subagente pela pasta da sessão, sem hooks" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B2: (Plano B) Serviço por pasta, `--session-id` e ponta a ponta — substitui a Task 8

Só se `Caminho escolhido: PLANO-B`. Depois dela, siga para a Task 9 com as notas "Plano B".

**Files:**
- Create: `src/main/subagentes/servico.ts`, `test/fixtures/subagente/claude-falso-pasta.cjs`
- Test: `test/servico-subagentes.test.ts`, `test/subagente-ponta-a-ponta.test.ts`

**Interfaces:**
- Consumes: `ObservadorPastaSubagentes` (B1); `CentralSubagentes` (Task 6); `pastaProjetoClaude` (Task 5); `ExtrasLancamento`, `ContextoLancamento` (Task 7).
- Produces: `ServicoSubagentes` com os mesmos métodos da Task 8; as opções são só as que este caminho usa:
  ```ts
  export interface OpcoesServico {
    raizProjetos: string; aoEvento: (e: Evento) => void; aoDados: (d: DadosSubagente) => void;
    intervaloPastaMs?: number; intervaloLeitorMs?: number; log?: (m: string) => void;
  }
  export interface ServicoSubagentes {
    extrasClaude(ctx: ContextoLancamento): ExtrasLancamento | null;   // { args: ['--session-id', <uuid>], env: {} }
    aoTerminalEncerrado(id: string): void;
    estado(): EstadoSubagentes;                                       // sempre disponível: não há o que preparar
    parar(): void;
  }
  export function criarServicoSubagentes(o: OpcoesServico): ServicoSubagentes;
  ```

- [ ] **Step 1: "claude de mentira" sem hooks**

`test/fixtures/subagente/claude-falso-pasta.cjs`:
```js
'use strict';
// Simula o Claude Code para o ponta a ponta do plano B: com --session-id, escreve o transcript real anonimizado
// aos poucos em FAKE_RAIZ_PROJETOS (nunca no ~/.claude real) e marca o fim no meta. Não usa hooks.
const fs = require('node:fs');
const path = require('node:path');

const sid = process.argv[process.argv.indexOf('--session-id') + 1];
const pasta = path.join(process.env.FAKE_RAIZ_PROJETOS, process.cwd().replace(/[^A-Za-z0-9]/g, '-'), sid, 'subagents');
const transcript = path.join(pasta, 'agent-a1.jsonl');
const meta = path.join(pasta, 'agent-a1.meta.json');
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

process.stdout.write('claude falso\r\n');
fs.mkdirSync(pasta, { recursive: true });
fs.writeFileSync(meta, JSON.stringify({ agentType: 'general-purpose' }));
const linhas = fs.readFileSync(path.join(__dirname, 'transcript-agente.jsonl'), 'utf8').split('\n').filter(Boolean);
for (let i = 0; i < linhas.length; i += 5) {
  fs.appendFileSync(transcript, linhas.slice(i, i + 5).join('\n') + '\n');
  dormir(150);
}
fs.writeFileSync(meta, JSON.stringify({ agentType: 'general-purpose', finished: true }));
dormir(1000); // a sessão continua depois do subagente
process.stdout.write('fim\r\n');
```

- [ ] **Step 2: testes que falham**

`test/servico-subagentes.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServicoSubagentes } from '../src/main/subagentes/servico.ts';
import { pastaProjetoClaude } from '../src/main/subagentes/transcript.ts';
import type { Evento } from '../src/shared/eventos.ts';

const esperar = async (cond: () => boolean, ms = 3000) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};

test('cada Claude ganha uma sessão própria; fim do terminal fecha os subagentes dele', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'servico-pasta-'));
  const raiz = join(tmp, 'projects');
  const eventos: Evento[] = [];
  const servico = criarServicoSubagentes({ raizProjetos: raiz, aoEvento: (e) => eventos.push(e), aoDados: () => {}, intervaloPastaMs: 20, intervaloLeitorMs: 20 });
  try {
    const a = servico.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: tmp });
    const b = servico.extrasClaude({ terminalId: 't2', comando: 'claude.cmd', cwd: tmp });
    assert.equal(a?.args[0], '--session-id');
    assert.match(a?.args[1] ?? '', /^[0-9a-f-]{36}$/);
    assert.notEqual(a?.args[1], b?.args[1]);
    assert.deepEqual(a?.env, {});
    const pasta = join(pastaProjetoClaude(raiz, tmp), a?.args[1] ?? '', 'subagents');
    mkdirSync(pasta, { recursive: true });
    writeFileSync(join(pasta, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'Explore' }));
    writeFileSync(join(pasta, 'agent-a1.jsonl'), '');
    await esperar(() => eventos.length > 0);
    const inicio = eventos[0];
    assert.deepEqual(inicio?.tipo === 'subagente.iniciado' && [inicio.terminalId, inicio.agentType], ['t1', 'Explore']);
    assert.equal(servico.estado().disponivel, true);
    assert.equal(servico.estado().ativos.length, 1);
    servico.aoTerminalEncerrado('t2');
    assert.equal(eventos.length, 1);
    servico.aoTerminalEncerrado('t1');
    const ultimo = eventos.at(-1);
    assert.equal(ultimo?.tipo === 'subagente.encerrado' && ultimo.motivo, 'terminal');
  } finally {
    servico.parar();
    rmSync(tmp, { recursive: true, force: true });
  }
});
```
`test/subagente-ponta-a-ponta.test.ts`:
```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GerenciadorPty } from '../src/main/pty-manager.ts';
import { criarServicoSubagentes } from '../src/main/subagentes/servico.ts';
import { formatarLinhaTranscript } from '../src/main/subagentes/transcript.ts';
import type { Evento } from '../src/shared/eventos.ts';

// Plano B no Windows: PTY real → shim claude.cmd → --session-id → pasta subagents/ → central → leitor.
const FX = fileURLToPath(new URL('./fixtures/subagente/', import.meta.url));
const esperar = async (cond: () => boolean, ms: number) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 20)); }
};

test('subagente do Claude abre, mostra o transcript e fecha sozinho, sem hooks', { skip: process.platform !== 'win32', timeout: 40000 }, async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ponta a ponta '));
  const raiz = join(tmp, 'projects');
  const shim = join(tmp, 'claude.cmd');
  writeFileSync(shim, `@echo off\r\nnode "${join(FX, 'claude-falso-pasta.cjs')}" %*\r\n`);
  const ordem: string[] = [];
  const eventos: Evento[] = [];
  let texto = '';
  const servico = criarServicoSubagentes({
    raizProjetos: raiz, intervaloPastaMs: 50, intervaloLeitorMs: 50,
    aoEvento: (e) => { eventos.push(e); ordem.push(e.tipo); }, aoDados: (d) => { ordem.push('dados'); texto += d.texto; },
  });
  const saida: string[] = [];
  const g = new GerenciadorPty((e) => eventos.push(e), (_id, d) => saida.push(d), {
    resolverComando: () => shim, extrasClaude: servico.extrasClaude, aoTerminalEncerrado: servico.aoTerminalEncerrado,
  });
  const antes = process.env.FAKE_RAIZ_PROJETOS;
  process.env.FAKE_RAIZ_PROJETOS = raiz;
  try {
    g.criar({ id: 't-e2e', tipo: 'claude', cwd: tmp, cols: 120, rows: 30 });
    await esperar(() => eventos.some((e) => e.tipo === 'terminal.estado' && e.estado === 'encerrado'), 30000);
    assert.equal(ordem[0], 'subagente.iniciado', saida.join(''));
    assert.equal(ordem.at(-1), 'subagente.encerrado');
    const ultimo = eventos.filter((e) => e.tipo === 'subagente.encerrado');
    assert.deepEqual(ultimo.map((e) => e.tipo === 'subagente.encerrado' && e.motivo), ['fim']);
    assert.equal(texto, readFileSync(join(FX, 'transcript-agente.jsonl'), 'utf8').split('\n').map(formatarLinhaTranscript).join(''));
  } finally {
    g.encerrarTodos();
    servico.parar();
    if (antes === undefined) delete process.env.FAKE_RAIZ_PROJETOS; else process.env.FAKE_RAIZ_PROJETOS = antes;
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
```
Run: `node --test --test-force-exit test/servico-subagentes.test.ts test/subagente-ponta-a-ponta.test.ts` → FAIL (módulo não existe).

- [ ] **Step 3: implementação**

`src/main/subagentes/servico.ts`:
```ts
import { randomUUID } from 'node:crypto';
import type { DadosSubagente, EstadoSubagentes, Evento } from '../../shared/eventos.ts';
import type { ContextoLancamento, ExtrasLancamento } from '../pty-manager.ts';
import { CentralSubagentes } from './central.ts';
import { ObservadorPastaSubagentes } from './pasta-subagentes.ts';
import { pastaProjetoClaude } from './transcript.ts';

// Painéis de subagente sem hooks (plano B): cada Claude aberto pelo app recebe um --session-id próprio e o app
// acompanha, só lendo, a pasta subagents/ dessa sessão. Limite: depois de /clear ou /resume a sessão é outra.
export interface OpcoesServico {
  raizProjetos: string;
  aoEvento: (e: Evento) => void;
  aoDados: (d: DadosSubagente) => void;
  intervaloPastaMs?: number;
  intervaloLeitorMs?: number;
  log?: (m: string) => void;
}
export interface ServicoSubagentes {
  extrasClaude(ctx: ContextoLancamento): ExtrasLancamento | null;
  aoTerminalEncerrado(id: string): void;
  estado(): EstadoSubagentes;
  parar(): void;
}

export function criarServicoSubagentes(o: OpcoesServico): ServicoSubagentes {
  const central = new CentralSubagentes({
    raizProjetos: o.raizProjetos, aoEvento: o.aoEvento, aoDados: o.aoDados, intervaloLeitorMs: o.intervaloLeitorMs,
    aoDescartar: (m) => o.log?.(`sinal descartado: ${m}`),
  });
  const observadores = new Map<string, ObservadorPastaSubagentes>();
  return {
    extrasClaude(ctx) {
      const sessionId = randomUUID();
      const obs = new ObservadorPastaSubagentes({
        terminalId: ctx.terminalId, sessionId, pastaProjeto: pastaProjetoClaude(o.raizProjetos, ctx.cwd),
        aoSinal: (s) => central.receber(s), intervaloMs: o.intervaloPastaMs,
      });
      observadores.set(ctx.terminalId, obs);
      obs.iniciar();
      return { args: ['--session-id', sessionId], env: {} };
    },
    aoTerminalEncerrado(id) {
      const obs = observadores.get(id);
      obs?.varrerAgora(); // o fim do subagente pode ter sido gravado agora mesmo
      obs?.parar();
      observadores.delete(id);
      central.encerrarTerminal(id);
    },
    estado: () => ({ disponivel: true, motivo: null, ativos: central.listarAtivos() }),
    parar() {
      for (const obs of observadores.values()) obs.parar();
      observadores.clear();
      central.parar();
    },
  };
}
```

- [ ] **Step 4: testes passam**

Run: `node --test --test-force-exit test/servico-subagentes.test.ts test/subagente-ponta-a-ponta.test.ts` → `ℹ pass 2` (Windows). Depois `npm test`, `npm run typecheck`, `npm run build`.

- [ ] **Step 5: Commit**

```bash
git add src/main/subagentes/servico.ts test/fixtures/subagente/claude-falso-pasta.cjs test/servico-subagentes.test.ts test/subagente-ponta-a-ponta.test.ts
git commit -m "feat: serviço de subagentes pela pasta da sessão com teste ponta a ponta" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Pre-flight conflict scan

### Entre tasks (arquivos e interfaces compartilhados)

| Par | Compartilham | Situação | Decisão |
|---|---|---|---|
| Outra mudança (nomes/lateral) × 9, 11 | `api.ts`, `ipc.ts`, `preload.ts`, `cartao-terminal.ts`, `terminais.ts` | Conflito se rodarem juntas | Este plano só começa com a outra commitada; reler os arquivos antes de editar |
| Outra mudança × 2 | `test/db.test.ts`; `user_version` | Só o arquivo de teste é comum | Task 2 acrescenta um teste no fim; nenhuma migração neste plano |
| 1 × 3, 4, 5, 6, 8, B1, B2 | `test/fixtures/subagente/*` | A 1 cria; as outras só leem (8 e B2 acrescentam um `claude-falso*.cjs`) | Nenhuma task edita fixture gerada; para mudar, rode de novo o script da 1 |
| 1 × todas | `package.json` (`npm test`) | Só a 1 altera | Sem `--test-force-exit` os testes com PTY real (1, 8, B2) não terminam |
| 2 × 3 | Padrão `ID_TERMINAL` repetido no `hook.cjs` | Duplicação necessária: o hook roda sem dependências | Comentário nos dois lados; os testes da 3 cobrem id inválido |
| 3 × 4 | Formato da linha da fila | `{ evento, ts, …campos }` nas duas | O ponta a ponta da 8 passa pelo hook real e pela fila real |
| 4/B1 × 6 | `SinalSubagente` | Definido na 2; `transcriptPath` é o da sessão PAI | O evento `subagente.iniciado` leva o caminho do subagente, derivado na 6 |
| 5 × 6 | `Leitor`, `OpcoesLeitor` | `finalizar()` é síncrono | É o que garante dados antes de `encerrado`; não torne assíncrono |
| 7 × 8/B2 | `ExtrasLancamento`, `ContextoLancamento`, `aoTerminalEncerrado` | Definidos na 7; `cwd` só é usado na B2 | O contexto já nasce com `cwd` |
| 8 × B2 | `servico.ts`, `servico-subagentes.test.ts`, `subagente-ponta-a-ponta.test.ts` | Mesmos nomes | Exclusivas: só uma das duas roda |
| 8/B2 × 9 | `criarServicoSubagentes` | `ServicoSubagentes` igual; `OpcoesServico` diferente | A 9 traz as duas chamadas |
| 3 × 9 | `hook.cjs` → `dist/main/hook.cjs` | Só no caminho HOOKS | No Plano B pule o step de build da 9 |
| 9 × 11 | `Api`, `preload-falso.cjs` | A api falsa repete a `Api` e não passa pelo typecheck | Se a outra mudança acrescentar métodos que a tela chama, inclua-os na api falsa |
| 10 × 11 | `subagentes-logica.ts` | A 11 só consome | `tituloSubagente` recebe o número e o título já resolvidos por `nome-terminal.ts` |

### Cada task consigo mesma

| Task | Verificado | Decisão |
|---|---|---|
| 1 | "No máximo 2 execuções pagas" × repetir até dar certo | `SEM-LOGIN` não conta como paga; a segunda falha para o plano e volta ao controlador |
| 1 | "Nunca tocar em `~/.claude`" × fixtures vindas de lá | O script só lê o transcript do spike; a saída é anonimizada e conferida pelo script e pelo teste |
| 2 | O spec põe `subagente.dados` junto dos eventos × todo `Evento` vai para o SQLite | Canal e tipo próprios, fora da união |
| 3 | O teste de stdin que não fecha espera 3 s | Aceito: cobre o hook que ficaria preso |
| 4 | Apagar filas ao iniciar × outra instância do app | O app tem trava de instância única |
| 5 | Limite de 200 KB × texto final do subagente | Depois do limite só sai o aviso; o registro completo continua no disco |
| 6 | `fim` antes de `inicio` | O `inicio` atrasado é ignorado: não abre painel que nunca fecharia |
| 7 | Aviso de fim em três lugares (`falhar`, `onExit`, `fechar`) | `avisouFim` garante uma chamada por terminal |
| 8 | Ponta a ponta só no Windows | O app é só Windows; os unitários rodam em qualquer sistema |
| 9 | Canal novo sem argumentos | Pedido com argumento é recusado |
| 11 | Painéis usam a classe `.ct` (grade, F6) × código que supõe `.ct` = terminal | `inserir`, `remover` e `aplicarLayout` filtram por `itens` ou `hidden` |
| 12 | Checklist × implementador | Só a pessoa marca itens; quem implementa não roda o Claude real |
| B1 | 2 s de silêncio pode fechar cedo um texto seguido de ferramenta demorada | Aceito pelo spec ("menos exato"); `stop_reason: tool_use` e `finished` reduzem o caso |

### Cobertura do spec

| Spec | Task |
|---|---|
| Verificações 1 e 2 | 1 |
| Verificação 3 (`/clear`, `/resume`, interrupção, aninhados) | 12 (checklist); simultâneos também na 6 e na 11 |
| Componentes 1 e 2 / 3 / 4 / 5 / 6 | 3 / 7 e 8 / 4 / 5 e 6 / 10 e 11 |
| Plano B | B1 e B2 |
| Falhas e privacidade | 3, 4, 5, 8, 9 (dados e caminhos), 11 (nota no cartão) |
| Aceite 1, 2 e 3 | 8 ou B2 (sequência), 11 (tela), 12 (Claude real) |
| Aceite 4 e 5 | 3 (hook nunca falha), 7 (extras opcionais), 1 e 12 (`~/.claude` e hooks do usuário) |
| Aceite 6 | 10, 11 e 12 |
