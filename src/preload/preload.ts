import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api, MedidaCpu } from '../shared/api.ts';
import { dadosSubagenteValidos, ID_TERMINAL } from '../shared/eventos.ts';
import { MAX_ULTIMA_LINHA } from '../shared/retomada.ts';
import { mudancaValida } from '../shared/arquivos.ts';
import { eventoAtualizacaoValido } from '../shared/atualizacao.ts';
import type { EventoChat } from '../shared/chat.ts';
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
    criar: (projetoId, tipo, opcao) => (opcao === undefined
      ? ipcRenderer.invoke('terminal:criar', projetoId, tipo)
      : ipcRenderer.invoke('terminal:criar', projetoId, tipo, opcao)),
    listar: (projetoId) => ipcRenderer.invoke('terminal:listar', projetoId),
    escrever: (id, dados) => ipcRenderer.send('terminal:escrever', id, dados),
    redimensionar: (id, cols, rows) => ipcRenderer.send('terminal:redimensionar', id, cols, rows),
    fechar: (id) => ipcRenderer.invoke('terminal:fechar', id),
    renomear: (id, nome) => ipcRenderer.invoke('terminal:renomear', id, nome),
    reproduzir: (id) => ipcRenderer.invoke('terminal:reproduzir', id),
    estado: (id) => ipcRenderer.invoke('terminal:estado', id),
    colar: () => ipcRenderer.invoke('terminal:colar'),
    aoPronto: (cb) => {
      const h = (_e: unknown, id: unknown) => { if (typeof id === 'string' && ID_TERMINAL.test(id)) cb(id); };
      ipcRenderer.on('terminal:pronto', h);
      return () => { ipcRenderer.removeListener('terminal:pronto', h); };
    },
    aoRetomadaFalhou: (cb) => {
      const h = (_e: unknown, id: unknown, linha: unknown) => {
        if (typeof id !== 'string' || !ID_TERMINAL.test(id)) return;
        if (linha !== null && (typeof linha !== 'string' || linha.length > MAX_ULTIMA_LINHA)) return;
        cb(id, linha);
      };
      ipcRenderer.on('terminal:retomada-falhou', h);
      return () => { ipcRenderer.removeListener('terminal:retomada-falhou', h); };
    },
    abrirAdm: (projetoId, shell) => ipcRenderer.invoke('terminal:abrirAdm', projetoId, shell),
  },
  cpu: {
    ligar: (ligar) => ipcRenderer.invoke('cpu:ligar', ligar),
    aoMedir: (cb) => {
      const h = (_e: unknown, m: MedidaCpu) => cb(m);
      ipcRenderer.on('cpu:medida', h);
      return () => { ipcRenderer.removeListener('cpu:medida', h); };
    },
  },
  chat: {
    disponivel: () => ipcRenderer.invoke('chat:disponivel'),
    listar: (busca) => ipcRenderer.invoke('chat:listar', busca ?? ''),
    abrir: (conversaId) => ipcRenderer.invoke('chat:abrir', conversaId),
    enviar: (conversaId, texto) => ipcRenderer.invoke('chat:enviar', conversaId, texto),
    tentarDeNovo: (conversaId) => ipcRenderer.invoke('chat:tentarDeNovo', conversaId),
    parar: (conversaId) => ipcRenderer.invoke('chat:parar', conversaId),
    renomear: (conversaId, titulo) => ipcRenderer.invoke('chat:renomear', conversaId, titulo),
    apagar: (conversaId) => ipcRenderer.invoke('chat:apagar', conversaId),
    abrirLink: (url) => ipcRenderer.invoke('chat:abrirLink', url),
    aoEvento: (cb) => {
      const h = (_e: unknown, ev: EventoChat) => cb(ev);
      ipcRenderer.on('chat:evento', h);
      return () => { ipcRenderer.removeListener('chat:evento', h); };
    },
  },
  chatIa: {
    ler: () => ipcRenderer.invoke('chat-ia:ler'),
    escolher: (ia) => ipcRenderer.invoke('chat-ia:escolher', ia),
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
  arquivos: {
    listar: (projetoId, pasta, esperar = false) => ipcRenderer.invoke('arquivos:listar', projetoId, pasta, esperar),
    filtrar: (projetoId, texto) => ipcRenderer.invoke('arquivos:filtrar', projetoId, texto),
    alterados: (projetoId, esperar = false) => ipcRenderer.invoke('arquivos:alterados', projetoId, esperar),
    ler: (projetoId, caminho, esperar = false) => ipcRenderer.invoke('arquivos:ler', projetoId, caminho, esperar),
    mostrarNaPasta: (projetoId, caminho) => ipcRenderer.invoke('arquivos:mostrarNaPasta', projetoId, caminho),
    abrirNoExplorador: (projetoId, caminho) => ipcRenderer.invoke('arquivos:abrirNoExplorador', projetoId, caminho),
    vigiar: (projetoId, ligar) => ipcRenderer.invoke('arquivos:vigiar', projetoId, ligar),
    aoMudar: (cb) => {
      const h = (_e: unknown, m: unknown) => { if (mudancaValida(m)) cb(m); };
      ipcRenderer.on('arquivos:mudou', h);
      return () => { ipcRenderer.removeListener('arquivos:mudou', h); };
    },
    gravar: (projetoId, caminho, texto, versao, formato) => ipcRenderer.invoke('arquivos:gravar', projetoId, caminho, texto, versao, formato),
    desfazer: (projetoId, caminho, versao, pedacos) => ipcRenderer.invoke('arquivos:desfazer', projetoId, caminho, versao, pedacos),
    trazerDeVolta: (projetoId, caminho, versao) => ipcRenderer.invoke('arquivos:trazerDeVolta', projetoId, caminho, versao),
    esquecer: (projetoId, caminho) => ipcRenderer.invoke('arquivos:esquecer', projetoId, caminho),
    naoSalvos: (quantos) => ipcRenderer.invoke('arquivos:naoSalvos', quantos),
    podeSair: () => ipcRenderer.invoke('arquivos:podeSair'),
    aoPedirParaSair: (cb) => {
      const h = () => { cb(); };
      ipcRenderer.on('arquivos:antesDeSair', h);
      return () => { ipcRenderer.removeListener('arquivos:antesDeSair', h); };
    },
  },
  git: {
    estado: (projetoId) => ipcRenderer.invoke('git:estado', projetoId),
    buscar: (projetoId) => ipcRenderer.invoke('git:buscar', projetoId),
    puxar: (projetoId, juntar) => ipcRenderer.invoke('git:puxar', projetoId, juntar),
    enviar: (projetoId) => ipcRenderer.invoke('git:enviar', projetoId),
    publicar: (projetoId, remoto) => ipcRenderer.invoke('git:publicar', projetoId, remoto),
    commit: (projetoId, mensagem, caminhos) => ipcRenderer.invoke('git:commit', projetoId, mensagem, caminhos),
    sugerir: (projetoId, caminhos) => ipcRenderer.invoke('git:sugerir', projetoId, caminhos),
    cancelarSugestao: (projetoId) => ipcRenderer.invoke('git:cancelarSugestao', projetoId),
    escolher: (projetoId, caminho, escolha) => ipcRenderer.invoke('git:escolher', projetoId, caminho, escolha),
    ramos: (projetoId) => ipcRenderer.invoke('git:ramos', projetoId),
    trocar: (projetoId, ramo) => ipcRenderer.invoke('git:trocar', projetoId, ramo),
    criarRamo: (projetoId, ramo) => ipcRenderer.invoke('git:criarRamo', projetoId, ramo),
    juntar: (projetoId, ramo) => ipcRenderer.invoke('git:juntar', projetoId, ramo),
    desfazerJuncao: (projetoId) => ipcRenderer.invoke('git:desfazerJuncao', projetoId),
    concluirJuncao: (projetoId) => ipcRenderer.invoke('git:concluirJuncao', projetoId),
    resolverComIa: (projetoId) => ipcRenderer.invoke('git:resolverComIa', projetoId),
  },
  atualizacao: {
    estado: () => ipcRenderer.invoke('atualizacao:estado'),
    procurar: () => ipcRenderer.invoke('atualizacao:procurar'),
    instalar: (confirmado) => ipcRenderer.invoke('atualizacao:instalar', confirmado),
    aoEvento: (cb) => {
      const h = (_e: unknown, ev: unknown) => { if (eventoAtualizacaoValido(ev)) cb(ev); };
      ipcRenderer.on('atualizacao:evento', h);
      return () => { ipcRenderer.removeListener('atualizacao:evento', h); };
    },
  },
  importacao: { pendente: () => ipcRenderer.invoke('importacao:pendente') },
};

contextBridge.exposeInMainWorld('api', api);
