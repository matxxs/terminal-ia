# Checklist manual da etapa A (Terminal IA v2)

Roteiro para conferir o app na mão. Marque cada item; se algo não bater com o "Esperado", veja a seção final.

## 0. Preparação

- [ ] Em `C:\GitHub\terminal_ia_v2`, rode `npm start` (compila e abre o Electron).
  Esperado: abre uma janela do Terminal IA v2. Ela roda ao lado do 0.1.9 sem conflito, porque usa a pasta de dados própria `terminal-ia-v2`.
- [ ] Para repetir o primeiro uso, feche o app por completo e apague a pasta `terminal-ia-v2` em `%APPDATA%`.

## 1. Primeiro uso e identidade

- [ ] Na primeira abertura, a tela de boas-vindas pede o seu nome.
  Esperado: campo "Nome" com botão de salvar; nome vazio ou inválido mostra o erro junto ao campo.
- [ ] Salve um nome (ex.: "Ana Souza").
  Esperado: o avatar da lateral e o rodapé mostram as iniciais/o nome ("AS", "Ana Souza").

## 2. Teclado e foco

- [ ] Aperte `Tab` repetidamente desde o início da página.
  Esperado: o primeiro foco é o link "pular" (skip link) para o conteúdo principal; ele aparece na tela. `Enter` nele leva o foco ao `<main>`.
- [ ] Continue com `Tab` por toda a interface (lateral, cartões, botões).
  Esperado: todo item interativo recebe foco, sempre com contorno visível, na ordem visual, sem armadilha.

## 3. Abrir pasta (projeto)

- [ ] Clique em "Abrir pasta…" e escolha uma pasta no diálogo nativo do Windows.
  Esperado: o projeto aparece na lateral e a tela de terminais abre.
- [ ] Feche o projeto ("Fechar projeto") e, em outra pasta, arraste-a do Explorer para a zona "Arraste uma pasta aqui ou".
  Esperado: ao soltar, a pasta abre como projeto, igual ao botão. Soltar um arquivo (não pasta) deve mostrar um aviso, não quebrar.

## 4. Terminais lado a lado

- [ ] Use "Novo terminal" e crie um Claude Code (só aparece disponível se estiver instalado; CLI ausente fica marcada como indisponível).
- [ ] Crie também um terminal comum (sempre disponível, último da lista).
  Esperado: os dois cartões aparecem lado a lado, cada um com cabeçalho, status e caixa de mensagem.
- [ ] Observe o texto de status do cartão e do rodapé.
  Esperado, conforme o que acontece: "Trabalhando" (saída ativa), "Aguardando" (ocioso), "Precisa da sua resposta" (CLI fez uma pergunta), "Encerrado" (processo terminou), "Indisponível" (CLI não encontrada). O status muda sozinho, e a contagem de terminais em execução no rodapé acompanha.

## 5. Cartões

- [ ] "Recolher" / "Expandir" em um cartão; "Recolher todos" / "Expandir todos".
  Esperado: o rótulo do botão acompanha o estado; cartão recolhido mostra só o cabeçalho.
- [ ] Maximizar um cartão e restaurar.
  Esperado: o cartão ocupa a área; `Esc` sai do modo maximizado.
- [ ] "Fechar terminal" em um terminal vivo.
  Esperado: pede confirmação; ao confirmar, o foco vai para o cartão seguinte (ou o anterior, ou nenhum se for o último). Terminal encerrado fecha sem confirmar.

## 6. F6 e a caixa de mensagem

- [ ] Com o foco dentro do terminal (xterm), aperte `Tab`.
  Esperado: o `Tab` fica dentro do terminal (vai para o programa), não sai.
- [ ] Aperte `F6`.
  Esperado: o foco vai do xterm para a caixa de mensagem do cartão; outro `F6` vai ao cabeçalho do próximo cartão; `Shift+F6` anda no sentido inverso. Cartão recolhido é pulado. A dica "F6 sai do terminal para a caixa de mensagem" aparece no rodapé.
- [ ] Digite um texto na caixa de mensagem e aperte `Enter`.
  Esperado: o texto é enviado ao terminal e executado como se tivesse sido digitado.
  ATENÇÃO: se alguma CLI (Claude Code, Codex, Gemini, etc.) tratar como colagem (texto aparece mas não envia, ou aparece "[Pasted text]"), anote qual CLI e REPORTE.

## 7. Fechar a janela e reabrir

- [ ] Com terminais vivos, feche a janela no X.
  Esperado: o app continua na bandeja (ícone ao lado do relógio); os terminais seguem rodando.
- [ ] Clique no ícone da bandeja para reabrir.
  Esperado: os cartões mostram o texto recente de cada terminal.
- [ ] Saia por completo (menu da bandeja > sair) e abra de novo com `npm start`.
  Esperado: os terminais antigos aparecem como "Encerrado", somente leitura (sem caixa de mensagem ativa), com o texto anterior visível.

## 8. Temas

- [ ] Em "Aparência e temas", aplique cada um dos 10 temas: Grafite, Claro, Dracula, Nord, Tokyo Night, Catppuccin Mocha, One Dark, Gruvbox Dark, Solarized Light, GitHub Light.
  Esperado: tudo legível em todos (lateral, cartões, botões, avisos); nos temas claros (Claro, Solarized Light, GitHub Light) o texto do terminal também é legível (nada branco sobre claro).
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
  Esperado: a importação é recusada e TODOS os erros de contraste aparecem listados (texto e suave sobre painel e principal), não só o primeiro. Teste também um JSON malformado e uma cor fora do formato `#rrggbb`.
- [ ] Remover o tema importado ("Remover" > confirmar "Remover tema").
  Esperado: some da lista; se estava ativo, o app volta a um tema padrão.

## 9. Acessibilidade e janela

- [ ] Windows: Configurações > Acessibilidade > Efeitos visuais > desligue "Efeitos de animação". Reabra o app.
  Esperado: nada anima nem pisca (transições, indicadores de status, avisos).
- [ ] Ligue o Narrador (`Win+Ctrl+Enter`) e percorra a interface.
  Esperado: ele anuncia as mudanças de status dos terminais, as mensagens de erro (ex.: nome inválido, tema recusado) e "Tema aplicado" ao trocar de tema; botões e campos têm nome falado.
- [ ] Redimensione a janela para 900x600.
  Esperado: tudo cabe; sem conteúdo cortado e sem barra de rolagem horizontal inesperada.

## Se algo estiver errado

Anote e envie:

- A tela (boas-vindas, terminais, aparência e temas) e o passo deste checklist.
- O que era esperado e o que aconteceu (print ajuda).
- O tema ativo no momento (principalmente em problema de legibilidade).
- A CLI envolvida (Claude Code, Codex, terminal comum...) e a versão, em problemas de envio, status ou caixa de mensagem (em especial se alguma tratar o `Enter` como colagem).
- Se usou teclado, leitor de tela ou "reduzir movimento".
