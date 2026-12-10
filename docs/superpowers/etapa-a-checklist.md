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
- [ ] Em "Configurações" (menu lateral, "MINHA CONTA", ícone de engrenagem), troque o nome no campo "Nome" (botão "Salvar nome") e volte ao Início.
  Esperado: a saudação e a lateral usam o nome novo. O campo não está mais em "Aparência e temas".

## 2. Teclado e foco

- [ ] Aperte `Tab` repetidamente desde o início da página.
  Esperado: o primeiro foco é o link "pular" (skip link) para o conteúdo principal; ele aparece na tela. `Enter` nele leva o foco ao `<main>`.
- [ ] Continue com `Tab` por toda a interface (lateral, cartões, botões).
  Esperado: todo item interativo recebe foco, sempre com contorno visível, na ordem visual, sem armadilha (dentro do terminal, a saída é pelo `F6`, seção 6).

## 3. Abrir pasta (projeto) e recentes

- [ ] Clique em "Abrir pasta…" e escolha uma pasta no diálogo nativo do Windows.
  Esperado: o projeto aparece na lateral e a tela de terminais abre. O cabeçalho é uma linha só (até 40px de altura): o nome do projeto, o caminho e, ao lado, em fonte mono, "ramo <nome do ramo>" (ex.: "ramo main") se a pasta for um repositório git, ou "sem git" se não for. Em HEAD destacado aparecem os 7 primeiros caracteres do commit. Caminho ou ramo longos terminam em reticências; parando o mouse em cima aparece o texto inteiro. À direita ficam "Novo terminal" (com texto) e dois botões só com ícone e dica: "Recolher todos" (setas) e "Fechar projeto" (pasta com um traço).
- [ ] Abra também uma pasta que seja um worktree do git (o `.git` dela é um arquivo).
  Esperado: o ramo do worktree aparece normalmente.
- [ ] Feche o projeto (botão "Fechar projeto", o ícone de pasta com um traço) e, em outra pasta, arraste-a do Explorer para a zona "Arraste uma pasta aqui ou".
  Esperado: ao soltar, a pasta abre como projeto, igual ao botão. Soltar um arquivo (não pasta) mostra um aviso, sem quebrar.
- [ ] Pasta que sumiu: com o app aberto, renomeie no Explorer a pasta de um projeto já aberto antes. No Início, clique nesse projeto em "Recentes".
  Esperado: aviso "A pasta <caminho> não existe mais e foi removida dos recentes."; o projeto some dos recentes e da lateral, e o foco vai para "Escolher pasta…".
- [ ] Repita com outro projeto renomeado, desta vez clicando nele na lateral (de qualquer tela).
  Esperado: o mesmo aviso; o projeto some da lateral e o app volta ao Início.

## 4. Terminais lado a lado

- [ ] Use "Novo terminal" e crie um Claude Code.
  Esperado: no seletor, CLI que não está instalada aparece marcada "não encontrada" e não pode ser escolhida; "Terminal" (o terminal comum) fica sempre disponível, por último. Os nomes são os mesmos em todo o app: "Claude Code", "Codex", "Gemini", "OpenCode" e "Terminal".
- [ ] Crie também um terminal comum.
  Esperado: os dois cartões aparecem lado a lado. Cada cartão tem só um cabeçalho fino (logo, título, status em texto e, à direita, renomear, recolher, maximizar e fechar) e o terminal logo abaixo, sem caixa de mensagem. Os títulos são numerados ("#1 · Claude Code", "#2 · Terminal"); fechando o 1 e criando outro, o novo recebe o número 3 (nunca repete um número em uso). Ao criar um terminal, o foco já vai para dentro dele: dá para digitar na hora.
- [ ] Crie terminais até ter 1, 2, 3 e 4 abertos e observe a área a cada passo (janela em 1280x800).
  Esperado: os terminais ocupam toda a altura entre o cabeçalho e a barra inferior, sem rolagem da página e sem margens em volta. 1 terminal: ocupa a área toda. 2: duas colunas lado a lado. 3: o primeiro alto à esquerda e os outros dois empilhados à direita. 4: grade 2x2. Com 5 ou mais: colunas automáticas (cada uma com pelo menos 360px) e linhas de mesma altura. Entre os cartões há só uma divisória fina de 2px, sem cantos arredondados nem sombra; o cartão com o foco dentro ganha o contorno na cor de destaque. O texto de cada terminal se reajusta ao novo tamanho.
