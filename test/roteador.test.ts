import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECOES, TELAS, aoMudarTela, guardarSaida, irPara, podeSair, secaoConfiguracoes } from '../src/renderer/roteador.ts';

(globalThis as { document?: unknown }).document = { getElementById: () => null };
const vistas: string[] = [];
aoMudarTela((t) => vistas.push(t));
const zerar = (): void => { vistas.length = 0; guardarSaida(null); };
const esperar = (): Promise<void> => new Promise((r) => { setImmediate(r); });

// Antes dos outros: "a primeira vez" só existe uma vez por janela.
test('Configurações abre em Conta na primeira vez e, depois, na última seção usada', () => {
  zerar();
  irPara('configuracoes');
  assert.deepEqual([vistas, secaoConfiguracoes()], [['configuracoes'], 'conta']);
  irPara('configuracoes', 'parametros');
  irPara('inicio');
  irPara('configuracoes');
  assert.deepEqual([vistas, secaoConfiguracoes()], [['configuracoes', 'configuracoes', 'inicio', 'configuracoes'], 'parametros']);
  irPara('configuracoes', 'conta'); // o nome no rodapé do menu
  assert.equal(secaoConfiguracoes(), 'conta');
});

test('Aparência e Atalhos eram telas: os endereços antigos levam à seção deles em Configurações', () => {
  zerar();
  irPara('aparencia');
  assert.deepEqual([vistas, secaoConfiguracoes()], [['configuracoes'], 'tema']);
  irPara('atalhos');
  assert.deepEqual([vistas, secaoConfiguracoes()], [['configuracoes', 'configuracoes'], 'atalhos']);
});

test('"Uso e custos" saiu do roteador, e Aparência e Atalhos são seções de Configurações, na ordem do menu dela', () => {
  // "pastas" (Organizar pastas) veio de v2.
  assert.deepEqual(TELAS, ['inicio', 'chat', 'terminais', 'orquestrar', 'memoria', 'permissoes', 'clis', 'configuracoes', 'pastas']);
  assert.deepEqual(SECOES, ['conta', 'tema', 'atalhos', 'parametros', 'sobre']); // Sobre: versão e atualização
});

test('quem fica na tela (a pergunta de sair respondida "ficar") não muda a seção lembrada', async () => {
  zerar();
  irPara('configuracoes', 'tema');
  guardarSaida(async () => false);
  irPara('configuracoes', 'atalhos');
  await esperar();
  irPara('aparencia');
  await esperar();
  assert.deepEqual([vistas, secaoConfiguracoes()], [['configuracoes'], 'tema']);
});

test('sem guarda, a troca de tela é na hora', () => {
  zerar();
  irPara('inicio');
  assert.deepEqual(vistas, ['inicio']);
});

test('com guarda, só troca se a resposta for sair; a guarda acaba com a saída', async () => {
  zerar();
  let perguntas = 0;
  let resposta = false;
  guardarSaida(async () => { perguntas++; return resposta; });
  irPara('terminais');
  await esperar();
  assert.deepEqual([vistas, perguntas], [[], 1]); // ficou
  resposta = true;
  irPara('terminais');
  await esperar();
  assert.deepEqual([vistas, perguntas], [['terminais'], 2]);
  irPara('inicio');
  assert.deepEqual([vistas, perguntas], [['terminais', 'inicio'], 2]);
});

test('podeSair: quem muda estado antes de navegar pergunta uma vez só', async () => {
  zerar();
  assert.equal(await podeSair(), true);
  let perguntas = 0;
  guardarSaida(async () => { perguntas++; return true; });
  assert.equal(await podeSair(), true);
  irPara('terminais');
  assert.deepEqual([vistas, perguntas], [['terminais'], 1]);
});

test('clique repetido com a pergunta aberta não abre outra nem navega duas vezes', async () => {
  zerar();
  let responder: (v: boolean) => void = () => {};
  let perguntas = 0;
  guardarSaida(() => { perguntas++; return new Promise((r) => { responder = r; }); });
  irPara('inicio');
  irPara('terminais');
  assert.equal(perguntas, 1);
  responder(true);
  await esperar();
  assert.deepEqual(vistas, ['inicio']);
});
