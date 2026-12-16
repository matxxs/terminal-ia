// Aba de um arquivo do projeto: o caminho, o texto com número de linha e cores da linguagem, e as mudanças desde o último
// commit como no TortoiseGit. Como no VS Code, um clique no arquivo o mostra na pré-visualização (a aba em itálico, só para
// ler): dá para selecionar, copiar e desfazer um trecho mudado (ou as linhas marcadas). Clique duplo ou Enter (na árvore, no
// painel Commit, na aba ou no texto) fixam a aba, e o texto vira um editor (editor.ts) em que Ctrl+S salva; o arquivo que não
// edita (grande, somente leitura…) fica só para ler, com o motivo no alto. Cada linha tem a mesma altura, então a posição de
// cada uma se calcula; as linhas entram no DOM em blocos, primeiro os que estão à vista. À direita do texto (lendo e
// editando), a régua é a barra de rolagem dele (regua.ts): o polegar mostra onde se está, e as marcas, onde estão as mudanças.
import type { LeituraArquivo, PedacoDesfazer, Trecho } from '../../shared/arquivos.ts';
import type { IdAcao } from '../../shared/atalhos.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { idDaAba, idDoCorpo } from '../componentes/barra-abas.ts';
import { el } from '../componentes/dom.ts';
import { botao, rotular } from '../componentes/pecas.ts';
import { ICONE_DESFAZER, montarDesfazer } from './desfazer-ui.ts';
import { desfazTrechosEditando, referenciaDaLeitura, textoDoRodapeEditando } from './edicao-logica.ts';
import {
  aoLerDoDisco, aoMudarEdicoes, comecarEdicao, definirSemSalvar, edicaoDe, naoSalvo, notificar, problemaDe, projetoSaindo, resolverConflito, salvar,
  salvarResolvendo, type Edicao,
} from './edicoes.ts';
import { montarEditor, type Editor } from './editor.ts';
import { historicoDe } from './historico.ts';
import {
  avisosDaLeitura, LEITOR, leitorDe, linhaDoArquivo, montarVista, partesDoTitulo, tamanho, teclaAria, teclaCurta, textoDoRodape,
  textoDosTrechos, trechoVizinho, type LinhaVista, type Vista,
} from './linhas-logica.ts';
import { ESPERA_SALVAR_MS, opcaoSalvar } from './opcao-salvar.ts';
import { TEXTO_SEM_VIGIA } from './painel-ui.ts';
import { montarRegua } from './regua.ts';
import { colorir, linguagemDoArquivo, SEM_LINGUAGEM, type Pedaco } from './sintaxe.ts';
import { faixasDoConflito, marcarConflitos, textoDosConflitos, type Conflitos, type NomesConflito } from '../git/conflito-logica.ts';

const ALTURA = 21; // px de cada linha: igual ao line-height do CSS (.aq-l)
const MARGEM = 10; // px de respiro acima da primeira linha (padding de .aq-linhas)
const BLOCO = 200;
const ICONE_CIMA = 'M6 15l6-6 6 6';
const ICONE_BAIXO = 'M6 9l6 6 6-6';
const CLASSE_SX = { '': '', k: 'sx-k', s: 'sx-s', c: 'sx-c', n: 'sx-n', t: 'sx-t' } as const;
/** Quanto o aviso "Trecho desfeito" fica (parado enquanto o mouse ou o foco está nele). */
const TEMPO_DESFEITO_MS = 8000;
const MUDOU_EDITANDO = 'O arquivo mudou no disco depois que você começou a editar. Nada foi gravado por cima: Ctrl+S mostra as duas versões para escolher.';
const DICA_PREVIA = 'Enter ou clique duplo no texto abre para editar.';
const NAO_EDITA = 'Este arquivo não pode ser editado no app.';

/** Onde pôr o cursor ao fixar: a linha e a coluna do arquivo, e a quantos px do alto do texto a linha estava. */
/** A linha e a coluna do arquivo, a linha a `y` px do alto do texto, e a rolagem de lado (`x`) da pré-visualização. */
interface LugarNoTexto { linha: number; coluna: number; y: number; x: number }

export interface GanchosVista {
  /** O texto do rodapé desta aba mudou. */
  aoMudarRodape(): void;
  /** A pré-visualização virou aba fixa (a barra se repinta e a tela lembra). */
  aoMudarEstado(): void;
  /**
   * Numa junção parada (painel Commit), os nomes dos dois ramos; com eles, um arquivo com marcas de conflito mostra a parte de
   * cada ramo marcada e com nome, no lugar das mudanças desde o último commit.
   */
  conflito?: () => NomesConflito | null;
}

export interface VistaArquivo {
  el: HTMLElement;
  caminho: string;
  /** false: a pré-visualização (um clique no arquivo), só para ler; true: a aba fixa, que edita. */
  fixa(): boolean;
  /** Clique duplo ou Enter: a pré-visualização vira aba fixa, e o editor abre onde ela estava. `focar`: o foco vai para o texto. */
  fixar(focar: boolean): void;
  /** Lê de novo do disco, mantendo a linha que está no alto da tela (e de novo, esperando o git, se as mudanças não vieram). */
  carregar(): Promise<void>;
  /** Texto do rodapé do app enquanto a aba está à vista; null: nada. */
  rodape(): string | null;
  focar(): void;
  definirAVista(v: boolean): void;
  /** A vigia da pasta parou (true) ou voltou: um aviso diz que o texto não se atualiza sozinho. */
  definirSemVigia(sem: boolean): void;
  /** Antes de fechar a aba: o "Salvar sozinho" que esperava a pausa não roda mais (quem salva é a pergunta de fechar). */
  cancelarSalvar(): void;
  /** A aba não fechou: o "Salvar sozinho" volta a contar a pausa. */
  agendarSalvar(): void;
  /** Há mudanças desde o último commit para percorrer (lendo, ou no texto do editor). */
  temMudancas(): boolean;
  /** Próxima (1) ou anterior (-1) mudança, como os botões, o F7 e o Ctrl+setas; editando, no editor. */
  irParaMudanca(passo: 1 | -1, repetida?: boolean): void;
  destruir(): void;
}

