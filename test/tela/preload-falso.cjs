// window.api falsa: projetos e terminais em memória. window.falso manda eventos e saída, atrasa respostas e conta o que a
// tela pediu.
const { contextBridge } = require('electron');

const { projetos, terminais, instaladas, demoras, config } = JSON.parse(decodeURIComponent(process.argv.find((a) => a.startsWith('--cenario=')).slice(10)));
const NOMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', comum: 'Terminal' };
const pedidos = { redimensionar: [], escrever: [], fechar: [], criar: [], renomear: [], salvar: [], colar: 0, escolher: 0, cpu: [] };
const esperas = { detectar: 0, listar: 0, criar: 0, fechar: 0, salvar: 0, ...demoras };
const ok = (dados) => ({ ok: true, dados });
const ouvintes = { dados: new Set(), eventos: new Set(), cpu: new Set() };
const ouvir = (conjunto) => (cb) => { conjunto.add(cb); return () => { conjunto.delete(cb); }; };
const registro = ({ estado, ...r }) => r;
const demora = (qual) => new Promise((r) => { setTimeout(r, esperas[qual]); });
const falhas = new Set(); // o que responde com erro
const erro = { ok: false, erro: 'Falhou.' };

contextBridge.exposeInMainWorld('api', {
  config: {
    obter: async (chave, padrao) => config[chave] ?? padrao,
    salvar: async (chave, valor) => {
      pedidos.salvar.push([chave, valor]);
      await demora('salvar');
      if (falhas.has('salvar')) return erro;
      config[chave] = valor;
      return ok(null);
    },
  },
  projetos: {
    escolher: async () => { pedidos.escolher++; return ok(null); }, adicionar: async (caminho) => ok(projetos.find((p) => p.caminho === caminho)), listar: async () => projetos,
    remover: async () => ok(null), ramo: async () => ok('main'),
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
  aoDados: ouvir(ouvintes.dados),
  aoEvento: ouvir(ouvintes.eventos),
});
const evento = (e) => { for (const cb of ouvintes.eventos) cb({ ...e, ts: Date.now() }); };
contextBridge.exposeInMainWorld('falso', {
  pedidos: () => structuredClone(pedidos),
  assinaturas: () => ouvintes.dados.size + ouvintes.eventos.size + ouvintes.cpu.size,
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
});
