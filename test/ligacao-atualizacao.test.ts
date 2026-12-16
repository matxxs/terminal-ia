// A atualização automática e a importação das pastas do 0.1 ligadas de verdade no main.ts e no preload, com o electron falso
// de test/ligacao/app-falso.ts e um autoUpdater falso: nada vai à rede, e o %APPDATA% é uma pasta temporária.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco } from '../src/main/db.ts';
import type { EventoAtualizacao } from '../src/shared/atualizacao.ts';
import { abrirApp, construirApp, type Construido, type Pastas } from './ligacao/app-falso.ts';

const VERSAO = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const NO_WINDOWS = { skip: process.platform !== 'win32', timeout: 90_000 };
let construido: Construido;
before(async () => { if (!NO_WINDOWS.skip) construido = await construirApp(); });
after(() => construido?.apagar());

const pasta01 = (p: Pastas): string => path.join(p.raiz, 'appdata', 'terminal-ia');

function deixarBanco01(p: Pastas): void {
  mkdirSync(pasta01(p), { recursive: true });
  const db = new DatabaseSync(path.join(pasta01(p), 'terminal-ia.db'));
  db.exec('pragma journal_mode = WAL');
  db.exec(`create table projects (id integer primary key autoincrement, name text not null, path text not null unique,
    color text not null default '#6ea8fe', sort_order integer not null default 0, archived integer not null default 0,
    created_at text not null, updated_at text not null)`);
  const ins = db.prepare("insert into projects(name, path, sort_order, archived, created_at, updated_at) values (?, ?, ?, ?, 'x', 'x')");
  ins.run('Demo do 0.1', p.projeto, 1, 0);
  ins.run('Sumiu', path.join(p.raiz, 'nao-existe'), 2, 0);
  ins.run('Arquivada', p.raiz, 3, 1);
  db.close();
}

test('npm start: pastas do 0.1 trazidas antes da tela listar, aviso uma vez; atualização desligada sem carregar o electron-updater', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { antes: deixarBanco01 });
  const lista = await app.api.projetos.listar();
  assert.deepEqual(lista.map((p) => [p.nome, p.caminho]), [['Demo do 0.1', app.pastas.projeto]]);
  assert.deepEqual(await app.api.importacao.pendente(), { ok: true, dados: 1 });
  assert.deepEqual(await app.api.importacao.pendente(), { ok: true, dados: 0 }, 'o aviso sai uma vez só');
  assert.deepEqual(await app.api.atualizacao.estado(), {
    ok: true, dados: { versao: VERSAO, modo: 'desenvolvimento', situacao: { fase: 'parada' } },
  });
  assert.deepEqual(await app.api.atualizacao.procurar(), { ok: false, erro: 'A atualização automática só funciona no app instalado.' });
  assert.deepEqual(await app.api.atualizacao.instalar(true, 0), { ok: false, erro: 'Nenhuma atualização pronta para instalar.' });
  assert.deepEqual(readdirSync(pasta01(app.pastas)), ['terminal-ia.db'], 'a pasta do 0.1 continua só com o banco dele');
  await app.sair();
  const b = new Banco(app.caminhoBanco);
  try {
    const marca = b.obterConfig<{ importadas: number; ignoradas: number } | null>('importacao_0_1', null);
    assert.deepEqual(marca && { importadas: marca.importadas, ignoradas: marca.ignoradas }, { importadas: 1, ignoradas: 1 });
  } finally { b.fechar(); }
});

class UpdaterFalso extends EventEmitter {
  autoDownload = false;
  autoInstallOnAppQuit = true;
  logger: unknown = null;
  procuras = 0;
  instalacoes: unknown[][] = [];
  async checkForUpdates(): Promise<unknown> {
    this.procuras++;
    this.emit('checking-for-update');
    if (this.procuras === 1) { this.emit('update-not-available', { version: '0.2.0' }); return {}; }
    this.emit('update-available', { version: '0.2.1' });
    this.emit('download-progress', { percent: 42.4 });
    this.emit('update-downloaded', { version: '0.2.1' });
    return {};
  }
  quitAndInstall(...args: unknown[]): void { this.instalacoes.push(args); }
}

