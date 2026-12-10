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
  // Duas caixas independentes; com as duas desmarcadas nada é medido.
  bloco.append(
    h2,
    caixaConsumo('cf-cpu-pastas', 'Mostrar consumo nas pastas do menu',
      'Uma faixa com a CPU no lugar do ícone da pasta; a RAM e cada terminal aparecem passando o mouse.',
      cpu.consumo().ligada, (v) => cpu.definirPastas(v)),
    caixaConsumo('cf-cpu', 'Mostrar consumo na barra de baixo',
      'CPU e RAM do computador, à direita; passando o mouse, a CPU de cada IA do projeto aberto.',
      cpu.estado().ligada, (v) => cpu.definir(v)),
  );
  return bloco;
}

function caixaConsumo(id: string, rotulo: string, texto: string, marcada: boolean, definir: (v: boolean) => Promise<string | null>): HTMLElement {
  const caixa = el('input');
  caixa.id = id;
  caixa.type = 'checkbox';
  caixa.checked = marcada;
  caixa.setAttribute('aria-describedby', `${id}-d`);
  caixa.addEventListener('change', () => {
    void definir(caixa.checked).then((erro) => { if (erro) avisar(erro, 'erro'); });
  });
  const opcao = el('label', 'cf-opcao');
  opcao.append(caixa, rotulo);
  const descricao = el('p', 'cf-opcao-d', texto);
  descricao.id = `${id}-d`;
  const grupo = el('div');
  grupo.append(opcao, descricao);
  return grupo;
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
