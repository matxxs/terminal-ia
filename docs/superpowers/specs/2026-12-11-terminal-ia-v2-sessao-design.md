# Terminal IA: as conversas das IAs voltam ao reabrir

## Pedido
O usuário escreveu: "no terminal-ia salvava a sessão e quando usuario abrir novamente ele abrir na sessão em que estava, mas da forma em que estava não estava legal, podemos reimplementar essa funcionalidade".

O que incomodava na 0.1: "abria primeiro um terminal e depois abria um claude, pois ele precisa ir algum local buscar tal informação e carregar na minha tela e isso não acontece muito bem".

Como a 0.1 fazia: abria o shell e, 450 ms depois, digitava `claude --resume <id>` nele (`pty-manager.js:210-219` da v0.1.9), em todas as abas de uma vez (`terminais.js:179-192`).

## Decisões do usuário
- A conversa de cada aba é retomada quando a aba é aberta. A aba que estava ativa retoma logo ao abrir o app.
- Terminais comuns não voltam: "o terminal é um terminal". Isso vale para PowerShell, Prompt de Comando e os de administrador.
- Aba fechada nunca volta. Ao fechar uma aba, o que se guardou dela sai do banco.

## Como está hoje (main 9ba63ab)
- As abas salvas na tabela `terminais` (`src/main/db.ts:61-66`) voltam na tela sem processo e aparecem como "encerrado" (`pty-manager.ts:256-258`). Um clique abre uma conversa nova (`src/renderer/telas/terminais.ts:361`).
- O Claude recebe `--settings` com os ganchos SubagentStart, SubagentStop e SessionEnd (`src/main/subagentes/hooks-config.ts:6`).
  - O gancho chega à aba pela variável `TERMINAL_IA_TERMINAL_ID` (`hooks-config.ts:7`, `pty-manager.ts:145-151`) e cai na fila `hooks/fila/<id>.jsonl` (`fila.ts:6`).
  - O `session_id` chega (`fila.ts:27`), mas não é guardado.
- O Codex não recebe gancho nenhum.
- A aba ativa não é guardada (`abas-logica.ts:39`). A pasta vem por `ultimo_uso` (`db.ts:146`, `app.ts:76`).
- Fechar uma aba apaga a linha (`ipc.ts:119-124`, `db.ts:183`).

## O que o usuário vê

**Ao abrir o app**
- Os terminais comuns não aparecem.
- As abas do Claude que tinham conversa em andamento voltam com o nome de antes. As do Codex não voltam nesta versão (ver "Ajustes feitos na implementação").
- O app volta à pasta e à aba em que o usuário estava.

**Aba ativa e abas pausadas**
- A aba que estava ativa retoma a conversa na hora.
- As outras ficam pausadas:
  - o rótulo mostra o texto "pausada" (o estado nunca é só cor);
  - o leitor de tela lê "pausada, retoma ao abrir".
- Abrir uma aba pausada retoma a conversa dela.

**Enquanto retoma**
- No lugar do terminal, a aba mostra "Retomando a conversa…". O terminal e o comando não aparecem.
- Quando a IA termina de redesenhar a conversa (ver "Sinal de pronto"), a aba mostra o terminal pronto e o foco vai para ele.
- Depois de 15 s sem o sinal, a aba mostra o terminal mesmo assim.

**A conversa não existe mais**
- A aba mostra "Não deu para retomar esta conversa." e a última linha que a IA escreveu, se houver.
- Dois botões: "Começar uma nova" e "Fechar aba". O foco vai para o primeiro.

**Quem volta**
Volta só a aba de IA com conversa guardada:

| Situação | Resultado |
|---|---|
| Aba fechada pelo usuário | Linha apagada. Não volta. |
| A IA terminou dentro da aba com código 0 (por exemplo `/exit`) com o app aberto | Conversa apagada. Não volta. |
| A IA terminou com erro (código diferente de zero) | Conversa guardada. Volta. Logo depois de uma retomada, sem nada digitado, a aba mostra o aviso de conversa sumida. |
| Aba sem conversa guardada (inclui as criadas antes desta versão) | Não volta. |
| Terminal comum | Não volta. |

