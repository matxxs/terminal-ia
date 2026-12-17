// O git de uma tela de terminais: o botão Commit da barra (com o número de arquivos mudados), o painel Commit, o ramo no
// rodapé e o menu do ramo. Aqui fica o estado do repositório e o caminho de cada ação: perguntar antes de enviar, de
// publicar e de juntar com o servidor; mostrar o erro do git resumido, com o texto dele logo abaixo. Quem fala com o git é
// o main (src/main/git/): nada aqui monta comando. O painel Commit divide o lugar com o painel Arquivos (arquivos-tela.ts).
import type { TerminalReg } from '../../main/db.ts';
import type { Resp } from '../../shared/api.ts';
import { NOME_IA } from '../../shared/chat.ts';
import { CHAVE_COMANDO_AGENTE, comandoDoAgente, nomeDeRefAceito, type ArquivoConflito, type EstadoGit, type EstadoRepo, type Feito, type OperacaoDeRede } from '../../shared/git.ts';
import { salvarAntesDoCommit } from '../arquivos/edicoes.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { el } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import {
  contasDoRamo, escolhaDoConflito, PERGUNTA_JUNTAR, perguntaEnviar, perguntaPublicar, remotoPadrao, rotuloDoBotao, rotuloDoRamo, textoDoRamo,
} from './commit-logica.ts';
import { ICONE_RAMO } from './commit-topo.ts';
import type { NomesConflito } from './conflito-logica.ts';
import { escolherDaLista, escolherLado, montarMenuRamo, mostrarAtencao, mostrarErroGit, pedirNomeRamo, type AcoesRamo } from './menu-ramo.ts';
import { montarPainelCommit, type PainelCommit } from './painel-commit.ts';

/** O botão: um círculo cortado por uma linha (o commit no meio do histórico). */
const ICONE_COMMIT = 'M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM3 12h5.5M15.5 12H21';
/** Abrir o painel busca novidades no servidor, no máximo uma vez neste tempo (o botão busca quando se quer). */
const BUSCA_MINIMA_MS = 60_000;
const ESPERA_RELER_MS = 400;
const ESPERA_TERMINAL_MS = 1500;
const AGUARDE = 'Aguarde: o git ainda está trabalhando.';

export interface GanchosGit {
  projetoId: number;
  prefixo: string;
  /** A pré-visualização (um clique) ou a aba fixa, que edita (`fixa`: clique duplo ou Enter); `focar`: o foco vai para o texto. */
  abrirArquivo(caminho: string, fixa: boolean, focar: boolean): void;
  /** O X do painel (abrir: false) e a junção que parou (abrir: true, para a pessoa ver os conflitos). */
  alternarPainel(abrir: boolean, teclado: boolean): void;
  /** O terminal da IA aberto por "Corrigir com agente": entra como aba e fica à vista. */
  abrirTerminal(reg: TerminalReg): void;
  /** O estado mudou: o botão só aparece num repositório, e as abas com conflito se redesenham. */
  aoMudar(e: EstadoRepo | null, antes: EstadoRepo | null): void;
}

export interface GitDaTela {
  botao: HTMLButtonElement;
  painel: PainelCommit;
  /** O ramo no rodapé: o botão que abre o menu do ramo. */
  rodape: HTMLElement;
  /** O menu do ramo do rodapé. Fica fora do rodapé, para o texto do rodapé ser só o que se vê nele; o popover se
   *  prende ao botão e segue logo depois dele no Tab, onde quer que esteja no DOM. */
  menuRodape: HTMLElement;
  estado(): EstadoRepo | null;
  /** Lê o estado de novo; sem `logo`, espera um pouco, e várias mudanças juntas fazem uma leitura. */
  reler(logo?: boolean): void;
  /** O painel abriu: relê e busca novidades no servidor. */
  aoAbrir(): void;
  /** Numa junção parada, os nomes dos dois lados do arquivo com conflito; null: ele não está em conflito. */
  nomesDoConflito(caminho: string): NomesConflito | null;
  /** A tela do projeto foi guardada (telas/lados.ts): nada é lido até ela voltar, e ao voltar lê na hora. */
  pausar(v: boolean): void;
  destruir(): void;
}

type Chamada<T> = () => Promise<Resp<T>>;

