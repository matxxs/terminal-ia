import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { acabarNoQuit, criarEncerramento, criarSaida } from '../src/main/saida.ts';

/** O app.quit() do fim só vem depois que o Electron acabou de segurar o pedido. */
const depoisDoPedido = async (): Promise<void> => { for (let i = 0; i < 3; i++) await new Promise((r) => { setImmediate(r); }); };

function montar(o: { semChat?: boolean; falha?: 'lança' | 'rejeita'; passo?: () => void } = {}) {
  const feito: string[] = [];
  let terminar: () => void = () => {};
  const encerrar = (): Promise<void> => {
    feito.push('chat');
    if (o.falha === 'lança') throw new Error('x');
    return o.falha === 'rejeita' ? Promise.reject(new Error('x')) : new Promise((r) => { terminar = r; });
  };
  const saida = criarSaida({
    chat: () => (o.semChat ? null : { encerrar }),
    depois: [() => { feito.push('cpu'); }, () => { feito.push('terminais'); o.passo?.(); }, () => { feito.push('banco'); }],
    sair: () => { feito.push('sair'); }, reabrir: () => { feito.push('reabrir'); },
  });
  /** Um pedido de saída. Verdadeiro: o app foi segurado. */
  const pedir = (): boolean => { let segurou = false; saida.aoSair({ preventDefault: () => { segurou = true; } }); return segurou; };
  return { feito, saida, pedir, terminar: async () => { terminar(); await depoisDoPedido(); } };
}

test('a saída espera o Chat em todos os pedidos, e só depois encerra CPU, terminais e banco, uma vez só', async () => {
  const s = montar();
  assert.deepEqual([s.pedir(), s.pedir(), s.pedir()], [true, true, true], 'o segundo pedido também espera');
  assert.deepEqual(s.feito, ['chat'], 'o banco continua aberto enquanto o Chat grava e encerra');
  await s.terminar();
  assert.deepEqual(s.feito, ['chat', 'sair']);
  assert.equal(s.pedir(), false);
  assert.equal(s.pedir(), false);
  assert.deepEqual(s.feito, ['chat', 'sair', 'cpu', 'terminais', 'banco']);
});

test('Chat que falha ao encerrar e passo que falha não prendem o app', async () => {
  for (const falha of ['lança', 'rejeita'] as const) {
    const s = montar({ falha, passo: () => { throw new Error('x'); } });
    assert.equal(s.pedir(), true);
    await s.terminar();
    assert.equal(s.pedir(), false);
    assert.deepEqual(s.feito, ['chat', 'sair', 'cpu', 'terminais', 'banco']);
  }
});

test('sem nada do Chat a esperar, "Sair" encerra o app: o Electron ignora o app.quit() feito antes de ele acabar de segurar o pedido', async () => {
  for (const falha of [false, true]) {
    const feito: string[] = [];
    let segurando = false;
    // Como no Electron quando a janela fecha por causa do app.quit(): as promessas do will-quit andam antes de ele voltar atrás.
    const quit = (): void => {
      if (segurando) { feito.push('ignorado'); return; }
      segurando = true;
      setImmediate(() => { segurando = false; });
      let segurou = false;
      saida.aoSair({ preventDefault: () => { segurou = true; } });
      if (!segurou) feito.push('saiu');
    };
    const saida = criarSaida({
      chat: () => ({ encerrar: async () => { if (falha) throw new Error('x'); } }),
      depois: [() => { feito.push('terminais'); }], sair: quit, reabrir: () => {},
    });
    quit();
    await depoisDoPedido();
    assert.deepEqual(feito, ['terminais', 'saiu']);
  }
});

test('sem Chat (o app nem abriu), a saída não espera', () => {
  const s = montar({ semChat: true });
  assert.equal(s.pedir(), false);
  assert.deepEqual(s.feito, ['cpu', 'terminais', 'banco']);
});

