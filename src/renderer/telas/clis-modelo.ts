// O modelo e o esforço de uma conta, na janela "Gerenciar": cada escolha grava na hora e vale para os próximos terminais. "Outro…" abre um
// campo para digitar o nome do modelo.
import type { Resp } from '../../shared/api.ts';
import { ehEsforco, esforcosAceitos, type Conta, type ModeloIa } from '../../shared/contas.ts';
import { el } from '../componentes/dom.ts';
import { campoNaTela } from './clis-campo.ts';
import { erroDoModelo, opcoesDeEsforco, opcoesDeModelo, textoDoGravado } from './clis-logica.ts';

/** Nunca é nome de modelo: tem espaço. */
const OUTRO = 'outro modelo';
/**
 * Com as setas, cada passo troca a opção. Gravar cada um faria o esforço voltar ao padrão num modelo só de passagem: a escolha
 * grava quando fica parada este tempo, com Enter ou ao sair do campo.
 */
const ASSENTAR_MS = 400;
const TECLAS_QUE_ANDAM = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

export interface EscolhasDaConta {
  el: HTMLElement;
  /** Os modelos que a IA informou. */
  definirLista(lista: readonly ModeloIa[]): void;
}

function escolha(id: string, rotulo: string): [HTMLElement, HTMLSelectElement] {
  const r = el('label', undefined, rotulo);
  r.htmlFor = id;
  const s = el('select');
  s.id = id;
  const linha = el('div', 'cl-campo');
  linha.append(r, s);
  return [linha, s];
}
function preencher(s: HTMLSelectElement, pares: readonly (readonly [string, string])[]): void {
  s.replaceChildren(...pares.map(([valor, texto]) => {
    const o = el('option', undefined, texto);
    o.value = valor;
    return o;
  }));
}

/** `aoGravar`: a conta como ficou e o que dizer; `conta` null: não gravou, e o texto é o motivo. */
export function montarEscolhas(inicial: Conta, aoGravar: (conta: Conta | null, texto: string) => void): EscolhasDaConta {
  let conta = inicial;
  let lista: readonly ModeloIa[] = [];
  let peloTeclado = false;
  let assentar: number | undefined;
  const caixa = el('div', 'cl-escolhas');
  const [linhaModelo, modelo] = escolha('cl-modelo', 'Modelo');
  const abaixo = el('div', 'cl-abaixo');
  const [linhaEsforco, esforco] = escolha('cl-esforco', 'Esforço');
  caixa.append(linhaModelo, abaixo);
  if (esforcosAceitos(conta.ia, null, []).length > 0) caixa.append(linhaEsforco); // Gemini e OpenCode não têm

  function pintar(): void {
    const andando = assentar !== undefined ? modelo.value : null; // a escolha que ainda vai gravar não volta atrás
    preencher(modelo, [...opcoesDeModelo(conta.ia, lista.map((m) => m.nome), conta.modelo), [OUTRO, 'Outro…']]);
    modelo.value = abaixo.hasChildNodes() ? OUTRO : conta.modelo ?? '';
    if (andando !== null && [...modelo.options].some((o) => o.value === andando)) modelo.value = andando;
    preencher(esforco, opcoesDeEsforco(esforcosAceitos(conta.ia, conta.modelo, lista), conta.esforco));
    esforco.value = conta.esforco ?? '';
  }

  let pedidos = 0;
  let aplicado = 0;
  /**
   * Vale a resposta do último pedido; a de um pedido já superado, chegando depois, não desfaz a conta. Devolve o motivo da falha; null:
   * gravou.
   */
  async function gravar(fazer: () => Promise<Resp<Conta>>, falha: string, escolheuEsforco: boolean): Promise<string | null> {
    const pedido = ++pedidos;
    const antes = conta;
    let r;
    try { r = await fazer(); } catch { r = { ok: false as const, erro: falha }; }
    if (r.ok && pedido > aplicado) { aplicado = pedido; conta = r.dados; }
    if (pedido !== pedidos) return null;
    pintar();
    if (!r.ok) return r.erro;
    aoGravar(conta, textoDoGravado(antes, conta, escolheuEsforco));
    return null;
  }
  const doModelo = (m: string | null): Promise<string | null> => gravar(() => window.api.contas.modelo(conta.id, m), 'Não deu para gravar o modelo.', false);

  function abrirOutro(): void {
    const outro = campoNaTela({
      id: 'cl-modelo-outro', rotulo: 'Nome do modelo', valor: conta.modelo ?? '', sim: 'Salvar', conferir: erroDoModelo,
      gravar: (v) => doModelo(v.trim()),
      aoFechar: () => { abaixo.replaceChildren(); pintar(); modelo.focus(); },
    });
    abaixo.replaceChildren(outro.form);
    outro.focar();
  }
  /** O que está escolhido agora: "Outro…" abre o campo; o resto grava. */
  function aplicarModelo(): void {
    window.clearTimeout(assentar);
    assentar = undefined;
    if (modelo.value === OUTRO) { abrirOutro(); return; }
    abaixo.replaceChildren();
    void doModelo(modelo.value || null).then((erro) => { if (erro !== null) aoGravar(null, erro); });
  }
  modelo.addEventListener('keydown', (e) => {
    if (TECLAS_QUE_ANDAM.has(e.key) || e.key.length === 1) peloTeclado = true; // a letra também anda: vai à opção que começa com ela
    else if (e.key === 'Enter' && assentar !== undefined) {
      e.preventDefault(); // em "Outro…", o foco vai ao campo ainda nesta tecla: sem isto, o mesmo Enter enviaria o campo vazio
      aplicarModelo();
    }
  });
  modelo.addEventListener('mousedown', () => { peloTeclado = false; }); // a escolha pelo mouse grava na hora, mesmo depois das setas
  modelo.addEventListener('change', () => {
    const andando = peloTeclado;
    peloTeclado = false;
    if (!andando) { aplicarModelo(); return; } // com o mouse, a escolha já é a final
    window.clearTimeout(assentar);
    assentar = window.setTimeout(aplicarModelo, ASSENTAR_MS);
  });
  modelo.addEventListener('blur', () => { if (assentar !== undefined) aplicarModelo(); });
  esforco.addEventListener('change', () => {
    const e = esforco.value;
    void gravar(() => window.api.contas.esforco(conta.id, ehEsforco(e) ? e : null), 'Não deu para gravar o esforço.', true)
      .then((erro) => { if (erro !== null) aoGravar(null, erro); });
  });
  pintar();
  return {
    el: caixa,
    definirLista(l) {
      if (l === lista) return; // sem refazer as opções de uma lista aberta
      lista = l;
      pintar();
    },
  };
}
