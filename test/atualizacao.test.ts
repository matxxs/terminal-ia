// Atualização automática no main (src/main/atualizacao.ts) com um autoUpdater falso: nada vai à rede.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { criarAtualizador, INTERVALO_MS, registrarIpcAtualizacao, type AutoUpdater, type OpcoesAtualizador, type SegurarSaida } from '../src/main/atualizacao.ts';
import { ERRO_PROCURAR, type EventoAtualizacao } from '../src/shared/atualizacao.ts';

class UpdaterFalso extends EventEmitter implements AutoUpdater {
  autoDownload = false;
  autoInstallOnAppQuit = true;
  logger: unknown = null;
  procuras = 0;
  instalacoes: unknown[][] = [];
  /** O que cada procura faz; o padrão é "não há versão nova". */
  roteiro: (u: UpdaterFalso) => Promise<unknown> = async (u) => {
    u.emit('checking-for-update');
    u.emit('update-not-available', { version: '0.2.0' });
    return { isUpdateAvailable: false };
  };
  checkForUpdates(): Promise<unknown> { this.procuras++; return this.roteiro(this); }
  quitAndInstall(...args: unknown[]): void { this.instalacoes.push(args); }
}

const falhaDeRede = (u: UpdaterFalso): Promise<unknown> => {
  u.emit('checking-for-update');
  const erro = new Error('net::ERR_INTERNET_DISCONNECTED');
  u.emit('error', erro);
  return Promise.reject(erro);
};

function montar(extra: Partial<OpcoesAtualizador> = {}) {
  const u = new UpdaterFalso();
  const eventos: EventoAtualizacao[] = [];
  const logs: string[] = [];
  const agendados: { fn: () => void; ms: number; unref: number }[] = [];
  let carregou = 0;
  const a = criarAtualizador({
    modo: 'instalado', versao: '0.2.0',
    carregar: () => { carregou++; return u; },
    enviar: (e) => { eventos.push(e); },
    log: { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) },
    repetir: (fn, ms) => { const t = { fn, ms, unref: 0 }; agendados.push(t); return { unref: () => { t.unref++; } }; },
    ...extra,
  });
  return { a, u, eventos, logs, agendados, carregou: () => carregou };
}
const esperar = (): Promise<void> => new Promise((r) => setImmediate(r));

test('npm start e portátil: não carrega o electron-updater, não procura e explica por quê', async () => {
  for (const [modo, motivo] of [['desenvolvimento', 'A atualização automática só funciona no app instalado.'],
    ['portatil', 'No portátil, baixe a versão nova nas releases do GitHub.']] as const) {
    const m = montar({ modo });
    m.a.iniciar();
    await esperar();
    assert.equal(m.carregou(), 0, modo);
    assert.equal(m.agendados.length, 0, modo);
    assert.deepEqual(await m.a.procurar(), { ok: false, erro: motivo });
    assert.deepEqual(m.a.estado(), { versao: '0.2.0', modo, situacao: { fase: 'parada' } });
    assert.deepEqual(m.a.instalar(), { ok: false, erro: 'Nenhuma atualização pronta para instalar.' });
  }
});

test('instalado: procura ao abrir e de 4 em 4 horas num timer que não segura o app; baixa sozinho, instala só quando pedirem', async () => {
  const m = montar();
  m.a.iniciar();
  await esperar();
  assert.equal(m.carregou(), 1);
  assert.equal(m.u.autoDownload, true);
  assert.equal(m.u.autoInstallOnAppQuit, false);
  assert.ok(m.u.logger, 'o log do electron-updater vai para o arquivo');
  assert.equal(m.u.procuras, 1, 'procura ao abrir');
  assert.equal(INTERVALO_MS, 4 * 60 * 60 * 1000);
  assert.deepEqual(m.agendados.map((t) => [t.ms, t.unref]), [[INTERVALO_MS, 1]]);
  m.agendados[0]!.fn();
  await esperar();
  assert.equal(m.u.procuras, 2);
  assert.equal(m.carregou(), 1, 'carrega uma vez só');
  assert.deepEqual(m.eventos, [{ tipo: 'procurando' }, { tipo: 'atualizado' }, { tipo: 'procurando' }, { tipo: 'atualizado' }]);
  m.a.iniciar();
  assert.equal(m.agendados.length, 1, 'iniciar duas vezes não cria outro timer');
});

