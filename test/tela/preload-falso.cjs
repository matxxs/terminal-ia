// window.api falsa: projetos e terminais em memória. window.falso manda eventos e saída, atrasa respostas e conta o que a
// tela pediu.
const { contextBridge } = require('electron');

// Antes de qualquer script da página: copiar, recortar e colar nunca chegam à área de transferência de verdade, que é a do
// usuário. Nem pelo execCommand (o que o app usa), nem por navigator.clipboard. O que seria copiado fica em window.copiados.
contextBridge.executeInMainWorld({
  func: () => {
    window.copiados = [];
    window.copiarFalha = false;
    const comando = (nome) => {
      if (window.copiarFalha) return false;
      const e = new ClipboardEvent(nome, { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
      (document.activeElement ?? document.body).dispatchEvent(e);
      window.copiados.push([nome, e.clipboardData.getData('text/plain')]);
      return true;
    };
    Object.defineProperty(Document.prototype, 'execCommand', { configurable: true, writable: true, value: comando });
    const api = { writeText: async (t) => { window.copiados.push(['writeText', String(t)]); }, write: async () => { window.copiados.push(['write', '']); }, readText: async () => '', read: async () => [] };
    Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get: () => api });
  },
});

const { projetos, terminais, instaladas, tema, demoras } = JSON.parse(decodeURIComponent(process.argv.find((a) => a.startsWith('--cenario=')).slice(10)));
const NOMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', comum: 'Terminal' };
const pedidos = { redimensionar: [], escrever: [], fechar: [], criar: [], renomear: [], salvar: [] };
const esperas = { detectar: 0, listar: 0, criar: 0, fechar: 0, salvar: 0, ...demoras };
const ok = (dados) => ({ ok: true, dados });
const ouvintes = { dados: new Set(), eventos: new Set() };
const ouvir = (conjunto) => (cb) => { conjunto.add(cb); return () => { conjunto.delete(cb); }; };
const registro = ({ estado, ...r }) => r;
const demora = (qual) => new Promise((r) => { setTimeout(r, esperas[qual]); });
const config = { 'usuario.nome': 'Teste', tema };

contextBridge.exposeInMainWorld('api', {
  config: {
    obter: async (chave, padrao) => config[chave] ?? padrao,
    salvar: async (chave, valor) => {
      pedidos.salvar.push([chave, valor]);
      await demora('salvar');
      config[chave] = valor;
      return ok(null);
    },
  },
  projetos: {
    escolher: async () => ok(null), adicionar: async (caminho) => ok(projetos.find((p) => p.caminho === caminho)), listar: async () => projetos,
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
  },
  aoDados: ouvir(ouvintes.dados),
  aoEvento: ouvir(ouvintes.eventos),
});
const evento = (e) => { for (const cb of ouvintes.eventos) cb({ ...e, ts: Date.now() }); };
contextBridge.exposeInMainWorld('falso', {
  pedidos: () => structuredClone(pedidos),
  assinaturas: () => ouvintes.dados.size + ouvintes.eventos.size,
  demorar: (qual, ms) => { esperas[qual] = ms; },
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
