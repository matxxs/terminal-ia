import { TEMAS } from '../shared/temas.ts';
import type { Tema } from '../shared/temas.ts';
import { aplicarTema } from './tema.ts';
import { irPara, aoMudarTela, type Tela } from './roteador.ts';
import { montarLateral } from './componentes/lateral.ts';
import { avisar } from './componentes/avisos.ts';
import { mesclarProjeto } from './projetos-lista.ts';
import { montarBoasVindas } from './telas/boas-vindas.ts';
import { montarAparencia } from './telas/aparencia.ts';
import { desserializarImportados, escolherTemaAtivo, serializarImportados } from './telas/aparencia-logica.ts';
import { montarSemProjeto, montarTerminais } from './telas/terminais.ts';
import type { Projeto } from '../main/db.ts';

const TITULOS: Record<Tela, string> = {
  inicio: 'Início', terminais: 'Terminais', aparencia: 'Aparência e temas', orquestrar: 'Orquestrar',
  memoria: 'Memória e conhecimento', permissoes: 'Permissões', clis: 'CLIs e modelos', uso: 'Uso e custos',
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
  const h = document.createElement('h1');
  h.textContent = TITULOS[tela];
  principal.replaceChildren(h);
}

async function contar(id: number): Promise<number> {
  try { return (await window.api.terminais.listar(id)).length; } catch { return 0; }
}

async function iniciar(): Promise<void> {
  const lidos = desserializarImportados(await window.api.config.obter<unknown>('temas.importados', []));
  let importados: Tema[] = lidos.temas;
  // Limpa do disco o que era inválido, para o aviso não repetir a cada abertura (falha na gravação é ignorada).
  if (lidos.descartados > 0) { try { await window.api.config.salvar('temas.importados', serializarImportados(importados)); } catch { /* segue */ } }
  const ativoSalvo = await window.api.config.obter<unknown>('tema', 'grafite');
  const temaInicial = escolherTemaAtivo(ativoSalvo, [...TEMAS, ...importados]);
  let temaAtivoId = temaInicial.id;
  aplicarTema(temaInicial);

  let nome = (await window.api.config.obter<string>('usuario.nome', '')).trim();
  let projetos: Projeto[] = await window.api.projetos.listar();
  const contagem: Record<number, number> = {};
  const recontar = async (): Promise<void> => {
    const n = await Promise.all(projetos.map((p) => contar(p.id)));
    projetos.forEach((p, i) => { contagem[p.id] = n[i]!; });
  };
  await recontar();
  let ativo: number | null = projetos[0]?.id ?? null;

  const estado = {
    get nome() { return nome; }, projetos, contagem,
    get projetoAtivo() { return ativo; },
    aoEscolherPasta: () => { void adicionar(); },
    aoEscolherProjeto: (id: number) => { ativo = id; irPara('terminais'); },
  };
  const redesenhar = montarLateral(estado);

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
      aoMudarQuantidade: (n) => {
        if (contagem[projeto.id] === n) return;
        contagem[projeto.id] = n;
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

// Soltar um arquivo fora da área de soltar não pode navegar a janela para ele.
window.addEventListener('dragover', (e) => { e.preventDefault(); });
window.addEventListener('drop', (e) => { e.preventDefault(); });

void iniciar();
