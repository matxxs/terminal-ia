// Um campo de texto que abre na própria tela "CLIs e modelos" (nome da conta, modelo digitado): o erro aparece embaixo, e o que foi
// digitado fica até gravar ou cancelar.
import { botao, el } from '../componentes/dom.ts';
import { umPorVez } from '../componentes/gravacao.ts';

export interface OpcoesCampo {
  id: string;
  rotulo: string;
  valor: string;
  sim: string;
  /** O que falta no que foi digitado; null: pode gravar. */
  conferir: (valor: string) => string | null;
  /** A mensagem da falha; null: gravou. */
  gravar: (valor: string) => Promise<string | null>;
  /** Gravou, ou a pessoa desistiu (Cancelar ou Esc). Quem abriu tira o campo da tela e cuida do foco. */
  aoFechar: () => void;
}

export function campoNaTela(o: OpcoesCampo): { form: HTMLFormElement; focar: () => void } {
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const rotulo = el('label', undefined, o.rotulo);
  rotulo.htmlFor = o.id;
  const entrada = el('input');
  entrada.id = o.id;
  entrada.type = 'text';
  entrada.maxLength = 200; // bem mais do que vale: quem cola um texto longo vê o motivo, e não um nome cortado
  entrada.autocomplete = 'off';
  entrada.spellcheck = false;
  entrada.value = o.valor;
  const sim = el('button', 'btn btn-primario', o.sim);
  sim.type = 'submit';
  const linha = el('div', 'bv-linha');
  linha.append(entrada, sim, botao('btn', 'Cancelar', o.aoFechar));
  const erro = el('p', 'bv-erro');
  erro.id = `${o.id}-erro`;
  erro.setAttribute('role', 'alert');
  form.append(rotulo, linha, erro);

  const mostrarErro = (msg: string): void => {
    erro.textContent = msg;
    if (msg) { entrada.setAttribute('aria-invalid', 'true'); entrada.setAttribute('aria-describedby', erro.id); }
    else { entrada.removeAttribute('aria-invalid'); entrada.removeAttribute('aria-describedby'); }
  };
  entrada.addEventListener('input', () => { if (erro.textContent) mostrarErro(''); });
  form.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.isComposing) return;
    ev.preventDefault();
    o.aoFechar();
  });
  const gravando = umPorVez(); // Enter ou clique duplo não grava duas vezes
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void gravando(async () => {
      const motivo = o.conferir(entrada.value) ?? await o.gravar(entrada.value);
      if (motivo === null) { o.aoFechar(); return; }
      mostrarErro(motivo);
      entrada.focus();
    });
  });
  return { form, focar: () => { entrada.focus(); entrada.select(); } };
}
