# Conflito, parte 1: Corrigir com agente e o parâmetro (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Resolver com o Claude" vira "Corrigir com agente". Com o parâmetro "Comando do agente de conflito" preenchido (ex.:
`/altis-git-merge`), o terminal da IA do Chat abre com `<comando> <pedido de hoje>`; vazio, com o pedido de hoje.

**Architecture:** As regras do parâmetro (validar, ler, montar o pedido, a dica) são funções puras em `src/shared/git.ts`,
usadas pelo main (validação ao salvar e montagem do pedido no canal `git:resolverComIa`) e pela tela (aviso ao digitar e a
dica embaixo do botão). O main lê o parâmetro na hora do clique, então a tela nunca manda o comando.

**Tech Stack:** TypeScript (Node 22, `node --test` com remoção de tipos), Electron, SQLite (`node:sqlite`, tabela `config`),
testes de tela em `test/tela/*.cjs` (`npm run test:tela`).

**Spec:** `docs/superpowers/specs/2026-12-14-terminal-ia-v2-conflito-historico-design.md` (§1). Esta é a parte 1 da "Ordem de
entrega"; as partes 2 a 4 ganham planos próprios quando esta estiver entregue. O botão "Corrigir manualmente" da §1 entra
com a parte 4 (janela Conflitos), que é o que ele abre. A "dica" da §1 é uma linha de texto embaixo do botão, ligada por
`aria-describedby` (o balão do app só existe para o botão de ícone "Sugerir").

## Global Constraints

- Chave `conflito.comandoAgente`, vazia por padrão; vale para todos os projetos (config global).
- Uma linha, até 80 caracteres, sem aspas, `%` nem `!` (a regra de `seguroNoComando`); conferido na tela ao digitar e no main
  ao salvar.
- Com comando: `<comando> <pedido de hoje>` num argumento só; sem comando: o pedido de hoje, sem mudança.
- Terminal da IA do Chat, como hoje; a dica diz o nome da IA do Chat, não "Claude" fixo.
- Telas: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, AA nos 13 temas, estado nunca só
  pela cor, `textContent`, PT-BR, sem dependência nova. Regra no main/shared; handler de clique só chama `window.api`.
- Campo de texto: com 80 caracteres e na janela mínima (884×561), nada passa da largura.
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Regras do comando do agente em `src/shared/git.ts`

**Files:**
- Modify: `src/shared/git.ts` (fim do arquivo)
- Modify: `src/main/git/servico.ts:11-15` (import) e `:227-228` (tira a cópia local de `seguroNoComando`)
- Test: `test/git-agente.test.ts` (novo)

**Interfaces:**
- Produces (todas exportadas de `src/shared/git.ts`):
  - `CHAVE_COMANDO_AGENTE: 'conflito.comandoAgente'`
  - `MAX_COMANDO_AGENTE: 80`
  - `seguroNoComando(t: string): boolean`
  - `erroDoComandoAgente(v: unknown): string | null`
  - `comandoDoAgente(v: unknown): string`
  - `pedidoAoAgente(comando: string, pedido: string): string`
  - `dicaDoAgente(nomeIa: string, comando: string): string`

- [ ] **Step 1: Escrever o teste que falha**

Criar `test/git-agente.test.ts`:

