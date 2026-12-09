import { TEMAS } from '../shared/temas.ts';
import { aplicarTema } from './tema.ts';
import { irPara, aoMudarTela, type Tela } from './roteador.ts';
import { montarLateral } from './componentes/lateral.ts';
import { avisar } from './componentes/avisos.ts';
import { mesclarProjeto } from './projetos-lista.ts';
import type { Projeto } from '../main/db.ts';

const TITULOS: Record<Tela, string> = {
  inicio: 'Início', terminais: 'Terminais', aparencia: 'Aparência e temas', orquestrar: 'Orquestrar',
  memoria: 'Memória e conhecimento', permissoes: 'Permissões', clis: 'CLIs e modelos', uso: 'Uso e custos',
};

function desenharTela(tela: Tela, boasVindas: boolean): void {
  const principal = document.getElementById('principal')!;
  const h = document.createElement('h1');
  h.textContent = tela === 'inicio' && boasVindas ? 'Boas-vindas' : TITULOS[tela];
  principal.replaceChildren(h);
}

async function contar(id: number): Promise<number> {
  try { return (await window.api.terminais.listar(id)).length; } catch { return 0; }
}

async function iniciar(): Promise<void> {
  const idTema = await window.api.config.obter<string>('tema', 'grafite');
  aplicarTema(TEMAS.find((t) => t.id === idTema) ?? TEMAS[0]!);

  const nome = (await window.api.config.obter<string>('usuario.nome', '')).trim();
  let projetos: Projeto[] = await window.api.projetos.listar();
  const contagem: Record<number, number> = {};
  const recontar = async (): Promise<void> => {
    const n = await Promise.all(projetos.map((p) => contar(p.id)));
    projetos.forEach((p, i) => { contagem[p.id] = n[i]!; });
  };
  await recontar();
  let ativo: number | null = projetos[0]?.id ?? null;

  const estado = {
    nome, projetos, contagem,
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

  aoMudarTela((t) => desenharTela(t, nome === ''));
  irPara(nome === '' ? 'inicio' : 'terminais');
}

void iniciar();
