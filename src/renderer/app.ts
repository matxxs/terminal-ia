import { aplicarTema } from './tema.ts';
import { irPara, aoMudarTela, podeSair, type Tela } from './roteador.ts';
import { montarLateral } from './componentes/lateral.ts';
import { CHAVE_LATERAL, lerRecolhida, salvarRecolhida } from './componentes/lateral-estado.ts';
import { avisar } from './componentes/avisos.ts';
import { decidirAbertura, mesclarProjeto, trocarProjeto } from './projetos-lista.ts';
import { nomeDaConfig } from '../shared/nome.ts';
import { CHAVE_ATALHOS, mapaEfetivo } from '../shared/atalhos.ts';
import type { Resp } from '../shared/api.ts';
import { ligarAcoes, type ControleTerminais, type EfeitoApp, type EfeitoTerminais } from './atalhos-acoes.ts';
import { atalhos } from './atalhos-registro.ts';
import { cpu } from './cpu-estado.ts';
import { opcaoPaineis } from './opcao-paineis.ts';
import { montarBoasVindas } from './telas/boas-vindas.ts';
import { montarAparencia, salvarConfig } from './telas/aparencia.ts';
import { montarAtalhos } from './telas/atalhos.ts';
import { montarChat, novaConversa } from './telas/chat.ts';
import { montarConfiguracoes } from './telas/configuracoes.ts';
import { carregarTemas, temaAtivo } from './telas/temas-estado.ts';
import { montarSemProjeto, montarTerminais, type ContextoTerminais } from './telas/terminais.ts';
import { criarLados } from './lados-estado.ts';
import { desligar, escolher, ligar, outroLado, projetoEmUso, projetosNaTela, tirar, usar, type Vista } from './telas/lados-logica.ts';
import { montarLados, type TelaLados } from './telas/lados.ts';
import type { Projeto } from '../main/db.ts';

const TITULOS: Record<Tela, string> = {
  inicio: 'Início', chat: 'Chat', terminais: 'Terminais', aparencia: 'Aparência e temas', orquestrar: 'Orquestrar',
  memoria: 'Memória e conhecimento', permissoes: 'Permissões', clis: 'CLIs e modelos', uso: 'Uso e custos',
  atalhos: 'Atalhos', configuracoes: 'Configurações',
};

type Boas = Parameters<typeof montarBoasVindas>[2];
interface Montadores { boasVindas: () => Boas; aoConcluir: () => void; terminais: (raiz: HTMLElement) => () => void; aparencia: (raiz: HTMLElement) => () => void; configuracoes: (raiz: HTMLElement) => void }

// Limpeza da tela atual (a de terminais solta xterm e assinaturas; os PTYs seguem vivos no main).
let limparTela: (() => void) | null = null;

function desenharTela(tela: Tela, m: Montadores): void {
  const principal = document.getElementById('principal')!;
  limparTela?.();
  limparTela = null;
  if (tela === 'inicio') { montarBoasVindas(principal, m.aoConcluir, m.boasVindas()); return; }
  if (tela === 'chat') { limparTela = montarChat(principal); return; }
  if (tela === 'terminais') { limparTela = m.terminais(principal); return; }
  if (tela === 'aparencia') { limparTela = m.aparencia(principal); return; }
  if (tela === 'atalhos') { limparTela = montarAtalhos(principal); return; }
  if (tela === 'configuracoes') { m.configuracoes(principal); return; }
  const h = document.createElement('h1');
  h.textContent = TITULOS[tela];
  principal.replaceChildren(h);
}

async function contar(id: number): Promise<number> {
  try { return (await window.api.terminais.listar(id)).length; } catch { return 0; }
}

