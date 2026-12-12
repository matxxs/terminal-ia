# Arquivos, passo 2: desfazer trechos e editar na própria aba

Data: 2026-12-11. Aprovado pelo usuário no chat ("sim, pode seguir"), depois de pedir: "clicar na linha que foi alterada ou
selecionar um bloco e clicar em revert ou alterar manual o arquivo"; "tire os botões de cancelar e gravar, faça igual o
Visual: se não for salvo com Ctrl+S pergunta ao usuário se deseja cancelar alterações; uma checkbox para marcar autosave em
configurações". Vem depois do passo 1 (`2026-12-11-terminal-ia-v2-arquivos-design.md`, só leitura), que já precisa estar
entregue. Canvas: https://claude.ai/artifact/AvrKiYMKzb1BS4s6P9a7QH, telas "Desfazer um trecho, ou só as linhas marcadas",
"Editando: sem botões, Ctrl+S salva", "Fechar sem salvar pergunta antes" e "Caixinha de salvar sozinho em Parâmetros".

## Regra que vale para tudo (substitui o "só lê" do passo 1 nestes casos)

- O app grava só o arquivo aberto na aba, só quando a pessoa desfaz um trecho, salva (Ctrl+S) ou deixou marcado "Salvar
  sozinho". Nunca grava outro arquivo, nunca fora da pasta do projeto, nunca executa nada.
- Mantém o formato de cada arquivo: UTF-8 (com ou sem BOM) ou Windows-1252, e as quebras de linha (CRLF ou LF) como estavam.
  As partes não mexidas saem iguais, byte a byte. Caractere que não existe em Windows-1252 num arquivo Windows-1252: o app
  avisa antes de gravar e não grava errado. Bytes que parecem UTF-8 ("Ã©") num arquivo cujo commit é Windows-1252 são lidos
  como Windows-1252, menos nas extensões de UTF-8 (.md, .ts, .json…), que são sempre UTF-8; e como os mesmos bytes foram
  lidos fica até eles mudarem (um commit no meio da edição não troca o texto nem impede de salvar).
- Antes de gravar, confere que o arquivo no disco ainda é o que foi aberto. Se mudou (por exemplo, uma IA editou), não grava
  por cima: avisa e mostra as duas versões, com "Ficar com a do disco" e "Gravar a minha por cima" (este pede confirmação).
- Arquivo cortado por ser grande, binário ou marcado como somente leitura no Windows: não edita nem desfaz, e diz por quê.

## 1. Desfazer

- Na pré-visualização (seção 2), ao passar o mouse (ou o foco) num trecho mudado, aparece "Desfazer este trecho": volta
  aquelas linhas ao último commit, gravando no disco.
- Selecionar linhas dentro de trechos mudados mostra "Desfazer as N linhas marcadas": volta só essas.
- Depois de desfazer, um aviso "Trecho desfeito" com "Desfazer" (trazer de volta) por alguns segundos; Ctrl+Z faz o mesmo.
- Só aparece quando há git e mudanças; o resto do arquivo não muda.
- Emenda de 2026-12-11 (decisão do coordenador, paridade com o "Revert Change" do VS Code na margem do editor): na aba
  fixa, que edita, "Desfazer este trecho" também aparece, à direita do trecho sob o mouse ou do visitado com F7 (ou
  Ctrl+↓/↑); pelo teclado, F6 sai do texto e o Tab chega ao botão antes de voltar ao texto. Ali ele é uma edição como as
  outras: as linhas voltam no editor, é um passo do desfazer do arquivo (Ctrl+Z as traz de volta), e o arquivo fica não
  salvo; nada vai ao disco até o Ctrl+S ou o "Salvar sozinho". Vale num arquivo mudado ("M") e num sem mudança no git
  (sem marca): a marca é do disco ao ler, e o que se digita vira trecho de verdade. Não vale onde desfazer erraria: num
  arquivo novo ("A") o arquivo todo é um trecho, e desfazê-lo o esvaziaria; num arquivo em conflito ("C"), voltar ao
  commit jogaria fora o que veio limpo do outro ramo. Um arquivo ignorado pelo git também não tem marca: o botão o compara
  com o texto lido, como a margem (distinguir o ignorado ficou para depois). Nunca nas partes de um conflito: enquanto o
  arquivo tem marcas de conflito, a margem não mostra os trechos e não há botão. A fala do F7 diz o caminho até o botão quando ele
  vale ("Mudança 2 de 3, linha 15. F6 e Tab: Desfazer este trecho."). Com tudo apagado (texto vazio), as linhas do commit
  voltam com a quebra do fim. Os trechos são os da última pausa da digitação; se o
  texto mudou depois dentro do trecho (ou encostado nele), o botão recusa com "Este trecho mudou depois de marcado: confira
  as marcas e tente de novo." em vez de adivinhar, e as marcas se refazem na pausa de sempre. "Desfazer as N linhas
  marcadas" continua só na pré-visualização.

