// Canais do painel Arquivos e da aba de arquivo. Tudo o que vem da tela é conferido aqui, só a página da janela do app é
// atendida, e todo canal responde { ok, dados | erro }. Fechar, recarregar ou derrubar a página para as vigias dela e esquece
// os arquivos que ela tinha sem salvar.
import type { Resp } from '../../shared/api.ts';
import { MAX_FILTRO, MAX_TEXTO, ehVersao, formatoGravarValido, partesDoCaminho, pedacosValidos } from '../../shared/arquivos.ts';
import { MAX_NAO_SALVOS, type GuardaNaoSalvos } from './nao-salvos.ts';
import type { Dono, ServicoArquivos } from './servico.ts';

export interface ReceptorIpc { handle(canal: string, fn: (e: { sender: unknown }, ...args: unknown[]) => unknown): void }
/** Só o que se usa da janela do Electron. */
export interface JanelaArquivos { isDestroyed(): boolean; webContents: unknown }
/** A página, para parar as vigias dela quando ela some. */
interface Pagina extends Dono { on(evento: string, ouvinte: () => void): unknown }

const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const ehId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const ehCaminho = (v: unknown): v is string => typeof v === 'string' && partesDoCaminho(v) !== null;
const ehArquivo = (v: unknown): v is string => ehCaminho(v) && v !== '';

type Canal = (nome: string, erro: string, fn: (pagina: Pagina, ...args: unknown[]) => Promise<Resp<unknown>>) => void;
type Ouvir = (pagina: Pagina) => void;

/** Canal com o projeto e um caminho dentro dele; `comEsperar`: aceita um terceiro argumento, esperar pelo git (true/false). */
function comCaminho(canal: Canal, nome: string, erro: string, fn: (id: number, caminho: string, esperar: boolean) => Promise<Resp<unknown>>, comEsperar = false): void {
  canal(nome, erro, (_p, id, caminho, ...resto) => {
    const extra = comEsperar && resto.length === 1 && typeof resto[0] === 'boolean' ? 1 : 0;
    if (resto.length > extra) return Promise.resolve(falha('Pedido inválido.'));
    if (!ehId(id)) return Promise.resolve(falha('Projeto inválido.'));
    if (!ehCaminho(caminho)) return Promise.resolve(falha('Caminho inválido.'));
    return fn(id, caminho, resto[0] === true);
  });
}
/** Canal que grava o arquivo aberto: projeto, arquivo (não a pasta do projeto), a versão lida e `n` argumentos a mais. */
function gravando(canal: Canal, nome: string, n: number, fn: (id: number, caminho: string, versao: string, args: unknown[]) => Promise<Resp<unknown>>): void {
  canal(nome, 'Não foi possível gravar o arquivo.', async (_p, id, caminho, ...resto) => {
    if (resto.length !== n + 1) return falha('Pedido inválido.');
    if (!ehId(id)) return falha('Projeto inválido.');
    if (!ehArquivo(caminho)) return falha('Caminho inválido.');
    const versao = nome === 'gravar' ? resto[1] : resto[0];
    if (!ehVersao(versao)) return falha('Versão inválida.');
    return fn(id, caminho, versao, resto);
  });
}

/** O painel Arquivos e a leitura da aba: nada aqui muda um arquivo. */
function registrarPainel(canal: Canal, servico: ServicoArquivos, ouvir: Ouvir): void {
  comCaminho(canal, 'listar', 'Não foi possível ler a pasta.', (id, c, esperar) => servico.listar(id, c, esperar), true);
  comCaminho(canal, 'ler', 'Não foi possível ler o arquivo.',
    (id, c, esperar) => (c === '' ? Promise.resolve(falha('Caminho inválido.')) : servico.ler(id, c, esperar)), true);
  comCaminho(canal, 'mostrarNaPasta', 'Não foi possível mostrar o arquivo na pasta.',
    (id, c) => (c === '' ? Promise.resolve(falha('Caminho inválido.')) : servico.mostrarNaPasta(id, c)));
  comCaminho(canal, 'abrirNoExplorador', 'Não foi possível abrir no Explorador.', (id, c) => servico.abrirNoExplorador(id, c));
  canal('filtrar', 'Não foi possível procurar os arquivos.', async (_p, id, texto, ...resto) => {
    if (resto.length > 0) return falha('Pedido inválido.');
    if (!ehId(id)) return falha('Projeto inválido.');
    if (typeof texto !== 'string' || texto.length > MAX_FILTRO) return falha('Texto do filtro inválido.');
    return servico.filtrar(id, texto);
  });
  canal('alterados', 'Não foi possível ler os arquivos mudados.', async (_p, id, esperar, ...resto) => {
    if (resto.length > 0) return falha('Pedido inválido.');
    if (!ehId(id)) return falha('Projeto inválido.');
    if (typeof esperar !== 'boolean') return falha('Valor inválido.');
    return servico.alterados(id, esperar);
  });
  canal('vigiar', 'Não foi possível acompanhar a pasta.', async (pagina, id, ligar, ...resto) => {
    if (resto.length > 0) return falha('Pedido inválido.');
    if (!ehId(id)) return falha('Projeto inválido.');
    if (typeof ligar !== 'boolean') return falha('Valor inválido.');
    ouvir(pagina);
    return servico.vigiar(pagina, id, ligar);
  });
}

