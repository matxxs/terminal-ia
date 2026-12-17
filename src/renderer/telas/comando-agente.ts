// "Conflito de git" em Configurações → Parâmetros: o comando que vai na frente do pedido de "Corrigir com agente" (ex.:
// /altis-git-merge). Bloco inteiro e independente, como o da IA do Chat. A regra é a de shared/git.ts; o main confere de novo.
import { CHAVE_COMANDO_AGENTE, MAX_COMANDO_AGENTE, comandoDoAgente, erroDoComandoAgente } from '../../shared/git.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';

const AJUDA = 'Vazio: o pedido padrão vai para a IA do Chat. Preenchido (ex.: /altis-git-merge): o comando vai na frente do pedido.';

function criarFormulario(): { bloco: HTMLElement; form: HTMLFormElement; entrada: HTMLInputElement; mostrarErro: (msg: string) => void } {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-agente-t');
  const h3 = el('h3', 'cf-bloco-t', 'Conflito de git');
  h3.id = 'cf-agente-t';
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const rotulo = el('label', undefined, 'Comando do agente de conflito');
  rotulo.htmlFor = 'cf-comando-agente';
  const entrada = el('input');
  entrada.id = 'cf-comando-agente';
  entrada.type = 'text';
  entrada.maxLength = MAX_COMANDO_AGENTE;
  entrada.placeholder = '/altis-git-merge';
  entrada.spellcheck = false;
  entrada.autocomplete = 'off';
  const ajuda = el('p', 'tela-sub cf-comando-agente-ajuda', AJUDA);
  ajuda.id = 'cf-comando-agente-d';
  const salvar = el('button', 'btn btn-primario cf-comando-agente-salvar', 'Salvar comando');
  salvar.type = 'submit';
  const linha = el('div', 'bv-linha');
  linha.append(entrada, salvar);
  const erro = el('p', 'bv-erro');
  erro.id = 'cf-comando-agente-erro';
  erro.setAttribute('role', 'alert');
  form.append(rotulo, linha, ajuda, erro);
  bloco.append(h3, form);

  const descrever = (comErro: boolean): void => {
    entrada.setAttribute('aria-describedby', comErro ? 'cf-comando-agente-d cf-comando-agente-erro' : 'cf-comando-agente-d');
    if (comErro) entrada.setAttribute('aria-invalid', 'true'); else entrada.removeAttribute('aria-invalid');
  };
  const mostrarErro = (msg: string): void => { if (erro.textContent !== msg) erro.textContent = msg; descrever(msg !== ''); };
  descrever(false);
  return { bloco, form, entrada, mostrarErro };
}

export function blocoComandoAgente(): HTMLElement {
  const { bloco, form, entrada, mostrarErro } = criarFormulario();
  void window.api.config.obter<unknown>(CHAVE_COMANDO_AGENTE, '').then(
    (v) => { if (entrada.value === '') entrada.value = comandoDoAgente(v); },
    () => {},
  );

  entrada.addEventListener('input', () => { mostrarErro(erroDoComandoAgente(entrada.value) ?? ''); });
  let salvando = false; // Enter ou clique duplo não grava (nem avisa) duas vezes
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (salvando) return;
    const motivo = erroDoComandoAgente(entrada.value);
    if (motivo) { mostrarErro(motivo); entrada.focus(); return; }
    const comando = entrada.value.trim();
    salvando = true;
    void (async () => {
      try {
        let res;
        try { res = await window.api.config.salvar(CHAVE_COMANDO_AGENTE, comando); }
        catch { res = { ok: false as const, erro: 'Não foi possível salvar o comando.' }; }
        if (!res.ok) { mostrarErro(res.erro); return; }
        mostrarErro('');
        entrada.value = comando;
        avisar(comando ? 'Comando do agente salvo.' : 'Sem comando: vale o pedido padrão.');
      } finally { salvando = false; }
    })();
  });
  return bloco;
}
