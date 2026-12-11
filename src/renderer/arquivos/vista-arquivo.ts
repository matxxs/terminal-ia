// Aba de leitura de um arquivo do projeto: o caminho, o texto com número de linha e cores da linguagem, e as mudanças
// desde o último commit como no TortoiseGit. Só leitura: dá para selecionar e copiar, nada edita. Cada linha tem a mesma
// altura, então a posição de cada uma se calcula; as linhas entram no DOM em blocos, primeiro os que estão à vista.
// À direita do texto, a régua é a barra de rolagem dele: o polegar mostra onde se está, e as marcas, onde estão as mudanças.
import type { LeituraArquivo } from '../../shared/arquivos.ts';
import { partesCombinacao, type Combinacao, type IdAcao } from '../../shared/atalhos.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { idDaAba, idDoCorpo } from '../componentes/barra-abas.ts';
import { el, icone } from '../componentes/dom.ts';
import { botao, rotular } from '../componentes/pecas.ts';
import {
  avisosDaLeitura, faixasDaRegua, LEITOR, leitorDe, montarVista, partesDoTitulo, polegarDaRegua, tamanho, textoDoRodape, textoDosTrechos,
  topoPeloArraste, topoPeloTrilho, trechoVizinho, type LinhaVista, type MedidasRolagem, type Vista,
} from './linhas-logica.ts';
import { TEXTO_SEM_VIGIA } from './painel.ts';
import { colorir, linguagemDoArquivo, SEM_LINGUAGEM, type Pedaco } from './sintaxe.ts';
import { faixasDoConflito, marcarConflitos, textoDosConflitos, type Conflitos, type NomesConflito } from '../git/conflito-logica.ts';

const ALTURA = 21; // px de cada linha: igual ao line-height do CSS (.aq-l)
const MARGEM = 10; // px de respiro acima da primeira linha (padding de .aq-linhas)
const BLOCO = 200;
const ICONE_CIMA = 'M6 15l6-6 6 6';
const ICONE_BAIXO = 'M6 9l6 6 6-6';
const CLASSE_SX = { '': '', k: 'sx-k', s: 'sx-s', c: 'sx-c', n: 'sx-n', t: 'sx-t' } as const;

export interface VistaArquivo {
  el: HTMLElement;
  caminho: string;
  /** Lê de novo do disco, mantendo a linha que está no alto da tela (e de novo, esperando o git, se as mudanças não vieram). */
  carregar(): Promise<void>;
  /** Texto do rodapé do app enquanto a aba está à vista; null: nada. */
  rodape(): string | null;
  focar(): void;
  definirAVista(v: boolean): void;
  /** A vigia da pasta parou (true) ou voltou: um aviso diz que o texto não se atualiza sozinho. */
  definirSemVigia(sem: boolean): void;
  /** Há mudanças desde o último commit para percorrer. */
  temMudancas(): boolean;
  /** Próxima (1) ou anterior (-1) mudança, como os botões, o F7 e o Ctrl+setas. */
  irParaMudanca(passo: 1 | -1, repetida?: boolean): void;
  destruir(): void;
}

/** As setas como na tecla ("Ctrl+↓"), para a dica e o nome dos botões. */
const SETAS: Readonly<Record<string, string>> = {
  'Seta para cima': '↑', 'Seta para baixo': '↓', 'Seta para a esquerda': '←', 'Seta para a direita': '→',
};
const teclaCurta = (c: Combinacao): string => partesCombinacao(c).map((p) => SETAS[p] ?? p).join('+');
/** A combinação no formato de aria-keyshortcuts ("Control+ArrowDown"). */
const teclaAria = (c: Combinacao): string => c.replace(/^Ctrl\+/, 'Control+').replace('Win+', 'Meta+');
const BOTOES: readonly [string, IdAcao, string][] = [
  ['Mudança anterior', 'arquivo.mudancaAnterior', 'Shift+F7'], ['Próxima mudança', 'arquivo.proximaMudanca', 'F7'],
];

/**
 * `conflito`: numa junção parada (painel Commit), os nomes dos dois ramos; com eles, um arquivo com marcas de conflito mostra
 * a parte de cada ramo marcada e com nome, no lugar das mudanças desde o último commit.
 */
