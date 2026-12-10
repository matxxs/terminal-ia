// window.api falsa: terminais em memória. window.falso manda eventos e saída e conta o que a tela pediu.
const { contextBridge } = require('electron');

const terminais = JSON.parse(decodeURIComponent(process.argv.find((a) => a.startsWith('--terminais=')).slice(12)));
const projeto = { id: 1, caminho: 'C:\\projetos\\exemplo', nome: 'exemplo', ultimoUso: 1 };
const pedidos = { redimensionar: [], escrever: [], fechar: [] };
const ok = (dados) => ({ ok: true, dados });
const ouvintes = { dados: new Set(), eventos: new Set() };
const ouvir = (conjunto) => (cb) => { conjunto.add(cb); return () => { conjunto.delete(cb); }; };
const registro = ({ estado, ...r }) => r;

contextBridge.exposeInMainWorld('api', {
  config: { obter: async (chave, padrao) => (chave === 'usuario.nome' ? 'Teste' : padrao), salvar: async () => ok(null) },
  projetos: {
    escolher: async () => ok(null), adicionar: async () => ok(projeto), listar: async () => [projeto],
    remover: async () => ok(null), ramo: async () => ok('main'),
  },
  clis: { detectar: async () => [] },
  caminhoDoArquivo: () => '',
  terminais: {
    criar: async () => ({ ok: false, erro: 'fora do teste' }),
    listar: async () => terminais.map(registro),
    escrever: (id, dados) => { pedidos.escrever.push([id, dados]); },
    redimensionar: (id, cols, rows) => { pedidos.redimensionar.push([id, cols, rows]); },
    renomear: async () => ({ ok: false, erro: 'fora do teste' }),
    fechar: async (id) => {
      pedidos.fechar.push(id);
      terminais.splice(terminais.findIndex((t) => t.id === id), 1);
      return ok(null);
    },
    reproduzir: async (id) => ({ dados: '', estado: terminais.find((t) => t.id === id)?.estado ?? 'encerrado' }),
  },
  aoDados: ouvir(ouvintes.dados),
  aoEvento: ouvir(ouvintes.eventos),
});
contextBridge.exposeInMainWorld('falso', {
  pedidos: () => structuredClone(pedidos),
  dados: (id, texto) => { for (const cb of ouvintes.dados) cb(id, texto); },
  estado: (terminalId, estado) => {
    for (const cb of ouvintes.eventos) cb({ tipo: 'terminal.estado', terminalId, estado, ts: Date.now() });
  },
  nome: (terminalId, nome) => {
    for (const cb of ouvintes.eventos) cb({ tipo: 'terminal.nome', terminalId, nome, ts: Date.now() });
  },
});