**Acessibilidade**
- "Retomando a conversa…" e o aviso de falha são anunciados numa região `aria-live="polite"`.
- Qualquer indicador de carregamento respeita `prefers-reduced-motion`.
- Botões com ≥ 32 px e foco visível. Textos ≥ 12 px. Contraste AA nos 13 temas. Cores só por `var(--…)`.
- Todos os textos em PT-BR e escritos com `textContent`.

## Por dentro

**Dados**
- Coluna nova `conversa TEXT NULL` na tabela `terminais`. O schema passa de v4 para v5 por migração, sem perder as linhas.
- Chave nova nas configurações: `terminais.ativo`, com o id da aba ativa, gravada sempre que a aba ativa muda.

**Captura do código da conversa**
- **Claude.** O app acrescenta o gancho `SessionStart` ao mesmo `claude-settings.json` dos ganchos de hoje e usa a mesma fila.
  - Ao receber `SessionStart`, o main grava o `session_id` em `terminais.conversa` daquela aba.
  - Vale para qualquer `source`: startup, resume, clear, compact. Um `/clear` ou `/resume` dentro da aba troca o código guardado.
- **Codex.** Antes de implementar, confirmar pela versão instalada (texto do binário ou `--help`, sem chamada paga e sem ler `~/.codex`) se o Codex aceita ganchos por `-c`, como a 0.1 fazia (`agent-sessions.js:144-147` da v0.1.9).
  - **Se aceitar:** mesmo caminho do Claude, com `SessionStart` gravando o código.
  - **Se não aceitar:** abas do Codex não guardam conversa e por isso não voltam. A seção do checklist e as notas da versão dizem isso.
- **Validação no main.** O código precisa ter o formato que a CLI usa: UUID no Claude, e no Codex o formato confirmado no passo acima. Código fora do formato é ignorado.

**Quando apagar**
- **Fechar a aba:** a linha sai, como hoje.
- **A IA termina sozinha com código 0** (por exemplo `/exit`): o main grava `conversa = NULL` e a aba aparece como "encerrado" normal. Na aba retomada, isso só vale depois de ela ficar pronta; antes, é conversa sumida (ver abaixo) e a conversa fica guardada.
- **A IA termina com código diferente de zero:** a conversa fica guardada e a aba aparece como "encerrado" normal, sem aviso. Exceção: na aba retomada, sem nada digitado desde que ela abriu, aparece o aviso de conversa sumida (ver "Conversa sumida"); a conversa também fica guardada.
- **Saída que não apaga nada:** o encerramento do processo que o próprio app causa ao sair, ao instalar uma atualização ou ao fechar aquela aba. O main distingue esse caso marcando antes de encerrar.

**Abertura do app**
1. Antes de a tela listar as abas, o main apaga as linhas de terminais comuns e as abas de IA com `conversa` nula.
2. A tela abre a pasta de `ultimo_uso` (como hoje) e, se a aba de `terminais.ativo` estiver nela, essa aba fica ativa. Se não estiver, vale a regra de hoje.
3. Só a aba ativa retoma na abertura. As outras ficam pausadas, sem processo.

**Retomar**
- `terminal:criar` ganha a opção de retomar. O main monta os argumentos como um array, sem shell, e a tela nunca manda o código:
  - **Claude:** `claude --resume <conversa>` mais o `--settings` de hoje.
  - **Codex:** não retoma nesta versão; o `codex resume` ficou de fora (ver Ajustes).
- A variável `TERMINAL_IA_TERMINAL_ID` continua igual.

**Sinal de pronto**
- Evento novo do main para a tela: `terminal:pronto`.
- Dispara quando, depois da primeira saída do processo, passam 500 ms sem saída nova, ou aos 15 s, o que vier primeiro.
- Vale só para terminais retomados.