```ts
// "Corrigir com agente": o comando do parâmetro (Configurações → Parâmetros) vai na frente do pedido de hoje. Regras puras,
// usadas pelo main (salvar e montar o pedido) e pela tela (aviso ao digitar e a dica embaixo do botão).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAVE_COMANDO_AGENTE, comandoDoAgente, dicaDoAgente, erroDoComandoAgente, MAX_COMANDO_AGENTE, pedidoAoAgente, seguroNoComando,
} from '../src/shared/git.ts';

test('a chave e o limite do parâmetro', () => {
  assert.equal(CHAVE_COMANDO_AGENTE, 'conflito.comandoAgente');
  assert.equal(MAX_COMANDO_AGENTE, 80);
});

test('erroDoComandoAgente: aceita vazio, o comando com argumentos e 80 caracteres; recusa o resto com o motivo', () => {
  for (const bom of ['', '/altis-git-merge', '/altis-git-merge resolver conflito', '  /x  ', 'x'.repeat(80)]) {
    assert.equal(erroDoComandoAgente(bom), null, JSON.stringify(bom));
  }
  assert.equal(erroDoComandoAgente('x'.repeat(81)), 'Use até 80 caracteres.');
  assert.equal(erroDoComandoAgente('/a\n/b'), 'Use uma linha só.');
  assert.equal(erroDoComandoAgente('/a\r/b'), 'Use uma linha só.');
  for (const ruim of ['/a "b"', '/a %PATH%', '/a !x', '/a\tb', '/a\u0000']) {
    assert.equal(erroDoComandoAgente(ruim), 'Sem aspas, % nem !.', JSON.stringify(ruim));
  }
  for (const ruim of [null, undefined, 7, ['/x'], { c: '/x' }]) {
    assert.equal(erroDoComandoAgente(ruim), 'Comando inválido.', JSON.stringify(ruim));
  }
});

test('comandoDoAgente: o guardado sem espaços nas pontas; vazio quando falta ou não serve', () => {
  assert.equal(comandoDoAgente('  /altis-git-merge  '), '/altis-git-merge');
  assert.equal(comandoDoAgente(''), '');
  assert.equal(comandoDoAgente('   '), '');
  for (const ruim of [undefined, null, 3, '/a "b"', 'x'.repeat(81), '/a\nb']) assert.equal(comandoDoAgente(ruim), '', JSON.stringify(ruim));
});

test('pedidoAoAgente: com comando, ele na frente do pedido; sem comando, o pedido de hoje', () => {
  assert.equal(pedidoAoAgente('/altis-git-merge', 'Resolva os conflitos.'), '/altis-git-merge Resolva os conflitos.');
  assert.equal(pedidoAoAgente('', 'Resolva os conflitos.'), 'Resolva os conflitos.');
  assert.ok(seguroNoComando(pedidoAoAgente('/altis-git-merge', 'Resolva os conflitos.')));
});

test('dicaDoAgente: diz a IA do Chat e o comando, ou o pedido padrão', () => {
  assert.equal(dicaDoAgente('Claude', '/altis-git-merge'), 'Abre o Claude com /altis-git-merge');
  assert.equal(dicaDoAgente('Codex', ''), 'Abre o Codex com o pedido padrão');
});

test('seguroNoComando: a mesma regra do pedido (sem aspas, %, ! nem controle)', () => {
  assert.equal(seguroNoComando('Resolva os conflitos de a.ts.'), true);
  for (const ruim of ['"', '%', '!', '\n', '\u007f']) assert.equal(seguroNoComando(`a${ruim}b`), false, JSON.stringify(ruim));
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test test/git-agente.test.ts`
Expected: FAIL, `SyntaxError: The requested module '../src/shared/git.ts' does not provide an export named 'CHAVE_COMANDO_AGENTE'`.

- [ ] **Step 3: Implementar no fim de `src/shared/git.ts`**

```ts
/** Configurações → Parâmetros: o comando que vai na frente do pedido de "Corrigir com agente" (ex.: /altis-git-merge). */
export const CHAVE_COMANDO_AGENTE = 'conflito.comandoAgente';
export const MAX_COMANDO_AGENTE = 80;

/** Texto seguro como argumento de uma CLI aberta por .cmd (prepararArgumentos, pty-manager.ts): sem aspas, %, ! nem controle. */
export const seguroNoComando = (t: string): boolean => !/["%!\u0000-\u001f\u007f]/.test(t);

/** Por que o comando do agente não serve (null: serve). Vazio serve: vale o pedido padrão. */
export function erroDoComandoAgente(v: unknown): string | null {
  if (typeof v !== 'string') return 'Comando inválido.';
  if (/[\r\n]/.test(v)) return 'Use uma linha só.';
  if (v.length > MAX_COMANDO_AGENTE) return `Use até ${MAX_COMANDO_AGENTE} caracteres.`;
  if (!seguroNoComando(v)) return 'Sem aspas, % nem !.';
  return null;
}

/** O comando guardado, pronto para usar: sem espaços nas pontas; '' quando falta ou não serve (vale o pedido padrão). */
export function comandoDoAgente(v: unknown): string {
  return typeof v === 'string' && erroDoComandoAgente(v) === null ? v.trim() : '';
}

/** O pedido que vai para a IA, num argumento só: o comando na frente do pedido de hoje; sem comando, o pedido de hoje. */
export function pedidoAoAgente(comando: string, pedido: string): string {
  return comando ? `${comando} ${pedido}` : pedido;
}

/** O que "Corrigir com agente" vai fazer, na linha embaixo do botão. */
export function dicaDoAgente(nomeIa: string, comando: string): string {
  return comando ? `Abre o ${nomeIa} com ${comando}` : `Abre o ${nomeIa} com o pedido padrão`;
}
```