/** O botão Commit da barra, com o número de arquivos mudados no canto. Escondido até se saber que a pasta é de um repositório. */
function montarBotaoCommit(): { el: HTMLButtonElement; pintar(git: EstadoGit | null): void } {
  const btn = botao('btn-icone tt-commit', '', ICONE_COMMIT);
  btn.title = 'Commit';
  btn.setAttribute('aria-label', 'Commit');
  btn.setAttribute('aria-pressed', 'false');
  btn.hidden = true;
  const selo = el('span', 'tt-selo');
  selo.setAttribute('aria-hidden', 'true'); // o número está no nome do botão
  selo.hidden = true;
  btn.append(selo);
  return {
    el: btn,
    pintar(git) {
      btn.hidden = git === null;
      const n = git?.mudancas.length ?? 0;
      selo.textContent = n > 99 ? '99+' : String(n);
      selo.hidden = n === 0;
      btn.setAttribute('aria-label', git?.cortado ? `Commit, mais de ${n.toLocaleString('pt-BR')} arquivos mudados` : rotuloDoBotao(n));
    },
  };
}

/** O ramo no rodapé: o botão com o nome e as contas, e o menu do ramo, que abre para cima. */
function montarRamoDoRodape(acoes: AcoesRamo, id: string): { el: HTMLElement; menu: HTMLElement; pintar(git: EstadoGit | null): void } {
  const rodape = el('span', 'tt-ramo-lugar');
  rodape.hidden = true;
  const btnRamo = botao('tt-ramo', '', ICONE_RAMO);
  const textoRamo = el('span', 'tt-ramo-texto');
  btnRamo.append(textoRamo);
  rodape.append(btnRamo);
  return {
    el: rodape,
    menu: montarMenuRamo(btnRamo, acoes, id, true),
    pintar(git) {
      rodape.hidden = git === null;
      if (!git) return;
      textoRamo.textContent = textoDoRamo(git);
      btnRamo.setAttribute('aria-label', rotuloDoRamo(git));
      btnRamo.title = git.juncao ? `${textoDoRamo(git)}: junção parada` : `${textoDoRamo(git)}: ${contasDoRamo(git)}`;
    },
  };
}

