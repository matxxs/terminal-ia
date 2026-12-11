// Seção Atalhos de Configurações (antes, uma tela): todas as ações em grupos, cada uma com Alterar e, se for o caso, Remover e Restaurar. As linhas são criadas
// uma vez e pintadas no lugar: o foco não se perde quando um atalho muda. Só uma linha por vez fica aberta, escutando a
// nova combinação ou perguntando (tecla de outra ação, tecla que faz falta numa CLI). No fim, as teclas do editor de
// arquivo (Ctrl+S, Ctrl+Z…), fixas como no VS Code: só à vista.
import {
  ACOES, CHAVE_ATALHOS, MAPA_PADRAO, MOTIVO_OBRIGATORIA, TECLAS_DO_EDITOR, acaoDe, diferencas, falaCombinacao, filtrarAcoes,
  filtrarFixas, lerTecla, partesCombinacao, propor, remover, textoCombinacao, valorParaGravar,
} from '../../shared/atalhos.ts';
import type { Acao, Combinacao, IdAcao, Leitura, MapaAtalhos, Proposta } from '../../shared/atalhos.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { el, icone } from '../componentes/dom.ts';

const ICONE_RESTAURAR = 'M4 4v5h5M4.6 9a8 8 0 11-.4 5';

function botao(rotulo: string, aoClicar: () => void, classe = 'btn'): HTMLButtonElement {
  const b = el('button', classe, rotulo);
  b.type = 'button';
  // Do clique duplo só vale o primeiro: ele pode mudar a tela, e o segundo cairia em outro botão. Pelo teclado, detail é 0.
  b.addEventListener('click', (e) => { if (e.detail < 2) aoClicar(); });
  return b;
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

/** O que fazer com o mapa que vale quando chega a vez; `mapa` ausente: só avisa; null: já está como o usuário pediu. */
type Mudanca = (atual: MapaAtalhos) => { mapa?: MapaAtalhos; aviso: string } | null;

// No módulo, e não na tela: a fila continua a mesma para quem sai e volta durante uma gravação.
let fila: Promise<void> = Promise.resolve();

/**
 * Grava e só depois põe em vigor; se falhar, nada muda. Uma gravação por vez, na ordem em que foram pedidas.
 * `id` é a ação citada no aviso de falha; sem ele, a mudança é de todos os atalhos.
 */
function gravar(mudar: Mudanca, id?: IdAcao): Promise<void> {
  const vez = fila.then(async () => {
    const m = mudar(atalhos.mapa());
    if (!m) return;
    if (m.mapa) {
      let ok = false;
      try {
        const valor = valorParaGravar(m.mapa, await window.api.config.obter<unknown>(CHAVE_ATALHOS, {}));
        ok = (await window.api.config.salvar(CHAVE_ATALHOS, valor)).ok;
      } catch { /* avisado abaixo */ }
      if (!ok) {
        avisar(id ? `Não foi possível salvar o atalho de ${citar(id)}. Ele continua como estava.` : 'Não foi possível salvar. Os atalhos continuam como estavam.', 'erro');
        return;
      }
      atalhos.definir(m.mapa);
    }
    avisar(m.aviso);
  });
  fila = vez.catch(reportError); // um erro inesperado aparece no console e não para a fila
  return vez;
}

/** Roda depois do clique que está em andamento, ou assim que se vê que o botão do mouse já não está apertado. */
function depoisDeSoltar(cb: () => void): void {
  const fim = new AbortController();
  const aoSoltar = (e: Event): void => {
    if (e.type === 'pointermove' && (e as PointerEvent).buttons !== 0) return;
    fim.abort();
    setTimeout(cb); // o click vem logo depois do pointerup
  };
  // pointermove e keydown: soltou fora da janela, e o pointerup não chegou.
  for (const t of ['pointerup', 'mouseup', 'pointercancel', 'pointermove', 'keydown']) {
    window.addEventListener(t, aoSoltar, { capture: true, signal: fim.signal });
  }
}

interface Linha {
  id: IdAcao;
  el: HTMLLIElement;
  pintar(): void;
}

type Fechar = (devolverFoco: boolean) => void;

export function montarAtalhos(raiz: HTMLElement): () => void {
  // Linha aberta (escutando ou perguntando). Fechar volta ao estado normal e, se pedido, devolve o foco a Alterar.
  let fecharAberta: Fechar | null = null;
  // A linha aberta que já mandou gravar: Cancelar não desfaz mais, então espera.
  let abertaSalvando: Fechar | null = null;
  const salvando = (): boolean => fecharAberta !== null && fecharAberta === abertaSalvando;

  const secao = el('section', 'at');
  secao.setAttribute('aria-labelledby', 'at-titulo');
  const h2 = el('h2', undefined, 'Atalhos');
  h2.id = 'at-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h2, el('p', 'tela-sub', 'Veja e troque as teclas do app. Cada mudança vale na hora.'));
  const restaurarTodos = botao('Restaurar todos', () => { void pedirRestaurarTodos(); }, 'btn at-todos');
  restaurarTodos.prepend(icone(ICONE_RESTAURAR));
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos, restaurarTodos);

  const rotuloBusca = el('label', 'so-leitor', 'Buscar ação ou tecla');
  rotuloBusca.htmlFor = 'at-busca';
  const busca = el('input', 'ap-busca');
  busca.id = 'at-busca';
  busca.type = 'search';
  busca.autocomplete = 'off';
  busca.spellcheck = false;
  busca.placeholder = 'Buscar ação ou tecla…';
  const contagem = el('p', 'at-contagem');
  contagem.setAttribute('role', 'status');
  const filtro = el('div', 'at-filtro');
  filtro.append(rotuloBusca, busca, contagem);
  const vazio = el('p', 'ap-vazio', 'Nenhum atalho encontrado. Busque pelo nome da ação ou por uma tecla, como “F6” ou “ctrl shift n”.');

  function criarLinha(a: Acao): Linha {
    const base = `at-${a.id.replace('.', '-')}`;
    const li = el('li', 'at-linha');
    li.dataset.acao = a.id;
    const nome = el('div', 'at-nome');
    const selo = el('span', 'ap-selo', 'Personalizado');
    nome.append(el('span', undefined, a.rotulo), selo);
    if (a.obrigatoria) nome.append(el('span', 'at-nota', MOTIVO_OBRIGATORIA));
    const celula = el('div', 'at-teclas');
    const acoes = el('div', 'at-acoes');
    const detalhe = el('div', 'at-detalhe');
    detalhe.hidden = true;
    li.append(nome, celula, acoes, detalhe);

    const alterar = botao('Alterar', escutar);
    const tirar = botao('Remover', aoRemover);
    const restaurar = botao('Restaurar', aoRestaurar);
    alterar.setAttribute('aria-label', `Alterar o atalho de ${a.rotulo}`);
    tirar.setAttribute('aria-label', `Remover o atalho de ${a.rotulo}`);
    restaurar.setAttribute('aria-label', `Restaurar o atalho de ${a.rotulo}`);

    let aberta = false;
    function pintar(): void {
      const c = atalhos.mapa()[a.id];
      const focado = document.activeElement;
      selo.hidden = restaurar.hidden = c === a.padrao;
      tirar.hidden = c === null || !!a.obrigatoria;
      if ([tirar, restaurar].some((b) => b === focado && b.hidden)) alterar.focus();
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
    const cancelar = (): HTMLButtonElement => botao('Cancelar', () => { if (!salvando()) fecharAberta?.(true); });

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

      let apertado = false; // o botão do mouse (no toque, o mousedown só vem depois do pointerup)
      const eventosMouse = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'pointercancel'];
      const aoMouse = (e: Event): void => { apertado = e.type.endsWith('down'); };
      const parar = (): void => {
        liberar();
        for (const t of eventosMouse) window.removeEventListener(t, aoMouse, true);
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
        // 'igual' também entra na fila: pode haver uma mudança desta mesma ação ainda sendo salva.
        if (p.tipo === 'livre' || p.tipo === 'igual') { msg.className = 'at-msg'; msg.textContent = 'Salvando…'; void concluir(c, p); return; }
        perguntar(c, p);
      };
      const aoApertar = (e: KeyboardEvent): void => {
        const l = lerTecla(e);
        const esc = l.tipo === 'combinacao' && l.combinacao === 'Escape';
        if (!esc && document.activeElement !== campo) return; // no botão Cancelar, as outras teclas são do botão
        atalhos.prender(e); // nada chega ao app, nem a repetição desta tecla depois que a escuta acabar
        if (e.repeat) return; // inclusive o Enter que acionou Alterar e ainda não foi solto
        if (esc) { fecharAberta?.(true); return; }
        if (l.tipo === 'combinacao') { usar(l.combinacao); return; }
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
        if (apertado && !saiuDaJanela) {
          // Fechar já faria as linhas de baixo subirem, e o clique cairia fora do botão. Os atalhos voltam agora.
          const minha = fecharAberta;
          parar();
          depoisDeSoltar(() => { if (minha && fecharAberta === minha) minha(false); });
          return;
        }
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
      for (const t of eventosMouse) window.addEventListener(t, aoMouse, true);
      li.scrollIntoView({ block: 'nearest' });
    }

    const textoBloqueada = (c: Combinacao, outra: IdAcao): string =>
      `${textoCombinacao(c)} é de ${citar(outra)}, que não pode ficar sem tecla, e ${citar(a.id)} não tem outra para dar em troca.`;

    const textoFica = (outraFica: Combinacao | null): string => (outraFica === null ? 'fica sem atalho' : `fica com ${textoCombinacao(outraFica)}`);

    function perguntar(c: Combinacao, p: Extract<Proposta, { tipo: 'conflito' | 'confirmar' | 'bloqueada' }>): void {
      const t = textoCombinacao(c);
      let texto: string;
      let sim: HTMLButtonElement | null = null;
      if (p.tipo === 'bloqueada') texto = textoBloqueada(c, p.outra);
      else if (p.tipo === 'confirmar') {
        texto = p.perda;
        sim = botao('Usar mesmo assim', () => { void concluir(c, p); }, 'btn btn-primario');
      } else {
        texto = `${t} já é o atalho de ${citar(p.outra)}. Se você trocar, ${citar(p.outra)} ${textoFica(p.outraFica)}.`;
        sim = botao('Trocar', () => { void concluir(c, p); }, 'btn btn-primario');
      }
      const msg = el('p', 'at-msg', texto);
      msg.id = `${base}-msg`;
      const nao = cancelar();
      nao.setAttribute('aria-describedby', msg.id); // recebe o foco: o leitor de tela lê a pergunta
      const opcoes = el('div', 'at-opcoes');
      opcoes.append(nao, botao('Escolher outra tecla', () => { if (!salvando()) escutar(); }), ...(sim ? [sim] : []));
      const aoTeclar = (e: KeyboardEvent): void => {
        if (e.key === 'Escape' && !salvando()) { atalhos.prender(e); fecharAberta?.(true); }
      };

      abrir(() => { li.removeEventListener('keydown', aoTeclar); });
      li.addEventListener('keydown', aoTeclar);
      celula.replaceChildren(...teclas(c));
      acoes.replaceChildren();
      detalhe.replaceChildren(msg, opcoes);
      nao.focus();
      li.scrollIntoView({ block: 'nearest' });
    }

    /**
     * A mudança que o usuário aceitou (`aceita`), refeita com o mapa da vez dela. Se outra mudança da fila deu a tecla a
     * uma ação que não estava na pergunta, não troca nada por conta própria: avisa.
     */
    const mudarPara = (c: Combinacao, aceita: Proposta): Mudanca => (atual) => {
      const t = textoCombinacao(c);
      const p = propor(atual, a.id, c);
      if (p.tipo === 'livre' || p.tipo === 'confirmar') {
        return { mapa: p.mapa, aviso: c === a.padrao ? `${citar(a.id)} voltou ao padrão, ${t}.` : `${citar(a.id)} agora usa ${t}.` };
      }
      if (p.tipo === 'conflito' && aceita.tipo === 'conflito' && p.outra === aceita.outra && p.outraFica === aceita.outraFica) {
        return { mapa: p.mapa, aviso: `${citar(a.id)} agora usa ${t}; ${citar(p.outra)} ${textoFica(p.outraFica)}.` };
      }
      if (p.tipo === 'igual' && aceita.tipo === 'igual') return { aviso: `${citar(a.id)} já usa ${t}.` };
      if (p.tipo === 'igual' || p.tipo === 'recusada') return null;
      return { aviso: `${citar(a.id)} não mudou, porque outra mudança foi salva antes: ${t} é o atalho de ${citar(p.outra)}. Tente de novo.` };
    };

    async function concluir(c: Combinacao, aceita: Proposta): Promise<void> {
      if (salvando()) return;
      const minha = abertaSalvando = fecharAberta;
      try {
        await gravar(mudarPara(c, aceita), a.id);
      } finally { // mesmo com um erro inesperado, a linha não fica presa em "Salvando…"
        if (minha && fecharAberta === minha) minha(true);
      }
    }

    function aoRemover(): void {
      fecharAberta?.(false);
      void gravar((atual) => {
        const r = remover(atual, a.id);
        return r.ok && atual[a.id] !== null ? { mapa: r.mapa, aviso: `${citar(a.id)} ficou sem atalho.` } : null;
      }, a.id);
    }

    function aoRestaurar(): void {
      const p = propor(atalhos.mapa(), a.id, a.padrao);
      if (p.tipo === 'conflito' || p.tipo === 'bloqueada') { perguntar(a.padrao, p); return; }
      fecharAberta?.(false);
      void gravar(mudarPara(a.padrao, p), a.id);
    }

    return { id: a.id, el: li, pintar };
  }

  const linhas = ACOES.map(criarLinha);
  const grupos = [...new Set(ACOES.map((a) => a.grupo))].map((titulo, i) => {
    const bloco = el('section', 'ap-cartao at-grupo');
    const h3 = el('h3', 'at-grupo-t', titulo);
    h3.id = `at-grupo-${i}`;
    bloco.setAttribute('aria-labelledby', h3.id);
    const lista = el('ul', 'at-lista');
    const doGrupo = linhas.filter((l) => acaoDe(l.id).grupo === titulo);
    lista.append(...doGrupo.map((l) => l.el));
    bloco.append(h3, lista);
    return { bloco, linhas: doGrupo };
  });

  // As teclas do editor de arquivo: fixas, como no VS Code. À vista (e a busca as acha), mas sem Alterar.
  const fixas = TECLAS_DO_EDITOR.map((t) => {
    const li = el('li', 'at-linha at-fixa');
    const nome = el('div', 'at-nome');
    nome.append(el('span', undefined, t.rotulo));
    const celula = el('div', 'at-teclas');
    t.teclas.forEach((c, i) => { celula.append(...(i > 0 ? [el('span', 'at-ou', 'ou')] : []), ...teclas(c)); });
    li.append(nome, celula);
    return { tecla: t, el: li };
  });
  const blocoFixo = el('section', 'ap-cartao at-grupo at-grupo-fixo');
  const h3Fixo = el('h3', 'at-grupo-t', 'No editor de arquivo');
  h3Fixo.id = `at-grupo-${grupos.length}`;
  const notaFixo = el('p', 'at-grupo-nota', 'Fixas, como no VS Code: não dá para trocar.');
  notaFixo.id = 'at-grupo-fixo-nota';
  blocoFixo.setAttribute('aria-labelledby', h3Fixo.id);
  blocoFixo.setAttribute('aria-describedby', notaFixo.id);
  const listaFixa = el('ul', 'at-lista');
  listaFixa.append(...fixas.map((f) => f.el));
  blocoFixo.append(h3Fixo, notaFixo, listaFixa);
  const total = ACOES.length + TECLAS_DO_EDITOR.length;

  // A busca só é refeita quando o texto muda: quem busca "F2" e troca essa tecla não perde a linha (nem o foco).
  function filtrar(): void {
    const achadas = new Set(filtrarAcoes(atalhos.mapa(), busca.value).map((a) => a.id));
    for (const l of linhas) l.el.hidden = !achadas.has(l.id);
    for (const g of grupos) g.bloco.hidden = g.linhas.every((l) => l.el.hidden);
    const fixasAchadas = new Set(filtrarFixas(busca.value));
    for (const f of fixas) f.el.hidden = !fixasAchadas.has(f.tecla);
    blocoFixo.hidden = fixasAchadas.size === 0;
    const n = achadas.size + fixasAchadas.size;
    vazio.hidden = n > 0;
    contagem.textContent = n === total ? `${total} atalhos` : `${n} de ${total} atalhos`;
  }
  busca.addEventListener('input', () => { fecharAberta?.(false); filtrar(); });

  async function pedirRestaurarTodos(): Promise<void> {
    await fila; // a conta inclui o que ainda está sendo salvo
    if (!secao.isConnected) return;
    fecharAberta?.(false);
    const n = Object.keys(diferencas(atalhos.mapa())).length;
    if (n === 0) { avisar('Todos os atalhos já estão no padrão.'); return; }
    const sim = await confirmar({
      titulo: 'Restaurar todos os atalhos?',
      texto: `${n === 1 ? 'O atalho que você mudou volta' : `Os ${n} atalhos que você mudou voltam`} ao padrão.`,
      sim: 'Restaurar todos',
    });
    if (sim) await gravar(() => ({ mapa: MAPA_PADRAO, aviso: 'Todos os atalhos voltaram ao padrão.' }));
  }

  // Segundo aperto do clique duplo: não leva o foco, que o primeiro clique já pôs no lugar certo. Na tela toda, e não só nos
  // botões, porque o botão do primeiro clique pode ter saído dali. Num campo, o clique duplo seleciona a palavra.
  secao.addEventListener('mousedown', (e) => {
    if (e.detail >= 2 && !(e.target instanceof HTMLInputElement)) e.preventDefault();
  });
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
  secao.append(cabeca, filtro, ...grupos.map((g) => g.bloco), blocoFixo, vazio);
  raiz.replaceChildren(secao);

  return () => { pararDeOuvir(); fecharAberta?.(false); };
}
