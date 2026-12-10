# Terminal IA v2 — Painéis de subagente (design)

Data: 2026-12-10. Escopo: acompanhamento ao vivo de subagentes do Claude Code. Parte da Etapa B+ (depois da Etapa A, já pronta na branch `v2`). Status: implementado pelo caminho HOOKS (ver `docs/superpowers/subagentes-verificacao.md`); falta o teste manual de `docs/superpowers/subagentes-checklist.md`.

## Objetivo

Quando um Claude Code aberto pelo app lança um subagente, abre automaticamente, ao lado, um painel SOMENTE DE LEITURA que mostra o que o subagente está fazendo e que fecha sozinho, na hora, quando ele termina. O restante do modelo não muda: um painel por CLI; cada Claude continua no seu painel durante toda a conversa; Codex, Gemini e opencode abrem painéis novos ao lado quando o usuário os inicia (Novo terminal).

## Fatos verificados (spike com claude 2.1.341, 3 execuções, ~US$ 0,02)

- `claude --settings <arquivo|json>` existe e dispara hooks. Hooks com `"async": true` não bloqueiam o agente; latência observada ~160 ms (início do Node).
- `SessionStart`, `SubagentStart`, `SubagentStop`, `SessionEnd` dispararam. `session_id` do hook = valor passado em `--session-id`.
- Campos reais:
  - SubagentStart: `session_id, transcript_path (da sessão-pai), cwd, prompt_id, agent_id, agent_type, hook_event_name`. NÃO traz o caminho do transcript do subagente.
  - SubagentStop: os acima + `agent_transcript_path, last_assistant_message, stop_hook_active, permission_mode, effort, background_tasks, session_crons`.
- O transcript do subagente `agent-<agent_id>.jsonl` é gravado de forma incremental (7 crescimentos em ~6 s) em `<pasta do transcript_path sem a extensão>/subagents/` — o primeiro bloco (~95 KB, quase só linhas `attachment`) chega ~46 ms ANTES do hook de início. Caminho derivável no Start: `dirname(transcript_path)/<session_id>/subagents/agent-<agent_id>.jsonl`.
- Linha do transcript: chaves `parentUuid, isSidechain, promptId, agentId, type, message, uuid, timestamp, cwd, sessionId, version, gitBranch, …`; linha 1 é `type=user` (o prompt); linhas `type=attachment` não têm `message.role`.
- Ordem observada: SessionStart → SubagentStart → SubagentStop → (resposta final do agente principal) → SessionEnd.
- Comando com caminho com espaço funciona assim: `node "C:/caminho com espaco/hook.mjs" SubagentStart` (barras normais, aspas duplas, `\"` dentro do JSON).

## Não verificado (viram tarefas de verificação no plano)

1. Se hooks vindos de `--settings` SOMAM aos hooks do usuário (`~/.claude/settings.json` do usuário tem SessionStart/Stop/SubagentStop etc.) ou os substituem. Teste seguro: apontar `CLAUDE_CONFIG_DIR` para uma pasta temporária com um hook inofensivo. Se substituir, o app NÃO pode adotar hooks por `--settings` (quebraria silenciosamente a telemetria do usuário): cair no plano B (abaixo).
2. Passagem de argumentos pelo shim `claude.cmd` no Windows (o spawn atual de shims não leva argumentos).
3. `session_id` em `/clear` e `--resume`; SubagentStop quando o subagente é interrompido; vários subagentes simultâneos; subagente de subagente.

## Arquitetura

Princípio: nada fora do app é alterado. Nenhuma edição em `~/.claude`.

### Componentes

