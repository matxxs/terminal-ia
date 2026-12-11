// Canais do painel Arquivos e da aba de leitura. Tudo o que vem da tela é conferido aqui, só a página da janela do app é
// atendida, e todo canal responde { ok, dados | erro }. Fechar, recarregar ou derrubar a página para as vigias dela.
import type { Resp } from '../../shared/api.ts';
import { MAX_FILTRO, partesDoCaminho } from '../../shared/arquivos.ts';
import type { Dono, ServicoArquivos } from './servico.ts';

export interface ReceptorIpc { handle(canal: string, fn: (e: { sender: unknown }, ...args: unknown[]) => unknown): void }
/** Só o que se usa da janela do Electron. */
export interface JanelaArquivos { isDestroyed(): boolean; webContents: unknown }
/** A página, para parar as vigias dela quando ela some. */
interface Pagina extends Dono { on(evento: string, ouvinte: () => void): unknown }

const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const ehId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const ehCaminho = (v: unknown): v is string => typeof v === 'string' && partesDoCaminho(v) !== null;

export function registrarIpcArquivos(ipc: ReceptorIpc, servico: ServicoArquivos, janela: () => JanelaArquivos | null): void {
  const ouvidas = new WeakSet<object>();
  const canal = (nome: string, erro: string, fn: (pagina: Pagina, ...args: unknown[]) => Promise<Resp<unknown>>): void => {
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
  /** Canal com o projeto e um caminho dentro dele; `comEsperar`: aceita um terceiro argumento, esperar pelo git (true/false). */
  const comCaminho = (nome: string, erro: string, fn: (id: number, caminho: string, esperar: boolean) => Promise<Resp<unknown>>, comEsperar = false): void => {
    canal(nome, erro, (_p, id, caminho, ...resto) => {
      const extra = comEsperar && resto.length === 1 && typeof resto[0] === 'boolean' ? 1 : 0;
      if (resto.length > extra) return Promise.resolve(falha('Pedido inválido.'));
      if (!ehId(id)) return Promise.resolve(falha('Projeto inválido.'));
      if (!ehCaminho(caminho)) return Promise.resolve(falha('Caminho inválido.'));
      return fn(id, caminho, resto[0] === true);
    });
  };

  comCaminho('listar', 'Não foi possível ler a pasta.', (id, c, esperar) => servico.listar(id, c, esperar), true);
  comCaminho('ler', 'Não foi possível ler o arquivo.',
    (id, c, esperar) => (c === '' ? Promise.resolve(falha('Caminho inválido.')) : servico.ler(id, c, esperar)), true);
  comCaminho('mostrarNaPasta', 'Não foi possível mostrar o arquivo na pasta.',
    (id, c) => (c === '' ? Promise.resolve(falha('Caminho inválido.')) : servico.mostrarNaPasta(id, c)));
  canal('filtrar', 'Não foi possível procurar os arquivos.', async (_p, id, texto, ...resto) => {
    if (resto.length > 0) return falha('Pedido inválido.');
    if (!ehId(id)) return falha('Projeto inválido.');
    if (typeof texto !== 'string' || texto.length > MAX_FILTRO) return falha('Texto do filtro inválido.');
    return servico.filtrar(id, texto);
  });
  canal('vigiar', 'Não foi possível acompanhar a pasta.', async (pagina, id, ligar, ...resto) => {
    if (resto.length > 0) return falha('Pedido inválido.');
    if (!ehId(id)) return falha('Projeto inválido.');
    if (typeof ligar !== 'boolean') return falha('Valor inválido.');
    if (!ouvidas.has(pagina)) {
      ouvidas.add(pagina);
      const soltar = (): void => { servico.soltarDono(pagina); };
      // did-navigate: só a navegação concluída da página principal, como recarregar (a bloqueada não chega aqui).
      for (const evento of ['destroyed', 'render-process-gone', 'did-navigate']) pagina.on(evento, soltar);
    }
    return servico.vigiar(pagina, id, ligar);
  });
}
