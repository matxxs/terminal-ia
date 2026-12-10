import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHAVE_LATERAL, corDoProjeto, iniciaisProjeto, lerRecolhida, rotuloAlternarLateral, rotuloItemLateral, rotuloPerfil, rotuloProjetoLateral,
  salvarRecolhida, textoDoLado, textoTerminais, valorRecolhida,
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

test('perfil no pé da barra: o nome acessível começa pelo texto à vista e diz o que o botão faz', () => {
  assert.equal(rotuloPerfil('Ana Souza'), 'Ana Souza, Perfil local: abrir configurações');
  assert.equal(rotuloPerfil(''), 'Seu nome, Perfil local: abrir configurações');
});

test('cor da pasta: a mesma sempre para o mesmo projeto, e diferente da dos vizinhos', () => {
  assert.deepEqual([1, 2, 3, 4].map(corDoProjeto), ['acento', 'azul', 'magenta', 'acento']);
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

test('iniciais do projeto na barra recolhida: 1 a 2 letras, separando por hífen, sublinhado, ponto e espaço', () => {
  assert.equal(iniciaisProjeto('aurora-studio'), 'AS');
  assert.equal(iniciaisProjeto('api-pedidos'), 'AP');
  assert.equal(iniciaisProjeto('site_institucional'), 'SI');
  assert.equal(iniciaisProjeto('meu.projeto.web'), 'MW'); // primeira e última palavra
  assert.equal(iniciaisProjeto('backend'), 'BA');
  assert.equal(iniciaisProjeto('x'), 'X');
  assert.equal(iniciaisProjeto('ação-rápida'), 'AR');
  assert.equal(iniciaisProjeto('---'), '?');
  assert.equal(iniciaisProjeto(''), '?');
});

test('a largura da barra lateral só anima quando o botão pede (nunca ao abrir) e sem "reduzir movimento"', () => {
  const css = readFileSync(new URL('../src/renderer/app.css', import.meta.url), 'utf8');
  // sem transição permanente em #app: ao abrir o app recolhido não há animação nem flash
  assert.doesNotMatch(css, /#app\s*\{[^}]*transition/);
  assert.match(css, /#app\.lateral-animando\s*\{[^}]*transition:\s*grid-template-columns/);
  assert.match(css, /#app\.lateral-recolhida\s*\{[^}]*grid-template-columns:\s*var\(--largura-lateral-recolhida\)/);
  const reduzir = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(css);
  assert.ok(reduzir, 'bloco prefers-reduced-motion em app.css');
  assert.match(reduzir[1]!, /#app\.lateral-animando\s*\{\s*transition:\s*none;?\s*\}/);
  const tokens = readFileSync(new URL('../src/renderer/tokens.css', import.meta.url), 'utf8');
  assert.match(tokens, /--largura-lateral-recolhida:\s*56px/);
});

test('app.ts lê sidebar.recolhida antes de qualquer outra configuração e já marca o #app', () => {
  const app = readFileSync(new URL('../src/renderer/app.ts', import.meta.url), 'utf8');
  const inicio = app.indexOf('async function iniciar(');
  const lateral = app.indexOf('CHAVE_LATERAL, ', inicio);
  const primeiroAwait = app.indexOf('await ', inicio);
  assert.ok(inicio > 0 && lateral > 0, 'leitura de CHAVE_LATERAL em iniciar()');
  assert.ok(lateral < app.indexOf('\n', primeiroAwait), 'a primeira espera de iniciar() é a leitura de sidebar.recolhida');
  assert.match(app.slice(inicio, inicio + 600), /classList\.toggle\('lateral-recolhida'/);
});

test('dois projetos lado a lado: o menu diz em texto onde está cada um e qual está em uso; sozinho, nada muda', () => {
  assert.deepEqual([textoDoLado([7, 9], 7, 9), textoDoLado([7, 9], 9, 9), textoDoLado([7, 9], 8, 9)], ['à vista à esquerda', 'à vista à direita, em uso', '']);
  assert.deepEqual([textoDoLado([7], 7, 7), textoDoLado([], 7, null)], ['', '']);
  assert.equal(rotuloProjetoLateral('api', 1, 'à vista à direita, em uso'), 'api, 1 terminal, à vista à direita, em uso');
  assert.equal(rotuloProjetoLateral('api', 1, ''), 'api, 1 terminal');
});
