# Terminal como administrador, numa janela própria do Windows

Data: 2026-12-11. Pedido do usuário: "faça um adicional também que eu possa abrir terminal com Adm". Primeiro ele escolheu a
aba dentro do app pelo `sudo` do Windows no modo "Embutido"; ao saber que esse modo isola menos, desistiu: "assim não fica
seguro sudo". Qualquer terminal de administrador dentro de uma aba teria o mesmo ponto fraco, porque o app roda sem
administrador e controlaria um shell elevado. Por isso o terminal de administrador abre numa janela própria do Windows, que
o app só abre e não controla.

## Regra que vale para tudo

- Quem eleva é o Windows: cada abertura passa pela confirmação dele (UAC). O app nunca guarda senha, nunca pula nem
  automatiza a confirmação, nunca muda configuração do Windows, nunca usa o `sudo` e nunca roda o próprio app como
  administrador.
- Depois de aberta, a janela é só da pessoa: o app não lê o que aparece nela e não escreve nela.
- Nenhum texto entra num comando sem escape: a pasta do projeto vai como literal (aspas, espaços, `$`, acentos e caminhos
  longos não podem virar comando), sem shell intermediário que interprete texto do usuário.
- Testes usam um iniciador falso; nunca uma confirmação real do Windows.

## Como funciona

- No mesmo lugar onde se escolhe abrir um terminal novo, duas opções com ícone de escudo: "PowerShell como administrador" e
  "Prompt de Comando como administrador" (dica: "Abre numa janela do Windows, com a confirmação do Windows").
- É o equivalente a `Start-Process powershell -Verb RunAs` e `Start-Process cmd -Verb RunAs` (sugestão do usuário), com a
  pasta do projeto: abre o `powershell.exe` ou o `cmd.exe` de `C:\Windows\System32` (caminho absoluto, nunca pelo PATH),
  elevado, numa janela do Windows, já na pasta do projeto.
- A pasta vai também como pasta inicial, mas o Windows pode ignorá-la ao elevar; por isso o app a passa ao shell como
  literal seguro: no PowerShell, `Set-Location -LiteralPath` com aspas simples dobradas, enviado codificado
  (`-EncodedCommand`) para nada ser reinterpretado; no Prompt de Comando, `cd /d` com a pasta entre aspas e tratamento de `%`
  e `^`. O roteiro de conferência ganha um passo para a pessoa confirmar a pasta nos dois.
- Se a pessoa recusar a confirmação do Windows, o app avisa "Cancelado no Windows" e nada fica aberto.
- Sem projeto aberto, a opção não aparece.

## Pronto quando

1. As duas opções abrem o PowerShell e o Prompt de Comando de administrador na pasta do projeto, com a confirmação do
   Windows; recusar mostra o aviso.
2. Testes com iniciador falso cobrem, nos dois shells, a pasta com aspas simples, espaços, `$`, `%`, `&`, `^` e acentos
   (chega intacta e não vira comando), a recusa e que nada é passado além do necessário.
3. Valem as regras do app; `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