test('abrir o app durante a espera: nenhuma janela aparece, e ele abre de novo no fim, uma vez', async () => {
  const s = montar();
  assert.equal(s.saida.reabrir(), false, 'sem saída em andamento, a janela aparece');
  s.pedir();
  assert.deepEqual([s.saida.reabrir(), s.saida.reabrir()], [true, true]);
  assert.deepEqual(s.feito, ['chat']);
  await s.terminar();
  assert.deepEqual(s.feito, ['chat', 'reabrir', 'sair']);
  assert.equal(s.saida.reabrir(), true);
  assert.equal(s.feito.filter((x) => x === 'reabrir').length, 1);
  const tarde = montar();
  tarde.pedir();
  await tarde.terminar();
  assert.equal(tarde.saida.reabrir(), true, 'entre o fim do Chat e a saída');
  assert.deepEqual(tarde.feito, ['chat', 'sair', 'reabrir']);
});

test('durante a espera vale o último pedido da pessoa: sair ou abrir', async () => {
  for (const [pedidos, reabre] of [['sair', false], ['sair abrir', true], ['sair abrir sair', false], ['sair abrir sair abrir', true], ['sair abrir sair sair', false]] as const) {
    const s = montar();
    for (const p of pedidos.split(' ')) assert.equal(p === 'sair' ? s.pedir() : s.saida.reabrir(), true, pedidos);
    await s.terminar();
    // O app.quit() do fim também gera um will-quit. Ele não é um pedido da pessoa.
    assert.equal(s.pedir(), false);
    assert.deepEqual(s.feito, ['chat', ...(reabre ? ['reabrir'] : []), 'sair', 'cpu', 'terminais', 'banco'], pedidos);
  }
});

test('"Reiniciar agora" e a saída que vem depois esperam as IAs uma vez só; se o app não saiu, a próxima saída espera de novo', async () => {
  let vezes = 0;
  const esperando: (() => void)[] = [];
  const terminar = (): void => { for (const r of esperando) r(); };
  const e = criarEncerramento(() => { vezes++; return [Promise.reject(new Error('x')), new Promise<void>((r) => { esperando.push(r); }), undefined]; });
  const acabou = async (p: Promise<void>): Promise<boolean> => { let sim = false; void p.then(() => { sim = true; }); await depoisDoPedido(); return sim; };
  const primeira = e.encerrar();
  assert.deepEqual([await acabou(primeira), await acabou(e.encerrar())], [false, false], 'no meio: espera o mesmo fim');
  terminar();
  await primeira;
  assert.deepEqual([await acabou(e.encerrar()), vezes], [true, 1], 'já feito: não espera outra vez');
  e.retomar();
  assert.deepEqual([await acabou(e.encerrar()), vezes], [false, 2]);
  terminar();
});

/** O app do Electron de mentira: cada pedido passa pelo will-quit e, se ninguém o segurou, pelo quit, na mesma hora. */
function montarFim(o: { plataforma?: NodeJS.Platform; gravando?: boolean; semIcone?: boolean } = {}) {
  const feito: string[] = [];
  const app = new EventEmitter();
  let terminar: () => void = () => {};
  const saida = criarSaida({
    chat: () => ({ encerrar: () => new Promise((r) => { terminar = r; }) }),
    depois: [() => { feito.push('banco'); }, () => acabarNoQuit({
      app, plataforma: o.plataforma ?? 'win32', gravando: () => o.gravando === true,
      tirarIcone: () => { if (o.semIcone) throw new Error('x'); feito.push('ícone'); }, matar: () => { feito.push('fim'); },
    })],
    sair: () => { pedir(); }, reabrir: () => { feito.push('reabrir'); },
  });
  const pedir = (): void => {
    let segurou = false;
    saida.aoSair({ preventDefault: () => { segurou = true; } });
    if (!segurou) app.emit('quit', {}, 0);
  };
  return { feito, app, saida, pedir, terminar: async () => { terminar(); await depoisDoPedido(); } };
}