- [ ] Observe o texto de status em cada cartão.
  Esperado, conforme o que acontece: "Trabalhando" (saída ativa), "Aguardando" (ocioso), "Precisa da sua resposta" (CLI fez uma pergunta), "Encerrado" (processo terminou), "Indisponível" (o terminal não conseguiu iniciar, por exemplo pasta apagada ou CLI removida depois de aberta). O status muda sozinho.
- [ ] Observe a barra inferior da tela.
  Esperado: uma linha fina (até 28px) com as contagens ("2 terminais · 1 em execução · 0 recolhidos"), que acompanham os cartões, e as dicas ("F6 sai do terminal para o próximo cartão ou Novo terminal", "Ctrl+Shift+C copia e Ctrl+Shift+V cola no terminal", "Os terminais continuam rodando se você fechar o app"). A dica do F6 aparece sempre, mesmo na janela no tamanho mínimo com a barra lateral aberta (se faltar espaço, as contagens é que ganham reticências); as outras dicas que não couberem somem inteiras (nunca cortadas pela metade). O status de cada terminal fica no cartão.

## 5. Cartões

- [ ] "Recolher" / "Expandir" em um cartão; "Recolher todos" / "Expandir todos".
  Esperado: o rótulo do botão (falado pelo leitor de tela e mostrado na dica do mouse) acompanha o estado; o cartão recolhido sai da grade e vai para a faixa acima dela, só com o cabeçalho (32px), e a grade se reorganiza com os que ficaram. Com outro cartão maximizado, expandir um recolhido sai do modo maximizado, e o cartão expandido aparece com o foco no botão dele.
- [ ] Maximizar um cartão e restaurar.
  Esperado: o cartão ocupa a área. `Esc` sai do modo maximizado quando o foco está fora do terminal (ex.: nos botões do cabeçalho); com o foco dentro do terminal o `Esc` vai para a CLI e não restaura (use o botão de restaurar, ou `F6` e depois `Esc`).
- [ ] "Fechar terminal" em um terminal vivo.
  Esperado: pede confirmação; ao confirmar, o foco vai para o cartão seguinte, ou o anterior; fechando o último, o foco vai para o botão "Novo terminal". Terminal encerrado fecha sem confirmar.

- [ ] Renomear: clique no lápis do cabeçalho de um cartão (dica "Renomear 1 · Claude Code"), digite "revisor de PR" e aperte `Enter`.
  Esperado: abre a janela "Renomear 1 · Claude Code" com o campo "Nome do terminal" já preenchido e selecionado (até 40 caracteres). Ao salvar, o cabeçalho passa a "#1 · revisor de PR", as dicas dos botões e a barra lateral usam o nome novo na hora, e o foco vai para dentro do terminal.
- [ ] Abra de novo com clique duplo no título e aperte `Esc`; depois abra, apague o texto e salve.
  Esperado: `Esc` desiste sem mudar nada. Salvar vazio volta ao nome padrão da CLI ("#1 · Claude Code").
- [ ] Dê um nome a um terminal, saia por completo (bandeja > "Sair") e abra de novo.
  Esperado: o nome continua lá.

## 6. Digitar no terminal, F6, copiar e colar

- [ ] A digitação acontece direto no terminal: clique dentro dele (ou chegue lá pelo `F6`) e digite.
  Esperado: não existe outra caixa de texto; o que você digita vai para o programa do terminal. Clicar no cabeçalho do cartão (fora dos botões), na faixa de aviso ou na margem também põe o foco no terminal daquele cartão; o `F6` seguinte continua a partir dele.
- [ ] Com o foco dentro do terminal (xterm), aperte `Tab`.
  Esperado: o `Tab` fica dentro do terminal (vai para o programa), não sai.