test('baixando com progresso (sem repetir o mesmo número) até ficar pronta; depois disso o timer não procura mais', async () => {
  const m = montar();
  m.u.roteiro = async (u) => {
    u.emit('checking-for-update');
    u.emit('update-available', { version: '0.2.1' });
    for (const percent of [0.4, 41.6, 41.9, 42.2, 100]) u.emit('download-progress', { percent, transferred: 1, total: 2 });
    u.emit('update-downloaded', { version: '0.2.1' });
    return { isUpdateAvailable: true };
  };
  m.a.iniciar();
  await esperar();
  assert.deepEqual(m.eventos, [
    { tipo: 'procurando' }, { tipo: 'baixando', versao: '0.2.1' },
    { tipo: 'progresso', versao: '0.2.1', percentual: 0 }, { tipo: 'progresso', versao: '0.2.1', percentual: 42 },
    { tipo: 'progresso', versao: '0.2.1', percentual: 100 }, { tipo: 'pronta', versao: '0.2.1' },
  ]);
  assert.deepEqual(m.a.estado().situacao, { fase: 'pronta', versao: '0.2.1' });
  m.agendados[0]!.fn();
  await esperar();
  assert.equal(m.u.procuras, 1, 'com a versão já baixada, a procura automática não roda');
  assert.deepEqual(await m.a.procurar(), { ok: true, dados: { fase: 'pronta', versao: '0.2.1' } }, 'o botão só mostra o que já está pronto');
  assert.equal(m.u.procuras, 1);
});

test('erro da procura automática vai só para o log; a tela recebe erro null e continua como estava', async () => {
  const m = montar();
  m.u.roteiro = falhaDeRede;
  m.a.iniciar();
  await esperar();
  assert.deepEqual(m.eventos, [{ tipo: 'procurando' }, { tipo: 'erro', erro: null }]);
  assert.deepEqual(m.a.estado().situacao, { fase: 'parada' });
  assert.ok(m.logs.some((l) => l.startsWith('error ') && l.includes('ERR_INTERNET_DISCONNECTED')), m.logs.join('\n'));
});

test('procura pedida pelo botão: erro com o texto da spec; sem versão nova, "atualizado"; enquanto baixa, não procura de novo', async () => {
  const m = montar();
  m.u.roteiro = falhaDeRede;
  assert.deepEqual(await m.a.procurar(), { ok: false, erro: ERRO_PROCURAR });
  assert.deepEqual(m.eventos.at(-1), { tipo: 'erro', erro: ERRO_PROCURAR });
  assert.deepEqual(m.a.estado().situacao, { fase: 'erro', erro: ERRO_PROCURAR });

  m.u.roteiro = new UpdaterFalso().roteiro;
  assert.deepEqual(await m.a.procurar(), { ok: true, dados: { fase: 'atualizado' } });

  m.u.roteiro = falhaDeRede; // a próxima automática falha: não mostra o erro, mesmo depois de uma procura pedida
  m.a.iniciar();
  await esperar();
  assert.deepEqual(m.eventos.at(-1), { tipo: 'erro', erro: null });

  m.u.roteiro = async (u) => { u.emit('checking-for-update'); u.emit('update-available', { version: '0.3.0' }); return {}; };
  await m.a.procurar();
  const antes = m.u.procuras;
  assert.deepEqual(await m.a.procurar(), { ok: true, dados: { fase: 'baixando', versao: '0.3.0', percentual: 0 } });
  assert.equal(m.u.procuras, antes);
});

