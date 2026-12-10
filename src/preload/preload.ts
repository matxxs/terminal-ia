import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api, MedidaCpu } from '../shared/api.ts';
import { dadosSubagenteValidos } from '../shared/eventos.ts';
import type { Evento } from '../shared/eventos.ts';

const api: Api = {
  config: {
    obter: (chave, padrao) => ipcRenderer.invoke('config:obter', chave, padrao),
    salvar: (chave, valor) => ipcRenderer.invoke('config:salvar', chave, valor),
  },
  projetos: {
    escolher: () => ipcRenderer.invoke('projeto:escolher'),
    adicionar: (caminho) => ipcRenderer.invoke('projeto:adicionar', caminho),
    listar: () => ipcRenderer.invoke('projeto:listar'),
    remover: (id) => ipcRenderer.invoke('projeto:remover', id),
    ramo: (id) => ipcRenderer.invoke('projeto:ramo', id),
  },
  clis: { detectar: () => ipcRenderer.invoke('cli:detectar') },
  terminais: {
    criar: (projetoId, tipo) => ipcRenderer.invoke('terminal:criar', projetoId, tipo),
    listar: (projetoId) => ipcRenderer.invoke('terminal:listar', projetoId),
    escrever: (id, dados) => ipcRenderer.send('terminal:escrever', id, dados),
    redimensionar: (id, cols, rows) => ipcRenderer.send('terminal:redimensionar', id, cols, rows),
    fechar: (id) => ipcRenderer.invoke('terminal:fechar', id),
    renomear: (id, nome) => ipcRenderer.invoke('terminal:renomear', id, nome),
    reproduzir: (id) => ipcRenderer.invoke('terminal:reproduzir', id),
    colar: () => ipcRenderer.invoke('terminal:colar'),
  },
  cpu: {
    ligar: (ligar) => ipcRenderer.invoke('cpu:ligar', ligar),
    aoMedir: (cb) => {
      const h = (_e: unknown, m: MedidaCpu) => cb(m);
      ipcRenderer.on('cpu:medida', h);
      return () => { ipcRenderer.removeListener('cpu:medida', h); };
    },
  },
  caminhoDoArquivo: (arquivo) => webUtils.getPathForFile(arquivo),
  aoEvento: (cb) => {
    const h = (_e: unknown, ev: Evento) => cb(ev);
    ipcRenderer.on('evento', h);
    return () => { ipcRenderer.removeListener('evento', h); };
  },
  aoDados: (cb) => {
    const h = (_e: unknown, id: string, dados: string) => cb(id, dados);
    ipcRenderer.on('terminal:dados', h);
    return () => { ipcRenderer.removeListener('terminal:dados', h); };
  },
  subagentes: {
    estado: () => ipcRenderer.invoke('subagentes:estado'),
    dispensar: (terminalId, agentId) => ipcRenderer.invoke('subagentes:dispensar', terminalId, agentId),
  },
  aoDadosSubagente: (cb) => {
    const h = (_e: unknown, d: unknown) => { if (dadosSubagenteValidos(d)) cb(d); };
    ipcRenderer.on('subagente:dados', h);
    return () => { ipcRenderer.removeListener('subagente:dados', h); };
  },
};

contextBridge.exposeInMainWorld('api', api);
