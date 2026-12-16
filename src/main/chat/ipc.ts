// Canais do Chat. Tudo o que vem da tela é conferido aqui, e todo canal responde { ok, dados | erro }.
import type { Resp } from '../../shared/api.ts';
import { MAX_PERGUNTA, MAX_TITULO_CONVERSA, ehIaDoChat } from '../../shared/chat.ts';
import { lerLink } from '../../shared/link.ts';
import { limparNome } from '../../shared/nome-terminal.ts';
import { temTextoVisivel } from '../../shared/nome.ts';
import type { ServicoChat } from './servico.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_BUSCA = 1_000;

const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const ehId = (v: unknown): v is string => typeof v === 'string' && v.length === 36 && UUID.test(v);

/** Endereço para abrir no navegador, já normalizado, ou null. */
export function linkSeguro(bruto: unknown): string | null {
  return typeof bruto === 'string' ? lerLink(bruto)?.href ?? null : null;
}

export interface ReceptorIpc { handle(canal: string, fn: (e: { sender: unknown }, ...args: unknown[]) => unknown): void }
/** Só o que se usa da janela do Electron. */
export interface JanelaChat { isDestroyed(): boolean; webContents: unknown }

type Canal = (nome: string, erro: string, fn: (...args: unknown[]) => Resp<unknown> | Promise<Resp<unknown>>) => void;

/** Canais com o prefixo dado que só a página da janela do app usa; erro inesperado vira o texto do canal, sem detalhe. */
export function canais(ipc: ReceptorIpc, prefixo: string, janela: () => JanelaChat | null): Canal {
  return (nome, erro, fn) => {
    ipc.handle(`${prefixo}:${nome}`, async (e, ...args) => {
      try {
        const j = janela();
        if (!j || j.isDestroyed() || j.webContents !== e.sender) return falha('Janela inválida.');
        return await fn(...args);
      } catch {
        return falha(erro);
      }
    });
  };
}

/** A IA do Chat, de Configurações. Canais separados dos da conversa. */
export function registrarIpcIasChat(ipc: ReceptorIpc, chat: ServicoChat, janela: () => JanelaChat | null): void {
  const canal = canais(ipc, 'chat-ia', janela);
  canal('ler', 'Não foi possível conferir as IAs do Chat.', () => chat.ias());
  canal('escolher', 'Não foi possível trocar a IA do Chat.', (ia) => (ehIaDoChat(ia) ? chat.escolher(ia) : falha('IA inválida.')));
}

export function registrarIpcChat(ipc: ReceptorIpc, chat: ServicoChat, abrirNoNavegador: (url: string) => Promise<void>, janela: () => JanelaChat | null): void {
  const canal = canais(ipc, 'chat', janela);
  /** Canal cujo primeiro argumento é a conversa. */
  const daConversa = (nome: string, erro: string, fn: (id: string, arg: unknown) => Resp<unknown> | Promise<Resp<unknown>>): void =>
    canal(nome, erro, (id, arg) => (ehId(id) ? fn(id, arg) : falha('Conversa inválida.')));

  canal('disponivel', 'Não foi possível verificar a IA do Chat.', () => chat.disponivel());
  canal('listar', 'Não foi possível ler as conversas.', (busca = '') => {
    if (typeof busca !== 'string' || busca.length > MAX_BUSCA) return falha('Busca inválida.');
    return chat.listar(busca);
  });
  canal('enviar', 'Não foi possível enviar a pergunta.', (id, texto) => {
    if (id !== null && !ehId(id)) return falha('Conversa inválida.');
    if (typeof texto !== 'string' || !temTextoVisivel(texto)) return falha('Escreva a pergunta.');
    if (texto.length > MAX_PERGUNTA) return falha(`A pergunta pode ter no máximo ${MAX_PERGUNTA.toLocaleString('pt-BR')} caracteres.`);
    return chat.enviar(id, texto);
  });
  daConversa('abrir', 'Não foi possível abrir a conversa.', (id) => chat.abrir(id));
  daConversa('tentarDeNovo', 'Não foi possível tentar de novo.', (id) => chat.tentarDeNovo(id));
  daConversa('parar', 'Não foi possível parar a resposta.', (id) => chat.parar(id));
  daConversa('renomear', 'Não foi possível renomear a conversa.', (id, bruto) => {
    const titulo = typeof bruto === 'string' ? limparNome(bruto) : null;
    if (titulo === null) return falha('Digite um nome para a conversa.');
    if (Array.from(titulo).length > MAX_TITULO_CONVERSA) return falha(`O nome pode ter no máximo ${MAX_TITULO_CONVERSA} caracteres.`);
    return chat.renomear(id, titulo);
  });
  daConversa('apagar', 'Não foi possível apagar a conversa.', (id) => chat.apagar(id));
  canal('abrirLink', 'Não foi possível abrir o link.', async (bruto) => {
    const url = linkSeguro(bruto);
    if (url === null) return falha('Só é possível abrir endereços http e https, sem usuário e senha.');
    await abrirNoNavegador(url);
    return { ok: true, dados: null };
  });
}
