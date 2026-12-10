import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHAVE_LATERAL, lerRecolhida, rotuloAlternarLateral, rotuloItemLateral, rotuloProjetoLateral, salvarRecolhida,
  textoTerminais, valorRecolhida,
} from '../src/renderer/componentes/lateral-estado.ts';
import type { Resp } from '../src/shared/api.ts';

test('estado salvo da barra lateral: só "1" recolhe; qualquer outro valor abre expandida', () => {
  assert.equal(CHAVE_LATERAL, 'sidebar.recolhida');
  assert.equal(lerRecolhida('1'), true);
  for (const v of ['0', '', 'sim', 1, true, null, undefined, {}]) assert.equal(lerRecolhida(v), false, JSON.stringify(v));
  assert.equal(valorRecolhida(true), '1');
  assert.equal(valorRecolhida(false), '0');
  assert.equal(lerRecolhida(valorRecolhida(true)), true);
  assert.equal(lerRecolhida(valorRecolhida(false)), false);
});

test('rótulo do botão acompanha o estado', () => {
  assert.equal(rotuloAlternarLateral(false), 'Recolher barra lateral');
  assert.equal(rotuloAlternarLateral(true), 'Expandir barra lateral');
});

test('nomes acessíveis dos itens com a barra recolhida (só ícones)', () => {
  assert.equal(textoTerminais(0), '0 terminais');
  assert.equal(textoTerminais(1), '1 terminal');
  assert.equal(textoTerminais(3), '3 terminais');
  assert.equal(rotuloProjetoLateral('api-pedidos', 3), 'api-pedidos, 3 terminais');
  assert.equal(rotuloProjetoLateral('site', 1), 'site, 1 terminal');
  assert.equal(rotuloItemLateral('Orquestrar', true), 'Orquestrar (em breve)');
  assert.equal(rotuloItemLateral('Terminais', false), 'Terminais');
});

test('salvarRecolhida grava "1"/"0" na chave sidebar.recolhida e devolve null quando deu certo', async () => {
  const chamadas: [string, string][] = [];
  const ok = async (k: string, v: string): Promise<Resp<null>> => { chamadas.push([k, v]); return { ok: true, dados: null }; };
  assert.equal(await salvarRecolhida(true, ok), null);
  assert.equal(await salvarRecolhida(false, ok), null);
  assert.deepEqual(chamadas, [['sidebar.recolhida', '1'], ['sidebar.recolhida', '0']]);
});

test('salvarRecolhida devolve a mensagem de erro (resposta de falha ou exceção), sem lançar', async () => {
  const falha = async (): Promise<Resp<null>> => ({ ok: false, erro: 'Não foi possível salvar a configuração.' });
  const lanca = async (): Promise<Resp<null>> => { throw new Error('ipc fechado'); };
  for (const salvar of [falha, lanca]) {
    const msg = await salvarRecolhida(true, salvar);
    assert.match(msg ?? '', /barra lateral/);
    assert.match(msg ?? '', /até fechar o app/); // o estado vale na sessão
  }
});

test('a largura da barra lateral só anima sem "reduzir movimento"', () => {
  const css = readFileSync(new URL('../src/renderer/app.css', import.meta.url), 'utf8');
  assert.match(css, /#app\s*\{[^}]*transition:\s*grid-template-columns/);
  assert.match(css, /#app\.lateral-recolhida\s*\{[^}]*grid-template-columns:\s*var\(--largura-lateral-recolhida\)/);
  const reduzir = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(css);
  assert.ok(reduzir, 'bloco prefers-reduced-motion em app.css');
  assert.match(reduzir[1]!, /#app\s*\{\s*transition:\s*none;?\s*\}/);
  const tokens = readFileSync(new URL('../src/renderer/tokens.css', import.meta.url), 'utf8');
  assert.match(tokens, /--largura-lateral-recolhida:\s*56px/);
});
