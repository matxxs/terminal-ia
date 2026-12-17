// O que o git escreve, lido sem rodar nada: o status, os nomes de um commit, a mensagem que ele prepara para a junção e o aviso dos
// commits que ficaram para trás. Texto entra, objeto sai; quem roda o git é servico.ts. Testado em test/git-saidas.test.ts.
import { partesDoCaminho } from '../../shared/arquivos.ts';
import { MAX_MUDANCAS, type MarcaMudanca, type Mudanca, type MudancaFixa } from '../../shared/git.ts';

export interface MudancaInterna extends Mudanca { naoAcompanhado: boolean }
export interface Status {
  ramo: string | null;
  /** O commit do HEAD (branch.oid); null: sem commit ainda, ou status sem --branch. */
  cabeca: string | null;
  servidor: string | null;
  temCommit: boolean;
  puxar: number;
  enviar: number;
  mudancas: MudancaInterna[];
  cortado: boolean;
  /** Os caminhos (da raiz) que o Windows não aceita, de todo o status, dentro ou fora da pasta do projeto. */
  invalidos: string[];
}
/** Uma linha "u" do status: o arquivo em conflito, a partir da raiz do repositório. */
export interface LinhaConflito { caminho: string; xy: string; submodulo: boolean }

/** `n` campos separados por espaço e o resto (o caminho, que pode ter espaços). */
function campos(linha: string, n: number): string[] | null {
  const partes: string[] = [];
  let i = 0;
  for (let k = 0; k < n; k++) {
    const j = linha.indexOf(' ', i);
    if (j < 0) return null;
    partes.push(linha.slice(i, j));
    i = j + 1;
  }
  partes.push(linha.slice(i));
  return partes;
}

/** Uma linha "# branch.…" do status: o ramo, o commit, o servidor e as contas com ele. */
function lerCabecalho(s: Status, linha: string): void {
  const [chave, ...resto] = linha.slice(2).split(' ');
  const valor = resto.join(' ');
  if (chave === 'branch.oid') { s.temCommit = valor !== '(initial)'; s.cabeca = s.temCommit && /^[0-9a-f]{40,64}$/.test(valor) ? valor : null; }
  else if (chave === 'branch.head') s.ramo = valor === '(detached)' ? null : valor;
  else if (chave === 'branch.upstream') s.servidor = valor;
  else if (chave === 'branch.ab') {
    const m = /^\+(\d+) -(\d+)$/.exec(valor);
    if (m) { s.enviar = Number(m[1]); s.puxar = Number(m[2]); }
  }
}

/**
 * `git status --porcelain=v2 --branch -z`: caminhos a partir da raiz do repositório; ficam os da pasta do projeto, a partir dela.
 * Um caminho aparece uma vez só. Com "/" no fim, é outro repositório dentro da pasta; apagado no índice e novo na pasta, foi
 * tirado do git (git rm --cached): os dois ficam fixos, fora do commit. Nome que o Windows não aceita (de qualquer pasta) fica de
 * fora, em `invalidos`.
 */
