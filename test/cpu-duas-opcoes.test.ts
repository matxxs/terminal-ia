// Duas caixas em Configurações: consumo nas pastas do menu (cpu.pastas) e na barra de baixo (cpu.mostrar, a caixa de antes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAVE_CPU, CHAVE_PASTAS, criarCpu } from '../src/renderer/cpu-estado.ts';
import type { MedidaCpu, Resp } from '../src/shared/api.ts';

function montar(salvos: Record<string, unknown> = {}) {
  const pedidos: string[] = [];
  const ouvintes: ((m: MedidaCpu) => void)[] = [];
  const ok = async (): Promise<Resp<null>> => ({ ok: true, dados: null });
  let ligarResposta = ok;
  const cpu = criarCpu({
    api: () => ({
      config: {
        obter: async (chave, padrao) => { pedidos.push(`obter ${chave}`); return (Object.hasOwn(salvos, chave) ? salvos[chave] : padrao) as never; },
        salvar: async (chave, valor) => { pedidos.push(`salvar ${chave} ${String(valor)}`); salvos[chave] = valor; return ok(); },
      },
      cpu: { ligar: (v) => { pedidos.push(`ligar ${v}`); return ligarResposta(); }, aoMedir: (cb) => { ouvintes.push(cb); return () => {}; } },
    }),
    agendar: () => () => {},
  });
  return {
    cpu, pedidos, salvos,
    recusarLigar: () => { ligarResposta = async () => ({ ok: false, erro: 'x' }); },
    aceitarLigar: () => { ligarResposta = ok; },
    medir: (m: MedidaCpu) => { for (const cb of ouvintes) cb(m); },
    ligados: () => pedidos.filter((p) => p.startsWith('ligar')),
    opcoes: () => ({ pastas: cpu.consumo().ligada, rodape: cpu.estado().ligada }),
  };
}

const tique = (): Promise<void> => new Promise((r) => { setImmediate(r); });
const MEDIDA: MedidaCpu = { disponivel: true, porTerminal: { a: 8 }, projetoPorTerminal: { a: 1 }, computador: { cpu: 40 } };

test('a caixa de antes marcada: começa com as duas marcadas; desmarcada ou nunca gravada, com as duas desmarcadas', async () => {
  for (const [salvos, esperado, mede] of [
    [{ [CHAVE_CPU]: true }, { pastas: true, rodape: true }, true],
    [{ [CHAVE_CPU]: false }, { pastas: false, rodape: false }, false],
    [{}, { pastas: false, rodape: false }, false],
    [{ [CHAVE_CPU]: true, [CHAVE_PASTAS]: false }, { pastas: false, rodape: true }, true],
    [{ [CHAVE_CPU]: false, [CHAVE_PASTAS]: true }, { pastas: true, rodape: false }, true],
    [{ [CHAVE_CPU]: true, [CHAVE_PASTAS]: 'sim' }, { pastas: true, rodape: true }, true], // valor estranho: vale a caixa de antes
  ] as const) {
    const c = montar({ ...salvos });
    await c.cpu.iniciar();
    assert.deepEqual([c.opcoes(), c.ligados()], [esperado, mede ? ['ligar true'] : []], JSON.stringify(salvos));
    assert.ok(!c.pedidos.some((p) => p.startsWith('salvar')), 'abrir não grava nada');
  }
});

test('a migração fica gravada assim que a pessoa mexe numa das caixas: a outra não muda ao reabrir', async () => {
  const c = montar({ [CHAVE_CPU]: true });
  await c.cpu.iniciar();
  assert.equal(await c.cpu.definir(false), null);
  assert.deepEqual([c.salvos[CHAVE_CPU], c.salvos[CHAVE_PASTAS]], [false, true]);
  const reaberto = montar({ ...c.salvos });
  await reaberto.cpu.iniciar();
  assert.deepEqual(reaberto.opcoes(), { pastas: true, rodape: false });
  const outro = montar({ [CHAVE_CPU]: true });
  await outro.cpu.iniciar();
  await outro.cpu.definirPastas(false);
  assert.deepEqual([outro.salvos[CHAVE_CPU], outro.salvos[CHAVE_PASTAS]], [true, false]);
});

