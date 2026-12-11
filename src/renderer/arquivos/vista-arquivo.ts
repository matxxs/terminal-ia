// Aba de leitura de um arquivo do projeto: o caminho, o texto com número de linha e cores da linguagem, e as mudanças
// desde o último commit como no TortoiseGit. Só leitura: dá para selecionar e copiar, nada edita. Cada linha tem a mesma
// altura, então a posição de cada uma se calcula; as linhas entram no DOM em blocos, primeiro os que estão à vista.
import type { LeituraArquivo } from '../../shared/arquivos.ts';
import { avisar } from '../componentes/avisos.ts';
import { idDaAba, idDoCorpo } from '../componentes/barra-abas.ts';
import { el, icone } from '../componentes/dom.ts';
import { botao, rotular } from '../componentes/pecas.ts';
import {
  avisosDaLeitura, faixasDaRegua, LEITOR, leitorDe, montarVista, partesDoTitulo, tamanho, textoDoRodape, textoDosTrechos, trechoVizinho,
  type LinhaVista, type Vista,
} from './linhas-logica.ts';
import { TEXTO_SEM_VIGIA } from './painel.ts';
import { colorir, linguagemDoArquivo, SEM_LINGUAGEM, type Pedaco } from './sintaxe.ts';

const ALTURA = 21; // px de cada linha: igual ao line-height do CSS (.aq-l)
const MARGEM = 10; // px de respiro acima da primeira linha (padding de .aq-linhas)
const BLOCO = 200;
const ICONE_CERTO = 'M5 12l5 5 9-10';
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
  destruir(): void;
}