export function interpretarStatus(texto: string, prefixo: string): Status & { conflitos: LinhaConflito[] } {
  const s: Status & { conflitos: LinhaConflito[] } = {
    ramo: null, cabeca: null, servidor: null, temCommit: true, puxar: 0, enviar: 0, mudancas: [], cortado: false, invalidos: [], conflitos: [],
  };
  const vistos = new Map<string, MudancaInterna>();
  const invalidos = new Set<string>();
  const daPasta = (c: string): string | null => (c.startsWith(prefixo) && c.length > prefixo.length ? c.slice(prefixo.length) : null);
  const por = (bruto: string | undefined, marca: MarcaMudanca, o: { naoAcompanhado?: boolean; parcial?: boolean } = {}): void => {
    if (bruto === undefined) return;
    const deRaiz = bruto.endsWith('/') ? bruto.slice(0, -1) : bruto;
    if (partesDoCaminho(deRaiz) === null) { invalidos.add(deRaiz); return; }
    let c = daPasta(bruto);
    if (c === null) return;
    let fixo: MudancaFixa | undefined;
    if (c.endsWith('/')) {
      c = c.slice(0, -1);
      fixo = 'repositorio';
    }
    const antes = vistos.get(c);
    if (antes) {
      if ((antes.marca === 'D' && !antes.naoAcompanhado && o.naoAcompanhado) || (marca === 'D' && !o.naoAcompanhado && antes.naoAcompanhado)) {
        antes.marca = 'D';
        antes.naoAcompanhado = false;
        antes.fixo = 'tirado';
        delete antes.parcial;
      }
      return;
    }
    if (s.mudancas.length >= MAX_MUDANCAS) { s.cortado = true; return; }
    const m: MudancaInterna = { caminho: c, marca, naoAcompanhado: Boolean(o.naoAcompanhado) };
    if (o.parcial) m.parcial = true;
    if (fixo) m.fixo = fixo;
    s.mudancas.push(m);
    vistos.set(c, m);
  };
  const registros = texto.split('\0');
  for (let i = 0; i < registros.length; i++) {
    const r = registros[i]!;
    if (r.startsWith('# ')) {
      lerCabecalho(s, r);
    } else if (r.startsWith('? ')) {
      por(r.slice(2), 'A', { naoAcompanhado: true });
    } else if (r.startsWith('1 ')) {
      const f = campos(r, 8);
      if (!f) continue;
      const [x, y] = [f[1]![0], f[1]![1]];
      if (x === 'A' && y === 'D') { // novo no índice e apagado da pasta: nada em relação ao commit (mas o nome conta)
        if (partesDoCaminho(f[8]) === null) invalidos.add(f[8]!);
        continue;
      }
      por(f[8], x === 'D' || y === 'D' ? 'D' : x === 'A' ? 'A' : 'M', { parcial: x !== '.' && y !== '.' });
    } else if (r.startsWith('2 ')) {
      const f = campos(r, 9);
      const origem = registros[++i];
      if (!f) continue;
      if (f[1]![1] !== 'D') por(f[9], 'A', { parcial: f[1]![1] !== '.' });
      if (f[1]![0] === 'R') por(origem, 'D'); // renomeado: o nome antigo sai
    } else if (r.startsWith('u ')) {
      const f = campos(r, 10);
      if (!f) continue;
      if (partesDoCaminho(f[10]) === null) invalidos.add(f[10]!);
      s.conflitos.push({ caminho: f[10]!, xy: f[1]!, submodulo: f[2]!.startsWith('S') });
    }
  }
  s.invalidos = [...invalidos];
  return s;
}

/** Os nomes que o Windows não aceita na saída de `git ls-tree -r -z --name-only` (GIT.arvoreHead). */
export function nomesInvalidos(saida: string): string[] {
  return saida.split('\0').filter((c) => c !== '' && partesDoCaminho(c) === null);
}

/** O ramo da primeira linha da mensagem que o git preparou para a junção. */
export function ramoQueChega(mensagem: string, servidor: string | null): string | null {
  const m = /^Merge (?:remote-tracking )?(?:branch|tag|commit) '([^']+)'( of )?/.exec(mensagem.split(/\r?\n/)[0] ?? '');
  if (!m) return null;
  return m[2] && servidor ? servidor : m[1]!;
}

/** Os commits que ficaram para trás ao sair de fora de um ramo (o aviso do git switch): quantos e o mais recente. */
export function commitsParaTras(aviso: string): { quantos: number; commit: string | null } | null {
  const m = /you are leaving (\d+) commits? behind/i.exec(aviso);
  if (!m) return null;
  return { quantos: Number(m[1]), commit: /^\s+([0-9a-f]{7,64}) /m.exec(aviso.slice(m.index))?.[1] ?? null };
}
