import { aplicarTema } from './tema.ts';
import { irPara, aoMudarTela, podeSair, type Tela } from './roteador.ts';
import { montarLateral } from './componentes/lateral.ts';
import { CHAVE_LATERAL, lerRecolhida, salvarRecolhida } from './componentes/lateral-estado.ts';
import { avisar } from './componentes/avisos.ts';
import { confirmar } from './componentes/confirmar.ts';
import { decidirAbertura, trocarProjeto } from './projetos-lista.ts';
import { criarPastas } from './pastas-estado.ts';
import { incluirPasta, perguntaPastaSumida, perguntaRemover, vizinhaAoRemover } from './telas/pastas-logica.ts';
import { montarPastas, type TelaPastas } from './telas/pastas.ts';
import { nomeDaConfig } from '../shared/nome.ts';
import { CHAVE_ATALHOS, mapaEfetivo } from '../shared/atalhos.ts';
import type { Resp } from '../shared/api.ts';
import type { TerminalLista } from '../shared/retomada.ts';
import { ligarAcoes, type ControleTerminais, type EfeitoApp, type EfeitoTerminais } from './atalhos-acoes.ts';
import { atalhos } from './atalhos-registro.ts';
import { cpu } from './cpu-estado.ts';
import { opcaoPaineis } from './opcao-paineis.ts';
import { opcaoHistorico } from './opcao-historico.ts';
import { opcaoGrade } from './opcao-grade.ts';
import { contasDoApp } from './contas-estado.ts';
import { listaDeNomes } from './arquivos/edicao-logica.ts';
import { esquecerEdicoesDoProjeto, instalarSaida, naoSalvosDoProjeto, podeFecharProjeto, projetoEditando, tirarSemEditar } from './arquivos/edicoes.ts';
import { opcaoSalvar } from './arquivos/opcao-salvar.ts';
import { atualizacao } from './atualizacao-estado.ts';
import { ligarAvisoAtualizacao } from './componentes/aviso-atualizacao.ts';
import { avisoImportacao } from '../shared/atualizacao.ts';
import { montarBoasVindas } from './telas/boas-vindas.ts';
import { salvarConfig } from './telas/aparencia.ts';
import { montarChat, novaConversa } from './telas/chat.ts';
import { montarClis } from './telas/clis.ts';
import { montarConfiguracoes } from './telas/configuracoes.ts';
import { carregarTemas, temaAtivo } from './telas/temas-estado.ts';
import { esquecerProjeto, montarSemProjeto, type ContextoTerminais } from './telas/terminais.ts';
import { trocarConteudo } from './componentes/dom.ts';
import { criarLados } from './lados-estado.ts';
import { desligar, escolher, ligar, outroLado, projetoEmUso, projetosNaTela, tirar, usar, type Vista } from './telas/lados-logica.ts';
import { montarLados, type TelaLados } from './telas/lados.ts';
import type { Projeto } from '../main/db.ts';

const TITULOS: Record<Tela, string> = {
  inicio: 'Início', chat: 'Chat', terminais: 'Terminais', orquestrar: 'Orquestrar',
  memoria: 'Memória e conhecimento', permissoes: 'Permissões', clis: 'CLIs e modelos', configuracoes: 'Configurações',
  pastas: 'Organizar pastas',
};

type Boas = Parameters<typeof montarBoasVindas>[2];
interface Montadores {
  boasVindas: () => Boas; aoConcluir: () => void; terminais: (raiz: HTMLElement) => () => void;
  configuracoes: (raiz: HTMLElement) => () => void; pastas: (raiz: HTMLElement) => () => void; clis: (raiz: HTMLElement) => () => void;
}

// Limpeza da tela atual (a de terminais solta xterm e assinaturas; os PTYs seguem vivos no main).
let limparTela: (() => void) | null = null;

