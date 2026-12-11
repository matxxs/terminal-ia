// Os arquivos em edição, por projeto e caminho, até fechar o app: a tela de terminais vai e volta, e o texto editado fica.
// Daqui saem salvar (com a conferência de que o disco é o que foi lido), a pergunta "Salvar as alterações em <nome>?" e a
// escolha entre a versão do disco e a da pessoa quando outro programa gravou o arquivo no meio da edição.
import type { Codificacao, LeituraArquivo } from '../../shared/arquivos.ts';
import type { Quebra } from '../../shared/codificar.ts';
import { invalidoPara, mensagemDoInvalido } from '../../shared/codificar.ts';
import { trechosDaDiferenca } from '../../shared/diff-linhas.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { el } from '../componentes/dom.ts';
import { abrirModal } from '../componentes/modal.ts';
import { opcaoSalvar } from './opcao-salvar.ts';

type Texto = Extract<LeituraArquivo, { tipo: 'texto' }>;

export interface Edicao {
  readonly projetoId: number;
  readonly caminho: string;
  readonly nome: string;
  /** O que está no disco: a versão (hash) lida ou gravada e o texto dela, com "\n". */
  base: { versao: string; texto: string };
  codificacao: Codificacao;
  quebra: Quebra | null;
  /** O texto no editor, com "\n". */
  texto: string;
  /** A aba está editando (o botão "Editar" ligado). */
  editando: boolean;
  /** Outro programa gravou o arquivo depois da base: salvar vai perguntar qual versão fica. */
  mudouNoDisco: boolean;
  salvando: Promise<ResultadoSalvar> | null;
  resolvendo: boolean;
}
export type ResultadoSalvar = 'salvo' | 'mudou' | 'erro';

const edicoes = new Map<string, Edicao>();
const ouvintes = new Set<() => void>();
const chave = (projetoId: number, caminho: string): string => `${projetoId}\0${caminho}`;
/** Texto como o editor (textarea) tem: quebras viram "\n". */
export const comBarraN = (t: string): string => t.replace(/\r\n?/g, '\n');

export const naoSalvo = (e: Edicao): boolean => e.texto !== e.base.texto;
export const edicaoDe = (projetoId: number, caminho: string): Edicao | undefined => edicoes.get(chave(projetoId, caminho));
export const quantosNaoSalvos = (): number => [...edicoes.values()].filter(naoSalvo).length;