## 2. Editar

Emenda de 2026-12-11: o botão "Editar" saiu. Pedido do usuário: "o certo é ao abrir o arquivo e já deixar editar, pode ficar
naquelas: clicou uma vez no arquivo o texto no título fica com texto igual do VS Code que é só para visualização, aí clicou
duas vezes no arquivo ou duas dentro do arquivo, o título já carrega por padrão e deixa editar".

- **Pré-visualização.** Um clique no arquivo (no painel Arquivos ou no painel Commit) abre uma aba só para ler, com o nome
  em itálico. Uma por vez: o próximo clique troca o arquivo dela, no mesmo lugar da barra. Clicar num arquivo que já tem
  aba fixa só mostra essa aba. Espaço na árvore também abre a pré-visualização, com o foco no texto.
  - Nome da aba (`aria-label`) "`<nome>`, pré-visualização"; dica "`<caminho>` (pré-visualização)"; o itálico nunca é
    o único sinal.
  - Texto: `aria-label` "Texto de `<nome>`, pré-visualização" e, para o leitor de tela, "Enter ou clique duplo no texto
    abre para editar."
  - Rodapé: "… · pré-visualização · N linhas · clique duplo ou Enter edita" (sem a última parte quando o arquivo não edita).
- **Aba fixa.** Clique duplo ou Enter no arquivo (na árvore, no painel Commit ou na lista de conflitos), clique duplo ou
  Enter no texto da pré-visualização, ou clique duplo na aba dela, fixam a aba: nome normal, e o editor já abre (sem
  botão). Pelo teclado ou clique duplo, o foco vai ao editor assim que o texto chega. O clique duplo no texto põe o
  cursor onde se clicou, e a linha fica no mesmo ponto da tela; Enter põe o cursor no começo da primeira linha inteira à
  vista.
  - Nome da aba: "`<nome>`, editando", "`<nome>`, não salvo" ou, quando o arquivo não edita, "`<nome>`, só leitura".
  - Arquivo que não edita (cortado por ser grande, somente leitura no Windows, bytes que a codificação não grava de volta
    sem perda, ou sem versão): a aba fixa abre só para ler, com o motivo no alto (os textos de sempre; "Lendo o arquivo…" enquanto o git
    ainda decide como ler os bytes, e o editor abre sozinho quando ele responde; "Este arquivo não pode ser editado no
    app." se não houver outro motivo). Rodapé "… · só leitura · N linhas".
  - Enquanto o app está aberto, a tela do projeto sair e voltar (Configurações, outro projeto) traz a pré-visualização e
    as abas fixas como estavam.
- Painel Commit: a legenda de conflito diz "Um clique no arquivo mostra a parte de cada ramo marcada; clique duplo ou
  Enter abre para editar."
- Sem botões "Salvar" e "Cancelar".
- A contagem de trechos e os botões de mudança anterior e próxima continuam no topo durante a edição (não há mais "Mostrar
  mudanças": as marcas aparecem sempre). Ctrl+↑ e Ctrl+↓ (as teclas de Configurações › Atalhos, que recusa para elas as
  teclas que o editor usa: Ctrl+←, Ctrl+Z, Tab, letras…) e F7, Shift+F7 também
  andam entre as mudanças editando, e o cursor vai para o começo do trecho; como lendo, não dão a volta: na ponta avisam
  "Última mudança." ou "Primeira mudança." (a tecla segurada avisa uma vez). Editando, a versão antiga das linhas não
  aparece no texto; a margem mostra "+" (nova), "~" (alterada) e "−" (onde linhas saíram), atualizando enquanto digita. À
  direita, a mesma régua da leitura (seção 3 do desenho do painel): a única barra vertical do texto, com o polegar e as
  marcas, que acompanham a digitação; a do sistema fica só na horizontal, e a página nunca rola inteira. O lembrete
  "Ctrl+S salva" fica na barra de baixo.
- Editor simples, sem biblioteca nova: cores da linguagem, número de linha, seleção, Tab indenta, busca (Ctrl+F). Sem
  autocompletar.
- Teclas como no VS Code, fixas: Ctrl+S salva, Ctrl+Z desfaz, Ctrl+Y e Ctrl+Shift+Z refazem, Ctrl+F procura. Dentro do
  editor nenhum atalho do app as toma, e Configurações › Atalhos as mostra no grupo "No editor de arquivo", sem Alterar.
  O desfazer é de cada arquivo, e não o do navegador (que é um só para a página toda): a palavra digitada é um passo, e
  trocar o texto (o que veio do disco, "Ficar com a do disco" e descartar) também, então Ctrl+Z traz de volta o texto de
  antes. Ctrl+Z depois do Ctrl+S volta para antes do salvar ("não salvo" de novo). O desfazer dura enquanto a aba do
  arquivo estiver aberta, mesmo com a tela indo e voltando (ou o projeto fechado com "Descartar alterações" e o arquivo
  ainda numa aba).
- Digitar, apagar (Backspace, Delete), Enter, colar e recortar são do navegador, que só refaz a linha mexida: a tecla
  custa o mesmo que num campo de texto comum, em arquivo de qualquer tamanho. Ctrl+Backspace e Ctrl+Delete apagam por
  palavra como no VS Code (o editor diz a faixa, o navegador apaga; cada um é um passo do desfazer). Tab, Ctrl+Z e Ctrl+Y
  do editor também passam pelo navegador. Arrastar e soltar texto não edita: a janela recusa todo soltar.
- Esses passos também ficam na pilha de desfazer do navegador, uma só para a página, e o Chromium manda o desfazer ao dono
  do passo de cima: o Ctrl+Z da mensagem do commit, do Chat e de todo outro campo pararia neles, mesmo com o editor
  escondido. Por isso, quando um Ctrl+Z ou Ctrl+Y vai para outro campo e o editor deixou passos ali, ele os solta (tira o
  texto da página e o põe de volta, com a seleção e a rolagem de antes): cerca de 70 ms num arquivo de 5.000 linhas e
  0,3 s num de 20.000, só no primeiro Ctrl+Z ou Ctrl+Y fora do editor depois de digitar nele. O desfazer do arquivo não
  muda.
- Arquivo com conflito (junção parada), editando: a margem, a régua, o topo ("N conflitos neste arquivo") e Ctrl+↓/↑
  seguem os conflitos que o texto ainda tem, como lendo; sem a última marca, voltam aos trechos desde o último commit.
- Não salvo: a aba troca o X por uma bolinha (`aria-label` "não salvo").
- Pergunta "Salvar as alterações em <nome>?" com "Salvar" (foco nele), "Descartar alterações" e "Voltar": ao fechar a
  aba, fechar ou remover o projeto, fechar o app (junto com a confirmação de saída que o app já tem) e antes de atualizar.
- Configurações › Parâmetros ganha um bloco "Arquivos" com a caixinha "Salvar sozinho os arquivos editados", desmarcada por
  padrão: marcada, grava um segundo depois que a pessoa para de digitar e ao trocar de aba, e a pergunta não aparece.

## Pronto quando

1. Desfazer trecho, desfazer linhas, trazer de volta, pré-visualizar, fixar a aba (clique duplo ou Enter) e editar,
   salvar, perguntar ao fechar e salvar sozinho funcionam como acima, inclusive com o arquivo mudado no disco durante a
   edição.
2. Um teste prova que só o arquivo aberto é gravado e que formato e quebras de linha ficam iguais nas partes não mexidas.
3. Valem as regras do app e as do passo 1; nenhum teste usa a área de transferência real nem envia teclas de copiar, recortar
   ou colar.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