export function montarGit(g: GanchosGit): GitDaTela {
  const api = window.api;
  const id = g.projetoId;
  let estado: EstadoRepo | null = null;
  let vivo = true;
  let ocupado = false;
  let rede: OperacaoDeRede | null = null; // o que está na rede e dá para cancelar
  let versao = 0; // muda a cada estado que chega de uma ação: a leitura começada antes dela é velha
  let lendo = false;
  let deNovo = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ultimaBusca = 0;
  let buscarAoLer = false;
  let erroDeLer: string | null = null; // o erro de ler o estado que o painel já mostrou: não se repete a cada releitura
  let pausado = false;

  const estadoGit = (): EstadoGit | null => (estado?.repositorio ? estado : null);

  // ---------- o botão da barra e o ramo no rodapé ----------
  const botaoCommit = montarBotaoCommit();
  const acoesRamo: AcoesRamo = {
    estado: estadoGit,
    puxar: () => { void puxar(); },
    enviar: () => { void enviar(); },
    rede: () => rede,
    cancelarRede,
    trocar: () => { void trocar(); },
    criar: () => { void criar(); },
    juntar: () => { void juntar(); },
  };
  const rodape = montarRamoDoRodape(acoesRamo, `${g.prefixo}-menu-ramo-rodape`);

  const painel = montarPainelCommit({
    prefixo: g.prefixo,
    acoes: {
      abrirArquivo: g.abrirArquivo,
      fechar: (teclado) => { g.alternarPainel(false, teclado); },
      buscar: () => { void buscar(false); },
      puxar: () => { void puxar(); },
      enviar: () => { void enviar(); },
      cancelarRede,
      commit: fazerCommit,
      sugerir: pedirSugestao,
      cancelarSugestao: () => { api.git.cancelarSugestao(id).catch(() => {}); },
      resolver: () => { void resolver(); },
      desfazer: () => { void desfazer(); },
      concluir: () => {
        void fazer('Concluindo a junção…', 'Concluir a junção', async () => (await salvarAntesDoCommit(id, 'juncao')) ?? api.git.concluirJuncao(id));
      },
      escolher: (c) => { void escolher(c); },
    },
  });
  painel.botaoRamo.after(montarMenuRamo(painel.botaoRamo, acoesRamo, `${g.prefixo}-menu-ramo`, false));

  // ---------- estado ----------
  function aplicar(e: EstadoRepo | null): void {
    const antes = estado;
    estado = e;
    const git = estadoGit();
    botaoCommit.pintar(git);
    rodape.pintar(git);
    painel.pintar(git);
    if (erroDeLer !== null) limparErro(); // o estado chegou
    if (git?.juncao && !(antes?.repositorio && antes.juncao)) lerAgente();
    g.aoMudar(e, antes);
  }
  /** Não deu para ler: o botão aparece (o painel é onde se vê o porquê) e o que está à vista pode ser velho. */
  function falhouAoLer(texto: string, detalhe?: string): void {
    if (estado === null) botaoCommit.el.hidden = false; // sem saber se é do git; a pasta que não é continua sem ele
    if (!painel.aberto()) return;
    const qual = `${texto}\n${detalhe ?? ''}`;
    if (qual === erroDeLer || (erroDeLer === null && painel.temErro())) return; // já visto, ou há o erro de uma ação
    erroDeLer = qual;
    painel.mostrarErro(texto, detalhe);
  }
  async function ler(): Promise<void> {
    if (lendo) { deNovo = true; return; }
    lendo = true;
    const v = versao;
    let r: Resp<EstadoRepo>;
    try { r = await api.git.estado(id); } catch { r = { ok: false, erro: 'Não foi possível ler o estado do git.' }; }
    lendo = false;
    if (!vivo) return;
    if (v === versao) { if (r.ok) aplicar(r.dados); else falhouAoLer(r.erro, r.detalhe); }
    if (deNovo) { deNovo = false; if (!pausado) void ler(); return; }
    if (r.ok && buscarAoLer && painel.aberto() && estadoGit()?.temRemoto) { buscarAoLer = false; void buscar(true); }
  }
  function reler(logo = false): void {
    clearTimeout(timer);
    if (pausado) return;
    if (logo) void ler(); else timer = setTimeout(() => { void ler(); }, ESPERA_RELER_MS);
  }
  function lerAgente(): void {
    const ia = api.chatIa.ler().then((r) => (r.ok ? NOME_IA[r.dados.escolhida] : null), () => null);
    const cmd = api.config.obter<unknown>(CHAVE_COMANDO_AGENTE, '').then(comandoDoAgente, () => '');
    void Promise.all([ia, cmd]).then(([nome, comando]) => { if (vivo) painel.definirAgente(nome, comando); });
  }

  // ---------- ações ----------
  /** Situação da ação: no painel, quando à vista; fora dele, só o fim, num aviso. */
  function situacao(texto: string, fim: boolean): void {
    if (painel.aberto()) painel.situacao(texto);
    else if (fim && texto) avisar(texto);
  }
  function erro(titulo: string, texto: string, detalhe?: string): void {
    if (!painel.aberto()) { mostrarErroGit(titulo, texto, detalhe); return; }
    erroDeLer = null;
    painel.mostrarErro(texto, detalhe);
  }
  /** Uma ação começou: o erro de antes não fica junto dela. */
  function limparErro(): void { erroDeLer = null; painel.mostrarErro(null); }
  /** Uma ação por vez: o estado de depois dela vale mais que qualquer leitura começada antes. */
  async function fazer<T extends Feito>(andamento: string, titulo: string, chamada: Chamada<T>, quieto = false): Promise<T | null> {
    if (ocupado) { if (!quieto) situacao(AGUARDE, true); return null; }
    ocupado = true;
    painel.ocupado(true);
    limparErro();
    situacao(andamento, false);
    let r: Resp<T>;
    try { r = await chamada(); } catch { r = { ok: false, erro: 'Não foi possível falar com o git.' }; }
    ocupado = false;
    if (!vivo) return null;
    painel.ocupado(false);
    situacao('', false);
    if (!r.ok && r.codigo === 'cancelado') { // a pessoa cancelou: não é um erro
      if (r.erro) { situacao(r.erro, true); reler(true); } // parado na rede: o envio pode ter chegado no último instante
      return null;
    }
    if (!r.ok) { if (!quieto) erro(titulo, r.erro, r.detalhe); return null; }
    versao++;
    aplicar(r.dados.estado);
    // O aviso que pede leitura (um commit ficou para trás) vai numa janela; o comum, na linha de situação.
    if (r.dados.aviso && r.dados.atencao) mostrarAtencao(titulo, r.dados.aviso);
    else if (r.dados.aviso) situacao(r.dados.aviso, true);
    return r.dados;
  }
  /** A junção parou com conflito: o painel aparece, para a pessoa ver o que fazer. */
  function seParou(): void { if (estadoGit()?.juncao) g.alternarPainel(true, false); }

  async function fazerCommit(mensagem: string, caminhos: string[], enviarDepois: boolean): Promise<boolean> {
    const r = await fazer('Fazendo o commit…', 'Commit', async () => (await salvarAntesDoCommit(id, 'commit')) ?? api.git.commit(id, mensagem, caminhos));
    if (!r) return false;
    if (enviarDepois) void enviar();
    return true;
  }
  async function pedirSugestao(caminhos: string[]): Promise<{ mensagem: string; ia: string } | null> {
    let r: Resp<{ ia: 'claude' | 'codex'; mensagem: string }>;
    limparErro(); // o erro da sugestão de antes não fica junto da nova
    try { r = await api.git.sugerir(id, caminhos); } catch { r = { ok: false, erro: 'Não foi possível pedir a sugestão à IA.' }; }
    if (!vivo) return null;
    if (!r.ok && r.codigo === 'cancelado') { situacao('Sugestão parada.', true); return null; }
    if (!r.ok) { erro('Sugerir a mensagem', r.erro, r.detalhe); return null; }
    return { mensagem: r.dados.mensagem, ia: NOME_IA[r.dados.ia] };
  }
  async function buscar(auto: boolean): Promise<void> {
    ultimaBusca = Date.now();
    const r = await fazer('Buscando novidades…', 'Buscar novidades', async () => {
      const b = await api.git.buscar(id);
      return b.ok ? { ok: true as const, dados: { estado: b.dados, aviso: null } } : b;
    }, auto);
    const e = estadoGit();
    if (r && e && !auto) situacao(contasDoRamo(e), true);
  }
  function cancelarRede(): void {
    if (rede === null) return; // acabou antes do clique (no menu do ramo, que fica como abriu)
    situacao('Cancelando…', false); // até uns 2 segundos: o git limpa o que é dele antes de sair
    api.git.cancelar(id).catch(() => {});
  }
  async function puxar(): Promise<void> {
    const r = await fazer('Puxando…', 'Puxar', () => api.git.puxar(id, false));
    if (!r?.divergiu) return;
    const servidor = estadoGit()?.servidor ?? 'o servidor';
    const sim = await confirmar({
      titulo: 'Juntar com o servidor',
      texto: [PERGUNTA_JUNTAR, `Os commits de ${servidor} e os seus ficam juntos num commit de junção. Se as mesmas linhas mudaram dos dois lados, a junção para e o painel Commit mostra os conflitos.`],
      sim: 'Juntar', nao: 'Agora não',
    });
    if (!sim || !vivo) return;
    if (await fazer('Juntando com o servidor…', 'Juntar com o servidor', () => api.git.puxar(id, true))) seParou();
  }
  async function enviar(): Promise<void> {
    const e = estadoGit();
    if (!e) return;
    if (!e.servidor) {
      if (!e.temRemoto) { erro('Publicar o ramo', 'Este projeto não tem servidor (remote) para onde enviar.'); return; }
      if (e.ramo === null) { erro('Publicar o ramo', 'Você está fora de um ramo. Troque para um ramo antes de publicar.'); return; }
      // Sem "origin" e com mais de um servidor, a pessoa escolhe; a escolha (ou a confirmação) diz o nome dele.
      let remoto = remotoPadrao(e.remotos);
      if (remoto === null) {
        remoto = await escolherDaLista({
          titulo: 'Publicar o ramo', sim: 'Publicar', opcoes: e.remotos.map((v) => ({ valor: v, rotulo: v })),
          texto: `O projeto tem ${e.remotos.length} servidores e nenhum se chama origin. Em qual publicar o ramo ${e.ramo}?`,
        });
      } else if (!await confirmar({ titulo: 'Publicar o ramo', texto: perguntaPublicar(e.ramo, remoto), sim: 'Publicar', nao: 'Cancelar' })) return;
      if (!remoto || !vivo) return;
      const escolhido = remoto;
      await fazer('Publicando o ramo…', 'Publicar o ramo', () => api.git.publicar(id, escolhido));
      return;
    }
    if (e.enviar === 0) { situacao('Nada para enviar: o servidor já tem todos os seus commits.', true); return; }
    if (!await confirmar({ titulo: 'Enviar', texto: perguntaEnviar(e.enviar, e.servidor), sim: 'Enviar', nao: 'Cancelar' })) return;
    await fazer('Enviando…', 'Enviar', () => api.git.enviar(id));
  }
  async function ramos(titulo: string): Promise<Awaited<ReturnType<typeof api.git.ramos>> & { ok: true } | null> {
    let r: Awaited<ReturnType<typeof api.git.ramos>>;
    try { r = await api.git.ramos(id); } catch { r = { ok: false, erro: 'Não foi possível ler os ramos.' }; }
    if (!vivo) return null;
    if (!r.ok) { erro(titulo, r.erro, r.detalhe); return null; }
    return r;
  }
  /** Trocar e juntar com mudanças sem commit: o git poderia misturar ou perder o que não está num commit. */
  function semMudancas(titulo: string, oQue: string): boolean {
    if ((estadoGit()?.mudancas.length ?? 0) === 0) return true;
    erro(titulo, `Há mudanças sem commit. Faça o commit delas antes de ${oQue}.`);
    return false;
  }
  async function trocar(): Promise<void> {
    if (!semMudancas('Trocar de ramo', 'trocar de ramo')) return;
    const r = await ramos('Trocar de ramo');
    if (!r) return;
    const { atual, locais, soNoServidor } = r.dados;
    const opcoes = [...locais.filter((x) => x !== atual).map((v) => ({ valor: v, rotulo: v })), ...soNoServidor.map((v) => ({ valor: v, rotulo: `${v} (só no servidor)` }))];
    if (opcoes.length === 0) { situacao('Não há outro ramo para trocar. Crie um em "Criar ramo…".', true); return; }
    const escolha = await escolherDaLista({
      titulo: 'Trocar de ramo', sim: 'Trocar', opcoes,
      texto: `Agora em ${atual ?? 'nenhum ramo'}. Os arquivos do projeto passam a ser os do ramo escolhido.`,
    });
    if (escolha && vivo) await fazer('Trocando de ramo…', 'Trocar de ramo', () => api.git.trocar(id, escolha));
  }
  async function criar(): Promise<void> {
    const nome = await pedirNomeRamo(estadoGit()?.ramo ?? null);
    if (!nome || !vivo) return;
    if (!nomeDeRefAceito(nome)) { erro('Criar ramo', 'Esse nome não serve para ramo: sem espaços, sem "\\" e sem começar com "-".'); return; }
    await fazer('Criando o ramo…', 'Criar ramo', () => api.git.criarRamo(id, nome));
  }
  async function juntar(): Promise<void> {
    const atualAgora = estadoGit()?.ramo ?? null;
    if (atualAgora === null) return;
    if (!semMudancas('Juntar outro ramo', 'juntar outro ramo')) return;
    const r = await ramos('Juntar outro ramo');
    if (!r) return;
    const { atual, locais, remotos } = r.dados;
    const opcoes = [...locais.filter((x) => x !== atual).map((v) => ({ valor: v, rotulo: v })), ...remotos.map((v) => ({ valor: v, rotulo: `${v} (do servidor)` }))];
    if (opcoes.length === 0) { situacao('Não há outro ramo para juntar.', true); return; }
    const escolha = await escolherDaLista({
      titulo: `Juntar outro ramo em ${atual ?? atualAgora}`, sim: 'Juntar', opcoes,
      texto: `O que o ramo escolhido tem e ${atual ?? atualAgora} não tem entra em ${atual ?? atualAgora}. Se as mesmas linhas mudaram dos dois lados, a junção para e o painel Commit mostra os conflitos.`,
    });
    if (!escolha || !vivo) return;
    if (await fazer('Juntando…', 'Juntar outro ramo', () => api.git.juntar(id, escolha))) seParou();
  }
  async function desfazer(): Promise<void> {
    const sim = await confirmar({
      titulo: 'Desfazer a junção',
      texto: ['Os arquivos voltam a como estavam antes da junção, e o ramo que chegava continua como está.', 'O que você ou a IA já resolveu nos arquivos com conflito se perde.'],
      sim: 'Desfazer a junção', nao: 'Continuar a junção',
    });
    if (sim && vivo) await fazer('Desfazendo a junção…', 'Desfazer a junção', () => api.git.desfazerJuncao(id));
  }
  /** Conflito que não é de texto: os dois lados (ou manter e apagar) com o nome de cada ramo, e Cancelar. */
  async function escolher(c: ArquivoConflito): Promise<void> {
    const e = estadoGit();
    if (!e?.juncao) return;
    const p = escolhaDoConflito(c, e.ramo ?? 'seu ramo', e.juncao.chega);
    if (!p) return;
    const valor = await escolherLado({ titulo: `Conflito em ${c.caminho}`, texto: p.texto, opcoes: p.opcoes });
    if (!valor || !vivo) return;
    await fazer('Aplicando a escolha…', 'Escolher o que fica', () => api.git.escolher(id, c.caminho, valor));
  }
  /** Um agente por vez, com a trava das outras ações: dois ao mesmo tempo mexeriam nos mesmos conflitos. */
  async function resolver(): Promise<void> {
    if (ocupado) { situacao(AGUARDE, true); return; }
    ocupado = true;
    painel.ocupado(true);
    limparErro();
    let r: Resp<TerminalReg>;
    try { r = await api.git.resolverComIa(id); } catch { r = { ok: false, erro: 'Não foi possível abrir o terminal da IA.' }; } finally {
      ocupado = false;
      if (vivo) painel.ocupado(false);
    }
    if (!vivo) return;
    if (!r.ok) { erro('Corrigir com agente', r.erro, r.detalhe); return; }
    situacao('O agente está corrigindo os conflitos no terminal novo. Confira cada arquivo antes de concluir a junção.', true);
    g.abrirTerminal(r.dados);
  }

  // A IA de um terminal parou (trabalhou nos arquivos) e a janela voltou a ter o foco: o número do botão pode ter mudado.
  let timerTerminal: ReturnType<typeof setTimeout> | undefined;
  const pararEventos = api.aoEvento((e) => {
    if (e.tipo !== 'terminal.estado' || e.estado !== 'ocioso' || pausado) return;
    clearTimeout(timerTerminal);
    timerTerminal = setTimeout(() => { reler(true); }, ESPERA_TERMINAL_MS);
  });
  const pararRede = api.git.aoMudarRede((a) => {
    if (a.projetoId !== id) return;
    rede = a.operacao;
    painel.rede(rede);
  });
  const aoFocar = (): void => { reler(); };
  window.addEventListener('focus', aoFocar);
  reler(true);

  return {
    botao: botaoCommit.el,
    painel,
    rodape: rodape.el,
    menuRodape: rodape.menu,
    estado: () => estado,
    reler,
    aoAbrir() {
      if (estadoGit()?.juncao) lerAgente();
      if (!painel.temErro()) erroDeLer = null; // fechado pela pessoa: ao reabrir, aparece de novo
      if (Date.now() - ultimaBusca >= BUSCA_MINIMA_MS) buscarAoLer = true;
      reler(true);
    },
    nomesDoConflito(caminho) {
      const e = estadoGit();
      if (!e?.juncao || !e.juncao.conflitos.some((c) => !c.fora && c.caminho === caminho)) return null;
      return { seu: e.ramo ?? 'HEAD', chega: e.juncao.chega };
    },
    pausar(v) {
      if (v === pausado) return;
      pausado = v;
      clearTimeout(timer);
      clearTimeout(timerTerminal);
      if (!v) reler(true); // o que mudou enquanto ela estava guardada
    },
    destruir() {
      vivo = false;
      clearTimeout(timer);
      clearTimeout(timerTerminal);
      pararEventos();
      pararRede();
      window.removeEventListener('focus', aoFocar);
      painel.destruir();
    },
  };
}