test('no Windows, o processo acaba no quit: com tudo gravado, depois de o electron-updater abrir o instalador e do pedido de abrir de novo', async () => {
  const s = montarFim();
  // como o electron-updater quando instala ao sair: passa a ouvir no fim do download, que pode vir com a saída já pedida
  s.pedir();
  s.app.once('quit', () => { s.feito.push('instalador'); });
  s.saida.reabrir();
  assert.deepEqual(s.feito, [], 'esperando o Chat, nada acaba');
  await s.terminar();
  assert.deepEqual(s.feito, ['reabrir', 'banco', 'instalador', 'ícone', 'fim']);
});

test('o processo só acaba à força na saída que segue: nunca na segurada, na falha ao abrir, na segunda instância nem fora do Windows', async () => {
  const s = montarFim();
  s.app.emit('quit', {}, 1); // o app.exit(1) de quem não abriu, e a segunda instância, que não tem os passos da saída
  s.pedir();
  s.pedir();
  await depoisDoPedido();
  assert.deepEqual([s.feito, s.app.listenerCount('quit')], [[], 0], 'segurada pelo Chat');
  for (const plataforma of ['linux', 'darwin'] as const) {
    const outro = montarFim({ plataforma });
    outro.pedir();
    await outro.terminar();
    assert.deepEqual(outro.feito, ['banco'], plataforma);
  }
});

test('com algo ainda sendo gravado ("Fechar assim mesmo", um commit), o processo não acaba à força, que cortaria a escrita no meio', async () => {
  const s = montarFim({ gravando: true });
  s.pedir();
  await s.terminar();
  assert.deepEqual(s.feito, ['banco']);
});

test('o ícone que não sai da bandeja não impede o fim do processo', async () => {
  const s = montarFim({ semIcone: true });
  s.pedir();
  await s.terminar();
  assert.deepEqual(s.feito, ['banco', 'fim']);
});

test('o main usa a regra: will-quit passa por ela, e quem abre a janela pergunta antes', () => {
  const main = readFileSync(new URL('../src/main/main.ts', import.meta.url), 'utf8');
  assert.match(main, /app\.on\('will-quit', \(ev\) => saida\.aoSair\(ev\)\);/);
  // Fechar os terminais encerra os subagentes deles, o que ainda vai para o banco.
  // As vigias do painel Arquivos param primeiro: não leem nada do banco nem dos terminais.
  assert.match(main, /depois: \[\(\) => arquivos\?\.parar\(\), \(\) => cpu\?\.parar\(\), \(\) => gerenciador\?\.encerrarTodos\(\), \(\) => subagentes\?\.parar\(\), \(\) => \{ banco\?\.fechar\(\); banco = null; \},\s+\(\) => acabarNoQuit\(/);
  assert.match(main, /gravando: \(\) => arquivos\?\.gravando\(\) === true \|\| painelGit\?\.gravando\(\) === true,/);
  // As leituras das contas são esperadas junto com o Chat, antes de tudo: sem isso, a IA aberta por um atalho .cmd ficaria viva sem o app.
  assert.match(main, /const encerramento = criarEncerramento\(\(\) => \[chat\?\.encerrar\(\), ias\?\.parar\(\)\]\);/);
  assert.match(main, /chat: \(\) => chat && encerramento,/);
  assert.match(main, /app\.on\('second-instance', abrir\);/);
  // Sair pela bandeja é só mais um pedido: nada é encerrado antes do Chat, nem duas vezes.
  assert.match(main, /criarBandeja\(marca\.nome, abrir, \(\) => \{ saindo = true; app\.quit\(\); \}\);/);
  assert.equal(main.match(/encerrarTodos\(/g)?.length, 1, 'os terminais só fecham num passo da saída');
  assert.equal(main.match(/\.parar\(\)/g)?.length, 4, 'as IAs, Arquivos, CPU e subagentes param só na saída');
  assert.doesNotMatch(main, /\bapp\.exit\((?!1\))/, 'nenhuma saída pula os passos');
  assert.match(main, /if \(!saida\.reabrir\(\) && gerenciador\) mostrar\(gerenciador\);/);
});
