// Tela Atalhos: todas as ações em grupos, com Alterar, Remover e Restaurar em cada uma. As linhas são criadas uma vez e
// pintadas no lugar: o foco não se perde quando um atalho muda. Só uma linha por vez fica aberta, escutando a nova
// combinação ou perguntando (tecla de outra ação, tecla que faz falta numa CLI).
import {
  ACOES, CHAVE_ATALHOS, MAPA_PADRAO, MOTIVO_OBRIGATORIA, acaoDe, diferencas, falaCombinacao, filtrarAcoes,
  lerTecla, partesCombinacao, propor, remover, textoCombinacao,
} from '../../shared/atalhos.ts';
import type { Acao, Combinacao, IdAcao, Leitura, MapaAtalhos, Proposta } from '../../shared/atalhos.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { abrirModal } from '../componentes/modal.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function botao(rotulo: string, aoClicar: () => void, classe = 'btn at-btn'): HTMLButtonElement {
  const b = el('button', classe, rotulo);
  b.type = 'button';
  b.addEventListener('click', aoClicar);
  return b;
}

function iconeRestaurar(): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'icone');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M4 4v5h5M4.6 9a8 8 0 11-.4 5');
  s.append(p);
  return s;
}

/** Teclas desenhadas para os olhos e por extenso para o leitor de tela. */
function teclas(c: Combinacao | null): Node[] {
  if (c === null) return [el('span', 'at-sem', 'Sem atalho')];
  const visual = el('span', 'at-combinacao');
  visual.setAttribute('aria-hidden', 'true');
  partesCombinacao(c).forEach((p, i) => {
    if (i > 0) visual.append(el('span', 'at-mais', '+'));
    visual.append(el('kbd', 'at-tecla', p));
  });
  return [visual, el('span', 'so-leitor', falaCombinacao(c))];
}

const OUTRA = 'Pressione outra combinação, ou Esc para cancelar.';
const IGNORADAS: Record<Extract<Leitura, { tipo: 'ignorada' }>['motivo'], string> = {
  altgr: `AltGr serve para digitar símbolos e não vira atalho. ${OUTRA}`,
  acento: `Essa tecla é de acento e não vira atalho. ${OUTRA}`,
  composicao: `O teclado está compondo um caractere. ${OUTRA}`,
  desconhecida: `O app não reconhece essa tecla. ${OUTRA}`,
};

const citar = (id: IdAcao): string => `“${acaoDe(id).rotulo}”`;

// No módulo, e não na tela: sair e voltar durante uma gravação não deixa começar outra por cima.
let gravando = false;

/** Grava e só depois põe em vigor. Se falhar, nada muda. */
async function gravar(mapa: MapaAtalhos, sucesso: string): Promise<void> {
  if (gravando) return;
  gravando = true;
  let ok = false;
  try { ok = (await window.api.config.salvar(CHAVE_ATALHOS, diferencas(mapa))).ok; } catch { /* avisado abaixo */ }
  gravando = false;
  if (!ok) { avisar('Não foi possível salvar. Os atalhos continuam como estavam.', 'erro'); return; }
  atalhos.definir(mapa);
  avisar(sucesso);
}

interface Linha {
  id: IdAcao;
  el: HTMLLIElement;
  pintar(): void;
}

