import { validarNome } from '../../shared/nome.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { cpu } from '../cpu-estado.ts';
import { opcaoPaineis } from '../opcao-paineis.ts';
import type { ContextoBoasVindas } from './boas-vindas.ts';
import { blocoIaDoChat } from './ia-do-chat.ts';

export type ContextoConfiguracoes = Pick<ContextoBoasVindas, 'nomeSalvo' | 'aoSalvarNome'> & {
  ladoALado: boolean;
  /** Muda na hora; se não gravar, quem chama avisa, e vale até fechar o app. */
  aoMudarLadoALado: (ligada: boolean) => void;
};

export function montarConfiguracoes(raiz: HTMLElement, ctx: ContextoConfiguracoes): void {
  const secao = el('section', 'cf');
  secao.setAttribute('aria-labelledby', 'cf-titulo');
  const h1 = el('h1', undefined, 'Configurações');
  h1.id = 'cf-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h1, el('p', 'tela-sub', 'Ajuste o app do seu jeito. Tudo fica guardado neste computador.'));
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos);
  secao.append(cabeca, blocoNome(ctx), blocoTerminais(ctx), blocoIaDoChat());
  raiz.replaceChildren(secao);
}

function opcao(id: string, rotulo: string, descricao: string, ligada: boolean, aoMudar: (caixa: HTMLInputElement) => void): HTMLElement {
  const caixa = el('input');
  caixa.id = id;
  caixa.type = 'checkbox';
  caixa.checked = ligada;
  caixa.setAttribute('aria-describedby', `${id}-d`);
  caixa.addEventListener('change', () => { aoMudar(caixa); });
  const linha = el('label', 'cf-opcao');
  linha.append(caixa, rotulo);
  const d = el('p', 'cf-opcao-d', descricao);
  d.id = `${id}-d`;
  const grupo = el('div');
  grupo.append(linha, d);
  return grupo;
}

function blocoTerminais(ctx: ContextoConfiguracoes): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-terminais-t');
  const h2 = el('h2', 'cf-bloco-t', 'Terminais');
  h2.id = 'cf-terminais-t';
  bloco.append(
    h2,
    opcao('cf-cpu', 'Mostrar consumo de CPU dos terminais', 'Aparece na barra de baixo da tela de terminais.', cpu.estado().ligada, (caixa) => {
      void cpu.definir(caixa.checked).then((erro) => { if (erro) avisar(erro, 'erro'); });
    }),
    opcao('cf-paineis', 'Abrir painéis dos subagentes do Claude', 'Vale para os próximos terminais do Claude que você abrir.', opcaoPaineis.ligada(), (caixa) => {
      void opcaoPaineis.definir(caixa.checked).then((erro) => {
        caixa.checked = opcaoPaineis.ligada(); // sem gravar, o próximo Claude abriria como antes
        if (erro) avisar(erro, 'erro');
      });
    }),
    opcao('cf-lados', 'Mostrar dois projetos lado a lado', 'Na tela de terminais, clique em outro projeto no menu para abrir ao lado.', ctx.ladoALado, (caixa) => {
      ctx.aoMudarLadoALado(caixa.checked);
    }),
  );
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
