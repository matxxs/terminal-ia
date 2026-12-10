// Nome do terminal do Claude: o que o próprio Claude dá à conversa, no título da janela (OSC 0 e 2). Lido no main,
// e não no xterm da tela, para valer também em terminal de outro projeto ou atrás de outro no painel.
import type { Evento } from '../shared/eventos.ts';
import { ROTULO_CLI, cortarNome, limparNome } from '../shared/nome-terminal.ts';
import type { TerminalReg } from './db.ts';
import { LeitorTitulo } from './leitor-titulo.ts';

/**
 * O Claude põe um símbolo antes do nome ("✳" parado, "◐" trabalhando) e o troca de uma versão para outra: sai
 * qualquer um, só o primeiro. Emoji fica, porque é do nome ("🚀 Deploy").
 */
const ANDAMENTO = /^(?!\p{Emoji_Presentation})[\p{So}\p{Sm}*·•][\ufe0e\ufe0f]?(?: |$)/u;

/** Título que o Windows ou o cmd põem antes de o Claude abrir: o nome ou o caminho do programa. */
const PROGRAMA = [
  /^(?:\S*[\\/])?claude(?:\.(?:exe|cmd|bat|ps1|js))?$/i,
  /^(?:[^\\/:]+: +)?"?(?:[a-z]:[\\/]|\\\\).*\.(?:exe|cmd|bat|com|ps1)\b/i, // "Administrador: C:\…\cmd.exe - claude"
];

/** Nome da conversa no título; null: conversa nova ou ainda sem nome; undefined: o título não diz nada. */
export function nomeDoTitulo(titulo: string): string | null | undefined {
  const nome = limparNome((limparNome(titulo) ?? '').replace(ANDAMENTO, ''));
  if (nome === null || PROGRAMA.some((p) => p.test(nome))) return undefined;
  return nome === ROTULO_CLI.claude ? null : cortarNome(nome);
}

/** Trocas dentro deste intervalo viram uma gravação e um aviso só, com a última. */
export const ESPERA_NOME_MS = 400;

export interface PortasNome {
  /** Lança se o banco está indisponível: a gravação é tentada de novo no próximo título e no fim do processo. */
  gravar: (id: string, nome: string | null) => void;
  avisar: (e: Evento) => void;
}

interface Acompanhado {
  leitor: LeitorTitulo;
  /** Último nome lido, e o que já foi avisado à tela. null: sem nome. */
  lido: string | null;
  avisado: string | null;
  /** O Claude já mandou um nome: o que está no banco (digitado antes) não vale mais. */
  mudou: boolean;
  porGravar: boolean;
  espera: ReturnType<typeof setTimeout> | null;
  encerrado: boolean;
}

export class NomesDoClaude {
  private terminais = new Map<string, Acompanhado>();
  private portas: PortasNome;

  constructor(portas: PortasNome) {
    this.portas = portas;
  }

  /** Passa a acompanhar um terminal do Claude; a saída dos que não foram abertos aqui é ignorada. */
  abrir(id: string): void {
    this.terminais.set(id, {
      leitor: new LeitorTitulo(), lido: null, avisado: null, mudou: false, porGravar: false, espera: null, encerrado: false,
    });
  }

  receber(id: string, dados: string): void {
    const t = this.terminais.get(id);
    if (!t || t.encerrado) return;
    const titulos = t.leitor.ler(dados);
    if (titulos.length === 0) return;
    for (const titulo of titulos) {
      const nome = nomeDoTitulo(titulo);
      if (nome !== undefined) t.lido = nome;
    }
    // Só o símbolo mudou: nada a fazer.
    if (t.espera || (t.lido === t.avisado && !t.porGravar)) return;
    t.espera = setTimeout(() => { t.espera = null; this.aplicar(id, t); }, ESPERA_NOME_MS);
  }

  /** O processo terminou: o último nome fica, mesmo que o Claude tenha devolvido o título da CLI ao sair. */
  encerrar(id: string): void {
    const t = this.terminais.get(id);
    if (!t || t.encerrado) return;
    t.encerrado = true;
    this.parar(t);
    t.lido ??= t.avisado;
    this.aplicar(id, t);
  }

  /** Terminal fechado pelo usuário: nada mais é gravado nem avisado. */
  esquecer(id: string): void {
    const t = this.terminais.get(id);
    if (t) this.parar(t);
    this.terminais.delete(id);
  }

  /** Registro do banco com o nome atual, que pode ainda não estar gravado. */
  atualizado(reg: TerminalReg): TerminalReg {
    const t = this.terminais.get(reg.id);
    return t?.mudou ? { ...reg, nome: t.avisado } : reg;
  }

  private parar(t: Acompanhado): void {
    if (t.espera) clearTimeout(t.espera);
    t.espera = null;
  }

  private aplicar(id: string, t: Acompanhado): void {
    if (t.lido !== t.avisado) {
      t.avisado = t.lido;
      t.mudou = true;
      t.porGravar = true;
      try {
        this.portas.avisar({ tipo: 'terminal.nome', terminalId: id, nome: t.avisado, ts: Date.now() });
      } catch {
        /* janela fechando: quem abrir a tela depois recebe o nome pela listagem */
      }
    }
    if (!t.porGravar) return;
    try {
      this.portas.gravar(id, t.avisado);
      t.porGravar = false;
    } catch {
      /* banco indisponível: porGravar continua */
    }
  }
}
