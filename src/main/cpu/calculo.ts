/**
 * Cálculo puro do CPU por terminal: duas leituras de processos e o pid raiz de cada terminal viram o percentual do computador
 * inteiro (todos os núcleos lógicos, como no Gerenciador de Tarefas). Não toca no sistema e não importa o Electron.
 *
 * Tudo em microssegundos. `instante` é monotônico (mede o intervalo); `relogio` e `criacao` são a hora do sistema (só servem para
 * comparar quem nasceu antes de quem). `ram` é a memória privada em uso, em bytes (sem ela: não medida).
 */
export interface Processo { pid: number; ppid: number; criacao: number; cpu: number; ram?: number }
export interface Snapshot { instante: number; relogio: number; processos: Processo[] }
/** `projeto`: a pasta do terminal, quando quem chama sabe (vai junto na medida para o menu somar por pasta). */
export interface Raiz { id: string; pid: number; projeto?: number }
/** Processos (por `pid:criacao`) que pertencem a cada terminal; vai de uma medida para a seguinte (órfãos continuam do terminal). */
export type Membros = Map<string, Set<string>>;
export interface ResultadoCpu {
  /** Percentual do computador inteiro por id de terminal, sempre entre 0 e 100; sem quem não tem nada na leitura. */
  cpu: Record<string, number>;
  /** Memória privada em uso (bytes) por id de terminal, na leitura de agora; ausente se a leitura não trouxe memória. */
  ram?: Record<string, number>;
  membros: Membros;
}

/** Pid do processo ocioso do sistema: o tempo de CPU dele é o tempo parado de todos os núcleos. */
const PID_OCIOSO = 0;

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

/** Filhos de cada processo, pelo pid do pai. */
function filhosDe(agora: Map<number, Processo>): Map<number, Processo[]> {
  const filhos = new Map<number, Processo[]>();
  for (const p of agora.values()) {
    // Aresta só se o pai existe e é mais velho que o filho: pid reaproveitado nunca vira pai de quem já existia.
    const pai = agora.get(p.ppid);
    if (!pai || pai === p || !(p.criacao > pai.criacao)) continue;
    const lista = filhos.get(pai.pid);
    if (lista) lista.push(p); else filhos.set(pai.pid, [p]);
  }
  return filhos;
}

interface Semente { id: string; p: Processo }
/** Cada semente anda pelos filhos e os toma para o seu terminal; um processo já de outro terminal (aninhado) não é cruzado. */
function tomarDescendentes(sementes: Semente[], agora: Map<number, Processo>, dono: Map<string, string>): void {
  const filhos = filhosDe(agora);
  for (let i = 0; i < sementes.length; i++) {
    const s = sementes[i]!;
    for (const f of filhos.get(s.p.pid) ?? []) {
      const k = chave(f);
      if (dono.has(k)) continue;
      dono.set(k, s.id);
      sementes.push({ id: s.id, p: f });
    }
  }
}

interface Reparticao {
  /** Os terminais, na ordem em que vieram, sem repetir. */
  ids: string[];
  /** Chave do processo -> id do terminal. */
  dono: Map<string, string>;
  /** Terminais com algo na leitura. Os outros (raiz sumida e nada herdado) ficam fora do resultado: 0 seria um valor inventado. */
  medidos: Set<string>;
}