- [ ] **Step 4: Usar a regra compartilhada no serviço**

Em `src/main/git/servico.ts`, apagar as linhas 227-228:

```ts
/** Texto seguro como argumento de uma CLI aberta por .cmd (prepararArgumentos, pty-manager.ts). */
const seguroNoComando = (t: string): boolean => !/["%!\u0000-\u001f\u007f]/.test(t);
```

e acrescentar `seguroNoComando` ao import de `'../../shared/git.ts'` (linhas 11-15), logo depois de `nomeDeRamoAceito,`:

```ts
  ESCOLHAS_CONFLITO, ESCOLHAS_DO_TIPO, LIMITE_SUGESTAO, MAX_MENSAGEM, MAX_MUDANCAS, nomeDeRamoAceito, seguroNoComando, textoArquivos, textoCommits, textoNomesInvalidos, TEXTO_NOMES_NAO_CONFERIDOS,
```

- [ ] **Step 5: Rodar os testes e o typecheck**

Run: `node --test test/git-agente.test.ts test/git-servico.test.ts test/git-casos.test.ts`
Expected: PASS (os de serviço provam que o pedido de hoje não mudou).
Run: `npm run typecheck`
Expected: sem erros.

- [ ] **Step 6: Commit**

```bash
git add src/shared/git.ts src/main/git/servico.ts test/git-agente.test.ts
git commit -F - <<'EOF'
feat(conflito): regras do comando do agente (validar, ler, montar o pedido e a dica) em shared/git

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 2: O main guarda o parâmetro conferido e o usa em `git:resolverComIa`

**Files:**
- Modify: `src/main/terminais-ipc.ts:89-93` (`configRecusada`) e imports (`:3-12`)
- Modify: `src/main/git/ipc.ts:6`, `:12-17` (`DepsIpcGit`), `:58-62` (`resolverComIa`)
- Modify: `src/main/main.ts:21` (import) e `:193-196` (deps do git)
- Test: `test/terminais-ipc.test.ts` (teste novo no fim), `test/git-ipc.test.ts` (`montar` e teste novo)

**Interfaces:**
- Consumes: `CHAVE_COMANDO_AGENTE`, `erroDoComandoAgente`, `comandoDoAgente`, `pedidoAoAgente` (Task 1).
- Produces: `DepsIpcGit.comandoAgente: () => string` (o comando já conferido e sem espaços nas pontas; '' sem comando).

- [ ] **Step 1: Escrever os testes que falham**

No fim de `test/terminais-ipc.test.ts`:

```ts
test('configRecusada: conflito.comandoAgente só aceita uma linha de até 80, sem aspas, % nem !', () => {
  for (const bom of ['', '/altis-git-merge', '/altis-git-merge resolver conflito', 'x'.repeat(80)]) {
    assert.equal(configRecusada('conflito.comandoAgente', bom), null, JSON.stringify(bom));
  }
  assert.equal(configRecusada('conflito.comandoAgente', 'x'.repeat(81)), 'Use até 80 caracteres.');
  assert.equal(configRecusada('conflito.comandoAgente', '/a\n/b'), 'Use uma linha só.');
  assert.equal(configRecusada('conflito.comandoAgente', '/a "b"'), 'Sem aspas, % nem !.');
  assert.equal(configRecusada('conflito.comandoAgente', 7), 'Comando inválido.');
  assert.equal(configRecusada('conflito.comandoAgente', null), 'Comando inválido.');
});
```

Em `test/git-ipc.test.ts`, trocar o começo de `montar` e o objeto de deps (linhas 11 e 21-24):

```ts
function montar(ia: 'claude' | 'codex' = 'claude', comando = '') {
```

```ts
  registrarIpcGit({ handle: (c, f) => { assert.ok(!canais.has(c)); canais.set(c, f); } }, servico, () => janela, {
    iaDoChat: () => ia,
    comandoAgente: () => comando,
    abrirTerminal: (...a) => { terminais.push(a); return { ok: true, dados: { id: 't1' } as never }; },
  });
```

e acrescentar no fim do arquivo:

```ts
test('corrigir com agente: com o comando do parâmetro, ele vai na frente do pedido, num argumento só', async () => {
  const c = montar('claude', '/altis-git-merge');
  const r = await c.pedir('resolverComIa', 4);
  assert.deepEqual(r, { ok: true, dados: { id: 't1' } });
  assert.deepEqual(c.terminais, [[4, 'claude', '/altis-git-merge Resolva os conflitos.']]);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test test/terminais-ipc.test.ts test/git-ipc.test.ts`
Expected: FAIL. `configRecusada` devolve `null` para `'x'.repeat(81)`, e o terminal recebe `'Resolva os conflitos.'` sem o comando.

- [ ] **Step 3: `configRecusada` confere a chave nova**

Em `src/main/terminais-ipc.ts`, acrescentar aos imports:

```ts
import { CHAVE_COMANDO_AGENTE, erroDoComandoAgente } from '../shared/git.ts';
```

e trocar a função (linhas 89-93):

```ts
/**
 * Valor que config:salvar recusa (null: aceita). A aba ativa precisa ser um id de terminal, ou null; o comando do agente de
 * conflito, uma linha que pode ir como argumento da CLI (erroDoComandoAgente).
 */
export function configRecusada(chave: string, valor: unknown): string | null {
  if (chave === CHAVE_COMANDO_AGENTE) return erroDoComandoAgente(valor);
  if (chave !== CHAVE_TERMINAL_ATIVO) return null;
  return valor === null || (typeof valor === 'string' && ID_TERMINAL.test(valor)) ? null : 'Terminal inválido.';
}
```

- [ ] **Step 4: O canal monta o pedido com o comando**

Em `src/main/git/ipc.ts`, trocar o import da linha 6:

```ts
import { ESCOLHAS_CONFLITO, MAX_MENSAGEM, MAX_MUDANCAS, nomeDeRamoAceito, pedidoAoAgente, type EscolhaConflito } from '../../shared/git.ts';
```

acrescentar em `DepsIpcGit` (depois de `iaDoChat`):

```ts
  /** O comando do agente de conflito (Configurações → Parâmetros), já conferido; '': o pedido padrão. */
  comandoAgente: () => string;
```

e trocar `resolverComIa` (linhas 58-62):

```ts
  canal('resolverComIa', [], async (id) => {
    const pedido = await servico.pedidoDeResolucao(id);
    if (!pedido.ok) return pedido;
    return deps.abrirTerminal(id, deps.iaDoChat(), pedidoAoAgente(deps.comandoAgente(), pedido.dados));
  });
```

Atualizar o comentário de cabeçalho do teste `test/git-ipc.test.ts` (linha 2) para: `// { ok, dados | erro }. "Corrigir com agente" abre um terminal da IA do Chat no projeto, com o pedido já escrito (e o comando do parâmetro na frente).`

- [ ] **Step 5: Ligar no `main.ts`**

Em `src/main/main.ts`, acrescentar o import (perto da linha 21):

```ts
import { CHAVE_COMANDO_AGENTE, comandoDoAgente } from '../shared/git.ts';
```

e, nas deps de `registrarIpcGit` (linhas 193-196):

```ts
    registrarIpcGit(ipcMain, servicoGit, () => win, {
      iaDoChat: () => iaDoChat(b.obterConfig<unknown>(CHAVE_IA_CHAT, 'claude')),
      comandoAgente: () => comandoDoAgente(b.obterConfig<unknown>(CHAVE_COMANDO_AGENTE, '')),
      abrirTerminal: (id, tipo, pedido) => criarTerminal(b, g, id, tipo, pedido),
    });
```

- [ ] **Step 6: Rodar os testes e o typecheck**

Run: `node --test test/terminais-ipc.test.ts test/git-ipc.test.ts test/pty-extras.test.ts`
Expected: PASS (o de `pty-extras` prova que o pedido segue como último argumento).
Run: `npm run typecheck`
Expected: sem erros.

- [ ] **Step 7: Commit**

```bash
git add src/main/terminais-ipc.ts src/main/git/ipc.ts src/main/main.ts test/terminais-ipc.test.ts test/git-ipc.test.ts
git commit -F - <<'EOF'
feat(conflito): o main confere o comando do agente ao salvar e o põe na frente do pedido do terminal da IA

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 3: A tela: o campo em Parâmetros e "Corrigir com agente" com a dica

**Files:**
- Create: `src/renderer/telas/comando-agente.ts`
- Modify: `src/renderer/telas/configuracoes.ts:14` (import) e `:34` (bloco novo em Parâmetros)
- Modify: `src/renderer/git/painel-commit.ts:9`, `:63-64`, `:88`, `:206-209`, `:307`, `:579-582`
- Modify: `src/renderer/git/git-tela.ts:7-8`, `:151`, `:170-172`, `:322-323`, `:346`
- Modify: `src/renderer/app.css` (depois da linha 1176)
- Modify: comentários com "Resolver com o Claude": `src/renderer/arquivos/arquivos-tela.ts:61`, `src/renderer/git/git-tela.ts:34`, `src/renderer/telas/terminais.ts:511`
- Test: `test/tela/configuracoes.cjs` (teste das caixas de Parâmetros e teste novo), `test/tela/git.cjs` (teste da junção parada)

**Interfaces:**
- Consumes: `CHAVE_COMANDO_AGENTE`, `MAX_COMANDO_AGENTE`, `erroDoComandoAgente`, `comandoDoAgente`, `dicaDoAgente` (Task 1); `config:salvar` conferido pelo main (Task 2).
- Produces: `blocoComandoAgente(): HTMLElement` (ids `cf-agente-t`, `cf-comando-agente`, `cf-comando-agente-d`, `cf-comando-agente-erro`); `PainelCommit.definirAgente(nomeIa: string, comando: string): void` no lugar de `definirIa`; classe `.gc-agente-dica`.

- [ ] **Step 1: Escrever os testes de tela que falham**

Em `test/tela/configuracoes.cjs`, no teste `'Configurações: Conta tem só "Seu nome"; Parâmetros tem as caixas de hoje…'`, trocar as duas asserções de títulos e campos de Parâmetros (linhas 78-82):

```js
    assert.deepEqual(await titulos(j), ['H2 Parâmetros', 'H3 Terminais', 'H3 Arquivos', 'H3 IA do Chat', 'H3 Conflito de git']);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cf-conteudo input')].map((c) => [c.id, c.type])`), [
      ['cf-cpu-pastas', 'checkbox'], ['cf-cpu', 'checkbox'], ['cf-paineis', 'checkbox'], ['cf-lados', 'checkbox'], ['cf-salvar-sozinho', 'checkbox'],
      ['cf-ia-claude', 'radio'], ['cf-ia-codex', 'radio'], ['cf-comando-agente', 'text'],
    ]);
```

e acrescentar um teste novo ao objeto `testes`, antes de `'Configurações pelo teclado: …'`:

```js
  async 'Parâmetros: "Comando do agente de conflito" grava o comando conferido, avisa o que não serve e cabe na janela mínima'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, largura: 884, altura: 561 });
    await j.configuracoes('parametros');
    assert.deepEqual(await j.js(`(() => { const e = document.getElementById('cf-comando-agente');
      return [e.labels[0].textContent, e.value, e.maxLength, e.placeholder, document.getElementById(e.getAttribute('aria-describedby')).textContent]; })()`),
      ['Comando do agente de conflito', '', 80, '/altis-git-merge',
        'Vazio: o pedido padrão vai para a IA do Chat. Preenchido (ex.: /altis-git-merge): o comando vai na frente do pedido.']);
    const escrever = (t) => j.js(`(() => { const e = document.getElementById('cf-comando-agente'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input')); })()`);
    // o que não serve: avisa ao digitar, com o motivo, e Salvar não grava
    await escrever('/altis-git-merge "x"');
    assert.deepEqual(await j.js(`[document.getElementById('cf-comando-agente-erro').textContent, document.getElementById('cf-comando-agente').getAttribute('aria-invalid')]`),
      ['Sem aspas, % nem !.', 'true']);
    await j.clicar('.cf-comando-agente-salvar');
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k === 'conflito.comandoAgente'), []);
    // o que serve: grava sem os espaços das pontas
    await escrever('  /altis-git-merge  ');
    assert.equal(await j.js(`document.getElementById('cf-comando-agente-erro').textContent`), '');
    await j.clicar('.cf-comando-agente-salvar');
    await j.ate(`window.falso.pedidos().salvar.some(([k]) => k === 'conflito.comandoAgente')`, 'gravou o comando');
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k === 'conflito.comandoAgente'), [['conflito.comandoAgente', '/altis-git-merge']]);
    assert.equal(await j.js(`document.getElementById('cf-comando-agente').value`), '/altis-git-merge');
    // volta a Parâmetros: o valor gravado aparece
    await j.clicar('.cf-menu [data-secao="conta"]'); await j.clicar('.cf-menu [data-secao="parametros"]');
    await j.ate(`document.getElementById('cf-comando-agente').value === '/altis-git-merge'`, 'valor gravado');
    // 80 caracteres na janela mínima: nada passa da largura
    await escrever('/' + 'x'.repeat(79));
    assert.equal(await j.js(`(() => { const p = document.getElementById('principal'); const e = document.getElementById('cf-comando-agente');
      const b = e.closest('.cf-bloco').getBoundingClientRect(); const c = e.getBoundingClientRect();
      return p.scrollWidth <= p.clientWidth && c.right <= b.right; })()`), true);
  },
