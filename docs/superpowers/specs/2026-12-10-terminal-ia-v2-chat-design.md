# Chat: dúvidas rápidas sem abrir um projeto

Data: 2026-12-10. Aprovado pelo usuário no chat ("tela de mensagens").

Pedido: "não dá para criar terminais avulsos, crie um botão para chat, assim consigo tirar dúvidas rápidas; se puder, salve o
histórico desses chats iniciados".

## O que o usuário vê

```
| Início           | + Nova conversa     |          Você: como desfaço o último commit? |
| Chat   ←         | Buscar conversa...  |                                               |
|                  | Hoje                | Claude: Use git reset --soft HEAD~1.          |
| PROJETOS         |  Desfazer commit    | Ele desfaz o commit e mantém os arquivos.     |
|  aurora-studio   |  Regex de e-mail    |                                               |
|  api-pedidos     | Ontem               |-----------------------------------------------|
|                  |  Porta 3000 em uso  | Escreva sua pergunta...              [Enviar] |
```

1. **"Chat" no menu lateral**, logo abaixo de Início, também no menu recolhido. Não precisa de projeto aberto.
2. **Abrir o Chat** mostra uma conversa nova, vazia, com o cursor no campo. Ela só entra no histórico quando a primeira pergunta
   é enviada. Voltar de outra tela mostra a conversa em que a pessoa estava, com o rascunho. O atalho "Nova conversa no Chat"
   (Ctrl+Shift+L, configurável) abre uma conversa nova de qualquer tela.
3. **Enviar:** Enter envia, Shift+Enter pula linha, e o Enter que confirma um acento ou composição (IME) não envia. O campo cresce
   até umas 8 linhas. Com resposta em andamento dá para escrever, mas não para enviar.
4. **Resposta ao vivo**, enquanto é escrita, com "Pensando…" ou "Pesquisando: <termo>" antes do texto. "Parar" interrompe e mantém o
   que já veio, marcado "Resposta interrompida".
5. **Texto formatado:** parágrafos, títulos, negrito, itálico, código, listas, citações, tabelas e links. Bloco de código tem a
   linguagem e "Copiar". Cada resposta tem "Copiar". Link mostra o destino e abre no navegador do computador, só com clique.
6. **Histórico** à esquerda: Hoje, Ontem, Últimos 7 dias, Mais antigas. O nome vem da primeira pergunta (primeira linha, até 60
   caracteres). Cada conversa pode ser renomeada e apagada (com confirmação). A busca olha nome e mensagens. Um ponto mostra
   a conversa que ainda está respondendo, também com outra aberta.
7. **Reabrir** mostra todas as mensagens, e a próxima pergunta leva o contexto da conversa.
8. **Janela estreita:** o histórico vira um botão "Conversas" que abre a lista por cima.

## Limites, de propósito

- Só conversa e pesquisa na internet (`WebSearch`). O Chat não lê nem altera arquivos, não roda comandos, não usa MCP, hooks,
  plugins nem CLAUDE.md da pessoa.
- Só o Claude. Usa o login e o modelo padrão que a pessoa já tem no Claude Code, e gasta do mesmo plano.
- Sem anexos, imagens, pastas de conversas nem exportação nesta etapa.

## Como funciona por dentro

- **Um processo do Claude por conversa ativa**, no modo de mensagens, com só `WebSearch` disponível e permitido, sem hooks, MCP,
  plugins, memória e CLAUDE.md da pessoa, com o login, o modelo padrão e o idioma dela, e com uma instrução própria e curta. Medido
  em 2026-12-10 com 2.1.341, sem login: a primeira linha sai em 0,6 s e o mesmo processo aceita várias perguntas. Opções:
  `-p --input-format stream-json --output-format stream-json --include-partial-messages --verbose --no-session-persistence
  --safe-mode --strict-mcp-config --disable-slash-commands --tools WebSearch --allowedTools WebSearch --permission-mode dontAsk
  --system-prompt <instrução>`. Não é `--setting-sources ""`: medido, ele troca o modelo da pessoa e ainda carrega a memória.
- **Versão mínima do Claude Code: 2.1.280.** É a primeira com `client_composed`, o campo da pergunta que faz o Claude entregar o
  texto como está. Sem ele, um `@C:/arquivo` na pergunta ou na conversa antiga é trocado pelo conteúdo do arquivo, mesmo só com
  `WebSearch`. A versão é conferida antes de gravar a pergunta; mais velha ou ilegível, o Chat não envia e diz o que fazer.
- **A pergunta vai pela entrada padrão**, em JSON. Nenhum texto da pessoa entra na linha de comando.
- **Pasta de trabalho neutra:** `<userData>/chat`, vazia.
- **O histórico é do app**, no banco local, e é a única fonte. O Claude não guarda cópia da sessão. Por isso, apagar apaga mesmo.
- **Contexto ao reabrir:** quando não há processo vivo da conversa (app reaberto, resposta parada à força, processo que caiu ou foi
  encerrado por inatividade), a primeira mensagem do processo novo leva a conversa anterior, do banco, seguida da pergunta. Até
  60.000 caracteres, cortando pelas mais antigas e dizendo que houve corte. Um caminho só para todos os casos.
