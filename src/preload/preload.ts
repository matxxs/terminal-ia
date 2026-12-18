import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api, MedidaCpu } from '../shared/api.ts';
import { dadosSubagenteValidos, ID_TERMINAL } from '../shared/eventos.ts';
import { MAX_ULTIMA_LINHA } from '../shared/retomada.ts';
import { mudancaValida } from '../shared/arquivos.ts';
import { avisoDeRedeValido } from '../shared/git.ts';
import { eventoAtualizacaoValido } from '../shared/atualizacao.ts';
import type { EventoChat } from '../shared/chat.ts';
import type { Evento } from '../shared/eventos.ts';
import { criarRepasse } from './repasse.ts';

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
  contas: {
    listar: () => ipcRenderer.invoke('contas:listar'),
    versao: (ia) => ipcRenderer.invoke('contas:versao', ia),
    situacao: (id) => ipcRenderer.invoke('contas:situacao', id),
    criar: (nova) => ipcRenderer.invoke('contas:criar', nova),
    renomear: (id, nome) => ipcRenderer.invoke('contas:renomear', id, nome),
    modelo: (id, modelo) => ipcRenderer.invoke('contas:modelo', id, modelo),
    esforco: (id, esforco) => ipcRenderer.invoke('contas:esforco', id, esforco),
    modelos: (ia) => ipcRenderer.invoke('contas:modelos', ia),
    sair: (id) => ipcRenderer.invoke('contas:sair', id),
    dasPastas: () => ipcRenderer.invoke('contas:dasPastas'),
    definirDaPasta: (projetoId, ia, id) => ipcRenderer.invoke('contas:definirDaPasta', projetoId, ia, id),
    doChat: () => ipcRenderer.invoke('contas:doChat'),
    definirDoChat: (ia, id) => ipcRenderer.invoke('contas:definirDoChat', ia, id),
    claudeDoUsuario: (id) => ipcRenderer.invoke('contas:claudeDoUsuario', id),
    usarClaudeDoUsuario: (id, usar) => ipcRenderer.invoke('contas:usarClaudeDoUsuario', id, usar),
  },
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
    aoPronto: criarRepasse((repassar) => {
      ipcRenderer.on('terminal:pronto', (_e, id: unknown) => { if (typeof id === 'string' && ID_TERMINAL.test(id)) repassar(id); });
    }),
    aoRetomadaFalhou: criarRepasse((repassar) => {
      ipcRenderer.on('terminal:retomada-falhou', (_e, id: unknown, linha: unknown) => {
        if (typeof id !== 'string' || !ID_TERMINAL.test(id)) return;
        if (linha !== null && (typeof linha !== 'string' || linha.length > MAX_ULTIMA_LINHA)) return;
        repassar(id, linha);
      });
    }),
    abrirAdm: (projetoId, shell) => ipcRenderer.invoke('terminal:abrirAdm', projetoId, shell),
  },
  cpu: {
    ligar: (ligar) => ipcRenderer.invoke('cpu:ligar', ligar),
    aoMedir: criarRepasse((repassar) => { ipcRenderer.on('cpu:medida', (_e, m: MedidaCpu) => { repassar(m); }); }),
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
    aoEvento: criarRepasse((repassar) => { ipcRenderer.on('chat:evento', (_e, ev: EventoChat) => { repassar(ev); }); }),
  },
  chatIa: {
    ler: () => ipcRenderer.invoke('chat-ia:ler'),
    escolher: (ia) => ipcRenderer.invoke('chat-ia:escolher', ia),
  },
  caminhoDoArquivo: (arquivo) => webUtils.getPathForFile(arquivo),
  aoEvento: criarRepasse((repassar) => { ipcRenderer.on('evento', (_e, ev: Evento) => { repassar(ev); }); }),
  aoDados: criarRepasse((repassar) => { ipcRenderer.on('terminal:dados', (_e, id: string, dados: string) => { repassar(id, dados); }); }),
  subagentes: {
    estado: () => ipcRenderer.invoke('subagentes:estado'),
    dispensar: (terminalId, agentId) => ipcRenderer.invoke('subagentes:dispensar', terminalId, agentId),
  },
  aoDadosSubagente: criarRepasse((repassar) => {
    ipcRenderer.on('subagente:dados', (_e, d: unknown) => { if (dadosSubagenteValidos(d)) repassar(d); });
  }),
  arquivos: {
    listar: (projetoId, pasta, esperar = false) => ipcRenderer.invoke('arquivos:listar', projetoId, pasta, esperar),
    filtrar: (projetoId, texto) => ipcRenderer.invoke('arquivos:filtrar', projetoId, texto),
    alterados: (projetoId, esperar = false) => ipcRenderer.invoke('arquivos:alterados', projetoId, esperar),
    ler: (projetoId, caminho, esperar = false) => ipcRenderer.invoke('arquivos:ler', projetoId, caminho, esperar),
    mostrarNaPasta: (projetoId, caminho) => ipcRenderer.invoke('arquivos:mostrarNaPasta', projetoId, caminho),
    abrirNoExplorador: (projetoId, caminho) => ipcRenderer.invoke('arquivos:abrirNoExplorador', projetoId, caminho),
    vigiar: (projetoId, ligar) => ipcRenderer.invoke('arquivos:vigiar', projetoId, ligar),
    aoMudar: criarRepasse((repassar) => { ipcRenderer.on('arquivos:mudou', (_e, m: unknown) => { if (mudancaValida(m)) repassar(m); }); }),
    gravar: (projetoId, caminho, texto, versao, formato) => ipcRenderer.invoke('arquivos:gravar', projetoId, caminho, texto, versao, formato),
    desfazer: (projetoId, caminho, versao, pedacos) => ipcRenderer.invoke('arquivos:desfazer', projetoId, caminho, versao, pedacos),
    trazerDeVolta: (projetoId, caminho, versao) => ipcRenderer.invoke('arquivos:trazerDeVolta', projetoId, caminho, versao),
    esquecer: (projetoId, caminho) => ipcRenderer.invoke('arquivos:esquecer', projetoId, caminho),
    naoSalvos: (quantos) => ipcRenderer.invoke('arquivos:naoSalvos', quantos),
    podeSair: () => ipcRenderer.invoke('arquivos:podeSair'),
    aoPedirParaSair: criarRepasse((repassar) => { ipcRenderer.on('arquivos:antesDeSair', () => { repassar(); }); }),
  },
  git: {
    estado: (projetoId) => ipcRenderer.invoke('git:estado', projetoId),
    buscar: (projetoId) => ipcRenderer.invoke('git:buscar', projetoId),
    puxar: (projetoId, juntar) => ipcRenderer.invoke('git:puxar', projetoId, juntar),
    enviar: (projetoId) => ipcRenderer.invoke('git:enviar', projetoId),
    publicar: (projetoId, remoto) => ipcRenderer.invoke('git:publicar', projetoId, remoto),
    cancelar: (projetoId) => ipcRenderer.invoke('git:cancelar', projetoId),
    aoMudarRede: criarRepasse((repassar) => { ipcRenderer.on('git:rede', (_e, a: unknown) => { if (avisoDeRedeValido(a)) repassar(a); }); }),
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
    instalar: (confirmado, naoSalvos) => ipcRenderer.invoke('atualizacao:instalar', confirmado, naoSalvos),
    aoEvento: criarRepasse((repassar) => { ipcRenderer.on('atualizacao:evento', (_e, ev: unknown) => { if (eventoAtualizacaoValido(ev)) repassar(ev); }); }),
  },
  importacao: { pendente: () => ipcRenderer.invoke('importacao:pendente') },
};

contextBridge.exposeInMainWorld('api', api);
