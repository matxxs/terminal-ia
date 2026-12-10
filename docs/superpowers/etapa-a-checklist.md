# Checklist manual da etapa A (Terminal IA v2)

Roteiro para conferir o app na mão. Marque cada item; se algo não bater com o "Esperado", veja a seção final.

## 0. Preparação

- [ ] Em `C:\GitHub\terminal_ia_v2`, rode `npm start` (compila e abre o Electron).
  Esperado: abre uma janela com o título "Terminal IA v2". Ela roda ao lado do 0.1.9 sem conflito, porque usa a pasta de dados própria `terminal-ia-v2`.
- [ ] Para repetir o primeiro uso, feche o app por completo e apague a pasta `terminal-ia-v2` em `%APPDATA%`.

## 1. Primeiro uso, identidade e saudação

- [ ] Na primeira abertura, a tela de boas-vindas pede o seu nome.
  Esperado: título "Bem-vindo ao Terminal IA", campo "Seu nome" (até 40 caracteres) com o botão "Continuar"; nome vazio ou só com espaços mostra o erro junto ao campo.
- [ ] Salve um nome (ex.: "Ana Souza"). Aperte `Enter` duas vezes seguidas.
  Esperado: um único aviso "Nome salvo."; o título muda para a saudação pela hora local ("Bom dia, Ana" das 5h às 11h, "Boa tarde, Ana" das 12h às 17h, "Boa noite, Ana" no resto); o avatar da lateral e o rodapé dela mostram "AS" e "Ana Souza"; o botão passa a ser "Salvar".
- [ ] Em "Aparência e temas", troque o nome no campo "Nome" (botão "Salvar nome") e volte ao Início.
  Esperado: a saudação e a lateral usam o nome novo.

## 2. Teclado e foco

- [ ] Aperte `Tab` repetidamente desde o início da página.
  Esperado: o primeiro foco é o link "pular" (skip link) para o conteúdo principal; ele aparece na tela. `Enter` nele leva o foco ao `<main>`.
- [ ] Continue com `Tab` por toda a interface (lateral, cartões, botões).
  Esperado: todo item interativo recebe foco, sempre com contorno visível, na ordem visual, sem armadilha (dentro do terminal, a saída é pelo `F6`, seção 6).

## 3. Abrir pasta (projeto) e recentes

- [ ] Clique em "Abrir pasta…" e escolha uma pasta no diálogo nativo do Windows.
  Esperado: o projeto aparece na lateral e a tela de terminais abre. O cabeçalho mostra o nome, o caminho e, ao lado, em fonte mono, "ramo <nome do ramo>" (ex.: "ramo main") se a pasta for um repositório git, ou "sem git" se não for. Em HEAD destacado aparecem os 7 primeiros caracteres do commit.
- [ ] Abra também uma pasta que seja um worktree do git (o `.git` dela é um arquivo).
  Esperado: o ramo do worktree aparece normalmente.
- [ ] Feche o projeto ("Fechar projeto") e, em outra pasta, arraste-a do Explorer para a zona "Arraste uma pasta aqui ou".
  Esperado: ao soltar, a pasta abre como projeto, igual ao botão. Soltar um arquivo (não pasta) mostra um aviso, sem quebrar.
- [ ] Pasta que sumiu: com o app aberto, renomeie no Explorer a pasta de um projeto já aberto antes. No Início, clique nesse projeto em "Recentes".
  Esperado: aviso "A pasta <caminho> não existe mais e foi removida dos recentes."; o projeto some dos recentes e da lateral, e o foco vai para "Escolher pasta…".
- [ ] Repita com outro projeto renomeado, desta vez clicando nele na lateral (de qualquer tela).
  Esperado: o mesmo aviso; o projeto some da lateral e o app volta ao Início.

## 4. Terminais lado a lado

- [ ] Use "Novo terminal" e crie um Claude Code.
  Esperado: no seletor, CLI que não está instalada aparece marcada "não encontrada" e não pode ser escolhida; o terminal comum fica sempre disponível, por último.