```

Em `test/tela/git.cjs`, no teste `'git: junção parada: …'`, trocar as linhas 650-652:

```js
    await j.ate(`document.querySelector('.gc-agente-dica').textContent === 'Abre o Codex com o pedido padrão'`, 'IA do Chat');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.gc-parou > *')].map((e) => e.textContent)`),
      ['A junção parou: 2 arquivos com conflito', 'Nada foi perdido. Corrija com o agente, corrija você mesmo nos arquivos, ou desfaça a junção.',
        'Corrigir com agente', 'Abre o Codex com o pedido padrão', 'Desfazer a junção']);
    assert.equal(await j.js(`document.getElementById(document.querySelector('.gc-resolver').getAttribute('aria-describedby')).textContent`), 'Abre o Codex com o pedido padrão');
```

e, logo antes de `// Resolver com a IA: um terminal novo, à vista` (linha 682), acrescentar:

```js
    // com o comando no parâmetro, a dica o mostra ao reabrir o painel
    await j.js(`window.api.config.salvar('conflito.comandoAgente', '/altis-git-merge')`);
    await j.clicar(BOTAO); await j.clicar(BOTAO);
    await j.ate(`document.querySelector('.gc-agente-dica').textContent === 'Abre o Codex com /altis-git-merge'`, 'dica com o comando');
```

