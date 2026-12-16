// Aba de um arquivo do projeto: o caminho, o texto com número de linha e cores da linguagem, e as mudanças desde o último
// commit como no TortoiseGit. Como no VS Code, um clique no arquivo o mostra na pré-visualização (a aba em itálico, só para
// ler): dá para selecionar, copiar e desfazer um trecho mudado (ou as linhas marcadas). Clique duplo ou Enter (na árvore, no
// painel Commit, na aba ou no texto) fixam a aba, e o texto vira um editor (editor.ts) em que Ctrl+S salva; o arquivo que não
// edita (grande, somente leitura…) fica só para ler, com o motivo no alto. As linhas, lendo, ficam em folha-leitura.ts. À
// direita do texto (lendo e editando), a régua é a barra de rolagem dele (regua.ts): o polegar mostra onde se está, e as marcas,
// onde estão as mudanças.
import type { LeituraArquivo, PedacoDesfazer, Trecho } from '../../shared/arquivos.ts';
import { avisar } from '../componentes/avisos.ts';
import { idDaAba, idDoCorpo } from '../componentes/barra-abas.ts';
import { el } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import { montarAvisoDesfeito } from './aviso-desfeito.ts';
import { montarDesfazer } from './desfazer-ui.ts';
import { desfazTrechosEditando, referenciaDaLeitura, textoDoRodapeEditando } from './edicao-logica.ts';
import {
  aoLerDoDisco, aoMudarEdicoes, comecarEdicao, definirSemSalvar, edicaoDe, naoSalvo, notificar, problemaDe, projetoSaindo, resolverConflito, salvar,
  salvarResolvendo, type Edicao,
} from './edicoes.ts';
import { montarEditor, type Editor } from './editor.ts';
import { GEOMETRIA, montarFolha, type LugarNoTexto } from './folha-leitura.ts';
import { historicoDe } from './historico.ts';
import {
  avisosDaLeitura, LEITOR, linhasDoTexto, montarVista, partesDoTitulo, tamanho, textoDoRodape, textoDosTrechos, type Vista,
} from './linhas-logica.ts';
import { ESPERA_SALVAR_MS, opcaoSalvar } from './opcao-salvar.ts';
import { TEXTO_SEM_VIGIA } from './painel-ui.ts';
import { montarRegua } from './regua.ts';
import { colorir, linguagemDoArquivo, SEM_LINGUAGEM, type Pedaco } from './sintaxe.ts';
import { montarTopo } from './vista-topo.ts';
import { faixasDoConflito, marcarConflitos, textoDosConflitos, type Conflitos, type NomesConflito } from '../git/conflito-logica.ts';

const MUDOU_EDITANDO = 'O arquivo mudou no disco depois que você começou a editar. Nada foi gravado por cima: Ctrl+S mostra as duas versões para escolher.';
const DICA_PREVIA = 'Enter ou clique duplo no texto abre para editar.';
const NAO_EDITA = 'Este arquivo não pode ser editado no app.';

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

