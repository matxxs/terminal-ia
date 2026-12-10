import { TEMAS } from '../shared/temas.ts';
import type { Tema } from '../shared/temas.ts';
import { aplicarTema } from './tema.ts';
import { irPara, aoMudarTela, type Tela } from './roteador.ts';
import { montarLateral } from './componentes/lateral.ts';
import { CHAVE_LATERAL, lerRecolhida, salvarRecolhida } from './componentes/lateral-estado.ts';
import { avisar } from './componentes/avisos.ts';
import { decidirAbertura, mesclarProjeto } from './projetos-lista.ts';
import { nomeDaConfig } from '../shared/nome.ts';
import type { Resp } from '../shared/api.ts';
import { montarBoasVindas } from './telas/boas-vindas.ts';
import { montarAparencia } from './telas/aparencia.ts';
import { montarAtalhos } from './telas/atalhos.ts';
import { atalhos } from './atalhos-registro.ts';
import { CHAVE_ATALHOS, mapaEfetivo } from '../shared/atalhos.ts';
import { desserializarImportados, escolherTemaAtivo, serializarImportados } from './telas/aparencia-logica.ts';
import { montarSemProjeto, montarTerminais, pedirFocoTerminal } from './telas/terminais.ts';
import { assinaturaTerminais } from './telas/terminais-logica.ts';
import { aoMudarEstado, registroGlobal } from './estados-terminais.ts';
import type { Projeto, TerminalReg } from '../main/db.ts';

const TITULOS: Record<Tela, string> = {
  inicio: 'Início', terminais: 'Terminais', aparencia: 'Aparência e temas', orquestrar: 'Orquestrar',
  memoria: 'Memória e conhecimento', permissoes: 'Permissões', clis: 'CLIs e modelos', uso: 'Uso e custos',
  atalhos: 'Atalhos',
};

type Boas = Parameters<typeof montarBoasVindas>[2];
interface Montadores { boasVindas: () => Boas; aoConcluir: () => void; terminais: (raiz: HTMLElement) => () => void; aparencia: (raiz: HTMLElement) => void }

// Limpeza da tela atual (a de terminais solta xterm e assinaturas; os PTYs seguem vivos no main).
let limparTela: (() => void) | null = null;

function desenharTela(tela: Tela, m: Montadores): void {
  const principal = document.getElementById('principal')!;
  limparTela?.();
  limparTela = null;
  if (tela === 'inicio') { montarBoasVindas(principal, m.aoConcluir, m.boasVindas()); return; }
  if (tela === 'terminais') { limparTela = m.terminais(principal); return; }
  if (tela === 'aparencia') { m.aparencia(principal); return; }
  if (tela === 'atalhos') { limparTela = montarAtalhos(principal); return; }
  const h = document.createElement('h1');
  h.textContent = TITULOS[tela];
  principal.replaceChildren(h);
}

async function listarTerminais(id: number): Promise<TerminalReg[]> {
  try { return await window.api.terminais.listar(id); } catch { return []; }
}

