# Organizar e remover pastas

Data: 2026-12-10. Aprovado pelo usuário no chat ("sim, pode fazer").

Pedidos: "depois de colocar uma pasta eu não consigo remover ela, ajuste isso" e "crie uma tela para reordenar as pastas de
acordo com a preferência do usuário, se puder coloque pasta em um submenu e do lado dele coloque + para ficar adicionado igual
o vscode".

Causa do primeiro: nenhum controle da tela remove uma pasta. O canal `projeto:remover` existe (`src/main/ipc.ts:75`, fecha os
terminais e apaga em cascata), mas só é chamado quando a pasta sumiu do disco (`src/renderer/app.ts:130-139`). "Fechar
projeto" só tira a pasta da vista.

## O que o usuário vê

```
▾ PASTAS                          +  ⋯
  ▐62%▌ aurora-studio             4
  ▐ 8%▌ api-pedidos               1
   🗀   site-novo                 0

EM aurora-studio
  Terminais
  ...
```

1. **Grupo que abre e fecha:** o título da seção de pastas passa a ser "PASTAS", com a seta ▾/▸; clicar no título (ou Enter
   e espaço com o foco nele) abre e fecha a lista. O app lembra o estado. Fechado, a seção "EM <projeto>" continua aparecendo.
2. **"+" ao lado do título:** adiciona uma pasta (o mesmo que "Abrir pasta…" faz hoje) e substitui o botão tracejado "Abrir
   pasta…". O atalho de teclado de abrir pasta continua igual.
3. **"⋯" ao lado do "+":** abre a tela "Organizar pastas".
4. **Botão direito numa pasta do menu** (e Shift+F10 ou a tecla de menu com o foco nela): "Abrir no Explorador de Arquivos"
   (abre a pasta do projeto), "Remover do app…" e "Organizar pastas…".
5. **Tela "Organizar pastas":**
   ```
   Organizar pastas
   Arraste ou use as setas para mudar a ordem. Vale na hora.          [Ordenar por nome]

    ⠿  aurora-studio   C:\projetos\aurora-studio    [↑] [↓]   [Remover do app…]
    ⠿  api-pedidos     C:\projetos\api-pedidos      [↑] [↓]   [Remover do app…]
   ```
   - Arrastar pelo ⠿, os botões ↑ ↓, ou Alt+↑ / Alt+↓ com o foco na linha. O menu da esquerda segue a ordem na hora.
   - "Ordenar por nome" põe em ordem alfabética (sem diferenciar maiúsculas e acentos) de uma vez.
   - As pastas começam na ordem de hoje; pasta nova entra no fim.
   - Leitor de tela ouve a nova posição ("aurora-studio, 2 de 3").
6. **"Remover do app…"**, também no "⋯" do projeto na tela de terminais, abaixo de "Fechar projeto". Sempre pergunta antes:
   ```
   Remover "api-pedidos" do Terminal IA?
   A pasta e os arquivos dela continuam no seu computador.
   Os 3 terminais abertos nela serão fechados (2 estão trabalhando agora),
   e as abas salvas dessa pasta somem.
                                      [Cancelar]  [Remover]
   ```
   As linhas sobre terminais aparecem só quando há terminais; "estão trabalhando agora" só quando algum está ocupado. O foco
   começa em "Cancelar".
7. **Depois de remover:** os terminais da pasta fecham, a pasta sai da lista, da ordem e da tela lado a lado; se estava
   aberta, o app vai para o outro lado à vista ou para o Início. Nenhum arquivo do disco é tocado. Para voltar, "+" ou "Abrir
   pasta…", sem as abas antigas.

## Regras

- A ordem fica na configuração do app (uma lista de ids), sem mudar o esquema do banco; ids que não existem mais são
  ignorados, e pastas fora da lista vão para o fim.
- Remover usa o canal que já existe e limpa o que o renderer guarda daquela pasta (vista do lado a lado, ordem, contadores,
  marcas de não lida).
- Nada muda nos terminais das outras pastas: nenhum terminal é recriado ou redimensionado por reordenar.
- Valem as regras do app: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais (inclusive "+", "⋯" e ↑ ↓), foco
  visível, AA nos 12 temas, estado nunca só pela cor, `textContent`, PT-BR, `prefers-reduced-motion`, sem dependência nova.

## Pronto quando

1. Dá para remover qualquer pasta pelo menu, pela tela "Organizar pastas" e pelo "⋯" do projeto, sempre com a pergunta.
2. A ordem escolhida aparece no menu e continua depois de fechar e abrir o app.
3. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