trocando também o comentário seguinte para `// Corrigir com agente: um terminal novo, à vista`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `TELA_SO="Parâmetros" npm run test:tela` e `TELA_SO="junção parada" npm run test:tela` (o `rodar.mjs` monta o
renderer sozinho; `TELA_SO` filtra pelo nome do teste, `test/tela/janela.cjs:540`).
Expected: FAIL (falta `H3 Conflito de git`, `#cf-comando-agente` e `.gc-agente-dica`).

- [ ] **Step 3: O bloco de Parâmetros**

Criar `src/renderer/telas/comando-agente.ts`:

```ts
// "Conflito de git" em Configurações → Parâmetros: o comando que vai na frente do pedido de "Corrigir com agente" (ex.:
// /altis-git-merge). Bloco inteiro e independente, como o da IA do Chat. A regra é a de shared/git.ts; o main confere de novo.
import { CHAVE_COMANDO_AGENTE, MAX_COMANDO_AGENTE, comandoDoAgente, erroDoComandoAgente } from '../../shared/git.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';

const AJUDA = 'Vazio: o pedido padrão vai para a IA do Chat. Preenchido (ex.: /altis-git-merge): o comando vai na frente do pedido.';

export function blocoComandoAgente(): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-agente-t');
  const h3 = el('h3', 'cf-bloco-t', 'Conflito de git');
  h3.id = 'cf-agente-t';
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const rotulo = el('label', undefined, 'Comando do agente de conflito');
  rotulo.htmlFor = 'cf-comando-agente';
  const entrada = el('input');
  entrada.id = 'cf-comando-agente';
  entrada.type = 'text';
  entrada.maxLength = MAX_COMANDO_AGENTE;
  entrada.placeholder = '/altis-git-merge';
  entrada.spellcheck = false;
  entrada.autocomplete = 'off';
  const ajuda = el('p', 'tela-sub', AJUDA);
  ajuda.id = 'cf-comando-agente-d';
  const salvar = el('button', 'btn btn-primario cf-comando-agente-salvar', 'Salvar comando');
  salvar.type = 'submit';
  const linha = el('div', 'bv-linha');
  linha.append(entrada, salvar);
  const erro = el('p', 'bv-erro');
  erro.id = 'cf-comando-agente-erro';
  erro.setAttribute('role', 'alert');
  form.append(rotulo, linha, ajuda, erro);
  bloco.append(h3, form);

  const descrever = (comErro: boolean): void => {
    entrada.setAttribute('aria-describedby', comErro ? 'cf-comando-agente-d cf-comando-agente-erro' : 'cf-comando-agente-d');
    if (comErro) entrada.setAttribute('aria-invalid', 'true'); else entrada.removeAttribute('aria-invalid');
  };
  const mostrarErro = (msg: string): void => { erro.textContent = msg; descrever(msg !== ''); };
  descrever(false);

  void window.api.config.obter<unknown>(CHAVE_COMANDO_AGENTE, '').then(
    (v) => { if (entrada.value === '') entrada.value = comandoDoAgente(v); },
    () => {},
  );

  entrada.addEventListener('input', () => { mostrarErro(erroDoComandoAgente(entrada.value) ?? ''); });
  let salvando = false; // Enter ou clique duplo não grava (nem avisa) duas vezes
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (salvando) return;
    const motivo = erroDoComandoAgente(entrada.value);
    if (motivo) { mostrarErro(motivo); entrada.focus(); return; }
    const comando = entrada.value.trim();
    salvando = true;
    void (async () => {
      try {
        let res;
        try { res = await window.api.config.salvar(CHAVE_COMANDO_AGENTE, comando); }
        catch { res = { ok: false as const, erro: 'Não foi possível salvar o comando.' }; }
        if (!res.ok) { mostrarErro(res.erro); return; }
        mostrarErro('');
        entrada.value = comando;
        avisar(comando ? 'Comando do agente salvo.' : 'Sem comando: vale o pedido padrão.');
      } finally { salvando = false; }
    })();
  });
  return bloco;
}
```