/** `fixaNoComeco`: false para a pré-visualização. */
export function montarVistaArquivo(projetoId: number, id: string, caminho: string, fixaNoComeco: boolean, g: GanchosVista): VistaArquivo {
  const api = window.api;
  const { aoMudarRodape, conflito } = g;
  const { nome } = partesDoTitulo(caminho);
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
  let pedido = 0;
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

  const secao = el('section', 'aq-vista');
  secao.id = idDoCorpo(id);
  secao.setAttribute('role', 'tabpanel');
  secao.setAttribute('aria-labelledby', idDaAba(id));
  secao.tabIndex = -1; // recebe o foco quando não há texto nem botão (carregando, apagado)
  secao.hidden = true;

  const topo = montarTopo(caminho, (passo) => { irParaTrecho(passo); });
  const avisos = el('div', 'aq-avisos');
  const corpo = el('div', 'aq-corpo');
  const rolagem = el('div', 'aq-texto');
  rolagem.tabIndex = 0;
  rolagem.setAttribute('role', 'region');
  const dicaPrevia = el('p', 'so-leitor', DICA_PREVIA); // o leitor de tela diz, na pré-visualização, como editar
  dicaPrevia.id = `${idDoCorpo(id)}-dica`;
  const folha = montarFolha(rolagem);
  const regua = montarRegua(rolagem, GEOMETRIA.altura);
  corpo.append(rolagem, regua.el);
  const caixaEditor = el('div', 'aq-editor');
  caixaEditor.hidden = true;
  const mensagem = el('div', 'aq-mensagem');
  const msgTexto = el('p');
  const btnPasta = botao('btn', 'Mostrar na pasta');
  mensagem.append(msgTexto, btnPasta);
  const desfeito = montarAvisoDesfeito(() => { void trazerDeVolta(); }, () => { rolagem.focus({ preventScroll: true }); });
  secao.append(topo.el, avisos, corpo, caixaEditor, mensagem, desfeito.el, dicaPrevia);

  const textoLido = (): Extract<LeituraArquivo, { tipo: 'texto' }> | null => (leitura?.tipo === 'texto' ? leitura : null);
  const linguagem = () => linguagemDoArquivo(nome, atuais[0] ?? '');

  function desenharLinhas(): void {
    // com conflito: o arquivo como está, e os trechos são os conflitos
    const vista = cf ? { linhas: montarVista(atuais.length, null).linhas, inicios: cf.inicios } : montarVista(atuais.length, textoLido()?.trechos ?? null);
    folha.desenhar(vista, cores, cf);
    // marcas: onde estão as mudanças no arquivo todo (com conflito, as partes de cada ramo), na mesma escala do polegar
    if (cf) regua.marcarFaixas(faixasDoConflito(cf.partes, GEOMETRIA).map((f) => ({ ...f, tipo: `cj-${f.tipo}` })));
    else regua.marcar(vista.linhas, GEOMETRIA);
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
    topo.pintar(contagem, texto !== null || editando, temMudancas());
  }
  /** Há para onde ir com Ctrl+↑/↓ e F7: as mudanças (ou os conflitos) do editor, editando; as da leitura, lendo. */
  function temMudancas(): boolean {
    return editor ? (conflitosEditando ?? trechosEditando?.length ?? 0) > 0 : textoLido() !== null && folha.vista().inicios.length > 0;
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
    if (texto) desenharLinhas(); else { folha.esvaziar(); regua.marcar([], GEOMETRIA); }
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
        atuais = linhasDoTexto(r.dados.texto);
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
    const vista = folha.vista();
    if (vista.inicios.length === 0) return;
    const i = folha.vizinho(passo);
    if (i === null) { // não dá a volta: diz que chegou ao fim (uma vez, mesmo com a tecla segurada)
      const texto = cf ? (passo > 0 ? 'Último conflito.' : 'Primeiro conflito.') : passo > 0 ? 'Última mudança.' : 'Primeira mudança.';
      if (!repetida || texto !== limite) avisar(texto);
      limite = texto;
      return;
    }
    limite = '';
    const linha = folha.irAo(i);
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
    const vista = folha.vista();
    if (vista.inicios.length !== l.trechos.length) return null; // trechos que não batem com o texto
    return { vista, trechos: l.trechos };
  }
  const desfazerUi = montarDesfazer({
    rolagem, folha: folha.el, sobre: secao, dados: dadosDoDesfazer, linhaDoElemento: folha.linhaDoElemento,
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
    desfeito.mostrar(r.dados.versao, inteiro ? 'Trecho desfeito' : quantas === 1 ? 'Linha desfeita' : `${quantas} linhas desfeitas`);
    rolagem.focus({ preventScroll: true });
    await carregar();
  }
  async function trazerDeVolta(): Promise<void> {
    const versao = desfeito.versao();
    if (versao === null) return;
    desfeito.esconder();
    let r: Awaited<ReturnType<typeof api.arquivos.trazerDeVolta>>;
    try { r = await api.arquivos.trazerDeVolta(projetoId, caminho, versao); } catch { r = { ok: false, erro: 'Não foi possível trazer de volta.' }; }
    if (!vivo) return;
    if (!r.ok) avisar(r.erro, 'erro'); else avisar('O que estava antes voltou.', 'fala');
    await carregar();
  }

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
    if (desfeito.versao() !== null) desfeito.esconder(); // "Trecho desfeito" é da leitura (com o foco nele, o foco vai ao texto)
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
  /** A pré-visualização vira aba fixa: o editor abre (se o arquivo edita) no `lugar`, ou onde o texto estava. */
  function fixar(focar: boolean, lugar?: LugarNoTexto | null): void {
    if (!vivo) return;
    if (fixa) { if (focar && aVista) (editor ? editor.focar() : focarLeitura()); return; }
    fixa = true;
    pendente = { lugar: lugar ?? folha.lugarDoTopo(), focar, ativo: document.activeElement };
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

  btnPasta.addEventListener('click', () => {
    api.arquivos.mostrarNaPasta(projetoId, caminho).then((r) => { if (!r.ok) avisar(r.erro, 'erro'); },
      () => { avisar('Não foi possível mostrar o arquivo na pasta.', 'erro'); });
  });
  secao.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.metaKey) return; // o editor já tratou (o F7 dele) ou não é daqui
    if (e.key === 'F7' && !e.ctrlKey && topo.comSetas()) {
      e.preventDefault();
      irParaTrecho(e.shiftKey ? -1 : 1, e.repeat);
      return;
    }
    // Ctrl+Z, lendo, logo depois de desfazer: traz de volta
    const alvo = e.target instanceof HTMLElement ? e.target : null;
    const emCampo = alvo?.matches('input, textarea, [contenteditable="true"]') ?? false;
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'z' && desfeito.versao() !== null && !editor && !emCampo) {
      e.preventDefault();
      void trazerDeVolta();
    }
  });
  rolagem.addEventListener('scroll', folha.encherAVista, { passive: true }); // o polegar acompanha sozinho (regua.ts)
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
    fixar(true, folha.lugarDoClique(e));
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
      if (v) { folha.encherAVista(); regua.pintar(); editor?.desenhar(); }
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
      folha.destruir();
      clearTimeout(timerSalvar);
      desfeito.destruir();
      editor?.destruir();
      desfazerUi.destruir();
      soltarEdicoes();
      regua.destruir();
      topo.destruir();
    },
  };
}
