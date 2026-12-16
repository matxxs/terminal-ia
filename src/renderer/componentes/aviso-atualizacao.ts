// Os avisos da atualização automática no canto dos avisos: "Baixando atualização 42%" enquanto baixa e, no fim, o cartão
// "Atualização pronta" com "Mais tarde" e "Reiniciar agora". "Mais tarde" só fecha o cartão: a versão baixada continua
// em Configurações > Sobre. Reiniciar com terminais rodando pergunta antes.
import { ERRO_INSTALAR, perguntaReiniciar, textoProgresso, type SituacaoAtualizacao } from '../../shared/atualizacao.ts';
import { quantosPendentes } from '../arquivos/edicoes.ts';
import type { LojaAtualizacao } from '../atualizacao-estado.ts';
import { avisar } from './avisos.ts';
import { confirmar } from './confirmar.ts';
import { botao, el } from './dom.ts';

let instalando = false;

/** "Reiniciar agora", do cartão e de Sobre. Com terminais rodando, a mesma pergunta antes; depois o app fecha sozinho. */
export async function reiniciarAgora(): Promise<void> {
  if (instalando) return;
  instalando = true;
  try {
    const pedir = async (confirmado: boolean) => {
      try { return await window.api.atualizacao.instalar(confirmado, quantosPendentes()); } catch { return { ok: false as const, erro: ERRO_INSTALAR }; }
    };
    let r = await pedir(false);
    if (r.ok && 'terminaisVivos' in r.dados) {
      const p = perguntaReiniciar(r.dados.terminaisVivos);
      if (!(await confirmar({ titulo: p.titulo, texto: p.texto, sim: 'Reiniciar agora', nao: 'Cancelar' }))) return;
      r = await pedir(true);
    }
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    if ('segurado' in r.dados) return; // outra pergunta da saída (arquivos não salvos) está na tela e instala depois
    avisar('Instalando a atualização. O Terminal IA fecha e abre de novo sozinho.');
  } finally {
    instalando = false;
  }
}

/** Liga os avisos à situação da atualização, uma vez ao abrir a página. */
export function ligarAvisoAtualizacao(loja: LojaAtualizacao): void {
  let progresso: HTMLElement | null = null;
  let cartao: HTMLElement | null = null;

  const tirar = (e: HTMLElement | null): null => {
    if (e?.contains(document.activeElement)) document.getElementById('principal')?.focus();
    e?.remove();
    return null;
  };

  function mostrarProgresso(s: Extract<SituacaoAtualizacao, { fase: 'baixando' }>): void {
    if (!progresso) {
      // O número muda a cada ponto: fora do leitor de tela, que ouve uma vez só que começou (e o fim, no cartão).
      progresso = el('div', 'aviso av-progresso');
      progresso.setAttribute('aria-hidden', 'true');
      document.getElementById('avisos')?.append(progresso);
      avisar(`Baixando a atualização para a versão ${s.versao}.`, 'fala');
    }
    progresso.textContent = textoProgresso(s.percentual);
  }

  function mostrarPronta(versao: string): void {
    cartao = tirar(cartao);
    const c = el('section', 'aviso av-pronta');
    c.setAttribute('aria-labelledby', 'av-pronta-t');
    const t = el('p', 'av-pronta-t', 'Atualização pronta');
    t.id = 'av-pronta-t';
    const acoes = el('div', 'av-acoes');
    acoes.append(
      botao('btn', 'Mais tarde', () => { cartao = tirar(cartao); }),
      botao('btn btn-primario', 'Reiniciar agora', () => { void reiniciarAgora(); }),
    );
    c.append(t, el('p', undefined, `Versão ${versao}. Ao reiniciar, o Terminal IA fecha, instala e abre de novo.`), acoes);
    document.getElementById('avisos')?.append(c);
    cartao = c;
  }

  loja.aoMudar((antes, agora) => {
    if (agora.fase === 'baixando') mostrarProgresso(agora); else progresso = tirar(progresso);
    if (agora.fase === 'pronta' && !(antes?.fase === 'pronta' && antes.versao === agora.versao)) mostrarPronta(agora.versao);
  });
}