/** Gravar o arquivo da aba, desfazer trechos dele, trazê-los de volta e esquecê-lo ao fechar a aba. */
function registrarGravacao(canal: Canal, servico: ServicoArquivos): void {
  // gravar(id, caminho, texto, versao, formato)
  gravando(canal, 'gravar', 2, (id, c, versao, [texto, , formato]) => {
    if (typeof texto !== 'string' || texto.length > MAX_TEXTO) return Promise.resolve(falha('Texto inválido.'));
    if (!formatoGravarValido(formato)) return Promise.resolve(falha('Pedido inválido.'));
    return servico.gravar(id, c, texto, versao, formato);
  });
  // desfazer(id, caminho, versao, pedacos)
  gravando(canal, 'desfazer', 1, (id, c, versao, [, pedacos]) =>
    (pedacosValidos(pedacos) ? servico.desfazer(id, c, versao, pedacos) : Promise.resolve(falha('Trechos inválidos.'))));
  // trazerDeVolta(id, caminho, versao)
  gravando(canal, 'trazerDeVolta', 0, (id, c, versao) => servico.trazerDeVolta(id, c, versao));
  // esquecer(id, caminho): a última aba do arquivo fechou
  canal('esquecer', 'Não foi possível fechar o arquivo.', async (_p, id, caminho, ...resto) => {
    if (resto.length > 0) return falha('Pedido inválido.');
    if (!ehId(id)) return falha('Projeto inválido.');
    if (!ehArquivo(caminho)) return falha('Caminho inválido.');
    servico.esquecerArquivo(id, caminho);
    return { ok: true, dados: null };
  });
}

/** Sair do app com arquivos sem salvar. */
function registrarSaida(canal: Canal, guarda: GuardaNaoSalvos, ouvir: Ouvir): void {
  canal('naoSalvos', 'Não foi possível guardar os arquivos não salvos.', async (pagina, quantos, ...resto) => {
    if (resto.length > 0) return falha('Pedido inválido.');
    if (typeof quantos !== 'number' || !Number.isSafeInteger(quantos) || quantos < 0 || quantos > MAX_NAO_SALVOS) return falha('Valor inválido.');
    ouvir(pagina);
    guarda.definir(quantos);
    return { ok: true, dados: null };
  });
  canal('podeSair', 'Não foi possível sair.', async (_p, ...resto) => {
    if (resto.length > 0) return falha('Pedido inválido.');
    // depois de responder: o pedido segurado (fechar a janela ou sair) é feito de novo
    setImmediate(() => { guarda.liberar(); });
    return { ok: true, dados: null };
  });
}

export function registrarIpcArquivos(ipc: ReceptorIpc, servico: ServicoArquivos, janela: () => JanelaArquivos | null,
  guarda?: GuardaNaoSalvos): void {
  const ouvidas = new WeakSet<object>();
  /** A página que some leva as vigias e os arquivos não salvos dela. */
  const ouvir: Ouvir = (pagina) => {
    if (ouvidas.has(pagina)) return;
    ouvidas.add(pagina);
    const soltar = (): void => { servico.soltarDono(pagina); guarda?.esquecer(); };
    // did-navigate: só a navegação concluída da página principal, como recarregar (a bloqueada não chega aqui).
    for (const evento of ['destroyed', 'render-process-gone', 'did-navigate']) pagina.on(evento, soltar);
  };
  const canal: Canal = (nome, erro, fn) => {
    ipc.handle(`arquivos:${nome}`, async (e, ...args) => {
      try {
        const j = janela();
        if (!j || j.isDestroyed() || j.webContents !== e.sender) return falha('Janela inválida.');
        return await fn(e.sender as Pagina, ...args);
      } catch {
        return falha(erro);
      }
    });
  };
  registrarPainel(canal, servico, ouvir);
  registrarGravacao(canal, servico);
  if (guarda) registrarSaida(canal, guarda, ouvir);
}