test('erro ao baixar depois de uma procura pedida aparece; o electron-updater que nem carrega também', async () => {
  const m = montar();
  m.u.roteiro = async (u) => {
    u.emit('checking-for-update');
    u.emit('update-available', { version: '0.2.1' });
    setImmediate(() => u.emit('error', new Error('sha512 checksum mismatch')));
    return {};
  };
  assert.equal((await m.a.procurar()).ok, true);
  await esperar();
  assert.deepEqual(m.eventos.at(-1), { tipo: 'erro', erro: ERRO_PROCURAR });

  const q = montar({ carregar: () => { throw new Error('Cannot find module electron-updater'); } });
  assert.deepEqual(await q.a.procurar(), { ok: false, erro: ERRO_PROCURAR });
  q.a.iniciar();
  await esperar();
  assert.ok(q.logs.filter((l) => l.includes('Cannot find module')).length >= 2, q.logs.join('\n'));
});

test('instalar: só com a versão pronta, chama quitAndInstall(true, true) uma vez', async () => {
  const m = montar();
  assert.deepEqual(m.a.instalar(), { ok: false, erro: 'Nenhuma atualização pronta para instalar.' });
  m.u.roteiro = async (u) => { u.emit('update-available', { version: '0.2.1' }); u.emit('update-downloaded', { version: '0.2.1' }); return {}; };
  await m.a.procurar();
  assert.deepEqual(m.a.instalar(), { ok: true, dados: null });
  assert.deepEqual(m.a.instalar(), { ok: true, dados: null });
  assert.deepEqual(m.u.instalacoes, [[true, true]]);

  const q = montar();
  q.u.roteiro = m.u.roteiro;
  await q.a.procurar();
  q.u.quitAndInstall = () => { throw new Error('sem o instalador'); };
  assert.deepEqual(q.a.instalar(), { ok: false, erro: 'Não foi possível instalar a atualização agora. Tente de novo.' });
});

test('instalação que falha depois (o electron-updater avisa pelo evento error): dá para tentar de novo, e a versão continua pronta', async () => {
  const m = montar();
  m.u.roteiro = async (u) => { u.emit('update-available', { version: '0.2.1' }); u.emit('update-downloaded', { version: '0.2.1' }); return {}; };
  await m.a.procurar();
  assert.deepEqual(m.a.instalar(), { ok: true, dados: null });
  m.u.emit('error', new Error('spawn elevate.exe ENOENT')); // BaseUpdater.install → dispatchError
  assert.deepEqual(m.a.estado().situacao, { fase: 'pronta', versao: '0.2.1' });
  assert.deepEqual(m.a.instalar(), { ok: true, dados: null });
  assert.deepEqual(m.u.instalacoes, [[true, true], [true, true]], 'o "instalando" não ficou preso');
  assert.ok(m.logs.some((l) => l.startsWith('error ') && l.includes('spawn elevate.exe ENOENT')), m.logs.join('\n'));
});

test('instalação que falha depois do Chat encerrar: avisa para o Chat voltar (erro depois do instalar, ou quitAndInstall que lança); erro sem instalação não mexe', async () => {
  let voltou = 0;
  const m = montar({ aoFalharInstalacao: () => { voltou++; } });
  m.u.roteiro = async (u) => { u.emit('update-available', { version: '0.2.1' }); u.emit('update-downloaded', { version: '0.2.1' }); return {}; };
  await m.a.procurar();
  m.u.emit('error', new Error('erro de download qualquer')); // sem instalação em andamento
  assert.equal(voltou, 0);
  assert.deepEqual(m.a.instalar(), { ok: true, dados: null });
  assert.equal(voltou, 0, 'instalando: o Chat continua fechado');
  m.u.emit('error', new Error('spawn elevate.exe ENOENT'));
  assert.equal(voltou, 1);
  m.u.emit('error', new Error('outro erro depois'));
  assert.equal(voltou, 1, 'só o erro que vem de uma instalação');
  assert.deepEqual(m.a.instalar(), { ok: true, dados: null });
  m.u.emit('error', new Error('de novo'));
  assert.equal(voltou, 2, 'cada tentativa que falha traz o Chat de volta');

  let lancou = 0;
  const q = montar({ aoFalharInstalacao: () => { lancou++; } });
  q.u.roteiro = m.u.roteiro;
  await q.a.procurar();
  q.u.quitAndInstall = () => { throw new Error('sem o instalador'); };
  assert.equal(q.a.instalar().ok, false);
  assert.equal(lancou, 1);
  // O retorno do aviso que lança não derruba o erro do updater.
  const r = montar({ aoFalharInstalacao: () => { throw new Error('chat'); } });
  r.u.roteiro = m.u.roteiro;
  await r.a.procurar();
  r.a.instalar();
  assert.doesNotThrow(() => r.u.emit('error', new Error('x')));
  assert.deepEqual(r.a.estado().situacao, { fase: 'pronta', versao: '0.2.1' });
});

