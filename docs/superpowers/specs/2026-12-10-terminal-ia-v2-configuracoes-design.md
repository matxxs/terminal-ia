# Menu, Configurações com menu interno, CLIs e modelos, Permissões e Memória

Data: 2026-12-10. Aprovado pelo usuário no chat ("sim, pode seguir com as telas assim").

Pedido: "tirar a parte de uso e custo do menu, já faça a parte de permissões, CLIs e modelos, memória e conhecimento, e
configurações dentro coloque um menu e lá você colocar conta, linha de separação, tema, atalho, linha de separação,
parâmetros". Desenho de referência: páginas 3, 4 e 6 do PDF "Terminal IA — Telas do App" (Memória e conhecimento, CLIs e
modelos, Permissões), com os cortes abaixo.

## Regra que vale para tudo

O app nunca cria, altera ou apaga arquivo da pessoa para isso: nada em `~/.claude`, `~/.codex`, `~/.gemini`, nem
`.claude/`, `CLAUDE.md`, `AGENTS.md` ou `GEMINI.md` dos projetos. Tudo fica no banco do app e chega a cada IA só na hora em
que o app abre o terminal dela (argumentos, o arquivo de configuração que o app já passa ao Claude, ou o equivalente de cada
IA). Por isso cada escolha vale para os terminais abertos depois dela, e a tela diz isso.

## 1. Menu

```
Início
Chat
PROJETOS (PASTAS) …
EM <projeto>
  Terminais
  Orquestrar (em breve)
  Memória e conhecimento
  Permissões
MINHA CONTA
  CLIs e modelos
  Configurações
```

- "Uso e custos" sai do menu e do roteador.
- "Aparência e temas" e "Atalhos" saem do menu e passam a ser seções de Configurações.
- Memória e conhecimento e Permissões são do projeto aberto; sem projeto aberto, ficam como hoje ficam os itens do projeto.

## 2. Configurações com menu interno

```
Configurações
┌─────────────┬────────────────────────────────────┐
│ Conta       │ seu nome (e, depois, as várias     │
│─────────────│ contas que o usuário pediu)        │
│ Tema        │ a tela de temas inteira            │
│ Atalhos     │ a tela de atalhos inteira          │
│─────────────│                                    │
│ Parâmetros  │ as caixinhas de hoje               │
└─────────────┴────────────────────────────────────┘
```

- Ordem e separadores exatamente assim: Conta | linha | Tema, Atalhos | linha | Parâmetros.
- **Conta:** o campo "Seu nome" de hoje. O texto "Perfil local" continua no rodapé do menu.
- **Tema:** o conteúdo de "Aparência e temas" (biblioteca, instalados, criar o meu, importar), sem mudar o que faz. A
  pergunta "Sair sem salvar?" do editor vale também ao trocar de seção dentro de Configurações.
- **Atalhos:** o conteúdo da tela Atalhos, sem mudar o que faz.
- **Parâmetros:** as caixinhas que hoje estão em Configurações (consumo de CPU/RAM, painéis dos subagentes, dois projetos
  lado a lado, e as que outras entregas trouxerem), com os mesmos textos.
- Clicar no nome no rodapé do menu abre Configurações em Conta. O atalho que abria Configurações abre a última seção usada
  (Conta na primeira vez); o que abria Aparência e temas abre a seção Tema.
- O menu interno é navegável por teclado, mostra a seção atual (`aria-current`), alvos de 32px ou mais, foco visível.

## 3. CLIs e modelos

- **Um cartão por IA** (Claude Code, Codex, Gemini CLI, OpenCode): "Instalado" ou "Não instalado" (texto, não só cor),
  onde está, a versão, e "Como instalar" (abre a página oficial no navegador) quando falta. A versão é lida só quando a tela
  abre, com limite de tempo, nunca no início do app.
- **Modelo e esforço** que o app usa ao abrir uma aba nova de cada IA. O padrão é "Padrão da CLI": nada muda até a pessoa
  escolher. Só aparecem as opções que o teste isolado confirmou para aquela IA e versão; a IA sem opção confirmada mostra só
  "Padrão da CLI". Um valor salvo que deixou de valer é ignorado (abre com o padrão) e a tela avisa.
- **Fora agora:** a tabela "Políticas por tipo de tarefa", a troca automática aos 90% da janela de uso (servem ao
  Orquestrar e à tela de uso) e a conta/plano de cada IA no cartão (exigiria ler os arquivos de login).

## 4. Permissões (por projeto)

- **Dois modos**, como no desenho:
  - "Pedir aprovação para cada ação" (padrão): cada IA pergunta como pergunta hoje.
  - "Executar ações seguras automaticamente": rodam sem perguntar ler arquivos do projeto, editar arquivos dentro da pasta
    do projeto, rodar testes e linters, `git status`, `git diff`, `git log`, e instalar dependências listadas no projeto. O
    resto continua pedindo aprovação.
- **Sempre bloqueadas, nos dois modos:** `rm -rf` fora da pasta do projeto, `git push --force`, ler `~/.ssh`, chaves e
  tokens, ler ou enviar arquivos `.env`, comandos com `sudo`. Valem para todos os projetos desde a entrega, também nos que a
  pessoa nunca abriu nesta tela; o roteiro de teste e a tela dizem isso.
- Vale para os terminais e os subagentes que o app abrir naquele projeto depois da mudança.
- **Honestidade na tela:** o bloqueio usa as regras de cada IA e barra o comando direto; não é uma blindagem completa. Ao
  lado de cada regra, a tela mostra quais IAs a seguem; a IA que não aceita aquela regra aparece como "não segue".
- As regras próprias da pessoa nas configurações dela continuam valendo junto; o app só acrescenta.

## 5. Memória e conhecimento (por projeto)

- **Preferências de trabalho:** a lista do desenho, com campo, "Adicionar" e X em cada item. Até 30 itens de até 300
  caracteres; sem item vazio ou repetido. Vai junto, como instrução, para toda IA que o app abrir naquele projeto depois da
  mudança, pelo meio que o teste isolado confirmar para cada uma. A IA sem meio confirmado aparece na tela como "não recebe".
- **Fora agora:** "Conhecimento do projeto" (indexar pastas, reindexar, testar busca) ganha desenho próprio depois.

## Teste isolado antes de construir

Com o Claude Code e o Codex instalados neste computador, sem login nem configuração da pessoa, contra uma API falsa local,
como nos testes anteriores (`scratchpad/claude-real-sub/fatos.md`, `scratchpad/chat-outras-ia/fatos.md`), confirmar no modo
interativo (o dos terminais): como escolher modelo e esforço; como passar regras de permissão (permitir, bloquear, modo) e
se valem para os subagentes; como passar as preferências como instrução; e que nada disso grava arquivo da pessoa.

## Pronto quando

1. O menu e Configurações ficam como acima, e tudo que existia em Aparência e temas, Atalhos e Configurações continua
   funcionando no novo lugar.
2. Escolher modelo, modo de permissão ou uma preferência muda o que o app passa à IA no próximo terminal, e nada muda nos
   arquivos da pessoa.
3. Valem as regras do app: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, AA nos 12 temas,
   estado nunca só pela cor, `textContent`, textos em PT-BR, `prefers-reduced-motion`, sem dependência nova, IPC
   `{ok, dados|erro}` validado no main com conferência da janela.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