test('app instalado: procura ao abrir, eventos chegam à página pelo preload e "Reiniciar agora" confirma com terminal rodando', NO_WINDOWS, async (t) => {
  const u = new UpdaterFalso();
  const app = await abrirApp(t, construido, { empacotado: true, autoUpdater: u });
  assert.equal(u.procuras, 1, 'procura ao abrir');
  assert.equal(u.autoDownload, true);
  assert.equal(u.autoInstallOnAppQuit, false);
  const r0 = await app.api.atualizacao.estado();
  assert.ok(r0.ok && r0.dados.modo === 'instalado' && r0.dados.situacao.fase === 'atualizado', JSON.stringify(r0));

  const recebidos: EventoAtualizacao[] = [];
  app.api.atualizacao.aoEvento((e) => { recebidos.push(e); });
  app.enviarAPagina('atualizacao:evento', { tipo: 'pronta' }); // sem versão: o preload não entrega
  assert.deepEqual(await app.api.atualizacao.procurar(), { ok: true, dados: { fase: 'pronta', versao: '0.2.1' } });
  assert.deepEqual(recebidos, [
    { tipo: 'procurando' }, { tipo: 'baixando', versao: '0.2.1' }, { tipo: 'progresso', versao: '0.2.1', percentual: 42 }, { tipo: 'pronta', versao: '0.2.1' },
  ]);

  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok);
  const terminal = await app.api.terminais.criar(projeto.dados.id, 'comum');
  assert.ok(terminal.ok, JSON.stringify(terminal));
  assert.deepEqual(await app.api.atualizacao.instalar(false, 0), { ok: true, dados: { terminaisVivos: 1 } });
  assert.deepEqual(u.instalacoes, []);
  assert.deepEqual(await app.api.atualizacao.instalar(true, 0), { ok: true, dados: { instalando: true } });
  assert.deepEqual(u.instalacoes, [[true, true]]);
  const log = path.join(app.pastas.dados, 'logs', 'atualizacao.log');
  assert.ok(existsSync(log) && readFileSync(log, 'utf8').includes('instalando a versão 0.2.1'), log);
});

test('"Reiniciar agora" com arquivo editado e não salvo: a página pergunta antes, e o instalador só abre depois que ela libera', NO_WINDOWS, async (t) => {
  const u = new UpdaterFalso();
  const app = await abrirApp(t, construido, { empacotado: true, autoUpdater: u });
  assert.deepEqual(await app.api.atualizacao.procurar(), { ok: true, dados: { fase: 'pronta', versao: '0.2.1' } }); // a 2ª procura acha
  let perguntas = 0;
  const parar = app.api.arquivos.aoPedirParaSair(() => { perguntas++; });
  try {
    assert.deepEqual(await app.api.arquivos.naoSalvos(1), { ok: true, dados: null });
    assert.deepEqual(await app.api.atualizacao.instalar(true, 1), { ok: true, dados: { segurado: true } });
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual([perguntas, u.instalacoes], [1, []], 'perguntou, e nada instalou');
    // a pessoa salvou (ou descartou) e a página libera: só agora o instalador abre
    assert.deepEqual(await app.api.arquivos.naoSalvos(0), { ok: true, dados: null });
    assert.deepEqual(await app.api.arquivos.podeSair(), { ok: true, dados: null });
    for (let i = 0; i < 100 && u.instalacoes.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(u.instalacoes, [[true, true]]);
  } finally {
    // se algo falhou no meio, a guarda não segura o fim do teste (o app sairia só depois de a página liberar)
    parar();
    await app.api.arquivos.naoSalvos(0);
    await app.api.arquivos.podeSair();
  }
});

test('"Reiniciar agora" com o aviso dos não salvos perdido: vale a contagem que vem no pedido, e não a que o main tem', NO_WINDOWS, async (t) => {
  const u = new UpdaterFalso();
  const app = await abrirApp(t, construido, { empacotado: true, autoUpdater: u });
  assert.deepEqual(await app.api.atualizacao.procurar(), { ok: true, dados: { fase: 'pronta', versao: '0.2.1' } });
  let perguntas = 0;
  const parar = app.api.arquivos.aoPedirParaSair(() => { perguntas++; });
  const passar = (): Promise<unknown> => new Promise((r) => setTimeout(r, 50));
  try {
    // há texto por salvar, e nenhum aviso chegou: a pergunta vem, e o instalador não abre
    assert.deepEqual(await app.api.atualizacao.instalar(true, 1), { ok: true, dados: { segurado: true } });
    await passar();
    assert.deepEqual([perguntas, u.instalacoes], [1, []]);
    // salvo, o aviso de que nada falta também não chega: o main pergunta mais uma vez e, liberado de novo, instala
    for (const instalou of [[], [[true, true]]]) {
      assert.deepEqual(await app.api.arquivos.podeSair(), { ok: true, dados: null });
      await passar();
      assert.deepEqual([perguntas, u.instalacoes], [2, instalou]);
    }
    // nada por salvar, e o main ainda conta 1: instala na hora, sem pergunta
    u.emit('error', new Error('o instalador falso não abriu'));
    assert.deepEqual(await app.api.arquivos.naoSalvos(1), { ok: true, dados: null });
    assert.deepEqual(await app.api.atualizacao.instalar(true, 0), { ok: true, dados: { instalando: true } });
    assert.deepEqual([perguntas, u.instalacoes.length], [2, 2]);
  } finally {
    parar();
    await app.api.arquivos.naoSalvos(0);
    await app.api.arquivos.podeSair();
  }
});