test('main.ts liga o aviso de instalação que falhou ao retomar() do Chat e das leituras das contas, os mesmos que o encerrar() antes do instalador; e a saída marcada volta atrás', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main/main.ts', import.meta.url), 'utf8');
  assert.match(main, /aoFalharInstalacao: \(\) => \{ encerramento\.retomar\(\); c\.retomar\(\); leitor\.retomar\(\); g\.marcarSaidaDoApp\(false\); \},/);
  assert.match(main, /\(\) => \{ g\.marcarSaidaDoApp\(true\); return encerramento\.encerrar\(\); \}\);/);
  // A saída só é marcada no 6º argumento, que roda depois da guarda dos arquivos não salvos (o 5º) deixar a instalação seguir.
  assert.match(main, /registrarIpcAtualizacao\(ipcMain, atualizador, \(\) => win, \(\) => g\.quantosVivos\(\), \(continuar, quantos\) => \{ naoSalvos\.definir\(quantos\); return naoSalvos\.segurar\(continuar\); \}, \(\) => \{ g\.marcarSaidaDoApp\(true\); return encerramento\.encerrar\(\); \}\);/);
});

// ---- canais

type Handler = (e: { sender: unknown }, ...args: unknown[]) => unknown;
function canais(vivos = 0, segurar?: SegurarSaida, prepararSaida?: () => Promise<void>) {
  const m = montar();
  const handlers = new Map<string, Handler>();
  const pagina = {};
  let janela: { isDestroyed(): boolean; webContents: unknown } | null = { isDestroyed: () => false, webContents: pagina };
  registrarIpcAtualizacao({ handle: (c, fn) => { handlers.set(c, fn); } }, m.a, () => janela, () => vivos, segurar, prepararSaida);
  const chamar = (canal: string, ...args: unknown[]): Promise<unknown> => Promise.resolve(handlers.get(canal)!({ sender: pagina }, ...args));
  return { m, handlers, pagina, chamar, trocarJanela: (j: typeof janela) => { janela = j; } };
}

test('canais: só a página da janela do app; argumentos conferidos', async () => {
  const c = canais();
  assert.deepEqual([...c.handlers.keys()].sort(), ['atualizacao:estado', 'atualizacao:instalar', 'atualizacao:procurar']);
  assert.deepEqual(await c.chamar('atualizacao:estado'), { ok: true, dados: { versao: '0.2.0', modo: 'instalado', situacao: { fase: 'parada' } } });
  for (const canal of c.handlers.keys()) {
    assert.deepEqual(await c.handlers.get(canal)!({ sender: {} }, true), { ok: false, erro: 'Janela inválida.' }, canal);
  }
  c.trocarJanela({ isDestroyed: () => true, webContents: c.pagina });
  assert.deepEqual(await c.chamar('atualizacao:estado'), { ok: false, erro: 'Janela inválida.' });
  c.trocarJanela(null);
  assert.deepEqual(await c.chamar('atualizacao:procurar'), { ok: false, erro: 'Janela inválida.' });
  c.trocarJanela({ isDestroyed: () => false, webContents: c.pagina });
  assert.deepEqual(await c.chamar('atualizacao:estado', 1), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await c.chamar('atualizacao:procurar', 'x'), { ok: false, erro: 'Pedido inválido.' });
  for (const args of [[], [true], ['sim', 0], [1, 0], [null, 0], [true, true], [true, '1'], [true, -1], [true, 1.5], [true, NaN], [true, 10_001], [true, 0, 0]]) {
    assert.deepEqual(await c.chamar('atualizacao:instalar', ...args), { ok: false, erro: 'Pedido inválido.' }, JSON.stringify(args));
  }
  assert.equal(c.m.u.procuras, 0);
  assert.deepEqual(await c.chamar('atualizacao:procurar'), { ok: true, dados: { fase: 'atualizado' } });
});

