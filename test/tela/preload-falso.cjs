// window.api falsa: projetos e terminais em memória. window.falso manda eventos e saída, atrasa respostas e conta o que a
// tela pediu.
const { contextBridge } = require('electron');

const { projetos, terminais, instaladas, demoras, config, lembrar } = JSON.parse(decodeURIComponent(process.argv.find((a) => a.startsWith('--cenario=')).slice(10)));
const NOMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', comum: 'Terminal' };
const pedidos = { redimensionar: [], escrever: [], fechar: [], criar: [], renomear: [], salvar: [], colar: 0, escolher: 0, cpu: [], dispensar: [] };
const esperas = { detectar: 0, listar: 0, criar: 0, fechar: 0, salvar: 0, subagentes: 0, ...demoras };
const ok = (dados) => ({ ok: true, dados });
const ouvintes = { dados: new Set(), eventos: new Set(), subagentes: new Set(), cpu: new Set() };
const subagentes = []; // em andamento, como os guarda src/main/subagentes/central.ts
let motivoSemPaineis = null;
const ouvir = (conjunto) => (cb) => { conjunto.add(cb); return () => { conjunto.delete(cb); }; };
const registro = ({ estado, ...r }) => r;
const demora = (qual) => new Promise((r) => { setTimeout(r, esperas[qual]); });
const falhas = new Set(); // o que responde com erro
const erro = { ok: false, erro: 'Falhou.' };
const sumidos = new Set(); // pastas que deixaram de existir
// lembrar: o que a página grava sobrevive a recarregar a página (e só a ela: cada janela de teste tem a sua sessionStorage).
if (lembrar) Object.assign(config, JSON.parse(sessionStorage.getItem('falso.config') ?? '{}'));

