// "Seu nome" em Configurações → Conta. Mesma regra e mesmo callback da tela de boas-vindas.
import { validarNome } from '../../shared/nome.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import type { ContextoBoasVindas } from './boas-vindas.ts';

function criarFormulario(nomeSalvo: string): { bloco: HTMLElement; form: HTMLFormElement; entrada: HTMLInputElement; mostrarErro: (msg: string) => void } {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-nome-t');
  const h3 = el('h3', 'cf-bloco-t', 'Seu nome');
  h3.id = 'cf-nome-t';
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const rotulo = el('label', undefined, 'Nome');
  rotulo.htmlFor = 'cf-nome';
  const entrada = el('input');
  entrada.id = 'cf-nome';
  entrada.type = 'text';
  entrada.maxLength = 40;
  entrada.autocomplete = 'name';
  entrada.value = nomeSalvo;
  const salvar = el('button', 'btn btn-primario', 'Salvar nome');
  salvar.type = 'submit';
  const linha = el('div', 'bv-linha');
  linha.append(entrada, salvar);
  const erro = el('p', 'bv-erro');
  erro.id = 'cf-nome-erro';
  erro.setAttribute('role', 'alert');
  form.append(rotulo, linha, erro);
  bloco.append(h3, el('p', 'tela-sub', 'Aparece na saudação, no menu lateral e como autor dos temas que você criar.'), form);

  const mostrarErro = (msg: string): void => {
    erro.textContent = msg;
    if (msg) { entrada.setAttribute('aria-invalid', 'true'); entrada.setAttribute('aria-describedby', 'cf-nome-erro'); }
    else { entrada.removeAttribute('aria-invalid'); entrada.removeAttribute('aria-describedby'); }
  };
  entrada.addEventListener('input', () => { if (erro.textContent) mostrarErro(''); });
  return { bloco, form, entrada, mostrarErro };
}

export function blocoNome(ctx: Pick<ContextoBoasVindas, 'nomeSalvo' | 'aoSalvarNome'>): HTMLElement {
  const { bloco, form, entrada, mostrarErro } = criarFormulario(ctx.nomeSalvo.trim());
  let salvando = false; // Enter ou clique duplo não grava (nem avisa) duas vezes
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (salvando) return;
    const r = validarNome(entrada.value);
    if (!r.ok) { mostrarErro(r.erro); entrada.focus(); return; }
    salvando = true;
    void (async () => {
      try {
        let res;
        try { res = await window.api.config.salvar('usuario.nome', r.nome); }
        catch { res = { ok: false as const, erro: 'Não foi possível salvar o nome.' }; }
        if (!res.ok) { mostrarErro(res.erro); return; }
        mostrarErro('');
        entrada.value = r.nome;
        ctx.aoSalvarNome(r.nome);
        avisar('Nome salvo.');
      } finally { salvando = false; }
    })();
  });
  return bloco;
}
