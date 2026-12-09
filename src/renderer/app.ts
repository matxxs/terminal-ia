import { TEMAS } from '../shared/temas.ts';
import { aplicarTema } from './tema.ts';
import { irPara, aoMudarTela, type Tela } from './roteador.ts';
import { montarLateral } from './componentes/lateral.ts';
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

async function iniciar(): Promise<void> {
  const idTema = await window.api.config.obter<string>('tema', 'grafite');
  aplicarTema(TEMAS.find((t) => t.id === idTema) ?? TEMAS[0]!);

  const nome = (await window.api.config.obter<string>('usuario.nome', '')).trim();
  const projetos: Projeto[] = await window.api.projetos.listar();
  let ativo: number | null = projetos[0]?.id ?? null;

  const adicionar = async (): Promise<void> => {
    const r = await window.api.projetos.escolher();
    if (r.ok && r.dados) { projetos.push(r.dados); ativo = r.dados.id; irPara('terminais'); }
  };
  montarLateral({
    nome, projetos, contagem: {}, get projetoAtivo() { return ativo; },
    aoEscolherPasta: () => { void adicionar(); },
    aoEscolherProjeto: (id) => { ativo = id; irPara('terminais'); },
  });
  aoMudarTela((t) => desenharTela(t, nome === ''));
  irPara(nome === '' ? 'inicio' : 'terminais');
}

void iniciar();
