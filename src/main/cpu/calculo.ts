/**
 * Cálculo puro do CPU por terminal: duas leituras de processos e o pid raiz de cada terminal viram o percentual do computador
 * inteiro (todos os núcleos lógicos, como no Gerenciador de Tarefas). Não toca no sistema e não importa o Electron.
 *
 * Tudo em microssegundos. `instante` é monotônico (mede o intervalo); `relogio` e `criacao` são a hora do sistema (só servem para
 * comparar quem nasceu antes de quem).
 */
export interface Processo { pid: number; ppid: number; criacao: number; cpu: number }
export interface Snapshot { instante: number; relogio: number; processos: Processo[] }
export interface Raiz { id: string; pid: number }
/** Processos (por `pid:criacao`) que pertencem a cada terminal; vai de uma medida para a seguinte (órfãos continuam do terminal). */
export type Membros = Map<string, Set<string>>;
export interface ResultadoCpu {
  /** Percentual do computador inteiro por id de terminal, sempre entre 0 e 100. */
  cpu: Record<string, number>;
  membros: Membros;
}

/** Intervalo menor que isto (100 ms) dá percentual instável: não se calcula. */
export const INTERVALO_MINIMO_US = 100_000;

const chave = (p: Processo): string => p.pid + ':' + p.criacao;
const finito = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Descarta entradas sem números válidos; pid repetido fica com a última. */
function sanear(processos: Processo[]): Map<number, Processo> {
  const porPid = new Map<number, Processo>();
  for (const p of processos) {
    if (!p || !finito(p.pid) || !finito(p.ppid) || !finito(p.criacao) || !finito(p.cpu) || p.cpu < 0) continue;
    porPid.set(p.pid, p);
  }
  return porPid;
}

/**
 * `membrosAnteriores`: o que o cálculo anterior devolveu. Um processo que já era do terminal e continua vivo segue dele mesmo
 * depois que o pai morreu (o pid do pai deixa de existir e a árvore não o alcançaria mais).
 * Devolve null se o intervalo não serve (relógio que voltou, intervalo perto de zero ou dados inválidos).
 */
export function calcularCpu(anterior: Snapshot, atual: Snapshot, raizes: Raiz[], nucleos: number, membrosAnteriores?: Membros): ResultadoCpu | null {
  const dt = atual.instante - anterior.instante;
  if (!finito(dt) || dt < INTERVALO_MINIMO_US) return null;
  const n = finito(nucleos) && nucleos >= 1 ? Math.floor(nucleos) : 1;
  const capacidade = dt * n; // microssegundos de CPU que o computador inteiro entrega no intervalo

  const antes = new Map<string, Processo>();
  for (const p of sanear(anterior.processos).values()) antes.set(chave(p), p);
  const agora = sanear(atual.processos);
  const filhos = new Map<number, Processo[]>();
  for (const p of agora.values()) {
    // Aresta só se o pai existe e é mais velho que o filho: pid reaproveitado nunca vira pai de quem já existia.
    const pai = agora.get(p.ppid);
    if (!pai || pai === p || !(p.criacao > pai.criacao)) continue;
    const lista = filhos.get(pai.pid);
    if (lista) lista.push(p); else filhos.set(pai.pid, [p]);
  }

  const dono = new Map<string, string>(); // chave do processo -> id do terminal
  const sementes: Array<{ id: string; p: Processo }> = [];
  const ids: string[] = [];
  const vistos = new Set<string>();
  for (const r of raizes) {
    if (!r || typeof r.id !== 'string' || vistos.has(r.id)) continue;
    vistos.add(r.id);
    ids.push(r.id);
    const p = agora.get(r.pid);
    if (!p || dono.has(chave(p))) continue; // raiz sumida, ou pid já tomado por outro terminal
    dono.set(chave(p), r.id);
    sementes.push({ id: r.id, p });
  }
  const porChave = new Map<string, Processo>();
  for (const p of agora.values()) porChave.set(chave(p), p);
  // Órfãos herdados entram depois das raízes: uma raiz aninhada nunca é roubada.
  for (const id of ids) {
    for (const k of membrosAnteriores?.get(id) ?? []) {
      const p = porChave.get(k);
      if (p && !dono.has(k)) { dono.set(k, id); sementes.push({ id, p }); }
    }
  }
  // Cada semente anda pelos filhos; um processo já de outro terminal (aninhado) não é cruzado.
  for (let i = 0; i < sementes.length; i++) {
    const s = sementes[i]!;
    for (const f of filhos.get(s.p.pid) ?? []) {
      const k = chave(f);
      if (dono.has(k)) continue;
      dono.set(k, s.id);
      sementes.push({ id: s.id, p: f });
    }
  }

  const soma = new Map<string, number>();
  const membros: Membros = new Map();
  for (const id of ids) { soma.set(id, 0); membros.set(id, new Set()); }
  for (const p of agora.values()) {
    const k = chave(p);
    const id = dono.get(k);
    if (id === undefined) continue;
    membros.get(id)?.add(k);
    const antigo = antes.get(k);
    let delta: number;
    if (antigo) delta = p.cpu - antigo.cpu; // CPU que diminui (contador reiniciado) não conta
    else if (p.criacao >= anterior.relogio) delta = p.cpu; // nasceu no intervalo: tudo o que gastou foi dentro dele
    else delta = 0; // existia mas não foi visto antes: o passado é desconhecido
    if (!(delta > 0)) continue;
    soma.set(id, (soma.get(id) ?? 0) + Math.min(delta, capacidade)); // um processo não passa do que o computador entrega
  }

  const cpu: Record<string, number> = {};
  for (const id of ids) {
    const pct = ((soma.get(id) ?? 0) / capacidade) * 100;
    cpu[id] = finito(pct) ? Math.min(100, Math.max(0, pct)) : 0;
  }
  return { cpu, membros };
}