**Conversa sumida**
- Falha, com o aviso:
  - o processo retomado termina antes de ficar pronta (no máximo 15 s), com qualquer código;
  - ou termina com código diferente de zero depois de pronto, sem que nada tenha sido digitado.
- Quando o próprio app encerra o processo (sair ou atualizar), nem o sinal de pronto nem a falha disparam.
- **"Começar uma nova"** abre a CLI sem `--resume`. O gancho grava o código novo.
- **"Fechar aba"** fecha como hoje.

**Segurança**
- O app nunca lê `~/.claude` nem `~/.codex`.
- O código da conversa só vem dos ganchos.
- IPC no formato `{ok, dados|erro}`, com a checagem de remetente de sempre e validação de cada argumento no main.

## Testes
- **Unidade:**
  - migração v4 → v5;
  - limpeza na abertura (tipos e conversa nula);
  - gravação e troca do código por `SessionStart` (incluindo `clear`);
  - quando apagar e quando não apagar (IA que termina sozinha × app saindo × aba fechada);
  - argumentos de retomada;
  - validação do código;
  - sinal de pronto e teto de 15 s com relógio controlado;
  - conversa sumida antes de ficar pronta (no máximo 15 s).
- **Tela:** com Claude e Codex falsos no PATH. Os falsos fingem retomar, redesenham uma conversa e recusam código desconhecido. Nunca as CLIs reais.
  - reabrir: só as abas de IA voltam, a ativa retoma e as outras ficam pausadas;
  - "Retomando a conversa…" fica até o sinal de pronto;
  - abrir uma pausada retoma;
  - conversa sumida mostra o aviso e os dois botões, e cada botão faz o que diz;
  - aba fechada não volta;
  - terminal comum não volta;
  - `/clear` no falso troca o código;
  - textos, alvos e contraste AA nos 13 temas.

## Ajustes feitos na implementação
- O código da conversa aparece como "…" na última linha do aviso; quem mascara é o main.
- O aviso de falha fica guardado na página toda e sobrevive à troca de tela.
- A navegação pelo teclado na barra de abas só retoma depois de a aba ficar visível por 400 ms.
- O ConPTY de um processo que terminou é liberado na saída, e fechar a aba depois nunca mata por PID guardado.
- Um PTY cujo processo terminou sem nunca imprimir mantém o console até o app sair: limite conhecido.
- As abas do Codex não voltam.
- Guardar as conversas precisa do Node.js no PATH, como os painéis de subagente: o gancho `SessionStart` roda com ele. Sem o Node.js, as abas do Claude não voltam, e o log traz uma linha `[retomada]` com o motivo.
- O node-pty 1.2.0-beta.18 tem um plano B: se o auxiliar que lista os processos do console não responder em 5 s, ele mata o `_innerPid`. É um limite aceito da biblioteca, o mesmo do VS Code.

## Fora do escopo
- Guardar o texto (scrollback) dos terminais entre aberturas.
- Trazer de volta terminais comuns.
- Uma opção nas Configurações para desligar a retomada.
- O Chat, que já guarda as conversas.

## Riscos
- **Codex:** pode não aceitar ganchos (ver "Captura").
- **Claude:** se uma versão futura mudar o `SessionStart` ou o `--resume`, a retomada falha com o aviso de conversa sumida. Ela não quebra a aba.
- **Quem vem da 0.1:** as abas da 0.1 nunca são importadas, só as pastas. A primeira abertura da 0.2.0 começa sem abas, e voltam as conversas que esta versão guardar daí em diante.

## Checklist (só uma pessoa confere)
- Com o Claude de verdade: abrir uma conversa, fechar o app, reabrir. A mesma conversa volta, e a tela troca de "Retomando a conversa…" para o terminal sem mostrar o comando.
- Fazer `/clear` numa aba, fechar e reabrir. Volta a conversa nova.
- Fechar uma aba e reabrir o app. Ela não volta.
- Com o Codex de verdade: o mesmo teste, ou a confirmação de que as abas do Codex não voltam, se ele não aceitar ganchos.