contextBridge.exposeInMainWorld('api', {
  config: {
    obter: async (chave, padrao) => config[chave] ?? padrao,
    salvar: async (chave, valor) => {
      pedidos.salvar.push([chave, valor]);
      await demora('salvar');
      if (falhas.has('salvar')) return erro;
      config[chave] = valor;
      if (lembrar) sessionStorage.setItem('falso.config', JSON.stringify(config));
      return ok(null);
    },
  },
  projetos: {
    escolher: async () => { pedidos.escolher++; return ok(null); }, listar: async () => projetos,
    adicionar: async (caminho) => (sumidos.has(caminho) ? { ok: false, erro: 'A pasta não existe.', codigo: 'inexistente' } : ok(projetos.find((p) => p.caminho === caminho))),
    remover: async (id) => { if (sumidos.size > 0) projetos.splice(projetos.findIndex((p) => p.id === id), 1); return ok(null); },
    ramo: async () => ok('main'),
  },
  clis: {
    detectar: async () => {
      await demora('detectar');
      return Object.keys(NOMES).filter((t) => t !== 'comum').map((t) => ({ tipo: t, nome: NOMES[t], caminho: instaladas.includes(t) ? `C:\\${t}.cmd` : null }));
    },
  },
  caminhoDoArquivo: () => '',
  terminais: {
    criar: async (projetoId, tipo) => {
      pedidos.criar.push([projetoId, tipo]);
      await demora('criar');
      const n = 1 + Math.max(0, ...terminais.filter((t) => t.projetoId === projetoId).map((t) => parseInt(t.titulo, 10)));
      const t = { id: `p${projetoId}n${n}`, projetoId, tipo, titulo: `${n} · ${NOMES[tipo]}`, nome: null, criadoEm: Date.now(), estado: 'ocioso' };
      terminais.push(t);
      return ok(registro(t));
    },
    listar: async (projetoId) => {
      await demora('listar');
      return terminais.filter((t) => t.projetoId === projetoId).map(registro);
    },
    escrever: (id, dados) => { pedidos.escrever.push([id, dados]); },
    redimensionar: (id, cols, rows) => { pedidos.redimensionar.push([id, cols, rows]); },
    renomear: async (id, nome) => {
      pedidos.renomear.push([id, nome]);
      const t = terminais.find((x) => x.id === id);
      t.nome = nome || null;
      return ok(registro(t));
    },
    fechar: async (id) => {
      pedidos.fechar.push(id);
      await demora('fechar');
      terminais.splice(terminais.findIndex((t) => t.id === id), 1);
      for (const s of subagentes.filter((x) => x.terminalId === id)) encerrarSub(id, s.agentId, 'terminal');
      return ok(null);
    },
    reproduzir: async (id) => ({ dados: '', estado: terminais.find((t) => t.id === id)?.estado ?? 'encerrado' }),
    colar: async () => { pedidos.colar++; return falhas.has('colar') ? erro : ok(null); },
  },
  cpu: {
    // Guarda também se já havia quem ouvisse as medidas: a tela assina antes de ligar.
    ligar: async (ligar) => { pedidos.cpu.push([ligar, ouvintes.cpu.size]); return falhas.has('cpu') ? erro : ok(null); },
    aoMedir: ouvir(ouvintes.cpu),
  },
  subagentes: {
    estado: async () => {
      const retrato = structuredClone({ disponivel: motivoSemPaineis === null, motivo: motivoSemPaineis, ativos: subagentes }); // o da hora do pedido
      await demora('subagentes');
      return ok(retrato);
    },
    dispensar: async (terminalId, agentId) => { pedidos.dispensar.push([terminalId, agentId]); return ok(null); },
  },
  aoDados: ouvir(ouvintes.dados),
  aoEvento: ouvir(ouvintes.eventos),
  aoDadosSubagente: ouvir(ouvintes.subagentes),
});
const evento = (e) => { for (const cb of ouvintes.eventos) cb({ ...e, ts: Date.now() }); };
const acharSub = (terminalId, agentId) => subagentes.findIndex((s) => s.terminalId === terminalId && s.agentId === agentId);
function encerrarSub(terminalId, agentId, motivo = 'fim') {
  subagentes.splice(acharSub(terminalId, agentId), 1);
  evento({ tipo: 'subagente.encerrado', terminalId, agentId, motivo });
}
contextBridge.exposeInMainWorld('falso', {
  pedidos: () => structuredClone(pedidos),
  assinaturas: () => Object.values(ouvintes).reduce((n, o) => n + o.size, 0),
  demorar: (qual, ms) => { esperas[qual] = ms; },
  falhar: (qual, sim) => { if (sim) falhas.add(qual); else falhas.delete(qual); },
  medir: (porTerminal) => { for (const cb of ouvintes.cpu) cb(porTerminal ? { disponivel: true, porTerminal } : { disponivel: false }); },
  dados: (id, texto) => { for (const cb of ouvintes.dados) cb(id, texto); },
  estado: (terminalId, estado) => {
    const t = terminais.find((x) => x.id === terminalId);
    if (t) t.estado = estado;
    evento({ tipo: 'terminal.estado', terminalId, estado });
  },
  nome: (terminalId, nome) => {
    const t = terminais.find((x) => x.id === terminalId);
    if (t) t.nome = nome;
    evento({ tipo: 'terminal.nome', terminalId, nome });
  },
  iniciarSub: (terminalId, agentId, agentType = 'Explore') => {
    subagentes.push({ terminalId, sessionId: 's', agentId, agentType, texto: '', entregues: 0, iniciadoEm: Date.now() });
    evento({ tipo: 'subagente.iniciado', terminalId, sessionId: 's', agentId, agentType, transcriptPath: 'x' });
  },
  textoSub: (terminalId, agentId, texto) => {
    const s = subagentes[acharSub(terminalId, agentId)];
    const inicio = s.entregues;
    s.texto += texto;
    s.entregues += texto.length;
    for (const cb of ouvintes.subagentes) cb({ terminalId, agentId, texto, inicio });
  },
  encerrarSub: (terminalId, agentId) => { encerrarSub(terminalId, agentId); },
  /** Por que os próximos Claudes abrem sem painéis; null: abrem com eles. */
  semPaineis: (motivo) => { motivoSemPaineis = motivo; },
  /** A pasta do projeto deixou de existir: abrir pela barra lateral falha, e ele sai dos recentes. */
  sumir: (caminho) => { sumidos.add(caminho); },
});
