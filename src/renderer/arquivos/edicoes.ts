// Os arquivos em edição, por projeto e caminho, até fechar o app: a tela de terminais vai e volta, e o texto editado fica. Há
// uma edição para cada aba fixa de arquivo que edita (a pré-visualização não edita); ela vai embora quando a aba fecha.
// Daqui saem salvar (com a conferência de que o disco é o que foi lido), a pergunta "Salvar as alterações em <nome>?", a
// escolha da codificação do arquivo só ASCII que ganha um acento e a escolha entre a versão do disco e a da pessoa quando
// outro programa gravou o arquivo no meio da edição.
import type { Gravado, Resp } from '../../shared/api.ts';
import type { Codificacao, EscolhaAscii, FormatoGravar, LeituraArquivo } from '../../shared/arquivos.ts';
import { INCOMPLETO } from '../../shared/arquivos.ts';
import type { Quebra } from '../../shared/codificar.ts';
import { invalidoPara, mensagemDoInvalido } from '../../shared/codificar.ts';
import { trechosDaDiferenca } from '../../shared/diff-linhas.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { el } from '../componentes/dom.ts';
import { abrirModal } from '../componentes/modal.ts';
import { listaDeNomes } from './edicao-logica.ts';
import { opcaoSalvar } from './opcao-salvar.ts';

/** Fechar espera por um gravar no máximo isto; sem resposta (um disco de rede que caiu, por exemplo), pergunta. */
const ESPERA_GRAVAR_MS = 5000;
/** Sair espera a resposta do aviso dos não salvos no máximo isto: sem ela, quem decide é a guarda do main. */
const ESPERA_AVISO_MS = 2000;

type Texto = Extract<LeituraArquivo, { tipo: 'texto' }>;

/** O que impediu o "Salvar sozinho" de salvar este texto: fica à vista até o texto mudar (sem um aviso a cada pausa). */
export interface ProblemaSalvar {
  texto: string;
  erro: string;
  /** Falta escolher a codificação (o arquivo só ASCII ganhou um acento). */
  escolher: boolean;
}

/** Um pedido de gravar que está com o main. */
interface Gravacao {
  /** Passou de ESPERA_GRAVAR_MS sem resposta (e segue). */
  travada: boolean;
  /** Acabou, ou travou. */
  limite: Promise<void>;
}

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
  /** Outro programa gravou o arquivo depois da base: salvar vai perguntar qual versão fica. */
  mudouNoDisco: boolean;
  salvando: Promise<ResultadoSalvar> | null;
  /** O gravar do `salvando`, só enquanto o main não responde: a pergunta da codificação, que espera a pessoa, não conta. */
  gravando: Gravacao | null;
  /** "Fechar assim mesmo": a pessoa não espera esta gravação, e sabe que este texto pode não ficar no disco. */
  semEsperar: { gravacao: Gravacao; texto: string } | null;
  resolvendo: boolean;
  /** Muda a cada vez que a base muda pelo app (salvou, descartou, ficou com a do disco): a leitura pedida antes ficou velha. */
  geracao: number;
  /** Por que o texto não pode ser salvo agora (o arquivo sumiu, ficou somente leitura…); null: pode. */
  semSalvar: string | null;
  problema: ProblemaSalvar | null;
}
/** 'escolher': (calado) falta escolher a codificação; nada foi gravado. */
export type ResultadoSalvar = 'salvo' | 'mudou' | 'erro' | 'escolher';

const edicoes = new Map<string, Edicao>();
/** A codificação escolhida para o arquivo só ASCII, até a aba dele fechar. */
const escolhas = new Map<string, EscolhaAscii>();
const ouvintes = new Set<() => void>();
const chave = (projetoId: number, caminho: string): string => `${projetoId}\0${caminho}`;
/** Texto como o editor (textarea) tem: quebras viram "\n". */
export const comBarraN = (t: string): string => t.replace(/\r\n?/g, '\n');

export const naoSalvo = (e: Edicao): boolean => e.texto !== e.base.texto;
export const edicaoDe = (projetoId: number, caminho: string): Edicao | undefined => edicoes.get(chave(projetoId, caminho));
/** O "Fechar assim mesmo" ainda vale: a gravação segue sem resposta, e o texto é o mesmo. */
const dispensada = (e: Edicao): boolean => e.semEsperar !== null && e.semEsperar.gravacao === e.gravando && e.semEsperar.texto === e.texto;
/**
 * O disco ainda não tem (ou pode não ter) o texto do editor: não salvo, ou com uma gravação em andamento. Ctrl+Z durante ela
 * devolve o texto da base, mas o disco vai ficar com o que está sendo gravado.
 */