- [ ] Aperte `F6` várias vezes, depois `Shift+F6`.
  Esperado: do terminal, `F6` vai ao botão "Recolher" do cabeçalho do próximo cartão; outro `F6` entra no terminal desse cartão; depois do último cartão, `F6` volta aos botões do cabeçalho da página ("Novo terminal"). `Shift+F6` faz o caminho inverso (do terminal, vai ao cabeçalho do mesmo cartão). Cartão recolhido continua sendo uma parada pelo cabeçalho dele (o terminal dele é pulado); com um cartão maximizado, só ele (e os recolhidos) entram no caminho. A dica "F6 sai do terminal para o próximo cartão ou Novo terminal" aparece no rodapé, e o leitor de tela anuncia ao entrar no terminal como sair dele (num terminal encerrado, anuncia também a faixa de aviso e que ele é só leitura).
- [ ] Selecione um texto no terminal com o mouse e aperte `Ctrl+Shift+C`; cole em outro programa (ex.: Bloco de Notas).
  Esperado: o texto selecionado foi copiado. Copie algo em outro programa e, com o foco no terminal, aperte `Ctrl+Shift+V`: o texto é colado no terminal. `Ctrl+C` sozinho continua interrompendo o programa do terminal. A dica "Ctrl+Shift+C copia e Ctrl+Shift+V cola no terminal" aparece no rodapé, e o leitor de tela a anuncia ao entrar no terminal.
- [ ] No terminal comum, digite um comando (ex.: `dir`) e aperte `Enter`.
  Esperado: o comando roda normalmente.
- [ ] Experimente o Claude Code e o Codex: dentro do terminal de cada um, escreva uma pergunta curta e aperte `Enter`.
  Esperado: `Enter` envia a mensagem normalmente e a CLI começa a responder (é o próprio campo da CLI, sem intermediário do app).

## 7. Fechar a janela e reabrir

- [ ] Com terminais vivos, feche a janela no X.
  Esperado: o app continua na bandeja (ícone ao lado do relógio, com a dica "Terminal IA v2"); os terminais seguem rodando; uma notificação "Terminal IA v2" avisa isso na primeira vez.
- [ ] Clique no ícone da bandeja para reabrir (ou use "Abrir Terminal IA v2" no menu dele).
  Esperado: os cartões mostram o texto recente de cada terminal (só neste caso, com o app ainda vivo na bandeja, o texto anterior continua visível).