test('canal instalar: com terminais rodando pede a confirmação antes; confirmado, instala', async () => {
  const c = canais(2);
  assert.deepEqual(await c.chamar('atualizacao:instalar', false, 0), { ok: false, erro: 'Nenhuma atualização pronta para instalar.' });
  c.m.u.roteiro = async (u) => { u.emit('update-available', { version: '0.2.1' }); u.emit('update-downloaded', { version: '0.2.1' }); return {}; };
  await c.chamar('atualizacao:procurar');
  assert.deepEqual(await c.chamar('atualizacao:instalar', false, 0), { ok: true, dados: { terminaisVivos: 2 } });
  assert.deepEqual(c.m.u.instalacoes, []);
  assert.deepEqual(await c.chamar('atualizacao:instalar', true, 0), { ok: true, dados: { instalando: true } });
  assert.deepEqual(c.m.u.instalacoes, [[true, true]]);

  const s = canais(0);
  s.m.u.roteiro = c.m.u.roteiro;
  await s.chamar('atualizacao:procurar');
  assert.deepEqual(await s.chamar('atualizacao:instalar', false, 0), { ok: true, dados: { instalando: true } }, 'sem terminal rodando não pergunta');
});

test('canal instalar: as guardas de saída (arquivos não salvos) vêm antes do instalador, que fecha o app à força', async () => {
  const pronta = async (u: { emit(e: string, i: unknown): unknown }) => { u.emit('update-available', { version: '0.2.1' }); u.emit('update-downloaded', { version: '0.2.1' }); return {}; };
  const ordem: string[] = [];
  let continuar: (() => void) | null = null;
  const c = canais(1, (fn) => { ordem.push('guarda'); continuar = fn; return true; });
  c.m.u.roteiro = pronta;
  c.m.u.quitAndInstall = (...args: unknown[]) => { ordem.push(`instalar ${JSON.stringify(args)}`); };
  await c.chamar('atualizacao:procurar');
  assert.deepEqual(await c.chamar('atualizacao:instalar', false, 0), { ok: true, dados: { terminaisVivos: 1 } });
  assert.deepEqual(ordem, [], 'a pergunta dos terminais vem antes até da guarda');
  assert.deepEqual(await c.chamar('atualizacao:instalar', true, 0), { ok: true, dados: { segurado: true } });
  assert.deepEqual(ordem, ['guarda'], 'segurado: não instala ainda');
  continuar!();
  await esperar(); // o instalador vem depois de o Chat encerrar
  assert.deepEqual(ordem, ['guarda', 'instalar [true,true]'], 'a pessoa resolveu os arquivos: aí instala');

  const livre: string[] = [];
  const s = canais(0, () => { livre.push('guarda'); return false; });
  s.m.u.roteiro = pronta;
  s.m.u.quitAndInstall = () => { livre.push('instalar'); };
  await s.chamar('atualizacao:procurar');
  assert.deepEqual(await s.chamar('atualizacao:instalar', false, 0), { ok: true, dados: { instalando: true } });
  assert.deepEqual(livre, ['guarda', 'instalar'], 'nada a segurar: instala na hora, depois da guarda');
});