1. **Gerador de configuração de hooks** (main). Na inicialização grava em `<userData>/hooks/`: `claude-settings.json` (4 eventos, `async: true`, comando `node "<userData>/hooks/hook.cjs" <Evento>`) e a cópia de `hook.cjs`. Regravado só se o conteúdo mudou. Se o caminho tiver caracteres que o `cmd` interpretaria (`"`, `%`, `^`, `&`, `|`, `<`, `>`), não ativa hooks e registra aviso.
2. **hook.cjs** (script mínimo, sem dependências, nunca falha): lê o stdin, monta uma linha JSON `{ev, ts, terminalId, payload}` (descarta `last_assistant_message` > 4 KB e `background_tasks`/`session_crons`), faz append em `<userData>/hooks/fila/<terminalId>.jsonl` e sai com código 0 mesmo em erro. `terminalId` vem da variável de ambiente `TERMINAL_IA_TERMINAL_ID`, definida pelo app ao criar o PTY do Claude (o hook herda o ambiente) — assim PTY ↔ sessão não depende de adivinhar.
3. **Lançamento do Claude** (`pty-manager`): só para `tipo === 'claude'`, adiciona `--settings "<arquivo>"` e a variável de ambiente. Apenas se a verificação 2 passar; o argumento vem de constante do app, nunca do renderer.
4. **Observador da fila** (main): `fs.watch` + varredura por polling (500 ms) dos arquivos de `fila/`, offsets por arquivo, linhas incompletas retidas, validação rígida por tipo. Converte em eventos tipados (adicionar à união `Evento`): `subagente.iniciado {terminalId, sessionId, agentId, agentType, transcriptPath}` e `subagente.encerrado {terminalId, agentId, motivo}`. Descarta duplicados (mesmo `agentId` + evento). Limpa arquivos de fila de terminais que não existem mais.
5. **Leitor do transcript do subagente** (main): ao `iniciado`, acompanha `agent-<agentId>.jsonl` (leitura incremental com offset, tolerante a linha parcial e a arquivo ainda inexistente por até 5 s), converte cada linha em texto formatado: prompt inicial, texto do assistente, `tool_use` (nome + resumo curto dos argumentos), `tool_result` (truncado), ignora `attachment`. Envia ao renderer como `subagente.dados {terminalId, agentId, texto}` (ANSI simples com tokens do tema). Limites: 200 KB por subagente (depois, aviso de truncamento), linha única máx. 4 KB. No `encerrado`, lê até o fim do arquivo antes de sinalizar o fechamento. Somente leitura; nenhum caminho vem do renderer.
6. **Renderer**: painel de subagente = cartão do mesmo tipo dos outros, cabeçalho "Subagente · <agent_type> · de #N", xterm com `disableStdin`, sem caixa de entrada, botão Fechar (dispensa antes do fim). Abre no `iniciado` e fecha no `encerrado`, imediatamente; os dados finais já foram entregues antes do evento. Entra em `layoutGrade` como os demais (limite de 4 painéis de subagente visíveis por projeto; excedentes ficam numa faixa "+N subagentes" focável). Ao fechar o painel que tinha o foco, o foco vai para o terminal do Claude pai. Aviso polido via `avisar`: "Subagente <tipo> iniciado" (o fechamento não precisa de aviso). F6 inclui os painéis de subagente na ordem.

### Plano B (se a verificação 1 falhar)

Sem hooks: observar `<sessão>/subagents/` por criação de `agent-*.jsonl` (início) e considerar terminado quando o transcript termina com mensagem final do assistente sem `tool_use` pendente e ficou sem crescer por 2 s (fim). Mesmos componentes 5 e 6. Menos exato, sem hooks, nada tocado no usuário.

### Falhas e privacidade

- Hook ausente/falhando ou fila ilegível: nenhum painel abre; o Claude segue normal. Uma nota discreta aparece uma vez no painel do Claude ("Painéis de subagente indisponíveis") só se o app não conseguiu preparar os hooks.
- O app só lê arquivos sob a pasta de projetos do Claude e a pasta `hooks/` do próprio app; caminhos são derivados de campos validados (sem `..`, mesma raiz). Conteúdo exibido com `textContent`/xterm (sem HTML).
- Eventos de fila que não passam na validação são descartados e contados em log, nunca viram painel.

## Testes (tudo automatizado exceto o último item)

- Fixtures reais anonimizadas do spike em `test/fixtures/subagente/` (payloads dos 4 eventos, trechos do transcript).
- Unitários: parser/validador de fila, derivação do caminho do transcript, formatador de linhas, limites e truncamento, deduplicação, `layoutGrade` com painéis de subagente, ordem de F6.
- Integração em arquivos temporários: observador da fila com escrita parcial, rotação, arquivo removido; leitor incremental com arquivo que aparece depois; fim com flush final.
- Ponta a ponta com um "claude de mentira" (script Node) lançado pelo `GerenciadorPty` real com resolvedor injetado: o script executa o `hook.cjs` real com os payloads reais e grava um transcript de subagente aos poucos → afirmações sobre a sequência de eventos e dados recebidos no renderer fake.
- Renderer: captura de tela (harness Electron com api falsa) de 1 e 3 subagentes simultâneos, em 884x561; teste de que o painel fecha e devolve o foco.
- Manual (checklist): subagente real do Claude Code; confirmar legibilidade do conteúdo e o fechamento na hora.

## Fora de escopo

Subagentes de Codex/Gemini/opencode, interagir com o subagente, histórico de subagentes antigos, contagem de tokens, editar qualquer arquivo em `~/.claude`.

## Critérios de aceite

1. Iniciar um subagente num Claude do app abre um painel somente leitura ao lado em ≤ 1 s com o conteúdo aparecendo aos poucos.
2. Quando o subagente termina, o painel fecha na hora, após entregar a saída final.
3. Dois subagentes simultâneos = dois painéis; mais de quatro = faixa "+N".
4. Hook quebrado ou ausente não afeta o Claude nem derruba o app.
5. Nada em `~/.claude` é criado ou alterado pelo app; hooks do próprio usuário continuam funcionando (verificação 1).
6. Acessibilidade: status em texto, foco devolvido ao painel pai, F6 inclui os painéis, aviso polido ao abrir.