function desenharTela(tela: Tela, m: Montadores): void {
  const principal = document.getElementById('principal')!;
  limparTela?.();
  limparTela = null;
  if (tela === 'inicio') { montarBoasVindas(principal, m.aoConcluir, m.boasVindas()); return; }
  if (tela === 'chat') { limparTela = montarChat(principal); return; }
  if (tela === 'terminais') { limparTela = m.terminais(principal); return; }
  if (tela === 'configuracoes') { limparTela = m.configuracoes(principal); return; } // Tema e Atalhos são seções dela
  if (tela === 'pastas') { limparTela = m.pastas(principal); return; }
  if (tela === 'clis') { limparTela = m.clis(principal); return; }
  const h = document.createElement('h1');
  h.textContent = TITULOS[tela];
  trocarConteudo(principal, h);
}

/** As abas do projeto; null: não deu para ler, o que nunca vale como "não há nenhuma". */
async function terminaisDe(id: number): Promise<TerminalLista[] | null> {
  try { return await window.api.terminais.listar(id); } catch { return null; }
}

async function iniciar(): Promise<void> {
  // Primeiro a barra lateral: aplicada antes de qualquer outra espera, para não piscar expandida.
  let lateralRecolhida = lerRecolhida(await window.api.config.obter<unknown>(CHAVE_LATERAL, '0'));
  document.getElementById('app')?.classList.toggle('lateral-recolhida', lateralRecolhida);
  const lidos = await carregarTemas((k, padrao) => window.api.config.obter<unknown>(k, padrao), salvarConfig);
  let temas = lidos.estado;
  aplicarTema(temaAtivo(temas));

  let nome = nomeDaConfig(await window.api.config.obter<unknown>('usuario.nome', ''));
  const pastas = criarPastas({ config: () => window.api.config, avisar: (t) => { avisar(t, 'erro'); } });
  await pastas.iniciar();
  const lerProjetos = async (): Promise<Projeto[] | null> => {
    try { return await window.api.projetos.listar(); } catch { avisar('Não foi possível ler os projetos.', 'erro'); return null; }
  };
  const salvos = await lerProjetos();
  let faltaLer = salvos === null; // o app abre assim mesmo, e a próxima pasta aberta lê de novo (incluir)
  const doBanco = salvos ?? []; // a usada por último primeiro
  /** Na ordem do menu, que é a da pessoa (telas/pastas-logica.ts). */
  let projetos: Projeto[] = pastas.ordenar(doBanco);
  const contagem: Record<number, number> = {};
  const recontar = async (): Promise<void> => {
    const listas = await Promise.all(projetos.map((p) => terminaisDe(p.id)));
    projetos.forEach((p, i) => { contagem[p.id] = listas[i]?.length ?? contagem[p.id] ?? 0; }); // sem resposta, fica o número de antes
  };
  await recontar();
  const principal = document.getElementById('principal')!;
  const lados = criarLados({ config: () => window.api.config, avisar: (t) => { avisar(t, 'erro'); } });
  await lados.iniciar(doBanco, contagem); // sem nada gravado, abre a usada por último, como antes da ordem do menu
  /** O projeto aberto; com dois à vista, o do lado em uso. */
  const ativo = (): number | null => projetoEmUso(lados.vista());
  atalhos.definir(mapaEfetivo(await window.api.config.obter<unknown>(CHAVE_ATALHOS, {})));
  await cpu.iniciar(); // só lê a opção: não espera a medição
  await opcaoPaineis.iniciar();
  await opcaoHistorico.iniciar(); // antes de qualquer terminal: cada um lê o valor ao montar
  await opcaoGrade.iniciar(); // idem: cada tela de projeto a lê ao montar
  await contasDoApp.iniciar(); // antes também: o "+" e as abas mostram as contas
  await opcaoSalvar.iniciar();
  instalarSaida(); // fechar a janela, sair ou instalar a atualização com arquivo editado e não salvo: pergunta antes
  ligarAvisoAtualizacao(atualizacao); // antes do estado: se a versão nova já estava baixada, o cartão aparece
  await atualizacao.iniciar();
  document.addEventListener('visibilitychange', () => { if (document.hidden) cpu.esquecer(); });

  const estado = {
    get nome() { return nome; }, projetos, contagem,
    get projetoAtivo() { return ativo(); },
    get projetosNaTela() { return naTela(); },
    aoEscolherPasta: () => { void adicionar(); },
    aoEscolherProjeto: (id: number) => { void abrirDaLateral(id); },
    get pastasAbertas() { return pastas.grupoAberto(); },
    aoAlternarPastas: () => { pastas.definirGrupoAberto(!pastas.grupoAberto()); redesenhar(); },
    aoOrganizarPastas: () => { irPara('pastas'); },
    // Removida pelo menu, o teclado fica nele: na pasta de baixo (ou na de cima), ou no "+" se não sobrou nenhuma.
    aoRemoverPasta: (id: number) => {
      const vizinha = vizinhaAoRemover(projetos.map((p) => p.id), id);
      void removerPasta(id).then((removeu) => {
        if (!removeu) return;
        const na = (foco: string): HTMLElement | null => document.querySelector<HTMLElement>(`#lateral [data-foco="${foco}"]`);
        (na(`projeto-${vizinha}`) ?? na('pastas-abrir') ?? na('abrir-pasta'))?.focus();
      });
    },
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
        terminaisAbertos?.fazer.abrirMenuNovo(false);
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
    (e, repetida) => { if (e in atalhosDoApp) atalhosDoApp[e as EfeitoApp](); else terminaisAbertos?.fazer[e as EfeitoTerminais](repetida); },
  );
  atalhos.aoMudar(redesenhar); // as dicas da barra lateral trazem as teclas
  atalhos.instalar(window);

  // ---------- pastas que saem do app: o main fecha os terminais delas e apaga as abas (cascade); arquivo nenhum é tocado ----------
  /** Tira do app e esquece o que a página guarda dela: a lista, a ordem, o contador, o terminal à vista e o consumo. */
  async function tirarDoApp(id: number, terminais: readonly TerminalLista[]): Promise<boolean> {
    let r: Resp<null>;
    try { r = await window.api.projetos.remover(id); } catch { r = { ok: false, erro: 'Não foi possível remover o projeto.' }; }
    if (!r.ok) { avisar(r.erro, 'erro'); return false; }
    // Sem reler do banco: sem ordem gravada, ele lista pela usada por último, e as outras pastas mudariam de lugar no menu.
    projetos = projetos.filter((p) => p.id !== id);
    estado.projetos = projetos;
    delete contagem[id];
    pastas.esquecer(id);
    telas?.fechar(id); // a tela do projeto é desmontada de verdade
    esquecerProjeto(id, terminais.map((t) => t.id));
    cpu.esquecerTerminais(terminais.map((t) => t.id)); // o main os fecha sem evento: uma medida a caminho não os traz de volta
    return true;
  }

  // Pasta de um projeto salvo sumiu: sai dos recentes (terminais dele saem junto, pelo cascade). Com terminais guardados, ou sem
  // poder conferir, pergunta antes: pode ser só o pendrive ou a rede fora. Com arquivo editado e não salvo (que não dá mais para
  // gravar), também: a pessoa pode voltar e copiar o texto. false: manteve ou voltou, e nada mudou.
  async function removerRecente(id: number, caminho: string, aviso: string): Promise<boolean> {
    const terminais = await terminaisDe(id);
    if (terminais === null || terminais.length > 0) {
      const guardado = terminais && { terminais: terminais.length, conversas: terminais.filter((t) => t.temConversa).length };
      // a unidade pode ter demorado a responder: outro clique no recente, dado nessa espera, cairia em "Remover do app"
      if (!(await confirmar({ ...perguntaPastaSumida(caminho, guardado), sim: 'Remover do app', nao: 'Manter', esperaDoMouse: 500 }))) return false;
    }
    const nomes = naoSalvosDoProjeto(id);
    if (nomes.length > 0 && !(await confirmar({
      titulo: 'A pasta do projeto não existe mais',
      texto: [`As alterações não salvas em ${listaDeNomes(nomes)} serão perdidas: a pasta sumiu, e elas não podem mais ser gravadas.`,
        'Volte para copiar o texto que precisar.'],
      sim: 'Remover e perder as alterações',
      nao: 'Voltar',
    }))) return false;
    if (!(await tirarDoApp(id, terminais ?? []))) return false;
    for (const x of lados.vista().ids) if (x === id || !projetos.some((p) => p.id === x)) lados.mudar(tirar(lados.vista(), x));
    telas?.pintar(); // o outro lado, se há, fica com a largura toda
    telaPastas?.pintar();
    redesenhar();
    avisar(aviso, 'erro');
    return true;
  }

  // A pessoa pediu (menu, "Organizar pastas" ou o "⋯" do projeto): sempre pergunta antes. Se ela estava aberta na tela de
  // terminais, a tela fica com o outro lado à vista ou vai para o Início, como em "Fechar projeto".
  let removendo = false;
  async function removerPasta(id: number): Promise<boolean> {
    const p = projetos.find((x) => x.id === id);
    if (!p || removendo) return false;
    removendo = true;
    try {
      const terminais = await terminaisDe(id);
      const estados = await Promise.all((terminais ?? []).map((t) => window.api.terminais.estado(t.id).catch(() => null)));
      const pergunta = perguntaRemover(p.nome, terminais?.length ?? null, estados.filter((e) => e === 'ocupado').length);
      if (!(await confirmar({ ...pergunta, sim: 'Remover' }))) return false;
      if (!(await podeFecharProjeto(id))) return false; // arquivo editado e não salvo: a pessoa salva, descarta ou volta
      const editava = projetoEditando(id);
      if (!(await tirarSemEditar(id, () => tirarDoApp(id, terminais ?? [])))) {
        if (editava) { telas?.fechar(id); telas?.pintar(); } // não removeu: a tela dele é refeita, e os arquivos voltam a editar
        return false;
      }
      if (lados.vista().ids.includes(id)) {
        if (tela === 'terminais') tirarDaVista(id); else lados.mudar(tirar(lados.vista(), id));
      }
      telaPastas?.pintar();
      redesenharInicio();
      redesenhar();
      return true;
    } finally { removendo = false; }
  }
  let telaPastas: TelaPastas | null = null; // a tela "Organizar pastas", quando é a que está aberta
  let redesenharInicio = (): void => {}; // definida depois dos montadores das telas

  /** Pasta aberta pelo "+", pelo Início ou solta na janela: a nova entra no fim do menu, e a ordem passa a ser gravada. */
  async function incluir(p: Projeto): Promise<void> {
    if (faltaLer) { // sem as outras, a ordem gravada delas se perderia
      const lista = await lerProjetos();
      if (lista) { projetos = pastas.ordenar(lista); faltaLer = false; }
    }
    const nova = !projetos.some((x) => x.id === p.id);
    projetos = incluirPasta(projetos, p);
    estado.projetos = projetos;
    if (nova && !faltaLer) pastas.gravarOrdem(projetos);
    telaPastas?.pintar();
  }

  // ---------- os projetos à vista: um ou, com a opção ligada, dois lado a lado (telas/lados-logica.ts) ----------
  // As telas de projeto: montadas uma vez por projeto aberto, e guardadas fora da vista ou com outra tela do app aberta.
  let telas: TelaLados | null = null;
  let terminaisAberta = false; // a tela de terminais, com algum projeto à vista, é a que está aberta
  let naTelaAntes = '';
  /**
   * Os que aparecem: se a área não tem largura para os dois, só o do lado em uso. Com um só, a largura não conta e não é lida:
   * as telas perguntam isto a cada evento, e ler a largura pode obrigar o navegador a refazer o layout.
   */
  function naTela(): readonly number[] {
    const v = lados.vista();
    return projetosNaTela(v, v.ids.length < 2 ? 0 : principal.offsetWidth);
  }
  /** Aplica a vista à tela aberta e ao menu. */
  function mostrarVista(nova: Vista, levarFoco = false): void {
    lados.mudar(nova);
    telas?.pintar(levarFoco);
    naTelaAntes = naTela().join();
    redesenhar();
  }
  /** "Fechar projeto": com arquivo editado e não salvo, pergunta antes; a pessoa pode voltar e o projeto fica. */
  async function fecharProjeto(id: number): Promise<void> {
    if (!(await podeFecharProjeto(id))) return;
    esquecerEdicoesDoProjeto(id);
    telas?.fechar(id); // fechado, o projeto não fica montado: abri-lo de novo refaz a tela
    tirarDaVista(id);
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
    telas?.pintar();
    if (naTela().join() !== naTelaAntes) { naTelaAntes = naTela().join(); redesenhar(); }
  }).observe(principal);

  // Pela regra 5 do desenho: já à vista, vai para o lado dele; senão abre ao lado, ou no lugar do lado em uso. A tela do que
  // sai fica guardada; a do que entra aparece (montada só na primeira vez), com o foco no terminal à vista dela.
  const trocar = (p: Projeto): void => {
    const nova = escolher(lados.vista(), p.id);
    if (terminaisAberta) { mostrarVista(nova, true); return; }
    lados.mudar(nova);
    irPara('terminais');
    terminaisAbertos?.focar(); // assim que a lista chegar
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
        if (!(await removerRecente(d.id, d.caminho, d.aviso))) return; // manteve, ou voltou para copiar o texto não salvo: a tela fica
        if (terminaisAberta && lados.vista().ligada && lados.vista().ids.length > 0) terminaisAbertos?.focar(); else irPara('inicio');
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

  let adicionando = false; // clique duplo não abre o seletor duas vezes
  async function adicionar(): Promise<void> {
    if (adicionando) return;
    adicionando = true;
    try {
      const r = await window.api.projetos.escolher();
      if (!r.ok) { avisar(r.erro, 'erro'); return; }
      if (!r.dados) return;
      await incluir(r.dados);
      await recontar();
      redesenhar(); // o projeto entra na lista mesmo que a pessoa escolha ficar na tela aberta
      await trocarProjeto(r.dados, podeSair, trocar);
    } finally { adicionando = false; }
  }

  const contexto = (): Boas => ({
    nomeSalvo: nome,
    aoSalvarNome: (n) => { nome = n; redesenhar(); },
    aoAbrirProjeto: async (p) => {
      await incluir(p);
      lados.mudar(escolher(lados.vista(), p.id));
      await recontar();
      redesenhar();
    },
    aoRemoverProjeto: removerRecente,
  });
  // Getters: cada seção lê o valor da hora em que abre.
  const configuracoes = (raiz: HTMLElement): (() => void) => montarConfiguracoes(raiz, {
    get nomeSalvo() { return nome; }, aoSalvarNome: (n) => { nome = n; redesenhar(); },
    get ladoALado() { return lados.vista().ligada; },
    aoMudarLadoALado: (ligada) => { lados.mudar(ligada ? ligar(lados.vista(), projetos, contagem) : desligar(lados.vista())); redesenhar(); },
    nomeUsuario: () => nome, temas: () => temas, aoMudarTemas: (t) => { temas = t; },
  });
  const contextoDe = (projeto: Projeto): ContextoTerminais => ({
    aoMudarQuantidade: (n) => {
      if (contagem[projeto.id] === n) return;
      contagem[projeto.id] = n;
      redesenhar();
    },
    aoFecharProjeto: () => { void fecharProjeto(projeto.id); },
    aoRemoverProjeto: () => { void removerPasta(projeto.id); },
  });
  const organizar = (raiz: HTMLElement): (() => void) => {
    const t = montarPastas(raiz, {
      pastas: () => projetos,
      aoMudarOrdem: (lista) => { projetos = [...lista]; estado.projetos = projetos; pastas.gravarOrdem(projetos); redesenhar(); },
      aoRemover: removerPasta,
    });
    telaPastas = t;
    return () => { telaPastas = null; t.limpar(); };
  };
  const clis = (raiz: HTMLElement): (() => void) => montarClis(raiz, {
    projetoAtivo: () => projetos.find((p) => p.id === ativo())?.id ?? null,
    projetos: () => projetos,
    // Se a pessoa já foi para outro lugar enquanto a aba abria, ela fica onde está, e a aba entra no projeto dela.
    aoAbrirTerminal: (reg) => {
      if (tela === 'clis' && ativo() === reg.projetoId) irPara('terminais');
      if (!telas?.receber(reg)) void recontar().then(redesenhar);
    },
  });
  const terminais = (raiz: HTMLElement): (() => void) => {
    const projeto = projetos.find((p) => p.id === ativo());
    if (!projeto) return montarSemProjeto(raiz, () => { void adicionar(); });
    telas ??= montarLados(raiz, {
      vista: () => lados.vista(), naTela, largura: () => raiz.offsetWidth,
      projeto: (id) => projetos.find((p) => p.id === id)!,
      contexto: contextoDe,
      aoUsar: (id, levarFoco) => { mostrarVista(usar(lados.vista(), id), levarFoco); },
      aoTirar: (id) => { void fecharProjeto(id); },
      aoMoverDivisoria: (proporcao) => { lados.mudar({ ...lados.vista(), proporcao }, false); telas?.pintar(); },
      aoSoltarDivisoria: () => { lados.gravar(); },
      aoTrocarControle: (c) => { terminaisAbertos = c; },
    });
    terminaisAberta = true;
    telas.mostrar();
    naTelaAntes = naTela().join();
    return () => { terminaisAberta = false; terminaisAbertos = null; telas?.guardar(); };
  };
  const montadores: Montadores = { boasVindas: contexto, aoConcluir: () => irPara('terminais'), terminais, configuracoes, pastas: organizar, clis };
  redesenharInicio = () => { if (tela === 'inicio') desenharTela('inicio', montadores); }; // os recentes sem a pasta removida
  aoMudarTela((t) => { tela = t; });
  aoMudarTela((t) => {
    if (t === 'terminais' && terminaisAberta) { telas?.pintar(); return; } // já aberta: os lados continuam como estão
    desenharTela(t, montadores);
  });
  if (lidos.descartados > 0) avisar(`${lidos.descartados} tema(s) importado(s) inválido(s) foram ignorados.`);
  irPara(nome === '' ? 'inicio' : 'terminais');
  // irPara move o foco para #principal; no primeiro uso, o campo de nome é o destino seguinte.
  if (nome === '') document.getElementById('bv-nome')?.focus();
  void avisarPastasDo01();
}

/** Uma vez, na abertura em que o main trouxe as pastas do Terminal IA 0.1 (main/importacao-01.ts). */
async function avisarPastasDo01(): Promise<void> {
  try {
    const r = await window.api.importacao.pendente();
    if (r.ok && r.dados > 0) avisar(avisoImportacao(r.dados));
  } catch { /* sem o aviso */ }
}

// Falha ao carregar os dados iniciais: a tela não fica em branco; explica e oferece recarregar.
function mostrarFalhaInicio(erro: unknown): void {
  const principal = document.getElementById('principal');
  if (!principal) return;
  const caixa = document.createElement('div');
  caixa.className = 'falha-inicio';
  caixa.setAttribute('role', 'alert');
  const h1 = document.createElement('h1');
  h1.textContent = 'Não foi possível iniciar o Terminal IA';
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