export function montarAtalhos(raiz: HTMLElement): () => void {
  // Linha aberta (escutando ou perguntando). Fechar volta ao estado normal e, se pedido, devolve o foco a Alterar.
  let fecharAberta: ((devolverFoco: boolean) => void) | null = null;

  const secao = el('section', 'at');
  secao.setAttribute('aria-labelledby', 'at-titulo');
  const h1 = el('h1', undefined, 'Atalhos');
  h1.id = 'at-titulo';
  const textos = el('div', 'at-textos');
  textos.append(h1, el('p', 'at-sub', 'Veja e troque as teclas do app. Cada mudança vale na hora.'));
  const restaurarTodos = botao('Restaurar todos', () => { void pedirRestaurarTodos(); }, 'btn at-todos');
  restaurarTodos.prepend(iconeRestaurar());
  const cabeca = el('header', 'at-cabeca');
  cabeca.append(textos, restaurarTodos);

  const rotuloBusca = el('label', 'so-leitor', 'Buscar ação ou tecla');
  rotuloBusca.htmlFor = 'at-busca';
  const busca = el('input', 'at-busca');
  busca.id = 'at-busca';
  busca.type = 'search';
  busca.autocomplete = 'off';
  busca.spellcheck = false;
  busca.placeholder = 'Buscar ação ou tecla…';
  const contagem = el('p', 'at-contagem');
  contagem.setAttribute('role', 'status');
  const filtro = el('div', 'at-filtro');
  filtro.append(rotuloBusca, busca, contagem);
  const vazio = el('p', 'at-vazio', 'Nenhum atalho encontrado. Busque pelo nome da ação ou por uma tecla, como “F6” ou “ctrl shift n”.');

  function criarLinha(a: Acao): Linha {
    const base = `at-${a.id.replace('.', '-')}`;
    const li = el('li', 'at-linha');
    li.dataset.acao = a.id;
    const nome = el('div', 'at-nome');
    const selo = el('span', 'at-selo', 'Personalizado');
    nome.append(el('span', undefined, a.rotulo), selo);
    if (a.obrigatoria) nome.append(el('span', 'at-nota', MOTIVO_OBRIGATORIA));
    const celula = el('div', 'at-teclas');
    const acoes = el('div', 'at-acoes');
    const detalhe = el('div', 'at-detalhe');
    detalhe.hidden = true;
    li.append(nome, celula, acoes, detalhe);

    const alterar = botao('Alterar', () => { if (!gravando) escutar(); });
    const tirar = botao('Remover', aoRemover);
    const restaurar = botao('Restaurar', () => { if (!gravando) aoRestaurar(); });
    alterar.setAttribute('aria-label', `Alterar o atalho de ${a.rotulo}`);
    tirar.setAttribute('aria-label', `Remover o atalho de ${a.rotulo}`);
    restaurar.setAttribute('aria-label', `Restaurar o atalho de ${a.rotulo}`);

    let aberta = false;
    function pintar(): void {
      const c = atalhos.mapa()[a.id];
      selo.hidden = c === a.padrao;
      // aria-disabled, e não disabled: o botão continua recebendo o foco, e ao ser acionado explica por quê.
      tirar.setAttribute('aria-disabled', String(c === null || !!a.obrigatoria));
      restaurar.setAttribute('aria-disabled', String(c === a.padrao));
      if (aberta) return;
      celula.replaceChildren(...teclas(c));
      if (alterar.parentNode !== acoes) acoes.replaceChildren(alterar, tirar, restaurar); // recolocar tiraria o foco
    }

    /** Abre a linha com outro conteúdo, fechando a que estiver aberta; `aoFechar` solta o que ela prendeu. */
    function abrir(aoFechar: () => void): void {
      fecharAberta?.(false);
      aberta = true;
      li.classList.add('at-aberta');
      detalhe.hidden = false;
      fecharAberta = (devolverFoco) => {
        fecharAberta = null;
        aberta = false;
        const focoAqui = li.contains(document.activeElement);
        aoFechar();
        li.classList.remove('at-aberta');
        detalhe.hidden = true;
        detalhe.replaceChildren();
        pintar();
        if (devolverFoco && (focoAqui || document.activeElement === document.body)) alterar.focus();
      };
    }
    const cancelar = (): HTMLButtonElement => botao('Cancelar', () => { if (!gravando) fecharAberta?.(true); });

    function escutar(): void {
      const liberar = atalhos.suspender();
      const campo = el('input', 'at-campo');
      campo.type = 'text';
      campo.readOnly = true; // recebe as teclas sem escrever; para o leitor de tela é um campo, e ele entrega as teclas
      campo.placeholder = 'Pressione as teclas…';
      campo.setAttribute('aria-label', `Nova combinação para ${a.rotulo}`);
      campo.setAttribute('aria-describedby', `${base}-msg`);
      const msg = el('p', 'at-msg');
      msg.id = `${base}-msg`;
      msg.setAttribute('aria-live', 'assertive');
      msg.textContent = 'Escutando: pressione a nova combinação. Esc cancela.';

      const parar = (): void => {
        liberar();
        window.removeEventListener('keydown', aoApertar, true);
        window.removeEventListener('keyup', aoSoltar, true);
        li.removeEventListener('focusout', aoPerderFoco);
      };
      const recusar = (texto: string): void => { msg.className = 'at-msg at-msg-erro'; msg.textContent = texto; };
      const usar = (c: Combinacao): void => {
        campo.value = textoCombinacao(c);
        const p = propor(atalhos.mapa(), a.id, c);
        if (p.tipo === 'recusada') { recusar(`${textoCombinacao(c)} não pode ser usada. ${p.motivo} ${OUTRA}`); return; }
        if (p.tipo === 'bloqueada') { recusar(`${textoBloqueada(c, p.outra)} ${OUTRA}`); return; }
        parar();
        if (p.tipo === 'igual') { fecharAberta?.(true); avisar(`${citar(a.id)} já usa ${textoCombinacao(c)}.`); return; }
        if (p.tipo === 'livre') { msg.className = 'at-msg'; msg.textContent = 'Salvando…'; void concluir(p.mapa, `${citar(a.id)} agora usa ${textoCombinacao(c)}.`); return; }
        perguntar(c, p);
      };
      const aoApertar = (e: KeyboardEvent): void => {
        if (document.activeElement !== campo) return; // no botão Cancelar, as teclas são do botão
        atalhos.prender(e); // nada chega ao app, nem a repetição desta tecla depois que a escuta acabar
        if (e.repeat) return; // inclusive o Enter que acionou Alterar e ainda não foi solto
        const l = lerTecla(e);
        if (l.tipo === 'combinacao') { if (l.combinacao === 'Escape') fecharAberta?.(true); else usar(l.combinacao); return; }
        campo.value = l.tipo === 'modificadores' ? l.texto : '';
        if (l.tipo === 'ignorada' && e.key !== 'AltGraph') recusar(IGNORADAS[l.motivo]);
      };
      const aoSoltar = (e: KeyboardEvent): void => {
        const l = lerTecla(e);
        if (e.key === 'PrintScreen' && l.tipo === 'combinacao') usar(l.combinacao); // só o soltar chega ao app
        else if (l.tipo === 'modificadores' && /^$|\+$/.test(campo.value)) campo.value = l.texto;
      };
      const aoPerderFoco = (e: FocusEvent): void => {
        if (e.relatedTarget instanceof Node && li.contains(e.relatedTarget)) return;
        const saiuDaJanela = !document.hasFocus();
        fecharAberta?.(saiuDaJanela);
        if (saiuDaJanela) avisar(`O atalho de ${citar(a.id)} não mudou: a janela perdeu o foco. Combinações do Windows, como Alt+Tab, não chegam ao app.`);
      };

      abrir(parar);
      celula.replaceChildren(campo);
      acoes.replaceChildren(cancelar());
      detalhe.replaceChildren(msg);
      campo.focus();
      window.addEventListener('keydown', aoApertar, true);
      window.addEventListener('keyup', aoSoltar, true);
      li.addEventListener('focusout', aoPerderFoco);
      li.scrollIntoView({ block: 'nearest' });
    }

    const textoBloqueada = (c: Combinacao, outra: IdAcao): string =>
      `${textoCombinacao(c)} é de ${citar(outra)}, que não pode ficar sem tecla, e ${citar(a.id)} não tem outra para dar em troca.`;

    function perguntar(c: Combinacao, p: Extract<Proposta, { tipo: 'conflito' | 'confirmar' | 'bloqueada' }>): void {
      const t = textoCombinacao(c);
      let texto: string;
      let sim: HTMLButtonElement | null = null;
      if (p.tipo === 'bloqueada') texto = textoBloqueada(c, p.outra);
      else if (p.tipo === 'confirmar') {
        texto = p.perda;
        sim = botao('Usar mesmo assim', () => { void concluir(p.mapa, `${citar(a.id)} agora usa ${t}.`); }, 'btn btn-primario at-btn');
      } else {
        const fica = p.outraFica === null ? 'fica sem atalho' : `fica com ${textoCombinacao(p.outraFica)}`;
        texto = `${t} já é o atalho de ${citar(p.outra)}. Se você trocar, ${citar(p.outra)} ${fica}.`;
        sim = botao('Trocar', () => { void concluir(p.mapa, `${citar(a.id)} agora usa ${t}; ${citar(p.outra)} ${fica}.`); }, 'btn btn-primario at-btn');
      }
      const msg = el('p', 'at-msg', texto);
      msg.id = `${base}-msg`;
      const nao = cancelar();
      nao.setAttribute('aria-describedby', msg.id); // recebe o foco: o leitor de tela lê a pergunta
      const opcoes = el('div', 'at-opcoes');
      opcoes.append(nao, botao('Escolher outra tecla', () => { if (!gravando) escutar(); }), ...(sim ? [sim] : []));
      const aoTeclar = (e: KeyboardEvent): void => {
        if (e.key === 'Escape' && !gravando) { atalhos.prender(e); fecharAberta?.(true); }
      };

      abrir(() => { li.removeEventListener('keydown', aoTeclar); });
      li.addEventListener('keydown', aoTeclar);
      celula.replaceChildren(...teclas(c));
      acoes.replaceChildren();
      detalhe.replaceChildren(msg, opcoes);
      nao.focus();
      li.scrollIntoView({ block: 'nearest' });
    }

    async function concluir(mapa: MapaAtalhos, sucesso: string): Promise<void> {
      if (gravando) return;
      const minha = fecharAberta;
      await gravar(mapa, sucesso);
      if (minha && fecharAberta === minha) minha(true);
    }

    function aoRemover(): void {
      if (gravando) return;
      if (atalhos.mapa()[a.id] === null) { avisar(`${citar(a.id)} já está sem atalho.`); return; }
      const r = remover(atalhos.mapa(), a.id);
      if (!r.ok) { avisar(`${citar(a.id)}: ${r.motivo} Use Alterar para trocar.`); return; }
      fecharAberta?.(false);
      void gravar(r.mapa, `${citar(a.id)} ficou sem atalho.`);
    }

    function aoRestaurar(): void {
      const p = propor(atalhos.mapa(), a.id, a.padrao);
      if (p.tipo === 'igual') { avisar(`${citar(a.id)} já está no padrão.`); return; }
      if (p.tipo === 'conflito' || p.tipo === 'bloqueada') { perguntar(a.padrao, p); return; }
      if (p.tipo === 'recusada') return; // os padrões são sempre teclas livres
      fecharAberta?.(false);
      void gravar(p.mapa, `${citar(a.id)} voltou ao padrão, ${textoCombinacao(a.padrao)}.`);
    }

    return { id: a.id, el: li, pintar };
  }

  const linhas = ACOES.map(criarLinha);
  const grupos = [...new Set(ACOES.map((a) => a.grupo))].map((titulo, i) => {
    const bloco = el('section', 'at-grupo');
    const h2 = el('h2', 'at-grupo-t', titulo);
    h2.id = `at-grupo-${i}`;
    bloco.setAttribute('aria-labelledby', h2.id);
    const lista = el('ul', 'at-lista');
    const doGrupo = linhas.filter((l) => acaoDe(l.id).grupo === titulo);
    lista.append(...doGrupo.map((l) => l.el));
    bloco.append(h2, lista);
    return { bloco, linhas: doGrupo };
  });

  // A busca só é refeita quando o texto muda: quem busca "F2" e troca essa tecla não perde a linha (nem o foco).
  function filtrar(): void {
    const achadas = new Set(filtrarAcoes(atalhos.mapa(), busca.value).map((a) => a.id));
    for (const l of linhas) l.el.hidden = !achadas.has(l.id);
    for (const g of grupos) g.bloco.hidden = g.linhas.every((l) => l.el.hidden);
    vazio.hidden = achadas.size > 0;
    contagem.textContent = achadas.size === ACOES.length ? `${ACOES.length} atalhos` : `${achadas.size} de ${ACOES.length} atalhos`;
  }
  busca.addEventListener('input', () => { fecharAberta?.(false); filtrar(); });

  async function pedirRestaurarTodos(): Promise<void> {
    if (gravando) return;
    fecharAberta?.(false);
    const n = Object.keys(diferencas(atalhos.mapa())).length;
    if (n === 0) { avisar('Todos os atalhos já estão no padrão.'); return; }
    await abrirModal({
      titulo: 'Restaurar todos os atalhos?',
      corpo: el('p', 'at-modal', `${n === 1 ? 'O atalho que você mudou volta' : `Os ${n} atalhos que você mudou voltam`} ao padrão.`),
      acoes: [
        { rotulo: 'Cancelar', aoClicar: () => {} },
        { rotulo: 'Restaurar todos', primaria: true, aoClicar: () => gravar(MAPA_PADRAO, 'Todos os atalhos voltaram ao padrão.') },
      ],
    });
  }

  // Enter que ficou apertado não aciona o botão que acabou de receber o foco.
  secao.addEventListener('keydown', (e) => {
    if (e.repeat && e.key === 'Enter' && e.target instanceof HTMLButtonElement) e.preventDefault();
  });

  const pintarTudo = (): void => {
    for (const l of linhas) l.pintar();
    restaurarTodos.setAttribute('aria-disabled', String(Object.keys(diferencas(atalhos.mapa())).length === 0));
  };
  const pararDeOuvir = atalhos.aoMudar(pintarTudo);
  pintarTudo();
  filtrar();
  secao.append(cabeca, filtro, ...grupos.map((g) => g.bloco), vazio);
  raiz.replaceChildren(secao);

  return () => { pararDeOuvir(); fecharAberta?.(false); };
}
