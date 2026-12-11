# Chat com outras IAs: escolher quem responde (Claude Code ou Codex)

Data: 2026-12-10. Aprovado pelo usuário no chat: "não seria bem, vamos supor que eu quero outra IA rodando neste chat, eu
só gostaria de definir"; desenho aceito ("sim"); depois do teste isolado, "sim, coloca o Codex no Chat", com os limites
abaixo.

Base: o Chat de hoje (`docs/superpowers/specs/2026-12-10-terminal-ia-v2-chat-design.md`, `src/main/chat`,
`src/shared/chat.ts`). Fatos medidos do Codex, contra uma API falsa local e sem conta:
`C:\Users\Altis\AppData\Local\Temp\claude\s\845361886079\scratchpad\chat-outras-ia\fatos.md` (amostras em `amostras\codex`).

## O que o usuário vê

```
Configurações
  IA do Chat:  (•) Claude Code   ( ) Codex
               O Codex responde de uma vez, no fim, e não pode ser parado no meio sem perder a resposta.

Chat
  Você: como desfaço o último commit?
  Codex
  Use git reset --soft HEAD~1 ...
  --------------------------------------------------
  Escreva sua pergunta...                Responde: Codex   [Enviar]
```

1. **Escolha em Configurações:** "IA do Chat", com Claude Code (padrão, como hoje) e Codex. Uma IA que não está instalada
   aparece desabilitada com "não instalado". Gemini e OpenCode não entram: o teste mostrou que hoje não dá para limitá-los ao
   que o Chat permite. A escolha fica perto das outras opções de Configurações e vai para "Parâmetros" quando Configurações
   ganhar o menu de dentro.
2. **Quem respondeu:** cada resposta mostra, acima do texto, o nome de quem respondeu ("Claude" ou "Codex"). Ao lado do
   campo, "Responde: Codex". As respostas antigas mostram "Claude".
3. **Trocar no meio da conversa funciona:** o histórico é do app; a IA nova recebe a conversa anterior (o mesmo contexto de
   até 60.000 caracteres de hoje) e continua dali.
4. **Codex, com os limites aceitos pelo usuário:**
   - A resposta aparece inteira no fim. Enquanto isso, "Codex está escrevendo…", e "Pesquisando: <termo>" quando ele pesquisa.
   - Parar no meio encerra o Codex e perde aquela resposta; a mensagem fica como parada, dizendo que a resposta se perdeu.
   - O arquivo de instruções gerais do Codex da pessoa (`AGENTS.md` da pasta do Codex) vai junto em toda pergunta; não há
     opção para tirar.
   - Avisos de limite do plano vêm do Codex em inglês: os conhecidos viram português; os outros aparecem como "Mensagem do
     Codex: …".
   - Usa o login e o plano do Codex da pessoa.
5. **IA escolhida que sumiu** (desinstalada, versão antiga): o Chat diz o que houve e oferece trocar para a outra.

## Regras

- As mesmas do Chat de hoje para as duas IAs: só conversa e pesquisa na internet; nunca ler, criar ou rodar nada no
  computador; sem MCP, plugins, hooks nem as configurações da pessoa (`--ignore-user-config` no Codex); pasta neutra
  `<userData>/chat`; o texto da pessoa nunca na linha de comando; no máximo 3 processos; a saída do app espera o Chat
  (`src/main/saida.ts`); encerrar só pelo próprio filho (nunca por número de processo salvo).
- Codex: a linha de comando e as opções da seção "Linha de comando recomendada" de `fatos.md`, uma execução por pergunta,
  com `CODEX_SQLITE_HOME` apontando para uma pasta do app. Ferramentas de comando, arquivo e imagem desligadas pela própria
  ferramenta; o que ela ainda oferece e recusa (`apply_patch`, subagentes) fica como está. Versão mínima: a medida
  (0.175.0), ou a menor que a documentação garantir para as opções usadas; abaixo dela, o Codex aparece como "versão antiga".
- Codex sem pedaços: descartar a resposta parcial que uma nova tentativa ("Reconnecting") deixa; limite de tempo próprio
  para espera de rede (o Codex tenta de novo sem fim sem rede); erro reconhecido pelo texto.
- Banco: versão 4 do esquema, com a IA de cada resposta; respostas antigas = Claude. O código da versão anterior continua
  abrindo o banco (como na versão 3).
- Nenhum arquivo da pessoa é criado ou alterado pelo app; o que o próprio Codex grava na pasta dele (identificador de
  instalação, logs) fica dito no roteiro.

## Fora agora

Gemini, OpenCode, respostas do Codex aos pedaços (exigiria o protocolo `app-server`, não testado), escolher a conta de
cada IA (vem com a configuração de várias contas que o usuário pediu para depois).

## Pronto quando

1. Com Codex escolhido, uma pergunta é respondida pelo Codex, com o nome dele, e o histórico guarda quem respondeu.
2. Trocar de IA no meio da conversa continua o assunto.
3. Com o Codex, nenhuma ferramenta de arquivo ou comando roda (o teste mostra a recusa), e a pesquisa funciona.
4. Valem as regras do app (cor por `var(--…)`, 12px, 32px, foco visível, AA nos 12 temas, estado nunca só pela cor,
   `textContent`, PT-BR, `prefers-reduced-motion`, sem dependência nova, IPC validado no main com conferência da janela).
5. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam, sem o Claude nem o Codex de verdade no PATH
   dos testes.