export function montarVistaArquivo(projetoId: number, id: string, caminho: string, aoMudarRodape: () => void, conflito?: () => NomesConflito | null): VistaArquivo {
  const api = window.api;
  const { pastas, nome } = partesDoTitulo(caminho);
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
  let arraste: { id: number; y: number; topo: number; m: MedidasRolagem } | null = null;
  let limite = ''; // o último "Primeira/Última mudança" avisado: a tecla segurada não o repete
  let vivo = true;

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
  rolagem.setAttribute('aria-label', `Texto de ${nome}, só leitura`);
  const folha = el('div', 'aq-linhas');
  rolagem.append(folha);
  // a régua é só para o mouse (aria-hidden): o teclado rola o texto com Page Up/Down, setas e Ctrl+Home/End
  const regua = el('div', 'aq-regua');
  regua.setAttribute('aria-hidden', 'true');
  const polegar = el('div', 'aq-polegar');
  const marcas = el('div', 'aq-regua-marcas'); // por cima do polegar: as marcas nunca somem embaixo dele
  regua.append(polegar, marcas);
  corpo.append(rolagem, regua);
  const mensagem = el('div', 'aq-mensagem');
  const msgTexto = el('p');
  const btnPasta = botao('btn', 'Mostrar na pasta');
  mensagem.append(msgTexto, btnPasta);
  secao.append(cab, avisos, corpo, mensagem);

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

  // ---------- régua ----------
  const medidas = (): MedidasRolagem => ({ topo: rolagem.scrollTop, total: rolagem.scrollHeight, visivel: rolagem.clientHeight, trilho: regua.clientHeight });
  /** O polegar acompanha a rolagem: só ele muda (as linhas e as marcas ficam como estão). */
  function pintarPolegar(): void {
    const p = polegarDaRegua(medidas());
    polegar.hidden = p === null;
    if (!p) return;
    polegar.style.height = `${p.tamanho}px`;
    polegar.style.transform = `translateY(${p.inicio}px)`;
  }
  regua.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || arraste) return;
    const m = medidas();
    const p = polegarDaRegua(m);
    if (!p) return;
    e.preventDefault(); // nem seleção de texto, nem troca de foco, como na barra do sistema
    const y = e.clientY - regua.getBoundingClientRect().top;
    if (y < p.inicio || y > p.inicio + p.tamanho) rolagem.scrollTop = topoPeloTrilho(y, m); // fora do polegar: ele vem para cá
    arraste = { id: e.pointerId, y: e.clientY, topo: rolagem.scrollTop, m: medidas() };
    regua.setPointerCapture(e.pointerId);
    polegar.classList.add('arrastando');
    pintarPolegar();
  });
  regua.addEventListener('pointermove', (e) => {
    if (arraste?.id === e.pointerId) rolagem.scrollTop = topoPeloArraste(arraste.topo, e.clientY - arraste.y, arraste.m);
  });
  const soltar = (e: PointerEvent): void => {
    if (arraste?.id !== e.pointerId) return;
    arraste = null;
    polegar.classList.remove('arrastando');
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) regua.addEventListener(t, soltar);
  // a roda sobre a régua rola o texto, como sobre a barra do sistema
  regua.addEventListener('wheel', (e) => {
    e.preventDefault();
    rolagem.scrollTop += e.deltaY * (e.deltaMode === 1 ? ALTURA : e.deltaMode === 2 ? rolagem.clientHeight : 1);
  }, { passive: false });
  const tamanhos = new ResizeObserver(() => { pintarPolegar(); });
  tamanhos.observe(corpo);
  tamanhos.observe(rolagem); // a barra horizontal que aparece depois (linha comprida desenhada aos poucos) muda a parte à vista

  function desenharLinhas(): void {
    const lugar = lugarDeLeitura();
    const l = leitura?.tipo === 'texto' ? leitura : null;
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
    // marcas: onde estão as mudanças no arquivo todo, na mesma escala do polegar
    const geometria = { altura: ALTURA, margem: MARGEM };
    const faixas = cf ? faixasDoConflito(cf.partes, geometria).map((f) => ({ ...f, tipo: `cj-${f.tipo}` })) : faixasDaRegua(vista.linhas, geometria);
    marcas.replaceChildren(...faixas.map((f) => {
      const s = el('span', f.tipo);
      s.style.top = `min(${(f.inicio * 100).toFixed(4)}%, 100% - 3px)`; // a marca mínima (3 px) do fim não passa do trilho
      s.style.height = `${(f.tamanho * 100).toFixed(4)}%`;
      return s;
    }));
    pintarPolegar();
    btnAnterior.hidden = btnProxima.hidden = vista.inicios.length === 0;
  }

  function pintarAvisos(): void {
    const texto = leitura?.tipo === 'texto' ? leitura : null;
    const notas = [...(semVigia ? [TEXTO_SEM_VIGIA] : []), ...(texto ? avisosDaLeitura(texto, atuais.length) : [])];
    avisos.replaceChildren(...notas.map((a) => el('p', 'aq-nota', a)));
  }
  function pintar(): void {
    const texto = leitura?.tipo === 'texto' ? leitura : null;
    const nomes = texto ? conflito?.() ?? null : null;
    cf = nomes ? marcarConflitos(atuais, nomes) : null;
    const contagem = cf ? textoDosConflitos(cf.inicios.length) : texto ? textoDosTrechos(texto.marca, texto.trechos) : null;
    acoes.hidden = contagem === null;
    conta.textContent = contagem ?? '';
    pintarAvisos();
    corpo.hidden = texto === null;
    mensagem.hidden = texto !== null;
    btnPasta.hidden = leitura?.tipo !== 'binario';
    msgTexto.textContent = erro ?? (leitura?.tipo === 'binario' ? 'Este arquivo não é texto e não dá para mostrar aqui.'
      : leitura?.tipo === 'ausente' ? 'Este arquivo não existe mais.' : leitura === null ? 'Carregando…' : '');
    if (texto) desenharLinhas(); else { folha.replaceChildren(); marcas.replaceChildren(); vista = { linhas: [], inicios: [] }; }
    aoMudarRodape();
  }

  /** Lê o arquivo; sem `esperar`, o texto vem na hora e, se as mudanças dependem do git, uma segunda leitura espera por ele. */
  async function carregar(esperar = false): Promise<void> {
    const meu = ++pedido;
    let r: Awaited<ReturnType<typeof api.arquivos.ler>>;
    try { r = await api.arquivos.ler(projetoId, caminho, esperar); } catch { r = { ok: false, erro: 'Não foi possível ler o arquivo.' }; }
    if (!vivo || meu !== pedido) return;
    if (!r.ok) { erro = r.erro; leitura = null; pintar(); return; }
    erro = null;
    const antes = leitura?.tipo === 'texto' ? leitura.texto : null;
    leitura = r.dados;
    if (r.dados.tipo === 'texto') {
      if (r.dados.texto !== antes) { // o mesmo texto (só as mudanças chegaram): as cores já estão prontas
        const linhas = r.dados.texto.split(/\r\n|\n|\r/);
        if (linhas.length > 0 && linhas.at(-1) === '') linhas.pop(); // a quebra do fim não é uma linha a mais
        atuais = linhas;
        cores = colorir(atuais, linguagemDoArquivo(nome, atuais[0] ?? ''));
      }
    } else { atuais = []; cores = []; }
    pintar();
    if (!esperar && r.dados.tipo === 'texto' && r.dados.git === 'lendo') void carregar(true);
  }

  /** `repetida`: pela tecla segurada; um aperto novo (ou um clique) avisa de novo quando já está na ponta. */
  function irParaTrecho(passo: 1 | -1, repetida = false): void {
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
    const l = vista.linhas[linha]!;
    if (cf) { avisar(`Conflito ${i + 1} de ${vista.inicios.length}, linha ${linha + 1}.`, 'fala'); return; }
    const tipo = l.anteriorDe !== null ? LEITOR.alterada : l.tipo ? LEITOR[l.tipo] : '';
    // a linha alterada vem logo depois da versão anterior: o número dela diz onde se está no arquivo
    const n = (l.atual ?? vista.linhas[linha + 1]?.atual ?? null);
    avisar(`Trecho ${i + 1} de ${vista.inicios.length}: ${tipo}${n === null ? '' : `, linha ${n + 1}`}.`, 'fala');
  }

  btnAnterior.addEventListener('click', () => { irParaTrecho(-1); });
  btnProxima.addEventListener('click', () => { irParaTrecho(1); });
  btnPasta.addEventListener('click', () => {
    api.arquivos.mostrarNaPasta(projetoId, caminho).then((r) => { if (!r.ok) avisar(r.erro, 'erro'); },
      () => { avisar('Não foi possível mostrar o arquivo na pasta.', 'erro'); });
  });
  secao.addEventListener('keydown', (e) => {
    if (e.key !== 'F7' || e.ctrlKey || e.altKey || e.metaKey || btnProxima.hidden) return;
    e.preventDefault();
    irParaTrecho(e.shiftKey ? -1 : 1, e.repeat);
  });
  rolagem.addEventListener('scroll', () => { pintarPolegar(); encherAVista(); }, { passive: true });
  // Ctrl+Home e Ctrl+End: o começo e o fim do arquivo, como num editor (o Chromium só rola com Home e End sozinhos)
  rolagem.addEventListener('keydown', (e) => {
    if ((e.key !== 'Home' && e.key !== 'End') || !e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    e.preventDefault();
    rolagem.scrollTop = e.key === 'Home' ? 0 : rolagem.scrollHeight;
  });

  pintar();
  return {
    el: secao,
    caminho,
    carregar: () => carregar(),
    rodape() {
      if (leitura?.tipo === 'texto') return textoDoRodape(linguagemDoArquivo(nome, atuais[0] ?? '')?.nome ?? SEM_LINGUAGEM, leitura.codificacao, atuais.length);
      if (leitura?.tipo === 'binario') return `Não é texto · ${tamanho(leitura.bytesTotal)}`;
      return null;
    },
    focar() {
      if (!corpo.hidden) rolagem.focus({ preventScroll: true });
      else if (!btnPasta.hidden) btnPasta.focus();
      else secao.focus();
    },
    definirAVista(v) {
      secao.hidden = !v;
      if (v) { encherAVista(); pintarPolegar(); }
    },
    definirSemVigia(sem) {
      if (sem === semVigia) return;
      semVigia = sem;
      pintarAvisos();
    },
    temMudancas: () => leitura?.tipo === 'texto' && vista.inicios.length > 0,
    irParaMudanca: (passo, repetida) => { irParaTrecho(passo, repetida); },
    destruir() { vivo = false; clearTimeout(timerEncher); tamanhos.disconnect(); pararDicas(); },
  };
}