Em `src/renderer/telas/configuracoes.ts`, acrescentar o import depois da linha 14:

```ts
import { blocoComandoAgente } from './comando-agente.ts';
```

e trocar a linha 34:

```ts
    area.replaceChildren(secaoSimples('parametros', blocoTerminais(ctx), blocoArquivos(), blocoIaDoChat(), blocoComandoAgente()));
```

- [ ] **Step 4: O painel Commit: "Corrigir com agente" e a dica**

Em `src/renderer/git/painel-commit.ts`:

Import (linha 9):

```ts
import { dicaDoAgente, ESCOLHAS_DO_TIPO, type ArquivoConflito, type EstadoGit, type MarcaMudanca } from '../../shared/git.ts';
```

Interface (linhas 63-64), no lugar de `definirIa`:

```ts
  /** O nome da IA do Chat e o comando do parâmetro, para a dica embaixo de "Corrigir com agente". */
  definirAgente(nomeIa: string, comando: string): void;
```

Linha 88, trocar `let nomeIa = 'Claude';` por:

```ts
  const agente = { nomeIa: 'Claude', comando: '' };
```

Linhas 206-209:

```ts
  const parouTexto = el('p', 'gc-parou-texto', 'Nada foi perdido. Corrija com o agente, corrija você mesmo nos arquivos, ou desfaça a junção.');
  const btnResolver = botao('btn btn-primario gc-resolver', 'Corrigir com agente');
  const dicaAgente = el('p', 'gc-agente-dica', dicaDoAgente(agente.nomeIa, agente.comando));
  dicaAgente.id = `${o.prefixo}-agente-dica`;
  btnResolver.setAttribute('aria-describedby', dicaAgente.id);
  const btnDesfazer = botao('btn gc-desfazer', 'Desfazer a junção');
  parou.append(parouTitulo, parouTexto, btnResolver, dicaAgente, btnDesfazer);
```