- [ ] Saia por completo (menu da bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: os terminais antigos aparecem como "Encerrado", com uma faixa compacta acima do terminal explicando como continuar e a área do terminal vazia (o texto anterior não é guardado entre execuções). Digitar dentro de um terminal encerrado não faz nada.

## 8. Temas

- [ ] Quem já usava o app: abra "Aparência e temas" logo depois de atualizar.
  Esperado: o tema de antes continua aplicado e, com os importados, aparece em "Instalados (N)", junto de Grafite e Claro.
- [ ] Na aba "Explorar biblioteca", clique em "Baixar" no Dracula e depois em "Aplicar".
  Esperado: "Baixar" não usa internet; o botão vira "Aplicar" e o número de "Instalados" sobe. Ao aplicar, o cartão mostra "Em uso ✓" e o botão "Em uso". Só com o teclado, o foco fica no mesmo botão.
- [ ] Baixe e aplique cada um dos 12 temas: Grafite, Claro, Dracula, Nord, Tokyo Night, Catppuccin Mocha, One Dark, Gruvbox Dark, Solarized Dark, Solarized Light, GitHub Light, Catppuccin Latte.
  Esperado: tudo legível em todos (lateral, cartões, botões, avisos, a zona "Arraste uma pasta aqui"); nos temas claros (Claro, Solarized Light, GitHub Light, Catppuccin Latte) o texto do terminal também é legível (nada branco sobre claro). A prévia de cada cartão mantém as cores do próprio tema.
- [ ] Busque por nome e por autor no campo "Buscar tema ou autor…" (ex.: "ethan") e use Todos, Escuros e Claros, em "Explorar biblioteca" e em "Instalados".
  Esperado: a lista filtra enquanto você digita, sem diferenciar acento nem maiúscula, e a quantidade é anunciada pelo leitor de tela. Sem resultado, aparece "Nenhum tema encontrado. Mude a busca ou o filtro."
- [ ] Em "Instalados", remova um tema da biblioteca que não está em uso e, depois, o que está em uso.
  Esperado: o primeiro sai na hora e volta a mostrar "Baixar" em "Explorar biblioteca"; o segundo pede confirmação e o app volta ao Grafite. Grafite e Claro não têm "Remover".
- [ ] Importar tema válido: "Importar arquivo de tema…" e escolha um arquivo `.json` com este conteúdo:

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

  Esperado: a aba "Instalados" abre com o tema, marcado "Importado" e com o botão "Remover", e ele pode ser aplicado.
- [ ] Importar tema inválido: o mesmo JSON, mas com `"id": "baixo-contraste"`, `"texto": "#33343a"` e `"suave": "#34353b"` (contraste muito baixo).
  Esperado: a importação é recusada e TODOS os erros de contraste aparecem listados (texto e suave sobre fundo, painel e principal), não só o primeiro. Teste também um JSON malformado e uma cor fora do formato `#rrggbb`.
- [ ] Remover o tema importado ("Remover" > confirmar "Remover tema").
  Esperado: some da lista; se estava em uso, o app volta ao tema Grafite.
- [ ] Na aba "Criar o meu", escolha um tema em "Começar de", dê um nome e mude algumas cores, pela amostra e pelo campo `#rrggbb`.
  Esperado: a prévia muda na hora e o tema do app não. "Salvar tema" e o que falta para salvar ficam sempre à vista, embaixo.
- [ ] Ponha em "Texto" uma cor parecida com a do fundo (ex.: `#555555` a partir do Grafite).
  Esperado: "Contraste mínimo" lista a cor, com os valores em português; clicar nela leva ao campo. Enquanto houver cor na lista, o tema não é salvo.
- [ ] Com mudanças não salvas, clique em outra aba, em um item da barra lateral e em "Cancelar".
  Esperado: cada um pergunta "Sair sem salvar?"; `Esc` ou "Continuar editando" mantém tudo como estava.
- [ ] Corrija a cor e salve. Depois use "Editar" e "Remover" no tema criado.
  Esperado: ele entra em "Instalados" como "Criado por você", com o seu nome como autor. Salvar a edição do tema em uso atualiza o app na hora.

## 9. Acessibilidade e janela

- [ ] Windows: Configurações > Acessibilidade > Efeitos visuais > desligue "Efeitos de animação". Reabra o app.
  Esperado: nada anima nem pisca (transições, indicadores de status, avisos).
- [ ] Ligue o Narrador (`Win+Ctrl+Enter`) e percorra a interface.
  Esperado: dos status dos terminais, ele anuncia só "<terminal> precisa da sua resposta" e "Não foi possível iniciar <terminal>" (Indisponível); as outras mudanças (Trabalhando, Aguardando, Encerrado) ficam no texto do cartão, sem anúncio. Ele também anuncia as mensagens de erro (ex.: nome inválido, tema recusado, pasta removida dos recentes) e "Tema <nome> aplicado." ao trocar de tema; botões e campos têm nome falado.
- [ ] Reduza a janela ao tamanho mínimo (arraste o canto até parar), com a barra lateral aberta e 1, 2, 3 e 4 terminais, um deles em "Precisa da sua resposta".
  Esperado: tudo cabe; a grade mantém o mesmo arranjo (1 inteiro, 2 lado a lado, 3 com um alto à esquerda, 2x2), sem conteúdo cortado e sem barra de rolagem horizontal inesperada. O número e o nome ("#3 · Claude Code") ficam sempre à vista no cabeçalho; nome longo termina em reticências (inteiro na dica do mouse). O status aparece inteiro, nunca com reticências: em cartão estreito ele desce para a segunda linha do cabeçalho. Numa mesma largura de cartão, a altura do cabeçalho não muda quando o status muda, e um terminal parado não fica alternando entre "Trabalhando" e "Aguardando".

## 10. Barra lateral recolhível

- [ ] Clique no botão do topo da barra lateral, ao lado de "Terminal IA" (ícone de painel, dica "Recolher barra lateral").
  Esperado: a barra fica estreita (cerca de 56px) e mostra só ícones; o botão vai para o topo e passa a se chamar "Expandir barra lateral"; os terminais ganham a largura e o texto deles se reajusta. Cada projeto aparece pelas iniciais (ex.: "AP" para api-pedidos), com o contador de terminais num selo pequeno; os itens "em breve" ganham borda tracejada; o rodapé mostra só as iniciais do seu nome; os títulos das seções ("PROJETOS (PASTAS)", "EM <projeto>", "MINHA CONTA") viram divisórias finas. Parando o mouse em cada ícone aparece o nome inteiro (ex.: "api-pedidos, 3 terminais", "Orquestrar (em breve)", "Abrir pasta…"). Nenhum texto aparece cortado pela metade, nem durante a animação.
- [ ] Repita só com o teclado: `Tab` a partir do link "pular" leva ao botão de recolher (primeira parada da barra); `Enter` ou `Espaço` alterna.
  Esperado: o foco continua no botão depois de alternar, com o contorno de foco visível nos dois estados. Com a barra recolhida, andando com `Tab` pelos ícones, o nome de cada um aparece numa dica ao lado (`Esc` fecha a dica). Com o Narrador, ele fala "Recolher barra lateral, botão, expandido" ou "Expandir barra lateral, botão, recolhido", e cada ícone da barra recolhida tem nome falado (projeto com a quantidade de terminais; "em breve" quando ainda não existe).
- [ ] Persistência: deixe a barra recolhida, saia por completo (bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: o app abre já com a barra recolhida, sem mostrar antes a barra larga nem animar. Expanda, saia e abra de novo: ela volta expandida.
- [ ] Com "Efeitos de animação" desligado no Windows (seção 9), alterne a barra.
  Esperado: a largura muda na hora, sem animação.
- [ ] Com a barra recolhida, abra Início, Aparência e temas e Configurações.
  Esperado: as telas usam a largura extra normalmente; o item da tela atual continua destacado na barra.

## 11. Terminais agrupados na barra lateral

- [ ] Num projeto, crie dois Claude Code e um Codex e olhe a barra lateral, abaixo de "Terminais".
  Esperado: uma linha por CLI, com logo, nome e quantidade ("Claude Code 2", "Codex 1"). Os grupos começam fechados.
- [ ] Clique em "Claude Code".
  Esperado: o grupo abre e lista "#1 · Claude Code" e "#3 · Claude Code", cada um com o status em texto logo abaixo, que muda sozinho. Outro clique fecha. O grupo continua como você deixou ao trocar de tela ou de projeto, até fechar o app.
- [ ] Clique num terminal da lista: com ele recolhido, com outro cartão maximizado e a partir da tela "Aparência e temas".
  Esperado: a tela de terminais abre (se não estava), o cartão expande, o maximizado que o escondia é restaurado e o foco vai para dentro daquele terminal: dá para digitar na hora.
- [ ] Crie, feche e renomeie terminais com o foco dentro de um terminal.
  Esperado: a quantidade e a lista acompanham na hora, e o foco não pula para a barra lateral.
- [ ] Recolha a barra lateral.
  Esperado: cada grupo vira o logo da CLI com a quantidade num selo (dica "Claude Code, 2 terminais"). Clicar nele expande a barra com o grupo já aberto e o foco no nome do grupo.

Fora deste roteiro: a caixa de erro do Windows "Terminal IA v2 não conseguiu iniciar" (banco de dados corrompido ou travado) é conferida só por desenvolvedor, à mão; não corrompa o seu banco para testá-la.

## Se algo estiver errado

Anote e envie:

- A tela (boas-vindas, terminais, aparência e temas, configurações) e o passo deste checklist.
- O que era esperado e o que aconteceu (print ajuda).
- O tema ativo no momento (principalmente em problema de legibilidade).
- A CLI envolvida (Claude Code, Codex, terminal comum...) e a versão, em problemas de digitação ou de status.
- Se usou teclado, leitor de tela ou "reduzir movimento".