async function iniciar(): Promise<void> {
  // Primeiro a barra lateral: aplicada antes de qualquer outra espera, para não piscar expandida.
  let lateralRecolhida = lerRecolhida(await window.api.config.obter<unknown>(CHAVE_LATERAL, '0'));
  document.getElementById('app')?.classList.toggle('lateral-recolhida', lateralRecolhida);
  const lidos = await carregarTemas((k, padrao) => window.api.config.obter<unknown>(k, padrao), salvarConfig);
  let temas = lidos.estado;
  aplicarTema(temaAtivo(temas));

  let nome = nomeDaConfig(await window.api.config.obter<unknown>('usuario.nome', ''));
  let projetos: Projeto[] = await window.api.projetos.listar();
  const contagem: Record<number, number> = {};
  const recontar = async (): Promise<void> => {
    const n = await Promise.all(projetos.map((p) => contar(p.id)));
    projetos.forEach((p, i) => { contagem[p.id] = n[i]!; });
  };
  await recontar();
  const principal = document.getElementById('principal')!;
  const lados = criarLados({ config: () => window.api.config, avisar: (t) => { avisar(t, 'erro'); } });
  await lados.iniciar(projetos, contagem);
  /** O projeto aberto; com dois à vista, o do lado em uso. */
  const ativo = (): number | null => projetoEmUso(lados.vista());
  atalhos.definir(mapaEfetivo(await window.api.config.obter<unknown>(CHAVE_ATALHOS, {})));
  await cpu.iniciar(); // só lê a opção: não espera a medição
  await opcaoPaineis.iniciar();
  document.addEventListener('visibilitychange', () => { if (document.hidden) cpu.esquecer(); });

  const estado = {
    get nome() { return nome; }, projetos, contagem,
    get projetoAtivo() { return ativo(); },
    get projetosNaTela() { return naTela(); },
    aoEscolherPasta: () => { void adicionar(); },
    aoEscolherProjeto: (id: number) => { void abrirDaLateral(id); },
    get recolhida() { return lateralRecolhida; },
    // A barra muda na hora; se a gravação falhar, avisa e o estado vale até fechar o app.
    aoAlternarLateral: () => {
      lateralRecolhida = !lateralRecolhida;
      redesenhar();
      void salvarRecolhida(lateralRecolhida, (k, v) => window.api.config.salvar(k, v))
        .then((erro) => { if (erro) avisar(erro, 'erro'); });
    },
  };
  const redesenhar = montarLateral(estado);

  let tela: Tela | null = null;
  let terminaisAbertos: ControleTerminais | null = null; // a tela de terminais, quando é a que está aberta
  const atalhosDoApp: Record<EfeitoApp, () => void> = {
    irParaNovo: () => {
      void (async () => {
        if (!(await podeSair())) return;
        irPara('terminais');
        terminaisAbertos?.fazer.abrirMenuNovo();
      })();
    },
    avisarSemProjeto: () => { avisar('Para criar um terminal, primeiro abra uma pasta ou escolha um projeto na barra lateral.'); },
    abrirPasta: estado.aoEscolherPasta,
    novaConversa: () => { void (async () => { if (await podeSair()) novaConversa(() => irPara('chat')); })(); },
    alternarLateral: estado.aoAlternarLateral,
    abrirConfiguracoes: () => { irPara('configuracoes'); },
    irAoOutroLado: () => { mostrarVista(outroLado(lados.vista()), true); },
    nada: () => {},
  };
  ligarAcoes(
    atalhos.registrar,
    () => ({
      tela, projeto: projetos.some((p) => p.id === ativo()), doisLados: naTela().length === 2, copiaComCtrlC: atalhos.mapa()['terminal.copiar'] === 'Ctrl+C',
      terminais: terminaisAbertos?.situacao() ?? null,
    }),
    (e) => { if (e in atalhosDoApp) atalhosDoApp[e as EfeitoApp](); else terminaisAbertos?.fazer[e as EfeitoTerminais](); },
  );
  atalhos.aoMudar(redesenhar); // as dicas da barra lateral trazem as teclas
  atalhos.instalar(window);

  // Pasta de um projeto salvo sumiu: sai dos recentes (terminais dele saem junto, pelo cascade).
  async function removerRecente(id: number, aviso: string): Promise<void> {
    let r: Resp<null>;
    try { r = await window.api.projetos.remover(id); } catch { r = { ok: false, erro: 'Não foi possível remover o projeto.' }; }
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    try { projetos = await window.api.projetos.listar(); } catch { projetos = projetos.filter((p) => p.id !== id); }
    estado.projetos = projetos;
    delete contagem[id];
    for (const x of lados.vista().ids) if (x === id || !projetos.some((p) => p.id === x)) lados.mudar(tirar(lados.vista(), x));
    telaLados?.pintar(); // o outro lado, se há, fica com a largura toda
    redesenhar();
    avisar(aviso, 'erro');
  }

  // ---------- os projetos à vista: um ou, com a opção ligada, dois lado a lado (telas/lados-logica.ts) ----------
  let telaLados: TelaLados | null = null; // a tela de terminais com a opção ligada, quando é a que está aberta
  let naTelaAntes = '';
  /** Os que aparecem: se a área não tem largura para os dois, só o do lado em uso. */
  function naTela(): readonly number[] { return projetosNaTela(lados.vista(), principal.offsetWidth); }
  /** Aplica a vista à tela aberta e ao menu. */
  function mostrarVista(nova: Vista, levarFoco = false): void {
    lados.mudar(nova);
    telaLados?.pintar(levarFoco);
    naTelaAntes = naTela().join();
    redesenhar();
  }
  function tirarDaVista(id: number): void {
    const nova = tirar(lados.vista(), id);
    if (nova.ids.length > 0) { mostrarVista(nova); return; }
    lados.mudar(nova);
    irPara('inicio'); // como sempre, ao fechar o único projeto aberto
  }
  // A janela ficou estreita ou larga: um lado some ou volta.
  new ResizeObserver(() => {
    if (!lados.vista().ligada) return;
    telaLados?.pintar();
    if (naTela().join() !== naTelaAntes) { naTelaAntes = naTela().join(); redesenhar(); }
  }).observe(principal);

  // Pela regra 5 do desenho: já à vista, vai para o lado dele; senão abre ao lado, ou no lugar do lado em uso.
  const trocar = (p: Projeto): void => {
    const nova = escolher(lados.vista(), p.id);
    if (telaLados) { mostrarVista(nova, true); return; }
    lados.mudar(nova);
    irPara('terminais');
    if (nova.ligada) terminaisAbertos?.focar(); // assim que a lista chegar
  };

  // Abrir pela barra lateral confere se a pasta ainda existe (o main atualiza o último uso).
  let abrindo = false;
  async function abrirDaLateral(id: number): Promise<void> {
    const p = projetos.find((x) => x.id === id);
    if (!p || abrindo) return;
    abrindo = true;
    try {
      let r: Resp<Projeto>;
      try { r = await window.api.projetos.adicionar(p.caminho); } catch { r = { ok: false, erro: 'Não foi possível abrir o projeto.' }; }
      const d = decidirAbertura(r, p);
      if (d.acao === 'remover') {
        await removerRecente(d.id, d.aviso);
        if (telaLados && lados.vista().ids.length > 0) terminaisAbertos?.focar(); else irPara('inicio');
        return;
      }
      if (d.acao === 'avisar') { avisar(d.aviso, 'erro'); return; }
      if (d.acao === 'nada') return;
      // Mesma posição na lateral (a lista não pula sob o mouse); a ordem nova vale na próxima abertura.
      projetos = projetos.map((x) => (x.id === d.projeto.id ? d.projeto : x));
      estado.projetos = projetos;
      await trocarProjeto(d.projeto, podeSair, trocar);
    } finally { abrindo = false; }
  }

  async function adicionar(): Promise<void> {
    const r = await window.api.projetos.escolher();
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    if (!r.dados) return;
    projetos = mesclarProjeto(projetos, r.dados);
    estado.projetos = projetos;
    await recontar();
    redesenhar(); // o projeto entra na lista mesmo que a pessoa escolha ficar na tela aberta
    await trocarProjeto(r.dados, podeSair, trocar);
  }

  const contexto = (): Boas => ({
    nomeSalvo: nome,
    aoSalvarNome: (n) => { nome = n; redesenhar(); },
    aoAbrirProjeto: async (p) => {
      projetos = mesclarProjeto(projetos, p);
      estado.projetos = projetos;
      lados.mudar(escolher(lados.vista(), p.id));
      await recontar();
      redesenhar();
    },
    aoRemoverProjeto: removerRecente,
  });
  const aparencia = (raiz: HTMLElement): (() => void) =>
    montarAparencia(raiz, { nomeUsuario: () => nome, temas: () => temas, aoMudarTemas: (t) => { temas = t; } });
  const configuracoes = (raiz: HTMLElement): void => {
    montarConfiguracoes(raiz, {
      nomeSalvo: nome, aoSalvarNome: (n) => { nome = n; redesenhar(); },
      ladoALado: lados.vista().ligada,
      aoMudarLadoALado: (ligada) => { lados.mudar(ligada ? ligar(lados.vista(), projetos, contagem) : desligar(lados.vista())); redesenhar(); },
    });
  };
  const contextoDe = (projeto: Projeto): ContextoTerminais => ({
    aoMudarQuantidade: (n) => {
      if (contagem[projeto.id] === n) return;
      contagem[projeto.id] = n;
      redesenhar();
    },
    aoFecharProjeto: () => { tirarDaVista(projeto.id); },
  });
  const terminais = (raiz: HTMLElement): (() => void) => {
    const projeto = projetos.find((p) => p.id === ativo());
    if (!projeto) return montarSemProjeto(raiz, () => { void adicionar(); });
    if (lados.vista().ligada) {
      const t = montarLados(raiz, {
        vista: () => lados.vista(), naTela, largura: () => raiz.offsetWidth,
        projeto: (id) => projetos.find((p) => p.id === id)!,
        contexto: contextoDe,
        aoUsar: (id, levarFoco) => { mostrarVista(usar(lados.vista(), id), levarFoco); },
        aoTirar: tirarDaVista,
        aoMoverDivisoria: (proporcao) => { lados.mudar({ ...lados.vista(), proporcao }, false); telaLados?.pintar(); },
        aoSoltarDivisoria: () => { lados.gravar(); },
        aoTrocarControle: (c) => { terminaisAbertos = c; },
      });
      telaLados = t;
      naTelaAntes = naTela().join();
      return () => { telaLados = null; terminaisAbertos = null; t.destruir(); };
    }
    const limpar = montarTerminais(raiz, projeto, { ...contextoDe(projeto), aoAbrir: (c) => { terminaisAbertos = c; } });
    return () => { terminaisAbertos = null; limpar(); };
  };
  aoMudarTela((t) => { tela = t; });
  aoMudarTela((t) => {
    if (t === 'terminais' && telaLados) { telaLados.pintar(); return; } // já aberta: os dois lados continuam como estão
    desenharTela(t, { boasVindas: contexto, aoConcluir: () => irPara('terminais'), terminais, aparencia, configuracoes });
  });
  if (lidos.descartados > 0) avisar(`${lidos.descartados} tema(s) importado(s) inválido(s) foram ignorados.`);
  irPara(nome === '' ? 'inicio' : 'terminais');
  // irPara move o foco para #principal; no primeiro uso, o campo de nome é o destino seguinte.
  if (nome === '') document.getElementById('bv-nome')?.focus();
}