Em `pintarConflitos`, apagar a linha 307 (`btnResolver.textContent = \`Resolver com o ${nomeIa}\`;`): o rótulo agora é fixo.

Linhas 579-582, no lugar de `definirIa(nome) { … }`:

```ts
    definirAgente(nomeIa, comando) {
      agente.nomeIa = nomeIa;
      agente.comando = comando;
      dicaAgente.textContent = dicaDoAgente(nomeIa, comando);
    },
```

Em `src/renderer/app.css`, depois da linha 1176 (`.gc-resolver { min-height: 36px; }`):

```css
.gc-agente-dica { margin: -4px 0 0; color: var(--texto); font-size: var(--fs-xs); line-height: 1.4; overflow-wrap: anywhere; }
```

- [ ] **Step 5: `git-tela.ts` lê a IA e o comando**

Imports (linhas 7-8):

```ts
import { NOME_IA } from '../../shared/chat.ts';
import { CHAVE_COMANDO_AGENTE, comandoDoAgente, nomeDeRamoAceito, type ArquivoConflito, type EstadoGit, type EstadoRepo, type Feito } from '../../shared/git.ts';
```

Trocar `lerIa` (linhas 170-172) por:

```ts
  function lerAgente(): void {
    Promise.all([api.chatIa.ler(), api.config.obter<unknown>(CHAVE_COMANDO_AGENTE, '')]).then(([r, comando]) => {
      if (vivo && r.ok) painel.definirAgente(NOME_IA[r.dados.escolhida], comandoDoAgente(comando));
    }, () => {});
  }
```