const BOTOES: readonly [string, IdAcao, string][] = [
  ['Mudança anterior', 'arquivo.mudancaAnterior', 'Shift+F7'], ['Próxima mudança', 'arquivo.proximaMudanca', 'F7'],
];

/** `fixaNoComeco`: false para a pré-visualização. */
export function montarVistaArquivo(projetoId: number, id: string, caminho: string, fixaNoComeco: boolean, g: GanchosVista): VistaArquivo {
  const api = window.api;
  const { aoMudarRodape, conflito } = g;
  const { pastas, nome } = partesDoTitulo(caminho);
  let fixa = fixaNoComeco;
  // o que fazer quando o editor abrir (fixar ou focar antes de a leitura chegar): o lugar do cursor e o foco
  let pendente: { lugar: LugarNoTexto | null; focar: boolean; ativo: Element | null } | null = null;
  let abertoAgora = false; // o editor acabou de abrir: depoisDeAbrir aplica o pendente
  let focoNaLeitura = false; // ao abrir o editor, o foco estava no texto de ler (ou na aba): ele vai para o editor
  let cf: Conflitos | null = null; // as partes de cada ramo, num arquivo com conflito
  let leitura: LeituraArquivo | null = null;
  let erro: string | null = null;
  let atuais: string[] = [];
  let cores: Pedaco[][] = [];
  let vista: Vista = { linhas: [], inicios: [] };
  let blocos: HTMLElement[] = [];
  let cheios = new Set<number>();
  let marcada: number | null = null; // linha (em vista.linhas) do último trecho visitado
  let pedido = 0;
  let timerEncher: ReturnType<typeof setTimeout> | undefined;
  let semVigia = false;
  let aVista = false;
  let limite = ''; // o último "Primeira/Última mudança" avisado: a tecla segurada não o repete
  let vivo = true;
  // editando
  let edicao: Edicao | null = null;
  let editor: Editor | null = null;
  let trechosEditando: Trecho[] | null = null;
  let conflitosEditando: number | null = null; // os conflitos que o texto do editor ainda tem (junção parada)
  let timerSalvar: ReturnType<typeof setTimeout> | undefined;
  // desfazer, lendo
  let desfazendo = false;
  let desfeito: { versao: string; timer: ReturnType<typeof setTimeout> | undefined } | null = null;

  const secao = el('section', 'aq-vista');
  secao.id = idDoCorpo(id);
  secao.setAttribute('role', 'tabpanel');
  secao.setAttribute('aria-labelledby', idDaAba(id));
  secao.tabIndex = -1; // recebe o foco quando não há texto nem botão (carregando, apagado)
  secao.hidden = true;

  // Topo: caminho e, para arquivo mudado desde o último commit, as mudanças.
  const cab = el('div', 'aq-cab');
  const titulo = el('p', 'aq-caminho');
  titulo.title = caminho;
  for (const p of pastas) {
    const sep = el('span', 'aq-sep', ' › ');
    sep.setAttribute('aria-hidden', 'true');
    titulo.append(p, sep, el('span', 'so-leitor', '/'));
  }
  titulo.append(el('strong', '', nome));
  const acoes = el('div', 'aq-acoes');
  const conta = el('p', 'aq-conta');
  const btnAnterior = botao('btn-icone aq-anterior', '', ICONE_CIMA);
  const btnProxima = botao('btn-icone aq-proxima', '', ICONE_BAIXO);
  /** Nome e dica com a tecla em vigor (configurável em Configurações › Atalhos); o F7 vale sempre. */
  function pintarDicas(): void {
    const mapa = atalhos.mapa();
    [btnAnterior, btnProxima].forEach((b, k) => {
      const [texto, id, f7] = BOTOES[k]!;
      const c = mapa[id];
      rotular(b, `${texto} (${c === null ? f7 : teclaCurta(c)})`);
      b.setAttribute('aria-keyshortcuts', c === null ? f7 : `${teclaAria(c)} ${f7}`);
    });
  }
  pintarDicas();
  const pararDicas = atalhos.aoMudar(pintarDicas);
  acoes.append(conta, btnAnterior, btnProxima);
  cab.append(titulo, acoes);

  const avisos = el('div', 'aq-avisos');
  const corpo = el('div', 'aq-corpo');
  const rolagem = el('div', 'aq-texto');
  rolagem.tabIndex = 0;
  rolagem.setAttribute('role', 'region');
  const dicaPrevia = el('p', 'so-leitor', DICA_PREVIA); // o leitor de tela diz, na pré-visualização, como editar
  dicaPrevia.id = `${idDoCorpo(id)}-dica`;
  const folha = el('div', 'aq-linhas');
  rolagem.append(folha);
  const regua = montarRegua(rolagem, ALTURA);
  corpo.append(rolagem, regua.el);
  const caixaEditor = el('div', 'aq-editor');
  caixaEditor.hidden = true;
  const mensagem = el('div', 'aq-mensagem');
  const msgTexto = el('p');
  const btnPasta = botao('btn', 'Mostrar na pasta');
  mensagem.append(msgTexto, btnPasta);
  // "Trecho desfeito", com o botão que traz de volta
  const desfeitoBarra = el('div', 'aq-desfeito');
  desfeitoBarra.setAttribute('role', 'status');
  const desfeitoTexto = el('p', 'aq-desfeito-t');
  const btnTrazer = botao('btn', 'Desfazer', ICONE_DESFAZER);
  rotular(btnTrazer, 'Desfazer: traz de volta o que estava antes (Ctrl+Z)');
  btnTrazer.setAttribute('aria-keyshortcuts', 'Control+Z');
  desfeitoBarra.append(desfeitoTexto, btnTrazer);
  desfeitoBarra.hidden = true;
  secao.append(cab, avisos, corpo, caixaEditor, mensagem, desfeitoBarra, dicaPrevia);

  const textoLido = (): Extract<LeituraArquivo, { tipo: 'texto' }> | null => (leitura?.tipo === 'texto' ? leitura : null);
  const linguagem = () => linguagemDoArquivo(nome, atuais[0] ?? '');

  // ---------- linhas ----------
  function linhaDom(l: LinhaVista): HTMLElement {
    const parte = cf && l.atual !== null ? cf.partes[l.atual] ?? null : null;
    const d = el('div', parte ? `aq-l cj cj-${parte.parte}` : l.tipo ? `aq-l ${l.tipo}` : 'aq-l');
    const n = el('span', 'aq-n', l.atual === null ? '' : String(l.atual + 1));
    n.setAttribute('aria-hidden', 'true');
    d.append(n);
    const leitor = parte ? parte.leitor : leitorDe(l);
    if (leitor) d.append(el('span', 'so-leitor', `${leitor}: `));
    const c = el('span', 'aq-c');
    if (l.atual === null) c.textContent = l.antiga ?? '';
    else {
      for (const [classe, texto] of cores[l.atual] ?? []) {
        if (classe) c.append(el('span', CLASSE_SX[classe], texto)); else c.append(texto);
      }
    }
    d.append(c);
    if (parte?.rotulo) d.append(el('span', 'cj-rotulo', parte.rotulo)); // de quem é a parte que começa aqui
    return d;
  }
  function encherBloco(b: number): void {
    if (cheios.has(b) || !blocos[b]) return;
    cheios.add(b);
    const fim = Math.min(vista.linhas.length, (b + 1) * BLOCO);
    const frag = document.createDocumentFragment();
    for (let i = b * BLOCO; i < fim; i++) frag.append(linhaDom(vista.linhas[i]!));
    blocos[b]!.append(frag);
    if (marcada !== null && Math.floor(marcada / BLOCO) === b) marcar(marcada);
  }
  /** Os blocos à vista agora, e o resto aos poucos, sem travar a tela. */
  function encherAVista(): void {
    const primeiro = Math.max(0, Math.floor((rolagem.scrollTop - MARGEM) / ALTURA));
    const ultimo = primeiro + Math.ceil(Math.max(rolagem.clientHeight, 800) / ALTURA);
    for (let b = Math.floor(primeiro / BLOCO); b <= Math.floor(ultimo / BLOCO); b++) encherBloco(b);
    clearTimeout(timerEncher);
    const falta = blocos.findIndex((_x, b) => !cheios.has(b));
    if (falta >= 0) timerEncher = setTimeout(() => { encherBloco(falta); encherAVista(); }, 16);
  }
  function marcar(linha: number | null): void {
    folha.querySelector('.aq-l.atual')?.classList.remove('atual');
    marcada = linha;
    if (linha === null) return;
    const b = blocos[Math.floor(linha / BLOCO)];
    b?.children[linha % BLOCO]?.classList.add('atual');
  }
  /** A linha (em vista.linhas) de um elemento .aq-l. */
  function linhaDoElemento(linha: Element): number | null {
    const b = linha.parentElement ? blocos.indexOf(linha.parentElement) : -1;
    if (b < 0) return null;
    return b * BLOCO + Array.prototype.indexOf.call(linha.parentElement!.children, linha);
  }

  /** A linha do arquivo no alto da tela e quantos px dela já subiram: o lugar para voltar depois de reler. */
  function lugarDeLeitura(): { atual: number; resto: number } | null {
    if (vista.linhas.length === 0) return null;
    const y = rolagem.scrollTop - MARGEM;
    let i = Math.max(0, Math.min(vista.linhas.length - 1, Math.floor(y / ALTURA)));
    while (i < vista.linhas.length - 1 && vista.linhas[i]!.atual === null) i++;
    return { atual: vista.linhas[i]!.atual ?? 0, resto: y - i * ALTURA };
  }
  function voltarAo(lugar: { atual: number; resto: number } | null): void {
    if (!lugar) { rolagem.scrollTop = 0; return; }
    let i = vista.linhas.findIndex((l) => l.atual !== null && l.atual >= lugar.atual);
    if (i < 0) i = vista.linhas.length - 1;
    rolagem.scrollTop = MARGEM + Math.max(0, i) * ALTURA + Math.max(0, lugar.resto);
  }

  function desenharLinhas(): void {
    const lugar = lugarDeLeitura();
    const l = textoLido();
    // com conflito: o arquivo como está, e os trechos são os conflitos
    vista = cf ? { linhas: montarVista(atuais.length, null).linhas, inicios: cf.inicios } : montarVista(atuais.length, l?.trechos ?? null);
    clearTimeout(timerEncher);
    cheios = new Set();
    marcada = null;
    blocos = [];
    for (let i = 0; i < vista.linhas.length; i += BLOCO) {
      const b = el('div', 'aq-bloco');
      b.style.height = `${Math.min(BLOCO, vista.linhas.length - i) * ALTURA}px`;
      blocos.push(b);
    }
    folha.replaceChildren(...blocos);
    voltarAo(lugar);
    encherAVista();
    // marcas: onde estão as mudanças no arquivo todo (com conflito, as partes de cada ramo), na mesma escala do polegar
    const geometria = { altura: ALTURA, margem: MARGEM };
    if (cf) regua.marcarFaixas(faixasDoConflito(cf.partes, geometria).map((f) => ({ ...f, tipo: `cj-${f.tipo}` })));
    else regua.marcar(vista.linhas, geometria);
    desfazerUi.marcarTrecho(null);
  }

  function pintarAvisos(): void {
    const texto = textoLido();
    const motivo = editor ? edicao?.semSalvar ?? null : null; // a nota forte já diz o motivo; não repete
    const notas = [...(semVigia ? [TEXTO_SEM_VIGIA] : []), ...(texto ? avisosDaLeitura(texto, atuais.length) : [])].filter((a) => a !== motivo);
    // a aba fixa sem o editor: por que não edita (o bloqueio já está nos avisos da leitura)
    if (fixa && !editor && texto && texto.versao === null && !texto.bloqueio) notas.push(texto.git === 'lendo' ? 'Lendo o arquivo…' : NAO_EDITA);
    const els = notas.map((a) => el('p', 'aq-nota', a));
    const forte = (t: string, rotulo?: string, acao?: () => void): void => {
      const p = el('p', 'aq-nota aq-nota-forte', t);
      if (rotulo && acao) {
        const b = botao('btn aq-nota-btn', rotulo);
        b.addEventListener('click', acao);
        p.append(' ', b);
      }
      els.push(p);
    };
    if (motivo) forte(`${motivo} O texto não pode ser salvo agora; copie o que precisar.`);
    else if (editor && edicao?.mudouNoDisco) forte(MUDOU_EDITANDO, 'Ver as duas versões', () => { if (edicao) void resolverConflito(edicao); });
    else if (editor && edicao) {
      // o "Salvar sozinho" não conseguiu salvar este texto: fica à vista até o texto mudar
      const p = problemaDe(edicao);
      if (p?.escolher) forte(`${p.erro} O "Salvar sozinho" espera a escolha.`, 'Escolher e salvar', () => { void salvarAgora(); });
      else if (p) forte(`Não foi salvo: ${p.erro}`);
    }
    avisos.replaceChildren(...els);
  }
  /** O topo: a contagem e as setas (com as mudanças, ou os conflitos, de agora, editando). */
  function pintarCab(): void {
    const texto = textoLido();
    const editando = editor !== null;
    const contagem = editando
      ? (conflitosEditando !== null ? textoDosConflitos(conflitosEditando)
        : trechosEditando === null ? null : textoDosTrechos(texto?.marca === 'A' ? 'A' : 'M', trechosEditando))
      : cf ? textoDosConflitos(cf.inicios.length) : texto ? textoDosTrechos(texto.marca, texto.trechos) : null;
    acoes.hidden = texto === null && !editando;
    conta.hidden = contagem === null;
    conta.textContent = contagem ?? '';
    btnAnterior.hidden = btnProxima.hidden = !temMudancas();
  }
  /** Há para onde ir com Ctrl+↑/↓ e F7: as mudanças (ou os conflitos) do editor, editando; as da leitura, lendo. */
  function temMudancas(): boolean {
    return editor ? (conflitosEditando ?? trechosEditando?.length ?? 0) > 0 : textoLido() !== null && vista.inicios.length > 0;
  }
  /** A leitura deixa editar (ou vai deixar: a versão vem com o git que ainda lê). */
  const edita = (l: Extract<LeituraArquivo, { tipo: 'texto' }>): boolean => !l.bloqueio && (l.versao !== null || l.git === 'lendo');
  function pintar(): void {
    const texto = textoLido();
    rolagem.setAttribute('aria-label', `Texto de ${nome}, ${fixa ? 'só leitura' : 'pré-visualização'}`);
    if (!fixa && texto && edita(texto)) rolagem.setAttribute('aria-describedby', dicaPrevia.id); else rolagem.removeAttribute('aria-describedby');
    const nomes = texto ? conflito?.() ?? null : null;
    cf = nomes ? marcarConflitos(atuais, nomes) : null; // a contagem dos conflitos fica no topo (pintarCab)
    pintarAvisos();
    corpo.hidden = texto === null || editor !== null;
    caixaEditor.hidden = editor === null;
    mensagem.hidden = texto !== null || editor !== null; // o arquivo sumiu com texto não salvo: o editor fica (só leitura)
    btnPasta.hidden = leitura?.tipo !== 'binario';
    msgTexto.textContent = erro ?? (leitura?.tipo === 'binario' ? 'Este arquivo não é texto e não dá para mostrar aqui.'
      : leitura?.tipo === 'ausente' ? 'Este arquivo não existe mais.' : leitura === null ? 'Carregando…' : '');
    if (texto) desenharLinhas(); else { folha.replaceChildren(); vista = { linhas: [], inicios: [] }; regua.marcar([], { altura: ALTURA, margem: MARGEM }); }
    pintarCab();
    desfazerUi.atualizar();
    aoMudarRodape();
  }

  /** Lê o arquivo; sem `esperar`, o texto vem na hora e, se as mudanças dependem do git, uma segunda leitura espera por ele. */
  async function carregar(esperar = false): Promise<void> {
    const meu = ++pedido;
    const salvando = edicaoDe(projetoId, caminho)?.salvando;
    if (salvando) await salvando.catch(() => {}); // o que o próprio app gravou não é "mudou no disco"
    if (!vivo || meu !== pedido) return;
    const e0 = edicaoDe(projetoId, caminho);
    const g0 = e0?.geracao;
    let r: Awaited<ReturnType<typeof api.arquivos.ler>>;
    try { r = await api.arquivos.ler(projetoId, caminho, esperar); } catch { r = { ok: false, erro: 'Não foi possível ler o arquivo.' }; }
    if (!vivo || meu !== pedido) return;
    // o app salvou, descartou ou ficou com a do disco enquanto o disco era lido: a leitura pode ser de antes, e lê de novo
    const e1 = edicaoDe(projetoId, caminho);
    if (e1 !== e0 || (e1 && (e1.geracao !== g0 || e1.salvando))) { void carregar(esperar); return; }
    if (!r.ok) { erro = r.erro; leitura = null; sincronizarEdicao(); pintar(); depoisDeAbrir(); return; }
    erro = null;
    const antes = textoLido()?.texto ?? null;
    leitura = r.dados;
    if (r.dados.tipo === 'texto') {
      if (r.dados.texto !== antes) { // o mesmo texto (só as mudanças chegaram): as cores já estão prontas
        const linhas = r.dados.texto.split(/\r\n|\n|\r/);
        if (linhas.length > 0 && linhas.at(-1) === '') linhas.pop(); // a quebra do fim não é uma linha a mais
        atuais = linhas;
        cores = colorir(atuais, linguagem());
      }
    } else { atuais = []; cores = []; }
    sincronizarEdicao(true); // a aba fixa com o arquivo editável começa a editar
    pintar();
    depoisDeAbrir();
    if (!esperar && r.dados.tipo === 'texto' && r.dados.git === 'lendo') void carregar(true);
  }

  /** `repetida`: pela tecla segurada; um aperto novo (ou um clique) avisa de novo quando já está na ponta. */
  function irParaTrecho(passo: 1 | -1, repetida = false): void {
    if (editor) { editor.irParaMudanca(passo, repetida); return; }
    const visivel = (linha: number): boolean => {
      const y = MARGEM + linha * ALTURA;
      return y >= rolagem.scrollTop && y + ALTURA <= rolagem.scrollTop + rolagem.clientHeight;
    };
    if (vista.inicios.length === 0) return;
    const ref = marcada !== null && visivel(marcada) ? marcada : Math.floor((rolagem.scrollTop - MARGEM) / ALTURA) - (passo > 0 ? 1 : -1);
    const i = trechoVizinho(vista.inicios, ref, passo);
    if (i === null) { // não dá a volta: diz que chegou ao fim (uma vez, mesmo com a tecla segurada)
      const texto = cf ? (passo > 0 ? 'Último conflito.' : 'Primeiro conflito.') : passo > 0 ? 'Última mudança.' : 'Primeira mudança.';
      if (!repetida || texto !== limite) avisar(texto);
      limite = texto;
      return;
    }
    limite = '';
    const linha = vista.inicios[i]!;
    rolagem.scrollTop = Math.max(0, MARGEM + linha * ALTURA - rolagem.clientHeight / 3);
    encherAVista();
    marcar(linha);
    desfazerUi.marcarTrecho(i);
    const l = vista.linhas[linha]!;
    if (cf) { avisar(`Conflito ${i + 1} de ${vista.inicios.length}, linha ${linha + 1}.`, 'fala'); return; }
    const tipo = l.anteriorDe !== null ? LEITOR.alterada : l.tipo ? LEITOR[l.tipo] : '';
    // a linha alterada vem logo depois da versão anterior: o número dela diz onde se está no arquivo
    const n = (l.atual ?? vista.linhas[linha + 1]?.atual ?? null);
    avisar(`Trecho ${i + 1} de ${vista.inicios.length}: ${tipo}${n === null ? '' : `, linha ${n + 1}`}.`, 'fala');
  }

  // ---------- desfazer um trecho ou as linhas marcadas (lendo) ----------
  /**
   * O que dá para desfazer agora: arquivo mudado desde o commit, com os trechos à vista, editável e sem editar. Com conflito
   * à vista, nada: as linhas marcadas são as partes de cada ramo, não os trechos desde o commit.
   */
  function dadosDoDesfazer(): { vista: Vista; trechos: readonly Trecho[] } | null {
    const l = textoLido();
    if (!l || cf || editor || desfazendo || l.marca !== 'M' || l.git !== 'sim' || !l.trechos || l.versao === null || l.bloqueio) return null;
    if (vista.inicios.length !== l.trechos.length) return null; // trechos que não batem com o texto
    return { vista, trechos: l.trechos };
  }
  const desfazerUi = montarDesfazer({
    rolagem, folha, sobre: secao, dados: dadosDoDesfazer, linhaDoElemento,
    desfazer: (p, n) => { void desfazer(p, n); },
  });
  async function desfazer(pedacos: PedacoDesfazer[], quantas: number): Promise<void> {
    const l = textoLido();
    if (!l || l.versao === null || desfazendo) return;
    desfazendo = true;
    let r: Awaited<ReturnType<typeof api.arquivos.desfazer>>;
    try { r = await api.arquivos.desfazer(projetoId, caminho, l.versao, pedacos); } catch { r = { ok: false, erro: 'Não foi possível desfazer.' }; }
    desfazendo = false;
    if (!vivo) return;
    if (!r.ok) {
      avisar(r.codigo === 'mudou' ? `${r.erro} O texto foi lido de novo; confira e tente outra vez.` : r.erro, 'erro');
      void carregar();
      return;
    }
    const inteiro = pedacos.length === 1 && pedacos[0]!.unidades === null;
    mostrarDesfeito(r.dados.versao, inteiro ? 'Trecho desfeito' : quantas === 1 ? 'Linha desfeita' : `${quantas} linhas desfeitas`);
    rolagem.focus({ preventScroll: true });
    await carregar();
  }
  function mostrarDesfeito(versao: string, texto: string): void {
    if (desfeito) clearTimeout(desfeito.timer);
    desfeito = { versao, timer: undefined };
    desfeitoTexto.textContent = `${texto}.`;
    desfeitoBarra.hidden = false;
    contarDesfeito();
  }
  function contarDesfeito(): void {
    if (!desfeito) return;
    clearTimeout(desfeito.timer);
    if (desfeitoBarra.matches(':hover') || desfeitoBarra.contains(document.activeElement)) return;
    desfeito.timer = setTimeout(esconderDesfeito, TEMPO_DESFEITO_MS);
  }
  function esconderDesfeito(): void {
    if (desfeito) clearTimeout(desfeito.timer);
    desfeito = null;
    const tinhaFoco = desfeitoBarra.contains(document.activeElement);
    desfeitoBarra.hidden = true;
    if (tinhaFoco) rolagem.focus({ preventScroll: true });
  }
  async function trazerDeVolta(): Promise<void> {
    if (!desfeito) return;
    const versao = desfeito.versao;
    esconderDesfeito();
    let r: Awaited<ReturnType<typeof api.arquivos.trazerDeVolta>>;
    try { r = await api.arquivos.trazerDeVolta(projetoId, caminho, versao); } catch { r = { ok: false, erro: 'Não foi possível trazer de volta.' }; }
    if (!vivo) return;
    if (!r.ok) avisar(r.erro, 'erro'); else avisar('O que estava antes voltou.', 'fala');
    await carregar();
  }
  desfeitoBarra.addEventListener('mouseenter', contarDesfeito);
  desfeitoBarra.addEventListener('mouseleave', contarDesfeito);
  desfeitoBarra.addEventListener('focusin', contarDesfeito);
  desfeitoBarra.addEventListener('focusout', () => { setTimeout(contarDesfeito, 0); });
  btnTrazer.addEventListener('click', () => { void trazerDeVolta(); });

  // ---------- editar ----------
  /** Por que o texto editado não pode ser salvo agora, pela leitura (o arquivo sumiu, ficou somente leitura…). */
  function motivoSemSalvar(l: Extract<LeituraArquivo, { tipo: 'texto' }> | null): string {
    if (erro !== null) return erro;
    if (leitura?.tipo === 'ausente') return 'O arquivo foi apagado ou renomeado.';
    if (leitura?.tipo === 'binario') return 'O arquivo deixou de ser texto.';
    return l?.bloqueio ?? 'Este arquivo não pode mais ser editado no app.';
  }
  /**
   * Abre ou fecha o editor conforme a edição guardada (que vive fora da vista: a tela vai e volta). `comecar`: com a leitura
   * nova (ou ao fixar), a aba fixa sem edição começa uma, se o arquivo edita. Nunca pelo aviso de mudança, que vem também de
   * quem acabou de esquecer a edição para fechar a aba, o projeto ou o app.
   */
  let sincronizando = false;
  function sincronizarEdicao(comecar = false): void {
    if (sincronizando) return; // aoLerDoDisco avisa os ouvintes, e esta vista é um deles
    sincronizando = true;
    try {
      const l = textoLido();
      let e = fixa ? edicaoDe(projetoId, caminho) ?? null : null; // a pré-visualização não edita
      if (!e && comecar && fixa && l && l.versao !== null && !l.bloqueio && erro === null && !projetoSaindo(projetoId)) e = comecarEdicao(projetoId, caminho, l);
      edicao = e;
      if (!e) { if (editor) fecharEditor(); return; }
      // a leitura sem o git de um arquivo que só o commit diz como ler (sem versão ainda): espera a que vem com o git
      if (l && l.versao === null && l.bloqueio === null && l.git === 'lendo' && erro === null) return;
      if (l && l.versao !== null && !l.bloqueio) {
        const novo = editor === null;
        const ed = editor ?? abrirEditor(e, l);
        ed.definirSoLeitura(false);
        definirSemSalvar(e, null);
        if (aoLerDoDisco(e, l) === 'trocou' && ed.texto() !== e.texto) ed.definirTexto(e.texto);
        // com o git ainda lendo, o commit não veio: as marcas ficam como estão até a leitura que espera por ele (carregar)
        if (!novo && l.git !== 'lendo') ed.definirReferencia(referenciaDaLeitura(l, atuais), desfazTrechosEditando(l));
        return;
      }
      // o arquivo sumiu, ficou somente leitura, deixou de ser texto ou não deu para ler. Sem nada a perder, o editor fecha (e
      // volta se o arquivo voltar); com texto não salvo, ele fica, só leitura, para copiar, e fechar ainda pergunta
      if (!naoSalvo(e)) { definirSemSalvar(e, null); if (editor) fecharEditor(); return; }
      definirSemSalvar(e, motivoSemSalvar(l));
      (editor ?? abrirEditor(e, l)).definirSoLeitura(true);
    } finally { sincronizando = false; }
  }
  function abrirEditor(e: Edicao, l: Extract<LeituraArquivo, { tipo: 'texto' }> | null): Editor {
    if (desfeito) esconderDesfeito(); // "Trecho desfeito" é da leitura (com o foco nele, o foco vai ao texto)
    const a = document.activeElement;
    focoNaLeitura = aVista && (a === secao || corpo.contains(a));
    abertoAgora = true;
    desfazerUi.marcarTrecho(null);
    document.getSelection()?.removeAllRanges();
    const ed = montarEditor({
      nome,
      texto: e.texto,
      linguagem: linguagem(),
      referencia: l ? referenciaDaLeitura(l, atuais) : null,
      desfazTrechos: desfazTrechosEditando(l), // sem "Desfazer este trecho" no arquivo novo (o trecho é o arquivo todo) e no em conflito
      aoMudar: (t) => {
        if (!edicao) return;
        edicao.texto = t;
        notificar();
        agendarSalvar();
      },
      aoSalvar: () => { historicoDe(projetoId, caminho).quebrar(); void salvarAgora(); }, // o que se digita depois é outro passo
      aoMudarTrechos: (t, c) => { trechosEditando = t; conflitosEditando = c; if (editor) pintarCab(); },
      conflito: () => conflito?.() ?? null,
      receberFoco: () => { secao.focus({ preventScroll: true }); },
      historico: historicoDe(projetoId, caminho),
    });
    editor = ed;
    caixaEditor.replaceChildren(ed.el);
    caixaEditor.hidden = false;
    corpo.hidden = true;
    ed.desenhar();
    return ed;
  }
  function fecharEditor(): void {
    clearTimeout(timerSalvar);
    const tinhaFoco = caixaEditor.contains(document.activeElement);
    editor?.destruir();
    editor = null;
    trechosEditando = null;
    conflitosEditando = null;
    caixaEditor.replaceChildren();
    caixaEditor.hidden = true;
    abertoAgora = false;
    if (tinhaFoco) secao.focus({ preventScroll: true });
  }

  // ---------- pré-visualização e aba fixa ----------
  /** O foco pedido pode ir para o texto: ele ainda está onde estava ao pedir, na aba, ou em lugar nenhum. */
  const focoLivre = (ativo: Element | null): boolean => {
    const a = document.activeElement;
    return a === null || a === document.body || a === ativo || secao.contains(a);
  };
  /** Foco no que a aba mostra, sem o editor: o texto de ler, "Mostrar na pasta" ou a própria aba. */
  function focarLeitura(): void {
    if (!corpo.hidden) rolagem.focus({ preventScroll: true });
    else if (!btnPasta.hidden) btnPasta.focus();
    else secao.focus();
  }
  /** Lendo, espera-se outra leitura antes de saber se o editor abre: a primeira, ou a do git (versão que ainda vem). */
  const esperandoLeitura = (): boolean => {
    const l = textoLido();
    return erro === null && (leitura === null || (l !== null && l.versao === null && !l.bloqueio && l.git === 'lendo'));
  };
  /** Depois de sincronizar e pintar: o editor que acabou de abrir recebe o lugar e o foco pedidos. */
  function depoisDeAbrir(): void {
    const p = pendente;
    if (!editor) {
      if (esperandoLeitura()) return; // o pedido vale até a leitura que decide
      pendente = null;
      if (p?.focar && aVista && focoLivre(p.ativo)) focarLeitura(); // não edita: o foco vai para o texto de ler
      return;
    }
    if (!abertoAgora) return;
    abertoAgora = false;
    pendente = null;
    if (p?.lugar) editor.posicionar(p.lugar.linha, p.lugar.coluna, p.lugar.y, p.lugar.x);
    if (aVista && (p?.focar || focoNaLeitura) && focoLivre(p?.ativo ?? null)) editor.focar();
  }
  /** A linha (da vista) `i` no lugar do arquivo; `coluna` só vale se é a própria linha do arquivo. */
  function lugarDaLinha(i: number, coluna: number): LugarNoTexto | null {
    const r = linhaDoArquivo(vista.linhas, i);
    if (!r) return null;
    const k = Math.max(0, Math.min(i, vista.linhas.length - 1));
    return { linha: r.linha, coluna: r.exata ? coluna : 0, y: MARGEM + k * ALTURA - rolagem.scrollTop, x: rolagem.scrollLeft };
  }
  /** A primeira linha inteira à vista (Enter, ou fixar pela árvore ou pela aba): o editor abre no mesmo ponto do texto. */
  function lugarDoTopo(): LugarNoTexto | null {
    if (vista.linhas.length === 0 || rolagem.clientHeight === 0) return null;
    return lugarDaLinha(Math.max(0, Math.ceil((rolagem.scrollTop - MARGEM) / ALTURA)), 0);
  }
  /** A coluna (caractere da linha) sob o ponto do clique na linha `i` da vista; à direita do fim da linha, o fim. */
  function colunaNoPonto(i: number, x: number, y: number): number {
    const c = blocos[Math.floor(i / BLOCO)]?.children[i % BLOCO]?.querySelector('.aq-c');
    if (!c) return 0;
    let no: Node | null = null;
    let off = 0;
    const p = document.caretPositionFromPoint?.(x, y);
    if (p) { no = p.offsetNode; off = p.offset; } else {
      const r = document.caretRangeFromPoint?.(x, y);
      if (r) { no = r.startContainer; off = r.startOffset; }
    }
    if (!no || !c.contains(no)) return x > c.getBoundingClientRect().left ? (c.textContent ?? '').length : 0;
    const r = document.createRange();
    r.setStart(c, 0);
    r.setEnd(no, off);
    return r.toString().length;
  }
  /** O lugar do clique duplo no texto: a linha e a coluna clicadas, e a linha fica no mesmo ponto da tela. */
  function lugarDoClique(ev: MouseEvent): LugarNoTexto | null {
    if (vista.linhas.length === 0) return null;
    const i = Math.floor((rolagem.scrollTop + ev.clientY - rolagem.getBoundingClientRect().top - MARGEM) / ALTURA);
    return lugarDaLinha(i, colunaNoPonto(i, ev.clientX, ev.clientY));
  }
  /** A pré-visualização vira aba fixa: o editor abre (se o arquivo edita) no `lugar`, ou onde o texto estava. */
  function fixar(focar: boolean, lugar?: LugarNoTexto | null): void {
    if (!vivo) return;
    if (fixa) { if (focar && aVista) (editor ? editor.focar() : focarLeitura()); return; }
    fixa = true;
    pendente = { lugar: lugar ?? lugarDoTopo(), focar, ativo: document.activeElement };
    sincronizarEdicao(true);
    pintar();
    depoisDeAbrir();
    g.aoMudarEstado();
  }
  async function salvarAgora(): Promise<void> {
    if (!edicao) return;
    clearTimeout(timerSalvar);
    const e = edicao;
    const tinha = naoSalvo(e);
    if (await salvarResolvendo(e)) {
      if (tinha) avisar(`${nome} salvo.`, 'fala');
      if (vivo) { pintarAvisos(); aoMudarRodape(); }
    }
    if (vivo && editor && document.activeElement === document.body) editor.focar();
  }
  /** "Salvar sozinho": um segundo depois da última tecla. Com o disco mudado, espera a pessoa escolher a versão. */
  function agendarSalvar(): void {
    clearTimeout(timerSalvar);
    if (!opcaoSalvar.ligada()) return;
    timerSalvar = setTimeout(() => { void salvarSozinho(); }, ESPERA_SALVAR_MS);
  }
  /** Calado: o que impedir de salvar vira uma nota que fica até o texto mudar (não um aviso a cada pausa). */
  async function salvarSozinho(): Promise<void> {
    const e = edicao;
    if (!e || !naoSalvo(e) || e.mudouNoDisco || e.semSalvar || !opcaoSalvar.ligada()) return;
    if ((await salvar(e, { calado: true })) !== 'salvo' && vivo) pintarAvisos();
  }
  const soltarEdicoes = aoMudarEdicoes(() => {
    if (!vivo) return;
    const antes = editor;
    const e = fixa ? edicaoDe(projetoId, caminho) ?? null : null;
    if ((e !== null) !== (editor !== null) || e !== edicao) {
      sincronizarEdicao();
      if (antes !== editor) { pintar(); depoisDeAbrir(); return; }
    }
    if (editor && e && editor.texto() !== e.texto) editor.definirTexto(e.texto); // descartou, ou ficou com a do disco
    pintarAvisos();
    aoMudarRodape();
  });

  btnAnterior.addEventListener('click', () => { irParaTrecho(-1); });
  btnProxima.addEventListener('click', () => { irParaTrecho(1); });
  btnPasta.addEventListener('click', () => {
    api.arquivos.mostrarNaPasta(projetoId, caminho).then((r) => { if (!r.ok) avisar(r.erro, 'erro'); },
      () => { avisar('Não foi possível mostrar o arquivo na pasta.', 'erro'); });
  });
  secao.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.metaKey) return; // o editor já tratou (o F7 dele) ou não é daqui
    if (e.key === 'F7' && !e.ctrlKey && !btnProxima.hidden) {
      e.preventDefault();
      irParaTrecho(e.shiftKey ? -1 : 1, e.repeat);
      return;
    }
    // Ctrl+Z, lendo, logo depois de desfazer: traz de volta
    const alvo = e.target instanceof HTMLElement ? e.target : null;
    const emCampo = alvo?.matches('input, textarea, [contenteditable="true"]') ?? false;
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'z' && desfeito && !editor && !emCampo) {
      e.preventDefault();
      void trazerDeVolta();
    }
  });
  rolagem.addEventListener('scroll', encherAVista, { passive: true }); // o polegar acompanha sozinho (regua.ts)
  // Ctrl+Home e Ctrl+End: o começo e o fim do arquivo, como num editor (o Chromium só rola com Home e End sozinhos). Enter na
  // pré-visualização: a aba fixa, com o editor no ponto do texto à vista
  rolagem.addEventListener('keydown', (e) => {
    if (e.altKey || e.shiftKey || e.metaKey) return;
    if (e.key === 'Enter' && !e.ctrlKey && !fixa) {
      e.preventDefault();
      if (!e.repeat) fixar(true);
      return;
    }
    if ((e.key !== 'Home' && e.key !== 'End') || !e.ctrlKey) return;
    e.preventDefault();
    rolagem.scrollTop = e.key === 'Home' ? 0 : rolagem.scrollHeight;
  });
  // clique duplo no texto da pré-visualização: a aba fixa, com o cursor onde se clicou (como no VS Code)
  rolagem.addEventListener('dblclick', (e) => {
    if (fixa || e.button !== 0 || !textoLido()) return;
    fixar(true, lugarDoClique(e));
  });

  pintar();
  return {
    el: secao,
    caminho,
    fixa: () => fixa,
    fixar: (focar) => { fixar(focar); },
    carregar: () => carregar(),
    rodape() {
      if (editor && edicao) {
        return textoDoRodapeEditando(linguagem()?.nome ?? SEM_LINGUAGEM, edicao.codificacao, edicao.quebra, naoSalvo(edicao));
      }
      if (leitura?.tipo === 'texto') {
        return textoDoRodape(linguagem()?.nome ?? SEM_LINGUAGEM, leitura.codificacao, atuais.length, fixa ? 'nao' : edita(leitura) ? 'edita' : 'so-leitura');
      }
      if (leitura?.tipo === 'binario') return `Não é texto · ${tamanho(leitura.bytesTotal)}`;
      return null;
    },
    focar() {
      if (editor) { editor.focar(); return; }
      focarLeitura();
      // ainda lendo: o foco vai para o texto (o editor, na aba fixa) quando a leitura chegar
      if (esperandoLeitura()) pendente = { lugar: pendente?.lugar ?? null, focar: true, ativo: document.activeElement };
    },
    definirAVista(v) {
      const saiu = aVista && !v;
      aVista = v;
      secao.hidden = !v;
      if (v) { encherAVista(); regua.pintar(); editor?.desenhar(); }
      // "Salvar sozinho" também salva ao trocar de aba
      if (saiu && edicao && opcaoSalvar.ligada()) { clearTimeout(timerSalvar); void salvarSozinho(); }
    },
    definirSemVigia(sem) {
      if (sem === semVigia) return;
      semVigia = sem;
      pintarAvisos();
    },
    cancelarSalvar() { clearTimeout(timerSalvar); },
    agendarSalvar,
    temMudancas,
    irParaMudanca: (passo, repetida) => { irParaTrecho(passo, repetida); },
    destruir() {
      // a tela vai embora com a aba editando: "Salvar sozinho" salva já; o texto não salvo fica guardado em edicoes.ts
      if (edicao && opcaoSalvar.ligada()) { clearTimeout(timerSalvar); void salvarSozinho(); }
      vivo = false;
      clearTimeout(timerEncher);
      clearTimeout(timerSalvar);
      if (desfeito) clearTimeout(desfeito.timer);
      editor?.destruir();
      desfazerUi.destruir();
      soltarEdicoes();
      regua.destruir();
      pararDicas();
    },
  };
}
