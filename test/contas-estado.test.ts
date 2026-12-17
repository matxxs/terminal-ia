// As contas na página (src/renderer/contas-estado.ts): o que o "+", as abas e a janela "Contas desta pasta" leem, sem o main de verdade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarContasDoApp } from '../src/renderer/contas-estado.ts';
import type { Resp } from '../src/shared/api.ts';
import type { Conta, ContaDaPasta } from '../src/shared/contas.ts';

const TRABALHO = 'aaaaaaaa-0000-4000-8000-000000000001';
const PESSOAL = 'aaaaaaaa-0000-4000-8000-000000000002';
const conta = (id: string, nome: string, ia: Conta['ia'] = 'claude'): Conta => ({ id, ia, nome, modelo: null, esforco: null });
const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });

/** Um main de mentira: `contas` e `pastas` são o que ele responde; `adiar` segura a próxima leitura até a promessa devolvida ser chamada. */
function mainFalso() {
  const m = {
    contas: [conta('claude', 'Principal'), conta(TRABALHO, 'Trabalho'), conta('codex', 'Principal', 'codex')],
    pastas: [] as ContaDaPasta[],
    falhar: false,
    gravadas: [] as unknown[][],
    seguras: [] as Array<() => void>,
    segurar: false,
    api: {
      listar: async (): Promise<Resp<Conta[]>> => {
        if (m.segurar) await new Promise<void>((r) => m.seguras.push(r));
        return m.falhar ? { ok: false, erro: 'falhou' } : ok(structuredClone(m.contas));
      },
      dasPastas: async (): Promise<Resp<ContaDaPasta[]>> => (m.falhar ? { ok: false, erro: 'falhou' } : ok(structuredClone(m.pastas))),
      definirDaPasta: async (projetoId: number, ia: 'claude' | 'codex', id: string): Promise<Resp<null>> => {
        m.gravadas.push([projetoId, ia, id]);
        if (id === 'recusada') return { ok: false, erro: 'Esta conta ou esta pasta não existe mais.' };
        if (id === 'quebra') throw new Error('canal caiu');
        return ok(null);
      },
    },
  };
  return m;
}

test('antes de ler: nenhuma conta, e a pasta na Principal; depois, as contas de cada IA e o nome de cada uma', async () => {
  const m = mainFalso();
  m.pastas = [{ projetoId: 1, ia: 'claude', conta: TRABALHO }];
  const c = criarContasDoApp(() => m.api);
  assert.deepEqual([c.daIa('claude'), c.nome('claude', null), c.daPasta(1, 'claude')], [[], null, 'claude']);
  await c.iniciar();
  assert.deepEqual(c.daIa('claude').map((k) => k.nome), ['Principal', 'Trabalho']);
  assert.deepEqual([c.daIa('gemini'), c.daIa('comum')], [[], []]);
  assert.deepEqual([c.nome('claude', null), c.nome('claude', 'claude'), c.nome('claude', TRABALHO), c.nome('codex', TRABALHO), c.nome('claude', PESSOAL)],
    ['Principal', 'Principal', 'Trabalho', null, null]);
  assert.deepEqual([c.daPasta(1, 'claude'), c.daPasta(1, 'codex'), c.daPasta(2, 'claude')], [TRABALHO, 'codex', 'claude']);
});

test('recarregar avisa só quando algo mudou; leitura que falha deixa o que já se sabia', async () => {
  const m = mainFalso();
  const c = criarContasDoApp(() => m.api);
  let avisos = 0;
  const parar = c.aoMudar(() => { avisos++; });
  await c.iniciar();
  assert.equal(avisos, 1);
  await c.recarregar();
  assert.equal(avisos, 1, 'nada mudou');
  m.contas = [...m.contas, conta(PESSOAL, 'Pessoal')];
  await c.recarregar();
  assert.deepEqual([avisos, c.daIa('claude').map((k) => k.nome)], [2, ['Principal', 'Trabalho', 'Pessoal']]);
  m.contas[1] = conta(TRABALHO, 'Empresa');
  await c.recarregar();
  assert.deepEqual([avisos, c.nome('claude', TRABALHO)], [3, 'Empresa']);
  m.falhar = true;
  await c.recarregar();
  assert.deepEqual([avisos, c.daIa('claude').length], [3, 3]);
  parar();
  m.falhar = false;
  m.contas = m.contas.slice(0, 1);
  await c.recarregar();
  assert.equal(avisos, 3, 'quem parou não ouve mais');
});

test('definirDaPasta: grava, muda na hora e avisa; a Principal apaga a escolha; recusa e canal caído dizem o motivo sem mudar nada', async () => {
  const m = mainFalso();
  const c = criarContasDoApp(() => m.api);
  await c.iniciar();
  let avisos = 0;
  c.aoMudar(() => { avisos++; });
  assert.equal(await c.definirDaPasta(1, 'claude', TRABALHO), null);
  assert.deepEqual([c.daPasta(1, 'claude'), c.daPasta(2, 'claude'), avisos], [TRABALHO, 'claude', 1]);
  assert.equal(await c.definirDaPasta(1, 'claude', 'claude'), null);
  assert.deepEqual([c.daPasta(1, 'claude'), avisos], ['claude', 2]);
  await c.definirDaPasta(1, 'claude', TRABALHO);
  assert.equal(await c.definirDaPasta(1, 'claude', 'recusada'), 'Esta conta ou esta pasta não existe mais.');
  assert.equal(await c.definirDaPasta(1, 'claude', 'quebra'), 'Não deu para gravar a conta da pasta.');
  assert.deepEqual([c.daPasta(1, 'claude'), avisos], [TRABALHO, 3]);
  assert.deepEqual(m.gravadas, [[1, 'claude', TRABALHO], [1, 'claude', 'claude'], [1, 'claude', TRABALHO], [1, 'claude', 'recusada'], [1, 'claude', 'quebra']]);
});

test('a leitura que saiu antes de uma gravação não traz de volta a escolha de antes', async () => {
  const m = mainFalso();
  const c = criarContasDoApp(() => m.api);
  await c.iniciar();
  m.segurar = true;
  const lendo = c.recarregar(); // o main responde a lista de pastas de agora: nenhuma escolha
  m.segurar = false;
  assert.equal(await c.definirDaPasta(1, 'claude', TRABALHO), null);
  m.contas = [...m.contas, conta(PESSOAL, 'Pessoal')]; // a lista que essa leitura traz é a nova
  for (const solta of m.seguras) solta();
  await lendo;
  assert.deepEqual([c.daPasta(1, 'claude'), c.nome('claude', PESSOAL)], [TRABALHO, 'Pessoal']);
});

test('só a última leitura vale', async () => {
  const m = mainFalso();
  const c = criarContasDoApp(() => m.api);
  m.segurar = true;
  const primeira = c.iniciar();
  m.segurar = false;
  m.contas = [...m.contas, conta(PESSOAL, 'Pessoal')];
  await c.recarregar();
  m.contas = m.contas.slice(0, 1);
  for (const solta of m.seguras) solta();
  await primeira;
  assert.equal(c.nome('claude', PESSOAL), 'Pessoal', 'a primeira, que respondeu depois, não apaga a segunda');
});

test('a conta da pasta que não está entre as lidas: a Principal, como o main', async () => {
  const m = mainFalso();
  m.pastas = [{ projetoId: 1, ia: 'claude', conta: PESSOAL }];
  const c = criarContasDoApp(() => m.api);
  await c.iniciar();
  assert.equal(c.daPasta(1, 'claude'), 'claude');
});
