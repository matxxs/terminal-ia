# Terminal IA v2 — Biblioteca de temas, Configurações, Atalhos, CPU e tela de terminais enxuta

Desenho aprovado pelo usuário em 2026-12-10. Pedido original: "a tela biblioteca tem que ficar igual o visual e crie mais
um botão para configuração onde fica o nome, uma checkbox para ver consumo da CPU que vai ficar exibindo na parte de
baixo do terminal, crie uma tela somente para os atalhos e possível configurar os atalhos como quiser, e parte do terminal
deixe somente o essencial". Sobre a CPU: "é para avaliar o consumo do terminal".

Referência visual: `Downloads/Terminal IA — Telas do App.pdf`, página 9 (Aparência e temas).

## Ordem

1. **Parte 1:** Biblioteca de temas; Configurações com o nome. Independe da tela de terminais.
2. **Parte 2**, depois do painel por CLI: CPU, Atalhos, tela de terminais enxuta. Mexem nos mesmos arquivos que ele.

Sem conta, login, assinatura nem internet. Nada do app 0.1.9.

## 1. Biblioteca de temas (tela "Aparência e temas")

Igual à página 9 do PDF em estrutura, proporções, textos e estados. As cores vêm dos tokens do tema ativo.

- **Cabeçalho:** "Aparência e temas"; abaixo, "Escolha o visual do app. Baixe temas da biblioteca, importe um arquivo ou crie
  o seu."; à direita, o botão "Importar arquivo de tema…" com ícone.
- **Abas** (`tablist`): "Explorar biblioteca", "Instalados (N)", "Criar o meu".
- **Busca e filtros:** campo "Buscar tema ou autor…" (rótulo acessível próprio; busca por nome e autor, sem acento nem
  maiúscula) e as pílulas Todos, Escuros e Claros. Valem em "Explorar biblioteca" e "Instalados".
- **Grade:** 3 colunas na largura do PDF, 2 ou 1 quando não couber.
- **Cartão:** prévia decorativa (barra lateral, barras do topo, botão de acento e um terminal com `› npm run dev`,
  `compilando…`, `✓ pronto em 1,2s`, `✗ 1 teste falhou`); nome; selo Escuro ou Claro; "Em uso ✓" no ativo; 6 cores à direita;
  "por <autor> · Contraste do texto 7,6:1 · AAA"; um botão.
  - As 6 cores são acento, verde, vermelho, amarelo, azul e magenta, as mesmas que o terminal usa nesse tema (uma fonte só
    com `xterm-tema.ts`).
  - Nível: AAA a partir de 7:1, AA a partir de 4,5:1. A razão mostrada é a calculada, não a do desenho.
- **Botão do cartão:** "Em uso" (desabilitado) no ativo; "Aplicar" nos instalados; "Baixar" nos outros.
- **Temas:** os 12 do desenho. Faltam Solarized Dark e Catppuccin Latte. Todo tema embutido passa na regra AA atual
  (`achados`), então o Solarized Dark usa um texto um pouco mais claro que o original.
- **"Baixar"** não usa internet: os 12 vêm no app. Ele põe o tema em "Instalados", o botão vira "Aplicar" e o foco fica nele.
- **Instalados:** de início, Grafite e Claro. Quem já usava o app também tem o tema em uso e os importados. Guardado na chave
  de config `temas.instalados` (ids dos embutidos). Temas embutidos instalados e os importados ou criados podem ser
  removidos; Grafite e Claro não. Remover o que está em uso volta para o Grafite, com confirmação. Um embutido removido
  volta a mostrar "Baixar".
- **Criar o meu** (não está no PDF): começa de um tema existente; nome, escuro ou claro e as 13 cores, cada uma com seletor e
  campo `#rrggbb`, com nomes compreensíveis ("Texto", "Fundo do terminal"…); prévia na hora; lista do que falta para o
  contraste mínimo, em português. Só salva se passar na mesma validação da importação. O tema salvo entra em "Instalados"
  como "Criado por você", com Editar e Remover, e o autor é o nome do usuário. Não troca o tema do app enquanto edita.
  Sair com mudanças não salvas pede confirmação.

## 2. Configurações

- Item "Configurações" no menu lateral, em "Minha conta", com ícone de engrenagem, também no menu recolhido.
- "Seu nome": o formulário que hoje está em Aparência, com a mesma regra. Sai de Aparência.
- "Mostrar consumo de CPU dos terminais" (parte 2): caixa de seleção, desligada de início, gravada ao marcar.

## 3. CPU dos terminais

