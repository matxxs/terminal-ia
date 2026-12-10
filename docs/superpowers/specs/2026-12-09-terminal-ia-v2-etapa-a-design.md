# Terminal IA v2 — Etapa A: base, terminais, boas-vindas com nome e temas

Projeto novo, escrito do zero na branch órfã `v2` (worktree `C:\GitHub\terminal_ia_v2`). Nada do app 0.1.9 é reaproveitado: nem código, nem banco, nem dados. Referência visual: `Downloads/Terminal IA — Telas do App.pdf` (9 telas).

## Decomposição (cada etapa tem spec, plano e revisão próprios)
- **A (esta spec):** base do app, núcleo de terminais, boas-vindas com nome, Aparência e temas, leitura de eventos das CLIs.
- B: painel Arquivos (explorador de uma pasta, marcação de alterado por agente).
- C: CLIs e modelos, e Permissões.
- D: Memória e conhecimento.
- E: Orquestrar (subagentes, atividade, relatório).
- F: Uso e custos.

Fora do escopo do produto inteiro: conta, login, assinatura, contagem de computadores. No lugar, um campo de nome.

## Stack
Electron + TypeScript no main, renderer com módulos ES sem framework, xterm.js, `node-pty`, `@xterm/headless`, `chokidar`, SQLite via `node:sqlite`, build com `esbuild`, testes com `node --test`. Fonte Inter embutida (OFL). Dados em pasta própria (`userData` com nome `terminal-ia-v2`), para rodar ao lado do 0.1.9 sem conflito.

## Arquitetura
Processos: main (PTYs, leitores de sessão, banco), preload (`contextBridge`, único caminho), renderer (telas).

**Regra central:** nunca ler o texto da tela. Cada dado vem da fonte mais estruturada:
- Terminal real: `node-pty` no main; o terminal continua vivo se a janela fechar.
- Ocioso/ocupado/pergunta pendente: `@xterm/headless` no main, buffer sem códigos de escape.
- Subagentes, tokens, arquivos alterados: logs JSONL do Claude Code em `~/.claude/projects`, observados por `chokidar`.
- Status em tempo real: hooks do Claude Code (início, fim, permissão pedida).
- Codex e Gemini: arquivo de sessão de cada um, se existir; senão só ocioso/ocupado.

**Contrato de eventos** (`src/shared/eventos.ts`): união discriminada tipada, ex.: `terminal.saida`, `terminal.ocupado`, `terminal.ocioso`, `agente.iniciou`, `agente.terminou`, `agente.tokens`, `arquivo.alterado`. Todo leitor emite esses tipos; o main grava cada evento no SQLite (uma linha por evento) e o repassa ao renderer por IPC com canais tipados. Mudança no formato de log de uma CLI deve falhar na compilação do leitor ou num teste com fixture, nunca em silêncio.

**Pastas:** `src/main`, `src/preload`, `src/renderer`, `src/shared`, `test/`.

## Telas da Etapa A
1. **Boas-vindas** (primeiro uso): campo "Seu nome" no topo (obrigatório, 1–40 caracteres, editável depois em Aparência e temas); CLIs encontradas no PATH (Claude Code, Codex, Gemini CLI, OpenCode, com "instalar" quando ausente); abrir pasta por arrastar ou botão, com recentes.
2. **Início/Terminais:** cabeçalho do projeto (nome, caminho, ramo git), botões Novo terminal, Fechar projeto; grade de terminais lado a lado (Claude Code, Codex, comum), cada cartão com título, status (ex.: "Implementando"), recolher, maximizar e fechar, e o terminal logo abaixo; a digitação acontece direto no terminal (sem caixa de mensagem separada); barra de status inferior com contagens e atalhos.
3. **Aparência e temas:** 8–10 temas embutidos (escuros e claros), importar arquivo de tema (JSON validado), troca imediata, campo do nome.
4. **Layout comum:** barra lateral (logo, Início, Projetos com contador de terminais, Abrir pasta, seção "Em <projeto>" com Terminais e as telas das etapas seguintes marcadas "em breve", seção "Minha conta" com avatar de iniciais e nome). Painel direito reservado à Etapa B.

O nome alimenta: avatar com iniciais, rodapé da barra lateral, saudação em Início. É guardado na tabela `config` do SQLite.

## Visual
Tokens extraídos do PDF em `tokens.css` (única fonte de cor/tipo/forma): fundo `#1e1f23`, painel `#2c2d31`, principal `#323338`, acento `#5865f2`; raio 10px, fonte Inter, mono para caminhos. Cada tema é um conjunto de valores desses mesmos tokens. Contraste AA (texto 4,5:1, controles 3:1) é verificado por teste automático em todos os temas embutidos.

## Acessibilidade (desde o início)
Navegação completa por teclado, foco visível (`:focus-visible`), landmarks, `role=tab/tablist` nas abas, `aria-live` para avisos, modais com trava de foco e devolução do foco, `prefers-reduced-motion`, alvos mínimos de 32px, status sempre também em texto, não só cor.

## Dados
SQLite: `config(chave, valor)`, `projetos(id, caminho, nome, ultimo_uso)`, `terminais(id, projeto_id, tipo, titulo, criado_em)`, `eventos(id, ts, terminal_id, tipo, payload_json)`. Migração por versão (`PRAGMA user_version`).

## Erros
Pasta inexistente ou sem permissão: aviso e remoção dos recentes. CLI ausente: botão desabilitado com explicação. Falha de `node-pty` ou leitor de log: o terminal comum continua; o status vira "indisponível" com texto, sem travar a tela. IPC devolve `{ok, dados | erro}`.

## Testes
`node --test`: contrato de eventos e leitores com fixtures de JSONL; validação do tema importado; contraste de todos os temas; migrações do banco; lógica de status ocioso/ocupado; iniciais do nome; checagem estática de acessibilidade do HTML. Verificação manual (teclado, leitor de tela, visual) fica em checklist para o usuário, pois a UI Electron não é dirigida aqui.

## Critérios de pronto
App abre, pede o nome no primeiro uso, abre uma pasta, cria e mantém vários terminais lado a lado, mostra status por terminal, troca de tema, persiste tudo entre execuções, roda ao lado do 0.1.9 sem tocar nos dados dele, e `npm test` passa.