let avisados = 0;
/** Algo mudou (texto, salvo, editando): a aba, o rodapé e o main (que segura o fechar do app) ficam sabendo. */
export function notificar(): void {
  for (const f of ouvintes) { try { f(); } catch { /* um ouvinte com erro não impede os outros */ } }
  const n = quantosNaoSalvos();
  if (n === avisados) return;
  avisados = n;
  void window.api.arquivos.naoSalvos(n).catch(() => {});
}
export function aoMudarEdicoes(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

/** Começa a editar (ou volta à edição guardada) a partir da leitura. */
export function comecarEdicao(projetoId: number, caminho: string, l: Texto): Edicao {
  const k = chave(projetoId, caminho);
  let e = edicoes.get(k);
  if (!e) {
    const texto = comBarraN(l.texto);
    e = {
      projetoId, caminho, nome: caminho.split('/').at(-1) ?? caminho, base: { versao: l.versao!, texto }, codificacao: l.codificacao,
      quebra: l.quebra, texto, editando: true, mudouNoDisco: false, salvando: null, resolvendo: false,
    };
    edicoes.set(k, e);
  }
  e.editando = true;
  notificar();
  return e;
}

/** O disco foi relido com a aba editando: o que fazer com a leitura nova. */
export function aoLerDoDisco(e: Edicao, l: Texto): 'igual' | 'trocou' | 'conflito' {
  if (l.versao === e.base.versao || l.versao === null) return 'igual';
  const disco = comBarraN(l.texto);
  if (!naoSalvo(e)) { // nada a perder: fica com a do disco
    e.base = { versao: l.versao, texto: disco };
    e.texto = disco;
    e.codificacao = l.codificacao;
    e.quebra = l.quebra;
    e.mudouNoDisco = false;
    notificar();
    return 'trocou';
  }
  if (!e.mudouNoDisco) { e.mudouNoDisco = true; notificar(); }
  return 'conflito';
}

/** Para de editar e esquece o texto não salvo (a aba volta a mostrar o disco). */
export function descartar(e: Edicao): void {
  e.texto = e.base.texto;
  e.editando = false;
  e.mudouNoDisco = false;
  notificar();
}
export function esquecerEdicao(e: Edicao): void {
  edicoes.delete(chave(e.projetoId, e.caminho));
  notificar();
}
export function esquecerEdicoesDoProjeto(projetoId: number): void {
  for (const e of [...edicoes.values()]) if (e.projetoId === projetoId) edicoes.delete(chave(e.projetoId, e.caminho));
  notificar();
}

/** Grava o texto do editor. 'mudou': o disco não é mais o lido, e nada foi gravado. Um salvar por vez em cada arquivo. */
export async function salvar(e: Edicao, versao = e.base.versao): Promise<ResultadoSalvar> {
  while (e.salvando) await e.salvando;
  if (!naoSalvo(e) && versao === e.base.versao) return 'salvo';
  const invalido = invalidoPara(e.texto, e.codificacao);
  if (invalido) { avisar(mensagemDoInvalido(invalido, e.codificacao), 'erro'); return 'erro'; }
  const texto = e.texto;
  const feito = (async (): Promise<ResultadoSalvar> => {
    let r: Awaited<ReturnType<typeof window.api.arquivos.gravar>>;
    try { r = await window.api.arquivos.gravar(e.projetoId, e.caminho, texto, versao); } catch { r = { ok: false, erro: 'Não foi possível gravar o arquivo.' }; }
    if (r.ok) {
      e.base = { versao: r.dados.versao, texto };
      e.mudouNoDisco = false;
      notificar();
      return 'salvo';
    }
    if (r.codigo === 'mudou') { e.mudouNoDisco = true; notificar(); return 'mudou'; }
    avisar(r.erro, 'erro');
    return 'erro';
  })();
  e.salvando = feito;
  try { return await feito; } finally { e.salvando = null; }
}

// ---------- outro programa gravou o arquivo: qual versão fica ----------

/** As duas versões, trecho a trecho: o que está no disco e o que a pessoa tem. */
function duasVersoes(disco: string, minha: string): HTMLElement {
  const [a, b] = [disco.split('\n'), minha.split('\n')];
  const caixa = el('div', 'ed-versoes');
  caixa.tabIndex = 0;
  caixa.setAttribute('role', 'region');
  caixa.setAttribute('aria-label', 'As duas versões');
  const trechos = trechosDaDiferenca(a, b);
  if (trechos === null) { caixa.append(el('p', 'ed-versoes-nota', 'As duas versões têm mudanças demais para mostrar linha a linha.')); return caixa; }
  const MAX = 20;
  for (const t of trechos.slice(0, MAX)) {
    const bloco = el('section', 'ed-versao');
    bloco.append(el('h3', 'ed-versao-t', `Linha ${t.linha + 1}`));
    const lado = (titulo: string, linhas: string[], classe: string): HTMLElement => {
      const d = el('div', `ed-versao-lado ${classe}`);
      d.append(el('p', 'ed-versao-quem', titulo));
      const pre = el('pre', 'ed-versao-linhas', linhas.length ? linhas.join('\n') : '(nenhuma linha)');
      d.append(pre);
      return d;
    };
    bloco.append(lado('No disco', t.antigas, 'ed-disco'), lado('A sua', b.slice(t.linha, t.linha + t.novas), 'ed-minha'));
    caixa.append(bloco);
  }
  if (trechos.length > MAX) caixa.append(el('p', 'ed-versoes-nota', `E mais ${trechos.length - MAX} trechos diferentes.`));
  if (trechos.length === 0) caixa.append(el('p', 'ed-versoes-nota', 'O texto é o mesmo; mudou só o formato ou as quebras de linha.'));
  return caixa;
}

/**
 * O arquivo mudou no disco depois de aberto: mostra as duas versões, com "Ficar com a do disco" e "Gravar a minha por cima"
 * (que pede confirmação). 'voltar': nada mudou e a edição continua.
 */
export async function resolverConflito(e: Edicao): Promise<'disco' | 'minha' | 'voltar'> {
  if (e.resolvendo) return 'voltar';
  e.resolvendo = true;
  try {
    for (;;) {
      let l: Awaited<ReturnType<typeof window.api.arquivos.ler>>;
      try { l = await window.api.arquivos.ler(e.projetoId, e.caminho); } catch { l = { ok: false, erro: 'Não foi possível ler o arquivo.' }; }
      if (!l.ok) { avisar(l.erro, 'erro'); return 'voltar'; }
      if (l.dados.tipo === 'ausente') { avisar(`${e.nome} não existe mais no disco. O app não cria o arquivo de novo.`, 'erro'); return 'voltar'; }
      if (l.dados.tipo !== 'texto' || l.dados.versao === null) {
        avisar(l.dados.tipo === 'texto' && l.dados.bloqueio ? l.dados.bloqueio : `${e.nome} não pode mais ser editado no app.`, 'erro');
        return 'voltar';
      }
      const disco = l.dados;
      const versaoDisco: string = l.dados.versao;
      if (versaoDisco === e.base.versao) { e.mudouNoDisco = false; notificar(); return 'voltar'; } // quem gravou foi o próprio app
      let escolha: 'disco' | 'minha' | 'voltar' = 'voltar';
      const corpo = el('div', 'ed-conflito');
      corpo.append(
        el('p', 'confirmar-texto', `Outro programa (uma IA, por exemplo) gravou ${e.nome} depois que você abriu. Nada foi gravado por cima: escolha qual versão fica.`),
        duasVersoes(comBarraN(disco.texto), e.texto),
      );
      await abrirModal({
        titulo: 'O arquivo mudou no disco',
        corpo,
        acoes: [
          { rotulo: 'Voltar', aoClicar: () => {} },
          { rotulo: 'Ficar com a do disco', aoClicar: () => { escolha = 'disco'; } },
          { rotulo: 'Gravar a minha por cima', aoClicar: () => { escolha = 'minha'; } },
        ],
      });
      if (escolha === 'voltar') return 'voltar';
      if (escolha === 'disco') {
        const texto = comBarraN(disco.texto);
        e.base = { versao: versaoDisco, texto };
        e.texto = texto;
        e.codificacao = disco.codificacao;
        e.quebra = disco.quebra;
        e.mudouNoDisco = false;
        notificar();
        return 'disco';
      }
      const certeza = await confirmar({
        titulo: 'Gravar a sua versão por cima?',
        texto: 'O que o outro programa gravou no arquivo se perde.',
        sim: 'Gravar por cima',
      });
      if (!certeza) continue; // volta às duas versões
      const r = await salvar(e, versaoDisco);
      if (r === 'salvo') return 'minha';
      if (r === 'erro') return 'voltar';
      // mudou de novo enquanto a pessoa decidia: mostra as versões de agora
    }
  } finally { e.resolvendo = false; }
}

/** Salvar; se o disco mudou, a pessoa escolhe a versão. true: resolvido (gravado, ou ficou a do disco). */
export async function salvarResolvendo(e: Edicao): Promise<boolean> {
  const r = await salvar(e);
  if (r === 'salvo') return true;
  if (r === 'erro') return false;
  return (await resolverConflito(e)) !== 'voltar';
}

// ---------- a pergunta antes de fechar ----------

async function perguntar(nome: string): Promise<'salvar' | 'descartar' | 'voltar'> {
  let r: 'salvar' | 'descartar' | 'voltar' = 'voltar';
  await abrirModal({
    titulo: `Salvar as alterações em ${nome}?`,
    corpo: el('p', 'confirmar-texto', 'Você mudou o arquivo e ainda não salvou. Se descartar, ele volta a como está no disco.'),
    acoes: [
      { rotulo: 'Voltar', aoClicar: () => {} },
      { rotulo: 'Descartar alterações', aoClicar: () => { r = 'descartar'; } },
      { rotulo: 'Salvar', primaria: true, aoClicar: () => { r = 'salvar'; } },
    ],
    foco: 2,
  });
  return r;
}

/**
 * Antes de fechar o que mostra o arquivo (desligar "Editar", fechar a aba, o projeto ou o app). Com "Salvar sozinho", só
 * salva; sem, pergunta. true: pode fechar (salvo ou descartado); false: a pessoa voltou, e nada muda.
 */
export async function podeFechar(e: Edicao): Promise<boolean> {
  if (!naoSalvo(e)) return true;
  if (opcaoSalvar.ligada() && (await salvarResolvendo(e))) return true;
  const r = await perguntar(e.nome);
  if (r === 'voltar') return false;
  if (r === 'descartar') { descartar(e); return true; }
  return salvarResolvendo(e);
}

/** Todos os não salvos de um projeto (fechar ou remover o projeto); para no primeiro "Voltar". */
export async function podeFecharProjeto(projetoId: number): Promise<boolean> {
  for (const e of [...edicoes.values()]) if (e.projetoId === projetoId && !(await podeFechar(e))) return false;
  return true;
}

let perguntandoSaida = false;
/** O main segurou o fechar da janela ou a saída: pergunta de cada arquivo e, resolvidos todos, libera. */
export function instalarSaida(): void {
  window.api.arquivos.aoPedirParaSair(() => {
    if (perguntandoSaida) return;
    perguntandoSaida = true;
    void (async () => {
      try {
        for (const e of [...edicoes.values()]) if (!(await podeFechar(e))) return;
        await window.api.arquivos.podeSair();
      } catch { /* sem resposta, o app continua aberto */ } finally { perguntandoSaida = false; }
    })();
  });
}