// Falha ao carregar os dados iniciais: a tela não fica em branco; explica e oferece recarregar.
function mostrarFalhaInicio(erro: unknown): void {
  const principal = document.getElementById('principal');
  if (!principal) return;
  const caixa = document.createElement('div');
  caixa.className = 'falha-inicio';
  caixa.setAttribute('role', 'alert');
  const h1 = document.createElement('h1');
  h1.textContent = 'Não foi possível iniciar o Terminal IA v2';
  const texto = document.createElement('p');
  texto.textContent = 'Os dados do app não puderam ser carregados. Recarregue a janela; se o erro continuar, feche o app por completo e abra de novo.';
  caixa.append(h1, texto);
  const detalhe = erro instanceof Error ? erro.message : typeof erro === 'string' ? erro : '';
  if (detalhe.trim()) {
    const p = document.createElement('p');
    p.className = 'falha-inicio-detalhe';
    p.textContent = `Detalhe: ${detalhe.trim()}`;
    caixa.append(p);
  }
  const recarregar = document.createElement('button');
  recarregar.type = 'button';
  recarregar.className = 'btn btn-primario';
  recarregar.textContent = 'Recarregar';
  recarregar.addEventListener('click', () => { location.reload(); });
  caixa.append(recarregar);
  principal.replaceChildren(caixa);
  recarregar.focus();
}

// Soltar um arquivo fora da área de soltar não pode navegar a janela para ele.
window.addEventListener('dragover', (e) => { e.preventDefault(); });
window.addEventListener('drop', (e) => { e.preventDefault(); });

iniciar().catch(mostrarFalhaInicio);