- [ ] Crie também um terminal comum.
  Esperado: os dois cartões aparecem lado a lado, cada um com cabeçalho, status e caixa de mensagem. Os títulos são numerados ("1 · Claude Code", "2 · Terminal"); fechando o 1 e criando outro, o novo recebe o número 3 (nunca repete um número em uso).
- [ ] Observe o texto de status em cada cartão.
  Esperado, conforme o que acontece: "Trabalhando" (saída ativa), "Aguardando" (ocioso), "Precisa da sua resposta" (CLI fez uma pergunta), "Encerrado" (processo terminou), "Indisponível" (o terminal não conseguiu iniciar, por exemplo pasta apagada ou CLI removida depois de aberta). O status muda sozinho.
- [ ] Observe a barra inferior da tela.
  Esperado: ela mostra só contagens ("2 terminais em <projeto> · 1 em execução · 0 recolhidos"), que acompanham os cartões, e as dicas de teclado; o status de cada terminal fica no cartão.

## 5. Cartões

- [ ] "Recolher" / "Expandir" em um cartão; "Recolher todos" / "Expandir todos".
  Esperado: o rótulo do botão acompanha o estado; cartão recolhido mostra só o cabeçalho.
- [ ] Maximizar um cartão e restaurar.
  Esperado: o cartão ocupa a área. `Esc` sai do modo maximizado quando o foco está fora do terminal (ex.: nos botões do cabeçalho); com o foco dentro do terminal o `Esc` vai para a CLI e não restaura (use o botão de restaurar, ou `F6` e depois `Esc`).
- [ ] "Fechar terminal" em um terminal vivo.
  Esperado: pede confirmação; ao confirmar, o foco vai para o cartão seguinte, ou o anterior; fechando o último, o foco vai para o botão "Novo terminal". Terminal encerrado fecha sem confirmar.

## 6. F6, copiar e colar, e a caixa de mensagem

- [ ] Com o foco dentro do terminal (xterm), aperte `Tab`.
  Esperado: o `Tab` fica dentro do terminal (vai para o programa), não sai.
- [ ] Aperte `F6`.
  Esperado: o foco vai do xterm para a caixa de mensagem do cartão; outro `F6` vai ao cabeçalho do próximo cartão; `Shift+F6` anda no sentido inverso. Cartão recolhido continua sendo uma parada do `F6` pelo cabeçalho dele; só a caixa de mensagem dele é pulada. A dica "F6 sai do terminal para a caixa de mensagem" aparece no rodapé.
- [ ] Selecione um texto no terminal com o mouse e aperte `Ctrl+Shift+C`; cole em outro programa (ex.: Bloco de Notas).
  Esperado: o texto selecionado foi copiado. Copie algo em outro programa e, com o foco no terminal, aperte `Ctrl+Shift+V`: o texto é colado no terminal. `Ctrl+C` sozinho continua interrompendo o programa do terminal. A dica "Ctrl+Shift+C copia e Ctrl+Shift+V cola no terminal" aparece no rodapé, e o leitor de tela a anuncia ao entrar no terminal.
- [ ] Digite um texto na caixa de mensagem do terminal comum e aperte `Enter`.
  Esperado: o comando é executado como se tivesse sido digitado; a caixa fica vazia. `Enter` com a caixa vazia não envia nada.
- [ ] Enviar mensagem a uma CLI de verdade: na caixa "Enviar mensagem para Claude Code" escreva uma pergunta curta e aperte `Enter`; repita num cartão do Codex.
  Esperado: o texto é ENVIADO à CLI (ela começa a responder), não só inserido no campo de digitação dela. O app manda o texto e, numa escrita separada, o `Enter`.
  ATENÇÃO: se em alguma CLI o texto aparecer mas não for enviado (ou aparecer "[Pasted text]" esperando outro `Enter`), anote qual CLI e a versão e REPORTE.

## 7. Fechar a janela e reabrir

- [ ] Com terminais vivos, feche a janela no X.
  Esperado: o app continua na bandeja (ícone ao lado do relógio, com a dica "Terminal IA v2"); os terminais seguem rodando; uma notificação "Terminal IA v2" avisa isso na primeira vez.
- [ ] Clique no ícone da bandeja para reabrir (ou use "Abrir Terminal IA v2" no menu dele).
  Esperado: os cartões mostram o texto recente de cada terminal (só neste caso, com o app ainda vivo na bandeja, o texto anterior continua visível).
