import { validarNome } from '../../shared/nome.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { cpu } from '../cpu-estado.ts';
import type { ContextoBoasVindas } from './boas-vindas.ts';

export type ContextoConfiguracoes = Pick<ContextoBoasVindas, 'nomeSalvo' | 'aoSalvarNome'>;

export function montarConfiguracoes(raiz: HTMLElement, ctx: ContextoConfiguracoes): void {
  const secao = el('section', 'cf');
  secao.setAttribute('aria-labelledby', 'cf-titulo');
  const h1 = el('h1', undefined, 'Configurações');
  h1.id = 'cf-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h1, el('p', 'tela-sub', 'Ajuste o app do seu jeito. Tudo fica guardado neste computador.'));
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos);
  secao.append(cabeca, blocoNome(ctx), blocoTerminais());
  raiz.replaceChildren(secao);
}

function blocoTerminais(): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-terminais-t');
  const h2 = el('h2', 'cf-bloco-t', 'Terminais');
  h2.id = 'cf-terminais-t';
  const caixa = el('input');
  caixa.id = 'cf-cpu';
  caixa.type = 'checkbox';
  caixa.checked = cpu.estado().ligada;
  caixa.setAttribute('aria-describedby', 'cf-cpu-d');
  caixa.addEventListener('change', () => {
    void cpu.definir(caixa.checked).then((erro) => { if (erro) avisar(erro, 'erro'); });
  });
  const opcao = el('label', 'cf-opcao');
  opcao.append(caixa, 'Mostrar consumo de CPU dos terminais');
  const descricao = el('p', 'cf-opcao-d', 'Aparece na barra de baixo da tela de terminais.');
  descricao.id = 'cf-cpu-d';
  const grupo = el('div');
  grupo.append(opcao, descricao);
  bloco.append(h2, grupo);
  return bloco;
}

// Mesma regra e mesmo callback da tela de boas-vindas.
function blocoNome(ctx: ContextoConfiguracoes): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-nome-t');
  const h2 = el('h2', 'cf-bloco-t', 'Seu nome');
  h2.id = 'cf-nome-t';
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const rotulo = el('label', undefined, 'Nome');
  rotulo.htmlFor = 'cf-nome';
  const entrada = el('input');
  entrada.id = 'cf-nome';
  entrada.type = 'text';
  entrada.maxLength = 40;
  entrada.autocomplete = 'name';
  entrada.value = ctx.nomeSalvo.trim();
  const salvar = el('button', 'btn btn-primario', 'Salvar nome');
  salvar.type = 'submit';
  const linha = el('div', 'bv-linha');
  linha.append(entrada, salvar);
  const erro = el('p', 'bv-erro');
  erro.id = 'cf-nome-erro';
  erro.setAttribute('role', 'alert');
  form.append(rotulo, linha, erro);
  bloco.append(h2, el('p', 'tela-sub', 'Aparece na saudação, no menu lateral e como autor dos temas que você criar.'), form);

  const mostrarErro = (msg: string): void => {
    erro.textContent = msg;
    if (msg) { entrada.setAttribute('aria-invalid', 'true'); entrada.setAttribute('aria-describedby', 'cf-nome-erro'); }
    else { entrada.removeAttribute('aria-invalid'); entrada.removeAttribute('aria-describedby'); }
  };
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
  entrada.addEventListener('input', () => { if (erro.textContent) mostrarErro(''); });
  return bloco;
}
