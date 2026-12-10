# Dois projetos lado a lado

Data: 2026-12-10. Aprovado pelo usuário no chat ("sim").

Pedido: "em configuração coloque uma check que posso ver projeto em simultâneo lado a lado".

## O que o usuário vê

```
| Início           | aurora-studio            X | api-pedidos              X |
| Chat             | Claude - Login | Codex | + | Claude - Rotas | Term. | + |
|                  |----------------------------|----------------------------|
| PROJETOS         |                            |                            |
|  aurora-studio   | > corrija o login          | > crie a rota de pedidos   |
|  api-pedidos     |                            |                            |
|  site-novo       |                            |                            |
```

1. **Caixinha em Configurações**, no quadro Terminais: "Mostrar dois projetos lado a lado". Descrição: "Na tela de terminais,
   clique em outro projeto no menu para abrir ao lado." Vem desligada. Desligada, o app é exatamente como hoje.
2. **Ao ligar**, a esquerda fica com o projeto aberto, e a direita com outro projeto: um que tenha terminais abertos ou, se não
   houver, o primeiro da lista. Assim o efeito aparece na hora. Nenhum terminal é criado por isso.
3. **Cada lado** tem uma linha com o nome do projeto e um X, a própria barra de abas com "+" e "⋯", o próprio terminal à vista e os
   próprios painéis de subagente. Projeto sem terminal mostra o mesmo convite de hoje.
4. **Lado em uso:** o último em que a pessoa clicou ou pôs o foco. Tem a borda destacada e o nome em negrito.
5. **Clique num projeto no menu:**
   - já está à vista: vai para o lado dele;
   - só há um projeto à vista: abre ao lado;
   - os dois lados ocupados: troca o lado em uso.
   O mesmo projeto nunca aparece dos dois lados.
6. **X do lado** só tira o projeto da vista, e o outro passa a ocupar a largura toda. Os terminais continuam rodando. Com um projeto só
   à vista, a linha do nome e o X somem.
7. **Divisória** arrastável pelo mouse e pelo teclado; duplo clique volta ao meio. Cada lado tem no mínimo 400px.
8. **Janela estreita** (não cabem dois lados de 400px): aparece só o lado em uso. Os dois voltam quando couber.
9. **O app lembra** os dois projetos, a largura e o lado em uso. Projeto removido sai da vista.

## Regras

- **Menu:** os dois projetos à vista ficam marcados, e o do lado em uso com a marca mais forte, também em texto para leitor de tela. A
  seção "Em <projeto>" e as telas dela são do projeto do lado em uso.
- **Barra de baixo:** é do lado em uso, inclusive a CPU.
- **Atalhos** valem para o lado em uso. Atalho novo, no grupo Abas: "Ir para o outro projeto à vista". Sem dois lados à vista, não faz
  nada.
- **Foco:** abrir, fechar ou trocar um lado nunca deixa o foco em `body`. Um terminal que abre ou um painel que aparece num lado nunca
  rouba o teclado do outro. O que a pessoa digita vai sempre para o terminal com o foco.
- **Avisos de aba:** a aba à vista em cada um dos dois lados conta como vista.
- **Redimensionar o terminal:** nada ao trocar o lado em uso; uma vez por terminal à vista, depois que a divisória ou a janela para.
- **Arrastar pasta** para a janela continua abrindo o projeto, pela regra do item 5.
- Só o renderer muda. Estado na config: `projetos.ladoALado` (verdadeiro ou falso) e `projetos.lados` (ids, proporção e lado em uso).
  Valor inválido volta ao padrão, sem erro.

## Fora desta etapa

Três ou mais projetos, um acima do outro, arrastar abas de um lado para o outro e dois terminais do mesmo projeto lado a lado.

## Pronto quando

1. Dá para trabalhar em dois Claudes de projetos diferentes ao mesmo tempo, com abas, atalhos, copiar, colar e painéis certos em cada
   lado.
2. Com a caixinha desligada, nada mudou: os testes de tela de hoje passam sem alteração no que afirmam.
3. Valem as regras do app: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, AA nos 12 temas, estado nunca
   só pela cor, `prefers-reduced-motion`, sem dependência nova.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