e trocar as duas chamadas `lerIa()` (linhas 151 e 346) por `lerAgente()`.

Linhas 322-323, em `resolver()`:

```ts
    if (!r.ok) { erro('Corrigir com agente', r.erro, r.detalhe); return; }
    situacao('O agente está corrigindo os conflitos no terminal novo. Confira cada arquivo antes de concluir a junção.', true);
```

Nos comentários de `src/renderer/arquivos/arquivos-tela.ts:61`, `src/renderer/git/git-tela.ts:34` e
`src/renderer/telas/terminais.ts:511`, trocar "Resolver com o Claude" por "Corrigir com agente".

- [ ] **Step 6: Rodar tudo**

Run: `npm run typecheck`
Expected: sem erros (nenhum `definirIa` sobrando).
Run: `npm test`
Expected: PASS.
Run: `npm run test:tela`
Expected: PASS, inclusive `configuracoes` (o teste novo e o da janela mínima) e `git` (junção parada), e os testes de contraste AA
nos 13 temas, que passam a ver `.gc-agente-dica` e o bloco novo.

- [ ] **Step 7: Conferir no app**

Run: `npm start`. Em Configurações → Parâmetros, salvar `/altis-git-merge`; num repositório de teste com uma junção parada,
abrir o painel Commit: a linha embaixo de "Corrigir com agente" diz "Abre o Claude com /altis-git-merge"; o clique abre um
terminal do Claude com `/altis-git-merge Resolva os conflitos da junção de …`. Apagar o campo e salvar: a dica volta a "com o
pedido padrão".

- [ ] **Step 8: Commit**

```bash
git add src/renderer/telas/comando-agente.ts src/renderer/telas/configuracoes.ts src/renderer/git/painel-commit.ts src/renderer/git/git-tela.ts src/renderer/app.css src/renderer/arquivos/arquivos-tela.ts src/renderer/telas/terminais.ts test/tela/configuracoes.cjs test/tela/git.cjs
git commit -F - <<'EOF'
feat(conflito): "Corrigir com agente" com a dica do que abre, e o "Comando do agente de conflito" em Parâmetros

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```