const pendente = (e: Edicao): boolean => (naoSalvo(e) || e.salvando !== null) && !dispensada(e);
/** Os nomes dos arquivos não salvos de um projeto; dois com o mesmo nome, com o caminho. */
export function naoSalvosDoProjeto(projetoId: number): string[] {
  const es = [...edicoes.values()].filter((e) => e.projetoId === projetoId && naoSalvo(e));
  return es.map((e) => (es.some((x) => x !== e && x.nome === e.nome) ? e.caminho : e.nome));
}
/** O problema do "Salvar sozinho" vale enquanto o texto é o mesmo. */
export const problemaDe = (e: Edicao): ProblemaSalvar | null => (e.problema && e.problema.texto === e.texto ? e.problema : null);

/** O que o main sabe, ou está a caminho dele; null: o último aviso falhou. */
let avisados: number | null = 0;
/** O último aviso mandado. */
let aviso = 0;
/** Quantos arquivos faltam salvar. Quem fecha o app à força (o instalador da atualização) leva esta conta no próprio pedido. */
export const quantosPendentes = (): number => [...edicoes.values()].filter(pendente).length;
/** Até o main confirmar a contagem, ele pode fechar a janela sem perguntar: a página não deixa, e aí ele pergunta (main.ts). */
const segurarJanela = (ev: Event): void => { if (quantosPendentes() > 0) ev.preventDefault(); };
/** Manda ao main quantos faltam salvar, e acaba quando ele responde. */
function avisarMain(): Promise<void> {
  const n = quantosPendentes();
  const este = ++aviso;
  avisados = n;
  window.addEventListener('beforeunload', segurarJanela);
  const falhou = (): void => { if (este === aviso) avisados = null; };
  return window.api.arquivos.naoSalvos(n).then((r) => {
    if (!r.ok) falhou();
    else if (este === aviso) window.removeEventListener('beforeunload', segurarJanela);
  }, falhou);
}
/** O main segura o fechar do app enquanto houver algum arquivo pendente. Só sabe por aqui: o aviso que falha vai de novo na próxima mudança e ao sair. */
function contarAoMain(): void {
  if (quantosPendentes() !== avisados) void avisarMain();
}
/** Algo mudou (texto, salvo, começou ou acabou a edição): a aba, o rodapé e o main ficam sabendo. */
export function notificar(): void {
  for (const f of ouvintes) { try { f(); } catch { /* um ouvinte com erro não impede os outros */ } }
  contarAoMain();
}
export function aoMudarEdicoes(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

/** Começa a editar a partir da leitura (a aba fixa que abriu com o arquivo editável), ou volta à edição guardada. */
export function comecarEdicao(projetoId: number, caminho: string, l: Texto): Edicao {
  const k = chave(projetoId, caminho);
  let e = edicoes.get(k);
  if (!e) {
    const texto = comBarraN(l.texto);
    e = {
      projetoId, caminho, nome: caminho.split('/').at(-1) ?? caminho, base: { versao: l.versao!, texto }, codificacao: l.codificacao,
      quebra: l.quebra, texto, mudouNoDisco: false, salvando: null, gravando: null, semEsperar: null, resolvendo: false, geracao: 0, semSalvar: null, problema: null,
    };
    edicoes.set(k, e);
  }
  notificar();
  return e;
}

/** A base mudou pelo app: a leitura que estava a caminho não vale mais. */
function novaBase(e: Edicao, versao: string, texto: string): void {
  e.base = { versao, texto };
  e.geracao++;
}

/**
 * O disco foi relido com a aba editando: o que fazer com a leitura nova. A mesma versão lida de outro jeito (o main passou a
 * ler os bytes como Windows-1252, por exemplo) é como uma versão nova: o texto da aba não é mais o do disco.
 */
export function aoLerDoDisco(e: Edicao, l: Texto): 'igual' | 'trocou' | 'conflito' {
  if (l.versao === null || (l.versao === e.base.versao && l.codificacao === e.codificacao)) return 'igual';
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

/** O arquivo não pode mais ser salvo (`motivo`) ou voltou a poder (null). */
export function definirSemSalvar(e: Edicao, motivo: string | null): void {
  if (e.semSalvar === motivo) return;
  e.semSalvar = motivo;
  notificar();
}

/** Esquece o texto não salvo: o editor volta ao que está no disco (e o Ctrl+Z traz o descartado de volta). */
export function descartar(e: Edicao): void {
  e.texto = e.base.texto;
  e.mudouNoDisco = false;
  e.problema = null;
  e.geracao++;
  notificar();
}
export function esquecerEdicao(e: Edicao): void {
  edicoes.delete(chave(e.projetoId, e.caminho));
  notificar();
}
export function esquecerEdicoesDoProjeto(projetoId: number): void {
  for (const e of [...edicoes.values()]) if (e.projetoId === projetoId) edicoes.delete(chave(e.projetoId, e.caminho));
  for (const k of [...escolhas.keys()]) if (k.startsWith(`${projetoId}\0`)) escolhas.delete(k);
  notificar();
}
export const projetoEditando = (projetoId: number): boolean => [...edicoes.values()].some((e) => e.projetoId === projetoId);
/** Projetos saindo do app agora: nenhuma aba deles começa a editar. */
const saindo = new Set<number>();
export const projetoSaindo = (projetoId: number): boolean => saindo.has(projetoId);
/**
 * Tira o projeto do app (`tirar`, que espera o main), com tudo já no disco (podeFecharProjeto): os editores fecham antes, e a
 * releitura do arquivo recém-gravado não os abre de novo. O que se digitasse nesse meio se perderia.
 */
export async function tirarSemEditar<T>(projetoId: number, tirar: () => Promise<T>): Promise<T> {
  saindo.add(projetoId);
  esquecerEdicoesDoProjeto(projetoId);
  try { return await tirar(); } finally { saindo.delete(projetoId); }
}

// ---------- a codificação do arquivo só ASCII que ganha um acento ----------
export function definirEscolha(e: Edicao, escolha: EscolhaAscii): void { escolhas.set(chave(e.projetoId, e.caminho), escolha); }
/** A aba do arquivo fechou: a escolha vai junto. */
export function esquecerEscolha(projetoId: number, caminho: string): void { escolhas.delete(chave(projetoId, caminho)); }

/** "Em que codificação salvar <nome>?": null se a pessoa voltou. */
export async function perguntarCodificacao(nome: string): Promise<EscolhaAscii | null> {
  let r: EscolhaAscii | null = null;
  await abrirModal({
    titulo: `Em que codificação salvar ${nome}?`,
    corpo: el('p', 'confirmar-texto', 'O arquivo só tinha letras sem acento, e agora tem outros caracteres. Os programas em Delphi e o '
      + 'ERP leem Windows-1252; a web e a maioria das ferramentas novas, UTF-8. O app lembra a escolha até a aba fechar.'),
    acoes: [
      { rotulo: 'Voltar', aoClicar: () => {} },
      { rotulo: 'UTF-8', aoClicar: () => { r = 'UTF-8'; } },
      { rotulo: 'Windows-1252 (Delphi e ERP)', aoClicar: () => { r = 'Windows-1252'; } },
    ],
  });
  return r;
}

export interface OpcoesSalvar {
  /** Grava por cima desta versão do disco ("Gravar a minha por cima"); sem ela, a base de quando for a vez deste salvar. */
  versao?: string;
  /** "Salvar sozinho": sem pergunta, e sem aviso se o arquivo está inteiro; o que impediu fica em `problema` até o texto mudar. */
  calado?: boolean;
}

/** Pede ao main para gravar, com a conta dos 5 s de quem espera para fechar. */
async function pedirGravar(e: Edicao, texto: string, versao: string, formato: FormatoGravar): Promise<Resp<Gravado>> {
  const chamada = (async () => {
    try { return await window.api.arquivos.gravar(e.projetoId, e.caminho, texto, versao, formato); } catch {
      return { ok: false as const, erro: 'Não foi possível gravar o arquivo.' };
    }
  })();
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const passou = new Promise<void>((ok) => {
    relogio = setTimeout(() => { gravacao.travada = true; notificar(); ok(); }, ESPERA_GRAVAR_MS);
  });
  const gravacao: Gravacao = { travada: false, limite: Promise.race([chamada.then(() => {}), passou]) };
  e.gravando = gravacao;
  try { return await chamada; } finally { clearTimeout(relogio); gravacao.travada = false; }
}

/** Grava o texto do editor. 'mudou': o disco não é mais o lido, e nada foi gravado. Um salvar por vez em cada arquivo. */
export async function salvar(e: Edicao, o: OpcoesSalvar = {}): Promise<ResultadoSalvar> {
  while (e.salvando) await e.salvando;
  const versao = o.versao ?? e.base.versao; // depois da espera: o salvar de antes pode ter mudado a base
  if (!naoSalvo(e) && versao === e.base.versao) return 'salvo';
  const calado = o.calado === true;
  const visto = problemaDe(e);
  if (calado && visto) return visto.escolher ? 'escolher' : 'erro'; // o mesmo texto: o mesmo problema, já à vista
  const falhou = (erro: string, escolher = false): ResultadoSalvar => {
    if (calado) { e.problema = { texto: e.texto, erro, escolher }; notificar(); }
    // a nota do `problema` sai quando o arquivo é relido: se ele pode ter ficado incompleto, onde está a cópia vai também num aviso.
    // Tentar de novo troca o aviso, mas só pelo de uma cópia do mesmo conteúdo (`versao`), e nunca por um sem cópia
    const incompleto = erro.includes(INCOMPLETO);
    const qual = incompleto ? [chave(e.projetoId, e.caminho), versao, erro.includes(`${INCOMPLETO}.`)].join('\0') : undefined;
    if (!calado || incompleto) avisar(calado ? `${e.nome} não foi salvo. ${erro}` : erro, 'erro', qual);
    return escolher ? 'escolher' : 'erro';
  };
  if (e.semSalvar) return falhou(e.semSalvar);
  if (e.codificacao !== 'ASCII') {
    const invalido = invalidoPara(e.texto, e.codificacao);
    if (invalido) return falhou(mensagemDoInvalido(invalido, e.codificacao));
  }
  const texto = e.texto;
  const feito = (async (): Promise<ResultadoSalvar> => {
    for (;;) {
      const formato = { lida: e.codificacao, escolha: escolhas.get(chave(e.projetoId, e.caminho)) ?? null };
      const r = await pedirGravar(e, texto, versao, formato);
      if (r.ok) {
        novaBase(e, r.dados.versao, texto);
        e.codificacao = r.dados.codificacao;
        e.quebra = r.dados.quebra;
        e.mudouNoDisco = false;
        e.problema = null;
        notificar();
        return 'salvo';
      }
      // a aba fechou sem esperar ("Fechar assim mesmo"): não há mais o que perguntar, só dizer
      if (edicaoDe(e.projetoId, e.caminho) !== e) { avisar(`${e.nome} não foi salvo. ${r.erro}`, 'erro'); return 'erro'; }
      if (r.codigo === 'mudou') { e.mudouNoDisco = true; notificar(); return 'mudou'; }
      if (r.codigo !== 'codificacao' || calado) return falhou(r.erro, r.codigo === 'codificacao');
      e.gravando = null; // daqui em diante quem demora é a pessoa
      contarAoMain();
      const escolha = await perguntarCodificacao(e.nome);
      if (!escolha) return 'erro'; // voltou: nada gravado, a edição continua
      definirEscolha(e, escolha);
    }
  })();
  e.salvando = feito;
  try { return await feito; } finally { e.salvando = null; e.gravando = null; contarAoMain(); }
}
/** Espera a gravação em andamento, e as que esperavam por ela. */
async function semGravar(e: Edicao): Promise<void> {
  while (e.salvando) await e.salvando.catch(() => {});
}
const TRAVOU = Symbol('travou');
/** Espera `p`, que grava `e`. TRAVOU: o gravar passou do limite sem resposta; `p` segue, e quem fecha não espera mais. */
function ateTravar<T>(e: Edicao, p: Promise<T>): Promise<T | typeof TRAVOU> {
  return new Promise((sim, nao) => {
    const ver = (): void => { if (e.gravando?.travada) { soltar(); sim(TRAVOU); } };
    const soltar = aoMudarEdicoes(ver);
    p.then((r) => { soltar(); sim(r); }, (x: unknown) => { soltar(); nao(x); });
    ver();
  });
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

/** "O arquivo mudou no disco": mostra as duas versões e pergunta qual fica. Só pergunta: quem muda a edição é quem chamou. */
async function perguntarVersao(e: Edicao, disco: Texto, mesmaVersao: boolean): Promise<'disco' | 'minha' | 'voltar'> {
  let r: 'disco' | 'minha' | 'voltar' = 'voltar';
  const corpo = el('div', 'ed-conflito');
  corpo.append(
    el('p', 'confirmar-texto', mesmaVersao
      ? `${e.nome} não mudou no disco, mas o app agora o lê como ${disco.codificacao}, e você editou o texto lido como ${e.codificacao}. Nada foi gravado: escolha qual versão fica.`
      : `Outro programa (uma IA, por exemplo) gravou ${e.nome} depois que você abriu. Nada foi gravado por cima: escolha qual versão fica.`),
    duasVersoes(comBarraN(disco.texto), e.texto),
  );
  await abrirModal({
    titulo: 'O arquivo mudou no disco',
    corpo,
    acoes: [
      { rotulo: 'Voltar', aoClicar: () => {} },
      { rotulo: 'Ficar com a do disco', aoClicar: () => { r = 'disco'; } },
      { rotulo: 'Gravar a minha por cima', aoClicar: () => { r = 'minha'; } },
    ],
  });
  return r;
}

/**
 * O arquivo mudou no disco depois de aberto: mostra as duas versões, com "Ficar com a do disco" e "Gravar a minha por cima"
 * (que pede confirmação). 'voltar': nada mudou e a edição continua. Nunca volta calado: toda saída é uma janela ou um aviso
 * (ou a janela que já está aberta, se chamado de novo).
 */
export async function resolverConflito(e: Edicao): Promise<'disco' | 'minha' | 'voltar'> {
  if (e.resolvendo) return 'voltar';
  e.resolvendo = true;
  let tentouDeNovo = false;
  try {
    for (;;) {
      let l: Awaited<ReturnType<typeof window.api.arquivos.ler>>;
      try { l = await window.api.arquivos.ler(e.projetoId, e.caminho, true); } catch { l = { ok: false, erro: 'Não foi possível ler o arquivo.' }; }
      if (!l.ok) { avisar(l.erro, 'erro'); return 'voltar'; }
      if (l.dados.tipo === 'ausente') { avisar(`${e.nome} não existe mais no disco. O app não cria o arquivo de novo.`, 'erro'); return 'voltar'; }
      if (l.dados.tipo !== 'texto' || l.dados.versao === null) {
        avisar(l.dados.tipo === 'texto' && l.dados.bloqueio ? l.dados.bloqueio : `${e.nome} não pode mais ser editado no app.`, 'erro');
        return 'voltar';
      }
      const disco = l.dados;
      const versaoDisco: string = l.dados.versao;
      const mesmaVersao = versaoDisco === e.base.versao;
      if (mesmaVersao && disco.codificacao === e.codificacao) {
        // o disco é o que a aba leu, lido do mesmo jeito: o "mudou" foi de passagem (o arquivo mudou e voltou), ou o main tinha
        // esquecido como leu e esta leitura lembrou. Salva de novo, uma vez; se ainda não der, diz
        e.mudouNoDisco = false;
        notificar();
        if (!tentouDeNovo && naoSalvo(e)) {
          tentouDeNovo = true;
          const r = await salvar(e, { versao: versaoDisco });
          if (r === 'salvo') return 'minha';
          if (r !== 'mudou') return 'voltar'; // salvar já avisou
          continue;
        }
        avisar(naoSalvo(e) ? `Não foi possível salvar ${e.nome}: o app não conseguiu conferir o arquivo no disco. Tente de novo.`
          : `${e.nome} no disco é o que você abriu: não há versões para escolher.`, naoSalvo(e) ? 'erro' : 'info');
        return 'voltar';
      }
      const escolha = await perguntarVersao(e, disco, mesmaVersao);
      if (escolha === 'voltar') return 'voltar';
      if (escolha === 'disco') {
        const texto = comBarraN(disco.texto);
        novaBase(e, versaoDisco, texto);
        e.texto = texto;
        e.codificacao = disco.codificacao;
        e.quebra = disco.quebra;
        e.mudouNoDisco = false;
        e.problema = null;
        notificar();
        return 'disco';
      }
      const certeza = await confirmar({
        titulo: 'Gravar a sua versão por cima?',
        texto: 'O que o outro programa gravou no arquivo se perde.',
        sim: 'Gravar por cima',
      });
      if (!certeza) continue; // volta às duas versões
      // o formato do disco de agora é o que vale (a outra versão pode ter mudado a codificação)
      e.codificacao = disco.codificacao;
      e.quebra = disco.quebra;
      const r = await salvar(e, { versao: versaoDisco });
      if (r === 'salvo') return 'minha';
      if (r !== 'mudou') return 'voltar';
      // mudou de novo enquanto a pessoa decidia: mostra as versões de agora
    }
  } finally { e.resolvendo = false; }
}

/** Salvar; se o disco mudou, a pessoa escolhe a versão. true: resolvido (gravado, ou ficou a do disco). */
export async function salvarResolvendo(e: Edicao): Promise<boolean> {
  const r = await salvar(e);
  if (r === 'salvo') return true;
  if (r !== 'mudou') return false;
  return (await resolverConflito(e)) !== 'voltar';
}

// ---------- a pergunta antes de fechar ----------

async function perguntar(e: Edicao): Promise<'salvar' | 'descartar' | 'voltar'> {
  let r: 'salvar' | 'descartar' | 'voltar' = 'voltar';
  if (e.semSalvar) { // o arquivo sumiu ou não grava mais: só dá para descartar (ou voltar e copiar o texto)
    await abrirModal({
      titulo: `As alterações em ${e.nome} não foram salvas`,
      corpo: el('p', 'confirmar-texto', `${e.semSalvar} Se descartar, o que você digitou se perde: volte e copie o texto se precisar.`),
      acoes: [
        { rotulo: 'Voltar', aoClicar: () => {} },
        { rotulo: 'Descartar alterações', aoClicar: () => { r = 'descartar'; } },
      ],
      foco: 0,
    });
    return r;
  }
  await abrirModal({
    titulo: `Salvar as alterações em ${e.nome}?`,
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

/** O main não responde ao gravar destes arquivos: fecha sem esperar? O sim vale para cada um com a gravação e o texto de agora. */
async function fecharSemEsperar(es: readonly Edicao[]): Promise<boolean> {
  const vistos = es.map((e) => ({ e, gravacao: e.gravando!, texto: e.texto }));
  const nomes = listaDeNomes(es.map((e) => `“${e.nome}”`));
  const fim = 'Se você fechar agora, as últimas mudanças podem não ficar no disco.';
  const sim = await confirmar({
    titulo: es.length === 1 ? 'O arquivo ainda está sendo salvo' : 'Os arquivos ainda estão sendo salvos',
    texto: es.length === 1 ? `${nomes} está demorando para ser gravado. ${fim}` : `${nomes} estão demorando para ser gravados. ${fim}`,
    sim: 'Fechar assim mesmo',
    nao: 'Voltar',
    esperaDoMouse: 500, // a pergunta aparece depois de uma espera: um clique que já vinha a caminho jogaria o texto fora
  });
  if (!sim) return false;
  for (const { e, gravacao, texto } of vistos) e.semEsperar = { gravacao, texto };
  contarAoMain();
  return true;
}

/**
 * Antes de fechar o que mostra o arquivo (a aba, o projeto ou o app). Com "Salvar sozinho", só
 * salva; sem, pergunta. true: pode fechar (o disco tem o texto do editor, ou a pessoa descartou ou não quis esperar o disco);
 * false: a pessoa voltou, ou não deu para salvar, e nada muda. O editor segue valendo durante a gravação: confere de novo depois
 * de cada uma, e o que se digitou nela vai junto (a escolha de salvar já foi feita). Quem fecha esquece a edição logo em
 * seguida, sem esperar mais nada. Gravação sem resposta em 5 s: pergunta se fecha assim mesmo, com as outras `travadas`.
 */
export async function podeFechar(e: Edicao, travadas = async (): Promise<Edicao[]> => [e]): Promise<boolean> {
  let escolheuSalvar = false;
  let descartado: string | null = null;
  for (;;) {
    if ((await ateTravar(e, semGravar(e))) === TRAVOU) {
      const es = await travadas();
      if (!e.gravando?.travada) continue; // respondeu enquanto as outras chegavam aos 5 s
      if (!es.includes(e)) return true; // a pessoa fechou a aba dele nesse meio
      if (!(await fecharSemEsperar(es))) return false;
      if (dispensada(e)) {
        if (descartado === e.texto) { e.semEsperar!.texto = e.base.texto; descartar(e); } // a escolha de descartar continua valendo
        return true;
      }
      escolheuSalvar = false; // respondeu com a pergunta à vista: o que não ficou no disco tem a pergunta dele
      continue;
    }
    if (!naoSalvo(e)) return true;
    if (descartado === e.texto) { descartar(e); return true; }
    if (escolheuSalvar) {
      if ((await ateTravar(e, salvarResolvendo(e))) === false) return false;
      continue;
    }
    if (opcaoSalvar.ligada() && !e.semSalvar && (await ateTravar(e, salvarResolvendo(e))) !== false) continue;
    const r = await perguntar(e);
    if (r === 'voltar') return false;
    if (r === 'descartar') descartado = e.texto; // o "Salvar sozinho" pode ter começado com a pergunta à vista: espera por ele
    else escolheuSalvar = true;
  }
}
/**
 * Passa pelos pendentes até não sobrar nenhum: enquanto um é gravado, a pessoa pode digitar em outro que já tinha passado. Se
 * não fecha, o "Fechar assim mesmo" dado no caminho não vale mais, e os arquivos voltam a segurar o app.
 */
async function podeFecharTodos(entra: (e: Edicao) => boolean): Promise<boolean> {
  const pendentes = (): Edicao[] => [...edicoes.values()].filter((e) => entra(e) && pendente(e));
  // as que já estavam com o main: a primeira que trava espera o limite das outras, e vão todas na mesma pergunta
  const andavam = Promise.all(pendentes().map((e) => e.gravando?.limite));
  const travadas = async (): Promise<Edicao[]> => { await andavam; return pendentes().filter((e) => e.gravando?.travada); };
  let pode = false;
  try {
    for (;;) {
      const [e] = pendentes();
      if (!e) { pode = true; return true; }
      if (!(await podeFechar(e, travadas))) return false;
    }
  } finally {
    if (!pode) { for (const e of edicoes.values()) if (entra(e)) e.semEsperar = null; contarAoMain(); }
  }
}

/** Todos os não salvos de um projeto (fechar ou remover o projeto); para no primeiro "Voltar". */
export const podeFecharProjeto = (projetoId: number): Promise<boolean> => podeFecharTodos((e) => e.projetoId === projetoId);

// ---------- antes de um commit ----------

/** O que está só no editor não entra no commit: salva antes, segue sem ele ou não segue. */
async function perguntarAntesDoCommit(nomes: readonly string[], oQue: 'commit' | 'juncao'): Promise<'salvar' | 'sem' | 'cancelar'> {
  let r: 'salvar' | 'sem' | 'cancelar' = 'cancelar';
  const corpo = el('div');
  corpo.append(
    el('p', 'confirmar-texto', `${listaDeNomes(nomes)} ${nomes.length === 1 ? 'tem' : 'têm'} mudanças que ainda não estão no disco, e o git só leva o que está no disco.`),
    el('p', 'confirmar-texto', oQue === 'commit'
      ? 'Salvar não muda o que você marcou: um arquivo que não estava na lista aparece nela depois, fora deste commit.'
      : 'Salvar só põe na junção os arquivos com conflito: outro arquivo fica como mudança, para um commit depois.'),
  );
  // O Enter segurado no botão que abriu a pergunta não a responde: só depois de solto.
  const segurado = (e: KeyboardEvent): void => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); };
  document.addEventListener('keydown', segurado, true);
  await abrirModal({
    titulo: 'Há arquivos não salvos',
    corpo,
    acoes: [
      { rotulo: 'Cancelar', aoClicar: () => {} },
      { rotulo: 'Continuar sem salvar', aoClicar: () => { r = 'sem'; } },
      { rotulo: 'Salvar e continuar', primaria: true, aoClicar: () => { r = 'salvar'; } },
    ],
    foco: 2,
  }).finally(() => { document.removeEventListener('keydown', segurado, true); });
  return r;
}

/**
 * Antes do commit (e de concluir a junção): o texto que está só no editor dos arquivos deste projeto. Com "Salvar sozinho", só
 * salva; sem, pergunta uma vez, e o que se digita durante as gravações vai junto. null: pode seguir. Senão, por que o commit não
 * segue, com o texto ainda no editor: um arquivo não foi salvo, não respondeu em 5 s ou mudou no disco (a aba dele mostra as
 * duas versões). 'cancelado': a pessoa cancelou, e não há o que dizer.
 */
export async function salvarAntesDoCommit(projetoId: number, oQue: 'commit' | 'juncao'): Promise<{ ok: false; erro: string; codigo?: 'cancelado' } | null> {
  const naoFoi = oQue === 'commit' ? 'O commit não foi feito' : 'A junção não foi concluída';
  const doProjeto = (): Edicao[] => [...edicoes.values()].filter((e) => e.projetoId === projetoId);
  const preso = (e: Edicao): { ok: false; erro: string } => ({ ok: false, erro: `“${e.nome}” está demorando para ser gravado. ${naoFoi}: tente de novo quando ele estiver salvo.` });
  let escolheuSalvar = opcaoSalvar.ligada();
  for (;;) {
    const gravando = doProjeto().find((e) => e.salvando !== null);
    if (gravando) {
      if ((await ateTravar(gravando, semGravar(gravando))) === TRAVOU) return preso(gravando);
      continue;
    }
    const [e] = doProjeto().filter(naoSalvo);
    if (!e) return null;
    if (!escolheuSalvar) {
      const r = await perguntarAntesDoCommit(naoSalvosDoProjeto(projetoId), oQue);
      if (r === 'cancelar') return { ok: false, erro: '', codigo: 'cancelado' };
      if (r === 'sem') return null;
      escolheuSalvar = true;
      continue;
    }
    const r = await ateTravar(e, salvar(e));
    if (r === TRAVOU) return preso(e);
    if (r === 'mudou') return { ok: false, erro: `“${e.nome}” mudou no disco depois que foi aberto. ${naoFoi}: abra o arquivo, escolha qual versão fica e tente de novo.` };
    // sumiu do disco ou não grava mais: o app não cria o arquivo de novo, e só fechar a aba solta o commit
    if (r !== 'salvo' && e.semSalvar) return { ok: false, erro: `“${e.nome}” não pode mais ser salvo. ${naoFoi}: copie o texto, se precisar dele, feche a aba e tente de novo.` };
    if (r !== 'salvo') return { ok: false, erro: `“${e.nome}” não foi salvo. ${naoFoi}: salve o arquivo ou feche a aba dele e tente de novo.` };
  }
}

/** 'perguntando': as perguntas estão à vista (outro pedido é o mesmo fechar, de novo); 'liberando': podeSair a caminho. */
let saida: 'parada' | 'perguntando' | 'liberando' = 'parada';
/** O main pediu de novo enquanto a página liberava: ao liberar, ainda havia o que salvar (digitado no meio). */
let pedidoNoLiberar = false;
/**
 * O main segurou o fechar da janela ou a saída: pergunta de cada arquivo e, resolvidos todos, libera. Se o main pede de novo
 * enquanto o podeSair está a caminho (ele ainda contou arquivo sem salvar), as perguntas voltam quando este acabar.
 * Antes de liberar, a contagem vai de novo, e a saída espera a resposta: se a última não chegou, o main ainda conta um arquivo já
 * resolvido, e seguraria o app. O que se digita nessa espera tem a pergunta dele.
 */
export function instalarSaida(): void {
  const perguntarSaida = (): void => {
    if (saida === 'liberando') { pedidoNoLiberar = true; return; }
    if (saida === 'perguntando') return;
    saida = 'perguntando';
    void (async () => {
      try {
        do {
          if (!(await podeFecharTodos(() => true))) return;
          await Promise.race([avisarMain(), new Promise((r) => { setTimeout(r, ESPERA_AVISO_MS); })]);
        } while (quantosPendentes() > 0);
        saida = 'liberando';
        await window.api.arquivos.podeSair();
      } catch { /* sem resposta, o app continua aberto */ } finally {
        saida = 'parada';
        const deNovo = pedidoNoLiberar;
        pedidoNoLiberar = false;
        if (deNovo) perguntarSaida();
      }
    })();
  };
  window.api.arquivos.aoPedirParaSair(perguntarSaida);
}
