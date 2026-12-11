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

- Ao passar o mouse (ou o foco) num trecho mudado, aparece "Desfazer este trecho": volta aquelas linhas ao último commit.
- Selecionar linhas dentro de trechos mudados mostra "Desfazer as N linhas marcadas": volta só essas.
- Depois de desfazer, um aviso "Trecho desfeito" com "Desfazer" (trazer de volta) por alguns segundos; Ctrl+Z faz o mesmo.
- Só aparece quando há git e mudanças; o resto do arquivo não muda.

## 2. Editar

- Botão "Editar" no topo da aba (`aria-pressed`); ligado, mostra "Editando" e o lembrete "Ctrl+S salva". Sem botões
  "Salvar" e "Cancelar".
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
  trocar o texto (o que veio do disco, "Ficar com a do disco", descartar e ligar "Editar" de novo) também, então Ctrl+Z
  traz de volta o texto de antes. Ctrl+Z depois do Ctrl+S volta para antes do salvar ("não salvo" de novo). O desfazer
  dura enquanto a aba do arquivo estiver aberta, mesmo com "Editar" desligado ou a tela indo e voltando.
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
- Pergunta "Salvar as alterações em <nome>?" com "Salvar" (foco nele), "Descartar alterações" e "Voltar": ao desligar
  "Editar", fechar a aba, fechar ou remover o projeto e fechar o app (junto com a confirmação de saída que o app já tem).
- Configurações › Parâmetros ganha um bloco "Arquivos" com a caixinha "Salvar sozinho os arquivos editados", desmarcada por
  padrão: marcada, grava um segundo depois que a pessoa para de digitar e ao trocar de aba, e a pergunta não aparece.

## Pronto quando

1. Desfazer trecho, desfazer linhas, trazer de volta, editar, salvar, perguntar ao fechar e salvar sozinho funcionam como
   acima, inclusive com o arquivo mudado no disco durante a edição.
2. Um teste prova que só o arquivo aberto é gravado e que formato e quebras de linha ficam iguais nas partes não mexidas.
3. Valem as regras do app e as do passo 1; nenhum teste usa a área de transferência real nem envia teclas de copiar, recortar
   ou colar.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