test('uma caixa sozinha: mede e mostra só a sua parte; marcar ou desmarcar uma, com a outra marcada, não recomeça a medição', async () => {
  const c = montar();
  await c.cpu.iniciar();
  await c.cpu.definirPastas(true);
  assert.deepEqual(c.ligados(), ['ligar true']);
  c.medir(MEDIDA);
  assert.deepEqual([c.cpu.consumo().ligada, c.cpu.consumo().cpu, c.cpu.estado().ligada], [true, { a: 8 }, false], 'só as pastas');
  await c.cpu.definir(true);
  assert.deepEqual(c.cpu.estado(), { ligada: true, indisponivel: false, porTerminal: { a: 8 } }, 'a barra de baixo já com os números de agora');
  c.medir(MEDIDA);
  await c.cpu.definirPastas(false);
  assert.deepEqual(c.ligados(), ['ligar true'], 'a medição continuou: nada foi pedido de novo');
  c.medir(MEDIDA);
  assert.deepEqual([c.cpu.consumo().ligada, c.cpu.estado().ligada, c.cpu.consumo().computador], [false, true, { cpu: 40 }]);
  assert.deepEqual([c.salvos[CHAVE_PASTAS], c.salvos[CHAVE_CPU]], [false, true]);
});

test('as duas desmarcadas: a medição para, e uma medida atrasada não conta', async () => {
  const c = montar({ [CHAVE_CPU]: true });
  await c.cpu.iniciar();
  c.medir(MEDIDA);
  await c.cpu.definir(false);
  assert.deepEqual(c.ligados(), ['ligar true']);
  await c.cpu.definirPastas(false);
  assert.deepEqual(c.ligados(), ['ligar true', 'ligar false']);
  c.medir(MEDIDA);
  assert.deepEqual([c.cpu.estado(), c.cpu.consumo()], [
    { ligada: false, indisponivel: false, porTerminal: {} },
    { ligada: false, indisponivel: false, cpu: {}, ram: {}, projetoDe: {}, computador: null },
  ]);
});

test('indisponível vale para as duas partes; mexer em qualquer caixa, com alguma marcada, tenta de novo; funcionando, não', async () => {
  const c = montar({ [CHAVE_CPU]: true });
  await c.cpu.iniciar();
  c.medir({ disponivel: false });
  assert.deepEqual([c.cpu.estado().indisponivel, c.cpu.consumo().indisponivel], [true, true]);
  c.recusarLigar();
  await c.cpu.definir(false); // a das pastas continua marcada: tenta de novo, e o main recusa
  await tique();
  assert.deepEqual([c.ligados(), c.cpu.consumo().indisponivel], [['ligar true', 'ligar true'], true]);
  c.aceitarLigar();
  await c.cpu.definir(true);
  await tique();
  assert.deepEqual([c.ligados(), c.cpu.estado().indisponivel], [['ligar true', 'ligar true', 'ligar true'], false]);
  c.recusarLigar(); // funcionando, desmarcar uma caixa com a outra marcada não pede nada ao main
  await c.cpu.definirPastas(false);
  await tique();
  assert.deepEqual([c.ligados().length, c.cpu.estado().indisponivel], [3, false]);
});

test('mexer numa caixa com a outra medindo: as faixas e a barra ficam com os números de agora, sem sumir até a próxima medida', async () => {
  const c = montar({ [CHAVE_CPU]: true });
  await c.cpu.iniciar();
  c.medir({ ...MEDIDA, ramPorTerminal: { a: 1024 } });
  const antes = c.cpu.consumo();
  await c.cpu.definir(false);
  assert.deepEqual(c.cpu.consumo(), antes, 'desmarcar a barra de baixo: o menu continua igual');
  assert.equal(c.cpu.estado().ligada, false);
  await c.cpu.definir(true);
  assert.deepEqual([c.cpu.estado(), c.cpu.consumo()], [{ ligada: true, indisponivel: false, porTerminal: { a: 8 } }, antes]);
  await c.cpu.definirPastas(false);
  await c.cpu.definirPastas(true);
  assert.deepEqual([c.cpu.consumo(), c.ligados()], [antes, ['ligar true']]);
});

test('medindo, sem os números do computador (ao abrir, depois de ligar ou com os velhos): o computador vem vazio, não null', async () => {
  const c = montar({ [CHAVE_CPU]: true });
  await c.cpu.iniciar();
  assert.deepEqual(c.cpu.consumo().computador, {}, 'ao abrir');
  c.medir(MEDIDA);
  assert.deepEqual(c.cpu.consumo().computador, { cpu: 40 });
  c.cpu.esquecer();
  assert.deepEqual(c.cpu.consumo().computador, {}, 'números velhos');
  await c.cpu.definirPastas(false);
  await c.cpu.definir(false);
  assert.equal(c.cpu.consumo().computador, null, 'nada é medido');
  await c.cpu.definir(true);
  assert.deepEqual(c.cpu.consumo().computador, {}, 'ligou de novo');
  // Medida sem o computador (auxiliar antigo ou de teste): a barra de antes, também com os números velhos.
  c.medir({ disponivel: true, porTerminal: { a: 8 } });
  assert.equal(c.cpu.consumo().computador, null);
  c.cpu.esquecer();
  assert.equal(c.cpu.consumo().computador, null);
});