/** De qual terminal é cada processo da leitura: as raízes, depois os órfãos que já eram dele, depois os filhos de uns e outros. */
function repartir(agora: Map<number, Processo>, raizes: Raiz[], membrosAnteriores?: Membros): Reparticao {
  const dono = new Map<string, string>();
  const sementes: Semente[] = [];
  const ids: string[] = [];
  const vistos = new Set<string>();
  const medidos = new Set<string>();
  for (const r of raizes) {
    if (!r || typeof r.id !== 'string' || vistos.has(r.id)) continue;
    vistos.add(r.id);
    ids.push(r.id);
    const p = agora.get(r.pid);
    if (!p) continue; // raiz sumida (acabou de nascer, ou de terminar)
    medidos.add(r.id);
    if (dono.has(chave(p))) continue; // pid já tomado por outro terminal: este é medido, e nada é dele
    dono.set(chave(p), r.id);
    sementes.push({ id: r.id, p });
  }
  const porChave = new Map<string, Processo>();
  for (const p of agora.values()) porChave.set(chave(p), p);
  // Órfãos herdados entram depois das raízes: uma raiz aninhada nunca é roubada.
  for (const id of ids) {
    for (const k of membrosAnteriores?.get(id) ?? []) {
      const p = porChave.get(k);
      if (p && !dono.has(k)) { dono.set(k, id); sementes.push({ id, p }); medidos.add(id); }
    }
  }
  tomarDescendentes(sementes, agora, dono);
  return { ids, dono, medidos };
}

/** O que o processo gastou entre as duas leituras; zero ou menos não conta. */
function gastoNoIntervalo(p: Processo, antigo: Processo | undefined, relogioAnterior: number): number {
  if (antigo) return p.cpu - antigo.cpu; // CPU que diminui (contador reiniciado) não conta
  if (p.criacao >= relogioAnterior) return p.cpu; // nasceu no intervalo: tudo o que gastou foi dentro dele
  return 0; // existia mas não foi visto antes: o passado é desconhecido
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
  const { ids, dono, medidos } = repartir(agora, raizes, membrosAnteriores);

  const soma = new Map<string, number>();
  const membros: Membros = new Map();
  const comRam = [...agora.values()].some((p) => p.ram !== undefined);
  const ram = new Map<string, number>();
  for (const id of ids) { soma.set(id, 0); membros.set(id, new Set()); ram.set(id, 0); }
  for (const p of agora.values()) {
    const k = chave(p);
    const id = dono.get(k);
    if (id === undefined) continue;
    membros.get(id)?.add(k);
    if (finito(p.ram) && p.ram > 0) ram.set(id, (ram.get(id) ?? 0) + p.ram);
    const delta = gastoNoIntervalo(p, antes.get(k), anterior.relogio);
    if (!(delta > 0)) continue;
    soma.set(id, (soma.get(id) ?? 0) + Math.min(delta, capacidade)); // um processo não passa do que o computador entrega
  }

  const cpu: Record<string, number> = {};
  const comValor = ids.filter((id) => medidos.has(id));
  for (const id of comValor) {
    const pct = ((soma.get(id) ?? 0) / capacidade) * 100;
    cpu[id] = finito(pct) ? Math.min(100, Math.max(0, pct)) : 0;
  }
  if (!comRam) return { cpu, membros };
  return { cpu, ram: Object.fromEntries(comValor.map((id) => [id, ram.get(id) ?? 0])), membros };
}

/**
 * CPU do computador inteiro (todos os programas, não só os terminais), de 0 a 100: o que não foi tempo parado. Vem das mesmas
 * duas leituras: o processo ocioso (pid 0) acumula o tempo parado de todos os núcleos. undefined se não dá para calcular.
 */
export function calcularComputador(anterior: Snapshot, atual: Snapshot, nucleos: number): number | undefined {
  const dt = atual.instante - anterior.instante;
  if (!finito(dt) || dt < INTERVALO_MINIMO_US) return undefined;
  const n = finito(nucleos) && nucleos >= 1 ? Math.floor(nucleos) : 1;
  const ocioso = (s: Snapshot): Processo | undefined => s.processos.find((p) => p && p.pid === PID_OCIOSO);
  const antes = ocioso(anterior);
  const agora = ocioso(atual);
  if (!antes || !agora || !finito(antes.cpu) || !finito(agora.cpu)) return undefined;
  const parado = agora.cpu - antes.cpu;
  if (!(parado >= 0)) return undefined;
  const pct = 100 * (1 - Math.min(parado, dt * n) / (dt * n));
  return finito(pct) ? Math.min(100, Math.max(0, pct)) : undefined;
}