- Com a opção ligada, a barra de baixo da tela de terminais mostra "CPU: Claude Code 8% · Codex 4%": por CLI, a soma de cada
  terminal dela e de todos os processos que ele abriu. A dica (`title`) e o texto acessível dão o valor por terminal.
- Percentual do computador inteiro (todos os núcleos), como no Gerenciador de Tarefas. Leitura a cada 3 s.
- Medição no main, só com a opção ligada, terminal vivo e janela visível. Um único processo auxiliar somente leitura lê pid, pid
  do pai, criação e tempo de CPU de cada processo. Medido em 2026-12-10 com 489 processos: 26 ms por leitura com a API
  Toolhelp, contra 597 ms com CIM.
- Pid reaproveitado pelo Windows não entra na árvore: o filho tem de ter sido criado depois do pai.
- Se o auxiliar falhar ou for bloqueado, aparece "CPU indisponível". Os terminais não são afetados. Ele encerra com o app.

## 4. Atalhos

- Item "Atalhos" no menu lateral e tela própria: ações agrupadas, cada uma com as teclas atuais, Alterar, Remover e Restaurar; no
  topo, "Restaurar todos". Busca por ação ou tecla.
- Alterar: o campo escuta a próxima combinação; Esc cancela. Combinação em uso mostra a ação dona e oferece trocar.
- Padrões, que não tiram teclas das CLIs (Ctrl+N, Ctrl+W, Ctrl+B, Ctrl+O e Ctrl+R são usadas dentro delas):

| Ação | Padrão |
|---|---|
| Novo terminal | Ctrl+Shift+N |
| Novo terminal da mesma CLI | Ctrl+Shift+T |
| Fechar o terminal à vista | Ctrl+Shift+W |
| Renomear o terminal à vista | F2 |
| Próximo / anterior terminal do painel | Ctrl+Tab / Ctrl+Shift+Tab |
| Maximizar ou restaurar o painel | Ctrl+Shift+Enter |
| Recolher ou expandir o painel | Ctrl+Shift+M |
| Sair do terminal para o próximo / anterior | F6 / Shift+F6 |
| Copiar / colar no terminal | Ctrl+Shift+C / Ctrl+Shift+V |
| Abrir pasta | Ctrl+Shift+O |
| Recolher ou expandir o menu lateral | Ctrl+Shift+B |
| Abrir Configurações | Ctrl+vírgula |

- O usuário pode usar qualquer combinação. Tecla que faz falta numa CLI (Ctrl+C, Enter, setas, letra sem modificador…) pede
  confirmação e diz o que se perde. Teclas que o Windows não entrega ao app são recusadas com explicação.
- "Sair do terminal" não pode ficar sem tecla: é a única saída do terminal pelo teclado.
- Gravado na chave de config `atalhos`, só o que difere do padrão. Valor inválido cai no padrão. Vale na hora, sem reiniciar.
- As dicas de teclas na interface e para o leitor de tela mostram a tecla configurada, não a padrão.

## 5. Tela de terminais só com o essencial

- **Em cima:** nome do projeto, ramo e "Novo terminal". Menu "⋯" do projeto: caminho da pasta, Recolher ou Expandir todos, Fechar
  projeto.
- **Painel:** nome (com a troca entre terminais da mesma CLI), status, Maximizar e Fechar. Menu "⋯" do painel: Renomear, Recolher.
  Clique duplo no nome continua renomeando.
- **Embaixo:** quantidade de terminais e a CPU. As dicas de teclas saem daqui e ficam na tela Atalhos e na descrição acessível
  do terminal.
- Nenhuma função some: tudo o que sai da vista fica num menu "⋯" e tem atalho.

O menu lateral não lista mais os terminais ("retire da sidebar os terminais criados, deve ficar na tela"); isso é feito junto
com o painel por CLI.

## Regras que valem para tudo

As do app: cor só por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, estado nunca só por cor, AA em
todos os temas, só `textContent`, textos em PT-BR, canais novos com `{ ok, dados | erro }` e argumentos validados no main,
`prefers-reduced-motion`, sem dependência nova.

## Pronto quando

1. Lado a lado com a página 9 do PDF, a Biblioteca tem a mesma estrutura, os mesmos textos e os mesmos estados.
2. Quem já usava o app abre a versão nova com o tema, os importados e o nome de antes.
3. Todo atalho da tabela funciona com o foco dentro e fora do terminal, pode ser trocado e vale na hora.
4. Um processo que ocupa um núcleo dentro de um terminal aparece na CPU daquele terminal com o valor certo, e some ao acabar.
5. `npm test`, `npm run typecheck` e `npm run build` passam.