async function iniciar(): Promise<void> {
  // Primeiro a barra lateral: aplicada antes de qualquer outra espera, para não piscar expandida.
  let lateralRecolhida = lerRecolhida(await window.api.config.obter<unknown>(CHAVE_LATERAL, '0'));
  document.getElementById('app')?.classList.toggle('lateral-recolhida', lateralRecolhida);
  registroGlobal(); // ouve os estados desde já: a barra lateral mostra o status em qualquer tela
  const lidos = desserializarImportados(await window.api.config.obter<unknown>('temas.importados', []));
  let importados: Tema[] = lidos.temas;
  // Limpa do disco o que era inválido, para o aviso não repetir a cada abertura (falha na gravação é ignorada).
  if (lidos.descartados > 0) { try { await window.api.config.salvar('temas.importados', serializarImportados(importados)); } catch { /* segue */ } }
  const ativoSalvo = await window.api.config.obter<unknown>('tema', 'grafite');
  const temaInicial = escolherTemaAtivo(ativoSalvo, [...TEMAS, ...importados]);
  let temaAtivoId = temaInicial.id;
  aplicarTema(temaInicial);

  let nome = nomeDaConfig(await window.api.config.obter<unknown>('usuario.nome', ''));
  let projetos: Projeto[] = await window.api.projetos.listar();
  let ativo: number | null = projetos[0]?.id ?? null;
  const contagem: Record<number, number> = {};
  // Terminais do projeto ativo (grupos por CLI na barra lateral); a tela de terminais avisa as mudanças.
  let doAtivo: { projetoId: number; regs: TerminalReg[] } | null = null;
  const recontar = async (): Promise<void> => {
    const listas = await Promise.all(projetos.map((p) => listarTerminais(p.id)));
    projetos.forEach((p, i) => {
      contagem[p.id] = listas[i]!.length;
      if (p.id === ativo) doAtivo = { projetoId: p.id, regs: listas[i]! };
    });
  };
  await recontar();
  atalhos.definir(mapaEfetivo(await window.api.config.obter<unknown>(CHAVE_ATALHOS, {})));

  const estado = {
    get nome() { return nome; }, projetos, contagem,
    get projetoAtivo() { return ativo; },
    aoEscolherPasta: () => { void adicionar(); },
    aoEscolherProjeto: (id: number) => { void abrirDaLateral(id); },
    get recolhida() { return lateralRecolhida; },
    get terminais() { return doAtivo && doAtivo.projetoId === ativo ? doAtivo.regs : []; },
    estadoDe: (id: string) => registroGlobal().obter(id),
    aoEscolherTerminal: (id: string) => { if (!pedirFocoTerminal(id)) irPara('terminais'); },
    // A barra muda na hora; se a gravação falhar, avisa e o estado vale até fechar o app.
    aoAlternarLateral: () => {
      lateralRecolhida = !lateralRecolhida;
      redesenhar();
      void salvarRecolhida(lateralRecolhida, (k, v) => window.api.config.salvar(k, v))
        .then((erro) => { if (erro) avisar(erro, 'erro'); });
    },
  };
  const { redesenhar, atualizarEstados } = montarLateral(estado);
  atalhos.registrar('app.abrirPasta', estado.aoEscolherPasta);
  atalhos.registrar('app.lateral', estado.aoAlternarLateral);
  atalhos.instalar(window);
  aoMudarEstado(atualizarEstados);

  // Pasta de um projeto salvo sumiu: sai dos recentes (terminais dele saem junto, pelo cascade).
  async function removerRecente(id: number, aviso: string): Promise<void> {
    let r: Resp<null>;
    try { r = await window.api.projetos.remover(id); } catch { r = { ok: false, erro: 'Não foi possível remover o projeto.' }; }
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    try { projetos = await window.api.projetos.listar(); } catch { projetos = projetos.filter((p) => p.id !== id); }
    estado.projetos = projetos;
    delete contagem[id];
    if (ativo === id) ativo = null;
    redesenhar();
    avisar(aviso, 'erro');
  }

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
      if (d.acao === 'remover') { await removerRecente(d.id, d.aviso); irPara('inicio'); return; }
      if (d.acao === 'avisar') { avisar(d.aviso, 'erro'); return; }
      if (d.acao === 'nada') return;
      // Mesma posição na lateral (a lista não pula sob o mouse); a ordem nova vale na próxima abertura.
      projetos = projetos.map((x) => (x.id === d.projeto.id ? d.projeto : x));
      estado.projetos = projetos;
      ativo = d.projeto.id;
      irPara('terminais');
    } finally { abrindo = false; }
  }

  async function adicionar(): Promise<void> {
    const r = await window.api.projetos.escolher();
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    if (!r.dados) return;
    projetos = mesclarProjeto(projetos, r.dados);
    estado.projetos = projetos;
    ativo = r.dados.id;
    await recontar();
    redesenhar();
    irPara('terminais');
  }

  const contexto = (): Boas => ({
    nomeSalvo: nome,
    aoSalvarNome: (n) => { nome = n; redesenhar(); },
    aoAbrirProjeto: async (p) => {
      projetos = mesclarProjeto(projetos, p);
      estado.projetos = projetos;
      ativo = p.id;
      await recontar();
      redesenhar();
    },
    aoRemoverProjeto: removerRecente,
  });
  const aparencia = (raiz: HTMLElement): void => {
    montarAparencia(raiz, {
      nomeSalvo: nome,
      aoSalvarNome: (n) => { nome = n; redesenhar(); },
      importados: () => importados,
      temaAtivoId: () => temaAtivoId,
      aoMudarTemas: (id, lista) => { temaAtivoId = id; importados = lista; },
    });
  };
  const terminais = (raiz: HTMLElement): (() => void) => {
    const projeto = projetos.find((p) => p.id === ativo);
    if (!projeto) return montarSemProjeto(raiz, () => { void adicionar(); });
    return montarTerminais(raiz, projeto, {
      aoMudarTerminais: (regs) => {
        const conhecidos = ativo === projeto.id ? estado.terminais : [];
        if (contagem[projeto.id] === regs.length && assinaturaTerminais(conhecidos) === assinaturaTerminais(regs)) return;
        contagem[projeto.id] = regs.length;
        if (ativo === projeto.id) doAtivo = { projetoId: projeto.id, regs };
        redesenhar();
      },
      aoFecharProjeto: () => { ativo = null; irPara('inicio'); },
    });
  };
  aoMudarTela((t) => desenharTela(t, { boasVindas: contexto, aoConcluir: () => irPara('terminais'), terminais, aparencia }));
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