- [ ] Saia por completo (menu da bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: os terminais antigos aparecem como "Encerrado", somente leitura (caixa de mensagem sem envio), com a nota explicando como continuar e a área do terminal vazia (o texto anterior não é guardado entre execuções).

## 8. Temas

- [ ] Em "Aparência e temas", aplique cada um dos 10 temas: Grafite, Claro, Dracula, Nord, Tokyo Night, Catppuccin Mocha, One Dark, Gruvbox Dark, Solarized Light, GitHub Light.
  Esperado: tudo legível em todos (lateral, cartões, botões, avisos, a zona "Arraste uma pasta aqui"); nos temas claros (Claro, Solarized Light, GitHub Light) o texto do terminal também é legível (nada branco sobre claro).
- [ ] Use "Buscar tema" para filtrar a lista.
  Esperado: a contagem de temas se atualiza e é anunciada.
- [ ] Importar tema válido: "Importar tema (JSON)" e escolha um arquivo `.json` com este conteúdo:

```json
{
  "id": "meu-tema-verde",
  "nome": "Meu Tema Verde",
  "autor": "Eu",
  "escuro": true,
  "fundo": "#1e1f23",
  "painel": "#2c2d31",
  "principal": "#323338",
  "borda": "#4a4c53",
  "bordaCampo": "#7d818c",
  "texto": "#f2f3f5",
  "suave": "#c4c7ce",
  "acento": "#14532d",
  "acentoTexto": "#86efac",
  "sobreAcento": "#ffffff",
  "verde": "#4ade80",
  "amarelo": "#fbbf24",
  "vermelho": "#f87171"
}
```

  Esperado: o tema aparece na lista como importado (com botão "Remover") e pode ser aplicado.
- [ ] Importar tema inválido: o mesmo JSON, mas com `"id": "baixo-contraste"`, `"texto": "#33343a"` e `"suave": "#34353b"` (contraste muito baixo).
  Esperado: a importação é recusada e TODOS os erros de contraste aparecem listados (texto e suave sobre fundo, painel e principal), não só o primeiro. Teste também um JSON malformado e uma cor fora do formato `#rrggbb`.
- [ ] Remover o tema importado ("Remover" > confirmar "Remover tema").
  Esperado: some da lista; se estava ativo, o app volta ao tema Grafite.

## 9. Acessibilidade e janela

- [ ] Windows: Configurações > Acessibilidade > Efeitos visuais > desligue "Efeitos de animação". Reabra o app.
  Esperado: nada anima nem pisca (transições, indicadores de status, avisos).
- [ ] Ligue o Narrador (`Win+Ctrl+Enter`) e percorra a interface.
  Esperado: dos status dos terminais, ele anuncia só "<terminal> precisa da sua resposta" e "Não foi possível iniciar <terminal>" (Indisponível); as outras mudanças (Trabalhando, Aguardando, Encerrado) ficam no texto do cartão, sem anúncio. Ele também anuncia as mensagens de erro (ex.: nome inválido, tema recusado, pasta removida dos recentes) e "Tema <nome> aplicado." ao trocar de tema; botões e campos têm nome falado.
- [ ] Redimensione a janela para 900x600.
  Esperado: tudo cabe; sem conteúdo cortado e sem barra de rolagem horizontal inesperada.

Fora deste roteiro: a caixa de erro do Windows "Terminal IA v2 não conseguiu iniciar" (banco de dados corrompido ou travado) é conferida só por desenvolvedor, à mão; não corrompa o seu banco para testá-la.

## Se algo estiver errado

Anote e envie:

- A tela (boas-vindas, terminais, aparência e temas) e o passo deste checklist.
- O que era esperado e o que aconteceu (print ajuda).
- O tema ativo no momento (principalmente em problema de legibilidade).
- A CLI envolvida (Claude Code, Codex, terminal comum...) e a versão, em problemas de envio, status ou caixa de mensagem (em especial se alguma não enviar a mensagem ou tratar o texto como colagem).
- Se usou teclado, leitor de tela ou "reduzir movimento".