export function montarVistaArquivo(projetoId: number, id: string, caminho: string, aoMudarRodape: () => void): VistaArquivo {
  const api = window.api;
  const { pastas, nome } = partesDoTitulo(caminho);
  let leitura: LeituraArquivo | null = null;
  let erro: string | null = null;
  let mostrar = true;
  let atuais: string[] = [];
  let cores: Pedaco[][] = [];
  let vista: Vista = { linhas: [], inicios: [] };
  let blocos: HTMLElement[] = [];
  let cheios = new Set<number>();
  let marcada: number | null = null; // linha (em vista.linhas) do último trecho visitado
  let pedido = 0;
  let timerEncher: ReturnType<typeof setTimeout> | undefined;
  let semVigia = false;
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
  const btnMudancas = botao('aq-alternar', 'Mostrar mudanças', ICONE_CERTO);
  btnMudancas.setAttribute('aria-pressed', 'true');
  const conta = el('p', 'aq-conta');
  const btnAnterior = botao('btn-icone', '', ICONE_CIMA);
  rotular(btnAnterior, 'Mudança anterior');
  btnAnterior.title = 'Mudança anterior (Shift+F7)';
  btnAnterior.setAttribute('aria-keyshortcuts', 'Shift+F7');
  const btnProxima = botao('btn-icone', '', ICONE_BAIXO);
  rotular(btnProxima, 'Próxima mudança');
  btnProxima.title = 'Próxima mudança (F7)';
  btnProxima.setAttribute('aria-keyshortcuts', 'F7');
  acoes.append(btnMudancas, conta, btnAnterior, btnProxima);
  cab.append(titulo, acoes);

  const avisos = el('div', 'aq-avisos');
  const corpo = el('div', 'aq-corpo');
  const rolagem = el('div', 'aq-texto');
  rolagem.tabIndex = 0;
  rolagem.setAttribute('role', 'region');
  rolagem.setAttribute('aria-label', `Texto de ${nome}, só leitura`);
  const folha = el('div', 'aq-linhas');
  rolagem.append(folha);
  const regua = el('div', 'aq-regua');
  regua.setAttribute('aria-hidden', 'true');
  corpo.append(rolagem, regua);
  const mensagem = el('div', 'aq-mensagem');
  const msgTexto = el('p');
  const btnPasta = botao('btn', 'Mostrar na pasta');
  mensagem.append(msgTexto, btnPasta);
  secao.append(cab, avisos, corpo, mensagem);

  // ---------- linhas ----------
  function linhaDom(l: LinhaVista): HTMLElement {
    const d = el('div', l.tipo ? `aq-l ${l.tipo}` : 'aq-l');
    const n = el('span', 'aq-n', l.atual === null ? '' : String(l.atual + 1));
    n.setAttribute('aria-hidden', 'true');
    d.append(n);
    const leitor = leitorDe(l);
    if (leitor) d.append(el('span', 'so-leitor', `${leitor}: `));
    const c = el('span', 'aq-c');
    if (l.atual === null) c.textContent = l.antiga ?? '';
    else {
      for (const [classe, texto] of cores[l.atual] ?? []) {
        if (classe) c.append(el('span', CLASSE_SX[classe], texto)); else c.append(texto);
      }
    }
    d.append(c);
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

  function desenharLinhas(): void {
    const lugar = lugarDeLeitura();
    const l = leitura?.tipo === 'texto' ? leitura : null;
    vista = montarVista(atuais.length, l?.trechos ?? null, mostrar);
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
    // régua: onde estão as mudanças no arquivo todo
    const faixas = faixasDaRegua(vista.linhas);
    regua.replaceChildren(...faixas.map((f) => {
      const s = el('span', f.tipo);
      s.style.top = `${(f.inicio * 100).toFixed(3)}%`;
      s.style.height = `${(f.tamanho * 100).toFixed(3)}%`;
      return s;
    }));
    regua.hidden = faixas.length === 0;
    btnAnterior.hidden = btnProxima.hidden = !mostrar || vista.inicios.length === 0;
  }

  function pintarAvisos(): void {
    const texto = leitura?.tipo === 'texto' ? leitura : null;
    const notas = [...(semVigia ? [TEXTO_SEM_VIGIA] : []), ...(texto ? avisosDaLeitura(texto, atuais.length) : [])];
    avisos.replaceChildren(...notas.map((a) => el('p', 'aq-nota', a)));
  }
  function pintar(): void {
    const texto = leitura?.tipo === 'texto' ? leitura : null;
    const contagem = texto ? textoDosTrechos(texto.marca, texto.trechos) : null;
    acoes.hidden = contagem === null;
    btnMudancas.hidden = texto?.trechos == null;
    conta.textContent = contagem ?? '';
    btnMudancas.setAttribute('aria-pressed', String(mostrar));
    pintarAvisos();
    corpo.hidden = texto === null;
    mensagem.hidden = texto !== null;
    btnPasta.hidden = leitura?.tipo !== 'binario';
    msgTexto.textContent = erro ?? (leitura?.tipo === 'binario' ? 'Este arquivo não é texto e não dá para mostrar aqui.'
      : leitura?.tipo === 'ausente' ? 'Este arquivo não existe mais.' : leitura === null ? 'Carregando…' : '');
    if (texto) desenharLinhas(); else { folha.replaceChildren(); regua.replaceChildren(); vista = { linhas: [], inicios: [] }; }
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

  function irParaTrecho(passo: 1 | -1): void {
    const visivel = (linha: number): boolean => {
      const y = MARGEM + linha * ALTURA;
      return y >= rolagem.scrollTop && y + ALTURA <= rolagem.scrollTop + rolagem.clientHeight;
    };
    const ref = marcada !== null && visivel(marcada) ? marcada : Math.floor((rolagem.scrollTop - MARGEM) / ALTURA) - (passo > 0 ? 1 : -1);
    const i = trechoVizinho(vista.inicios, ref, passo);
    if (i === null) return;
    const linha = vista.inicios[i]!;
    rolagem.scrollTop = Math.max(0, MARGEM + linha * ALTURA - rolagem.clientHeight / 3);
    encherAVista();
    marcar(linha);
    const l = vista.linhas[linha]!;
    const tipo = l.anteriorDe !== null ? LEITOR.alterada : l.tipo ? LEITOR[l.tipo] : '';
    // a linha alterada vem logo depois da versão anterior: o número dela diz onde se está no arquivo
    const n = (l.atual ?? vista.linhas[linha + 1]?.atual ?? null);
    avisar(`Trecho ${i + 1} de ${vista.inicios.length}: ${tipo}${n === null ? '' : `, linha ${n + 1}`}.`, 'fala');
  }

  btnMudancas.addEventListener('click', () => { mostrar = !mostrar; pintar(); });
  btnAnterior.addEventListener('click', () => { irParaTrecho(-1); });
  btnProxima.addEventListener('click', () => { irParaTrecho(1); });
  btnPasta.addEventListener('click', () => {
    api.arquivos.mostrarNaPasta(projetoId, caminho).then((r) => { if (!r.ok) avisar(r.erro, 'erro'); },
      () => { avisar('Não foi possível mostrar o arquivo na pasta.', 'erro'); });
  });
  secao.addEventListener('keydown', (e) => {
    if (e.key !== 'F7' || e.ctrlKey || e.altKey || e.metaKey || btnProxima.hidden) return;
    e.preventDefault();
    irParaTrecho(e.shiftKey ? -1 : 1);
  });
  rolagem.addEventListener('scroll', encherAVista, { passive: true });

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
      if (v) encherAVista();
    },
    definirSemVigia(sem) {
      if (sem === semVigia) return;
      semVigia = sem;
      pintarAvisos();
    },
    destruir() { vivo = false; clearTimeout(timerEncher); },
  };
}
