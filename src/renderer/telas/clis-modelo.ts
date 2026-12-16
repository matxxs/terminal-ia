// O modelo padrão de uma conta: "Padrão da IA", os da lista da IA ou "Outro…", digitado. Vale na hora, para os próximos terminais.
import type { Conta } from '../../shared/contas.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { campoNaTela } from './clis-campo.ts';
import { erroDoModelo, opcoesDeModelo, rotuloDoModelo } from './clis-logica.ts';

/** Nunca é nome de modelo: tem espaço. */
const OUTRO = 'outro modelo';
const FALHA = 'Não deu para gravar o modelo.';

export interface ModeloDaConta {
  /** O rótulo e a escolha, numa linha. */
  linha: HTMLElement;
  /** Onde o campo de "Outro…" abre. */
  abaixo: HTMLElement;
  /** Os modelos que a IA informou. */
  definirLista(lista: readonly string[]): void;
}

/** `idDono`: o elemento com o nome da conta ou da IA, para quem ouve a tela. */
export function montarModelo(conta: Conta, idDono: string): ModeloDaConta {
  let atual = conta.modelo;
  let lista: readonly string[] = [];
  const id = `cl-modelo-${conta.id}`;
  const rotulo = el('label', undefined, 'Modelo padrão');
  rotulo.id = `${id}-r`;
  rotulo.htmlFor = id;
  const campo = el('select');
  campo.id = id;
  campo.setAttribute('aria-labelledby', `${rotulo.id} ${idDono}`);
  const linha = el('div', 'cf-campo-linha cl-modelo');
  linha.append(rotulo, campo);
  const abaixo = el('div', 'cl-abaixo');

  function pintar(): void {
    campo.replaceChildren(...[...opcoesDeModelo(conta.ia, lista, atual), [OUTRO, 'Outro…'] as const].map(([valor, texto]) => {
      const o = el('option', undefined, texto);
      o.value = valor;
      return o;
    }));
    campo.value = atual ?? '';
  }

  let pedidos = 0;
  /** Andando com as setas, cada passo grava: vale a resposta do último. */
  async function gravar(modelo: string | null): Promise<string | null> {
    const pedido = ++pedidos;
    let r;
    try { r = await window.api.contas.modelo(conta.id, modelo); } catch { r = { ok: false as const, erro: FALHA }; }
    if (r.ok) atual = r.dados.modelo;
    if (pedido !== pedidos) return null;
    if (!r.ok) return r.erro;
    pintar();
    avisar(`Modelo padrão: ${rotuloDoModelo(conta.ia, atual)}. Vale para os próximos terminais.`, 'info', id);
    return null;
  }
  function abrirOutro(): void {
    const outro = campoNaTela({
      id: `${id}-outro`, rotulo: 'Nome do modelo', valor: atual ?? '', sim: 'Salvar', conferir: erroDoModelo,
      gravar: (v) => gravar(v.trim()),
      aoFechar: () => { abaixo.replaceChildren(); pintar(); campo.focus(); },
    });
    abaixo.replaceChildren(outro.form);
    outro.focar();
  }
  campo.addEventListener('change', () => {
    if (campo.value === OUTRO) { abrirOutro(); return; }
    abaixo.replaceChildren();
    void gravar(campo.value || null).then((erro) => { if (erro !== null) { pintar(); avisar(erro, 'erro'); } });
  });
  pintar();
  return {
    linha, abaixo,
    definirLista(l) {
      lista = l;
      const aberto = abaixo.hasChildNodes();
      pintar();
      if (aberto) campo.value = OUTRO;
    },
  };
}
