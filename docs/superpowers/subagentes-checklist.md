# Checklist manual: painéis de subagente

Para você conferir no app, com o Claude Code logado. Marque cada item e anote o que sair diferente do "Esperado".
As teclas citadas são as de fábrica; se você mudou alguma em "Atalhos", use a sua.

## 1. Comece por aqui

Abra o app (`npm start` na pasta do projeto), abra um Claude numa pasta com alguns arquivos e peça:

- [ ] "Use um subagente para contar quantos arquivos existem nesta pasta e me diga o total"
  Esperado: em cerca de 1 segundo abre um painel ao lado do Claude, com o nome do subagente. O texto aparece aos poucos: a tarefa, o que ele faz e a resposta. Quando ele termina, o painel fecha sozinho e o Claude segue normal.
- [ ] "Use dois subagentes em paralelo: um lista os arquivos de configuração e o outro resume o README"
  Esperado: dois painéis, um para cada subagente, cada um com o seu texto. Cada painel fecha quando o seu subagente termina.
- [ ] Repita o primeiro pedido e aperte `Esc` no Claude enquanto o subagente trabalha.
  Isto ainda não foi visto com o Claude de verdade. Anote: o painel fecha? Em quanto tempo? Se ele ficar aberto, o X o fecha.

## 2. No dia a dia

- [ ] Converse com o Claude sem pedir subagente.
  Esperado: nenhum painel abre.
- [ ] Depois que um painel fechar, olhe a tela do Claude e role para cima.
  Esperado: a tela está inteira, e a conversa de antes também, sem linhas cortadas ou repetidas.
- [ ] Peça seis subagentes em paralelo.
  Esperado: três painéis à vista e o botão "+3 subagentes", que mostra os outros. Com a janela estreita, os painéis vão para baixo do Claude, dois por vez.
- [ ] Com um subagente trabalhando, vá ao Início e volte; depois troque de aba e volte.
  Esperado: o painel continua lá, com o texto que já tinha, sem repetir.
- [ ] Feche um painel no X.
  Esperado: só o painel fecha. O subagente continua trabalhando no Claude, e o painel dele não volta.
- [ ] Selecione um texto no painel com o mouse e aperte `Ctrl+C` (ou `Ctrl+Shift+C`); cole no Bloco de Notas.
  Esperado: o texto foi copiado, e o Claude não foi interrompido. Um parágrafo que ocupava várias linhas na tela sai numa linha só.
- [ ] Com o foco no painel, digite e aperte `Ctrl+Shift+V`.
  Esperado: nada acontece, nem no painel nem no Claude. O painel é só para ler.

## 3. O que ainda não foi visto com o Claude de verdade

Aqui não há resposta certa conhecida: anote o que acontece.

- [ ] Use `/clear` e peça um subagente novo. O painel abre?
- [ ] Use `/resume` para voltar a uma conversa antiga e peça um subagente novo. O painel abre?
- [ ] Peça um subagente que chame outro subagente. Quantos painéis abrem?
- [ ] Feche a aba do Claude com um subagente trabalhando. Os painéis somem junto?

## 4. Teclado e leitor de tela

- [ ] Com dois painéis abertos e o foco no Claude, aperte `F6` várias vezes; depois `Shift+F6`.
  Esperado: `F6` passa pelo primeiro painel, pelo segundo, pela aba do Claude e volta ao Claude. `Shift+F6` faz o caminho contrário. O contorno do foco aparece sempre.
- [ ] Deixe o foco num painel até o subagente terminar.
  Esperado: o painel fecha e o foco volta ao Claude.
- [ ] Com o NVDA ligado, peça um subagente.
  Esperado: ele diz que o subagente foi iniciado, e o foco não sai de onde estava. Dentro do painel, ele diz que é somente leitura e quais teclas usar.

## 5. Sua configuração do Claude não muda

- [ ] Num Claude do app, olhe a abertura, o trabalho de um subagente e a saída com `/exit`.
  Esperado: nenhuma mensagem sobre hooks ou configurações (settings).
- [ ] Feche os Claudes do app. Abra um Claude fora dele, use um subagente e olhe a pasta `%APPDATA%\terminal-ia-v2\hooks\fila`.
  Esperado: a pasta continua vazia.
- [ ] Antes de abrir o app e depois de usar os painéis, rode no PowerShell e compare:

      $pasta = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { "$env:USERPROFILE\.claude" }
      Get-ChildItem $pasta -File -Filter 'settings*.json' | Get-FileHash | Select-Object Hash, Path

  Esperado: os mesmos códigos. Se você mudou alguma opção dentro do Claude nesse meio tempo, é normal mudar.
- [ ] Se você tem hooks próprios, principalmente o `SubagentStop`, use um subagente num Claude aberto pelo app.
  Esperado: os seus hooks continuam rodando.

## 6. Se os painéis falharem, o Claude continua

- [ ] Em "Configurações", desmarque "Abrir painéis dos subagentes do Claude", abra outro Claude e peça um subagente; depois marque de novo.
  Esperado: esse Claude trabalha sem painéis, e os que já estavam abertos continuam com eles. Marcada de novo, o próximo Claude volta a ter painéis. Se uma versão nova do Claude não abrir pelo app, desmarque esta opção.
- [ ] Com um Claude já aberto no app, troque o conteúdo de `%APPDATA%\terminal-ia-v2\hooks\hook.cjs` por `throw 1` e peça um subagente a esse Claude.
  Esperado: nenhum painel abre, e o Claude responde normalmente. Abra outro Claude no app: o arquivo é refeito e os painéis voltam.

## Se algo estiver errado

Anote o item, o que aconteceu e o tamanho da janela (um print ajuda), a versão do Claude (`claude --version`) e se o painel não abriu, abriu tarde ou não fechou.