test('canal instalar: a guarda recebe quantos arquivos a página tem sem salvar agora, e só quando vai mesmo instalar', async () => {
  const contou: number[] = [];
  const c = canais(1, (_continuar, naoSalvos) => { contou.push(naoSalvos); return naoSalvos > 0; });
  c.m.u.roteiro = async (u) => { u.emit('update-available', { version: '0.2.1' }); u.emit('update-downloaded', { version: '0.2.1' }); return {}; };
  await c.chamar('atualizacao:instalar', true, 2); // nada pronto
  await c.chamar('atualizacao:procurar');
  await c.chamar('atualizacao:instalar', false, 2); // a pergunta dos terminais
  assert.deepEqual(contou, []);
  assert.deepEqual(await c.chamar('atualizacao:instalar', true, 2), { ok: true, dados: { segurado: true } });
  assert.deepEqual([contou, c.m.u.instalacoes], [[2], []]);
  assert.deepEqual(await c.chamar('atualizacao:instalar', true, 0), { ok: true, dados: { instalando: true } });
  assert.deepEqual([contou, c.m.u.instalacoes.length], [[2, 0], 1]);
});

test('canal instalar: depois das guardas espera o Chat encerrar e só então abre o instalador (o taskkill não corta o Chat)', async () => {
  const pronta = async (u: { emit(e: string, i: unknown): unknown }) => { u.emit('update-available', { version: '0.2.1' }); u.emit('update-downloaded', { version: '0.2.1' }); return {}; };
  const montarComChat = (segurar: (continuar: () => void) => boolean, chat: () => Promise<void>, ordem: string[]) => {
    const c = canais(0, segurar, chat);
    c.m.u.roteiro = pronta;
    c.m.u.quitAndInstall = () => { ordem.push('instalar'); };
    return c;
  };
  // Nada a segurar: guarda, Chat (esperado até o fim), instalador.
  const ordem: string[] = [];
  let soltar!: () => void;
  const c = montarComChat(() => { ordem.push('guarda'); return false; },
    () => { ordem.push('chat'); return new Promise<void>((r) => { soltar = () => { ordem.push('chat encerrado'); r(); }; }); }, ordem);
  await c.chamar('atualizacao:procurar');
  const resposta = c.chamar('atualizacao:instalar', false, 0);
  await esperar();
  assert.deepEqual(ordem, ['guarda', 'chat'], 'o instalador espera o Chat');
  soltar();
  assert.deepEqual(await resposta, { ok: true, dados: { instalando: true } });
  assert.deepEqual(ordem, ['guarda', 'chat', 'chat encerrado', 'instalar']);

  // Segurado (arquivos não salvos): o Chat só encerra quando a pessoa deixa, e o instalador vem depois dele.
  const s: string[] = [];
  let continuar: (() => void) | null = null;
  const g = montarComChat((fn) => { s.push('guarda'); continuar = fn; return true; }, async () => { s.push('chat'); }, s);
  await g.chamar('atualizacao:procurar');
  assert.deepEqual(await g.chamar('atualizacao:instalar', false, 0), { ok: true, dados: { segurado: true } });
  assert.deepEqual(s, ['guarda'], 'segurado: o Chat continua');
  continuar!();
  await esperar();
  assert.deepEqual(s, ['guarda', 'chat', 'instalar']);

  // O Chat que falha ao encerrar não impede a instalação (como na saída do app).
  const f: string[] = [];
  const q = montarComChat(() => false, async () => { f.push('chat'); throw new Error('falhou'); }, f);
  await q.chamar('atualizacao:procurar');
  assert.deepEqual(await q.chamar('atualizacao:instalar', false, 0), { ok: true, dados: { instalando: true } });
  assert.deepEqual(f, ['chat', 'instalar']);
});

test('canal com erro inesperado devolve só o texto do canal', async () => {
  const c = canais();
  c.m.a.estado = () => { throw new Error('detalhe interno'); };
  assert.deepEqual(await c.chamar('atualizacao:estado'), { ok: false, erro: 'Não foi possível ler a situação da atualização.' });
});