- **Processos:** no máximo 3 vivos. Parado há 5 minutos, encerra. Um quarto encerra o mais antigo sem resposta em andamento; se os 3
  estão respondendo, a pergunta é recusada com explicação. Todos encerram com o app, e nenhum fica órfão.
- **Gravação:** a pergunta é gravada antes de ir ao Claude. A resposta é gravada ao terminar e, durante a escrita, a cada 2 s. Ao
  abrir o app, resposta que ficou "escrevendo" vira "parada".
- **Parar:** pede a interrupção pelo protocolo; se não vier em 3 s, encerra o processo.
- **Servidor que se cala:** 60 s sem sinal de vida da API (90 s durante uma pesquisa) encerram a resposta com explicação. Raciocínio
  longo não conta como silêncio. Os padrões do Claude Code deixariam a pessoa mais de 5 minutos em "Pensando…". Se o computador
  dormiu, o prazo recomeça.
- **Sobrecarga no meio da resposta:** o Claude Code a refaz num pedido sem stream, que só chega inteiro e pode levar minutos. Enquanto
  isso aparece "Pensando…", com limite de 5 minutos. Só vale se o servidor ainda falava quando a resposta foi interrompida.
- **Sair do app:** todo pedido de saída espera o Chat gravar o que veio e encerrar os processos, por no máximo 10 s; só então saem, uma
  vez, o auxiliar da CPU, os terminais e o banco. Abrir o app durante a espera não mostra janela: ele abre de novo no fim, se esse
  foi o último pedido da pessoa.
- **Processo que sai no instante da pergunta:** se ele já tinha respondido outra e não disse nada desta, a pergunta vai uma vez para um
  processo novo, com a conversa.
- **Busca:** lê as mensagens em fatias de 8 ms, para não travar os terminais, e uma busca nova derruba a anterior.
- **Banco:** versão 3, com `chat_conversas` e `chat_mensagens` (apagar a conversa apaga as mensagens). Quem já usa o app não perde
  nada.

## Erros, em português e dentro da conversa

| Situação | O que aparece |
|---|---|
| Claude não instalado | "O Chat usa o Claude Code, que não foi encontrado neste computador." Campo desligado |
| Sem login | "Entre na sua conta do Claude: abra um terminal do Claude Code, digite /login e tente de novo." |
| Limite do plano | O texto do próprio Claude, com a hora de renovação quando ele der |
| Claude Code mais velho que 2.1.280 | "O Chat precisa do Claude Code 2.1.280 ou mais novo. Atualize com o comando claude update e tente de novo." |
| Servidor que se cala | "O Claude demorou demais para responder. Confira a internet e tente de novo." |
| Servidor sobrecarregado ou pedidos demais (529, 429) | "O Claude está com pedidos demais agora. Espere um pouco e tente de novo." |
| Conta sem saldo | "A sua conta do Claude está sem saldo. Confira o pagamento da conta e tente de novo." |
| Outro problema da conta, quando o Claude só dá um texto técnico | "A sua conta do Claude precisa de atenção. Abra um terminal do Claude Code para ver o motivo e tente de novo." |
| Modelo padrão indisponível | "O modelo padrão do seu Claude Code não está disponível na sua conta. Abra um terminal do Claude Code, escolha outro com /model e tente de novo." |
| Pergunta recusada pelo Claude | "O Claude não respondeu por causa das regras de uso dele. Escreva a pergunta de outra forma." |
| Sem internet, processo que caiu, resposta inválida | "Não foi possível responder." e "Tentar de novo", que reenvia a mesma pergunta sem repeti-la |
| Banco falhou ao gravar | A resposta continua na tela, com aviso de que não foi salva |

## Segurança

- Resposta é texto não confiável: só `textContent` e elementos criados pelo app. Nada de `innerHTML`, imagens remotas ou HTML vindo da
  resposta.
- Abrir link: canal próprio no main, só `https:` e `http:`, sem usuário e senha no endereço, e só com clique da pessoa. O endereço já
  normalizado tem no máximo 2.081 caracteres, o que o Windows abre. A tela e o main usam a mesma regra (`src/shared/link.ts`); o que
  não passa por ela aparece como texto.
- Todo canal só atende a página da janela do app, valida os argumentos no main e responde `{ ok, dados | erro }`. Ids são UUID. Pergunta de até 50.000 caracteres.
- Conversas não vão para log. Nada é escrito em `~/.claude` pelo app.

## Acessibilidade

Mensagens em uma lista com autor em texto. Leitor de tela ouve "Claude está respondendo" e, no fim, a resposta uma vez, não cada
pedaço. Foco fica no campo depois de enviar. Rolagem acompanha o texto só se a pessoa já estava no fim e não há
um trecho das mensagens selecionado; senão, aparece "Ir para o fim". Valem as regras do app: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, AA nos 12 temas,
`prefers-reduced-motion`, sem dependência nova.

## Pronto quando

1. Dá para perguntar, ver a resposta chegando, parar, continuar a conversa, fechar o app, reabrir e seguir de onde parou.
2. Renomear, apagar e buscar funcionam, e apagar não deixa texto no banco.
3. Nenhum teste gasta o plano da pessoa: os testes usam um Claude simulado que fala o mesmo formato.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
