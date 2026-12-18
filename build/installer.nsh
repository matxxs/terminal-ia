; Personalização do instalador NSIS do electron-builder, que inclui este arquivo sozinho (build/installer.nsh).
;
; Só o DESINSTALADOR muda: a página de boas-vindas dele vira a escolha entre Reparar, Desinstalar mantendo os dados e
; Desinstalar apagando tudo. O instalador (primeira instalação e atualização) continua o assistente padrão.
; Vem do Terminal IA 0.1 (build/installer.nsh), com duas diferenças: "Apagar tudo" apaga as duas pastas de dados escritas
; por extenso (a do 0.1 apagava "$APPDATA\${APP_FILENAME}", que é "Terminal IA", e não a pasta de dados dele), e nada é
; apagado numa desinstalação silenciosa ou de atualização (/S, --updated, /KEEP_APP_DATA), mesmo que a página não rode.

!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "FileFunc.nsh"

; Plugin inetc (Reparar): build/x86-unicode/INetC.dll é a mesma DLL dos recursos do NSIS do electron-builder (3.4.1), como
; no 0.1. A linha abaixo é necessária: o electron-builder declara a pasta de plugins dele e inclui este arquivo em tarefas
; paralelas, e o include pode vir antes. Aí o makensis acusa "Plugin not found, cannot call inetc::get".
!addplugindir /x86-unicode "${BUILD_RESOURCES_DIR}\x86-unicode"

; Sempre a última release publicada: não muda a cada versão.
!define REPARAR_BASE_URL "https://github.com/matxxs/terminal-ia/releases/latest/download"

; O electron-builder compila este script duas vezes, uma para o instalador e outra para o desinstalador (só nesta existe
; BUILD_UNINSTALLER). Sem este guarda, a primeira passada acusa código de desinstalador sem WriteUninstaller.
!ifdef BUILD_UNINSTALLER

Var DialogoDesinstalar
Var RadioReparar
Var RadioManterDados
Var RadioApagarTudo
Var AcaoDesinstalar
Var ArquivoInstalador

!macro customUnWelcomePage
  UninstPage custom un.CriarPaginaEscolha un.SairPaginaEscolha
!macroend

Function un.CriarPaginaEscolha
  nsDialogs::Create 1018
  Pop $DialogoDesinstalar
  ${If} $DialogoDesinstalar == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 12u "O que você quer fazer com o Terminal IA?"
  Pop $R0

  ${NSD_CreateRadioButton} 0 16u 100% 12u "Reparar: baixar a versão mais recente e instalar de novo"
  Pop $RadioReparar
  ${NSD_SetState} $RadioReparar ${BST_CHECKED}
  ${NSD_CreateLabel} 12u 29u -12u 10u "Seus dados ficam como estão. Precisa de internet."
  Pop $R0

  ${NSD_CreateRadioButton} 0 44u 100% 12u "Desinstalar e manter meus dados"
  Pop $RadioManterDados
  ${NSD_CreateLabel} 12u 57u -12u 10u "Pastas de projeto, terminais, histórico e conversas do Chat continuam no computador."
  Pop $R0

  ${NSD_CreateRadioButton} 0 72u 100% 12u "Desinstalar e apagar tudo, inclusive meus dados"
  Pop $RadioApagarTudo
  ${NSD_CreateLabel} 12u 85u -12u 36u "Apaga também as pastas de dados $APPDATA\terminal-ia-v2 e $APPDATA\terminal-ia (a do Terminal IA 0.1). Não dá para desfazer."
  Pop $R0

  nsDialogs::Show
FunctionEnd

Function un.SairPaginaEscolha
  ${NSD_GetState} $RadioApagarTudo $R0
  ${If} $R0 == ${BST_CHECKED}
    StrCpy $AcaoDesinstalar "apagar"
    Return
  ${EndIf}

  ${NSD_GetState} $RadioManterDados $R0
  ${If} $R0 == ${BST_CHECKED}
    StrCpy $AcaoDesinstalar "manter"
    Return
  ${EndIf}

  ; Reparar é a opção marcada de início, e a única que não segue para a desinstalação.
  StrCpy $AcaoDesinstalar "reparar"
  Call un.Reparar
  Pop $R0
  ${If} $R0 == "OK"
    MessageBox MB_OK "O Terminal IA foi reparado."
    Quit
  ${Else}
    MessageBox MB_ICONEXCLAMATION|MB_OK "Não foi possível reparar: $R0.$\r$\n$\r$\nConfira a internet e tente de novo, ou escolha desinstalar."
    Abort
  ${EndIf}
FunctionEnd

; Baixa o latest.yml da última release, tira dele o nome do instalador (linha "path: ") e roda esse instalador em
; silêncio na mesma pasta. Deixa na pilha "OK" ou o motivo da falha.
Function un.Reparar
  DetailPrint "Baixando as informações da última versão..."
  inetc::get /USERAGENT "Terminal IA (reparo)" "${REPARAR_BASE_URL}/latest.yml" "$PLUGINSDIR\latest.yml" /END
  Pop $R0
  ${If} $R0 != "OK"
    Push "não baixou o latest.yml ($R0)"
    Return
  ${EndIf}

  ClearErrors
  FileOpen $R1 "$PLUGINSDIR\latest.yml" r
  ${If} ${Errors}
    Push "não abriu o latest.yml"
    Return
  ${EndIf}

  StrCpy $ArquivoInstalador ""
  linha:
    FileRead $R1 $R2
    IfErrors fimLeitura
    StrCpy $R3 $R2 6
    ${If} $R3 == "path: "
      StrCpy $ArquivoInstalador $R2 "" 6
      ; tira o fim de linha (CRLF ou LF)
      StrCpy $R4 $ArquivoInstalador 1 -1
      ${If} $R4 == "$\n"
      ${OrIf} $R4 == "$\r"
        StrCpy $ArquivoInstalador $ArquivoInstalador -1
      ${EndIf}
      StrCpy $R4 $ArquivoInstalador 1 -1
      ${If} $R4 == "$\r"
        StrCpy $ArquivoInstalador $ArquivoInstalador -1
      ${EndIf}
      Goto fimLeitura
    ${EndIf}
    Goto linha
  fimLeitura:
  FileClose $R1

  ${If} $ArquivoInstalador == ""
    Push "o latest.yml não diz qual é o instalador"
    Return
  ${EndIf}

  DetailPrint "Baixando $ArquivoInstalador..."
  inetc::get /USERAGENT "Terminal IA (reparo)" "${REPARAR_BASE_URL}/$ArquivoInstalador" "$PLUGINSDIR\reparo-instalador.exe" /END
  Pop $R0
  ${If} $R0 != "OK"
    Push "não baixou o $ArquivoInstalador ($R0)"
    Return
  ${EndIf}

  DetailPrint "Instalando de novo..."
  ExecWait '"$PLUGINSDIR\reparo-instalador.exe" /S /D=$INSTDIR' $R0
  ${If} $R0 != 0
    Push "o instalador terminou com o código $R0"
    Return
  ${EndIf}

  Push "OK"
FunctionEnd

; "Apagar tudo": depois que a desinstalação padrão terminou (atalhos e registro já tirados), apaga as duas pastas de dados.
; O app é sempre por usuário, então $APPDATA é o do usuário. Desinstalação silenciosa ou de atualização nunca apaga.
Function un.onUninstSuccess
  ${If} $AcaoDesinstalar != "apagar"
    Return
  ${EndIf}
  ${If} ${Silent}
    Return
  ${EndIf}
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--updated" $R1
  ${IfNot} ${Errors}
    Return
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/KEEP_APP_DATA" $R1
  ${IfNot} ${Errors}
    Return
  ${EndIf}
  SetShellVarContext current
  ; Sem a pasta do usuário, "$APPDATA\terminal-ia" viraria "\terminal-ia", na raiz do disco: não apaga nada.
  ${If} $APPDATA == ""
    Return
  ${EndIf}
  ; As contas extras do Claude podem ter atalhos de pasta (junções) para a .claude da pessoa (src/main/contas/atalhos.ts), e a pessoa
  ; pode ter criado outros à mão. O RMDir /r entra no atalho e apagaria o que está do outro lado. Por isso, antes, cada subpasta de
  ; cada pasta de conta passa por um RMDir sem /r: o atalho sai sem que se entre nele; numa pasta de verdade com conteúdo ele falha
  ; sem estrago, e o RMDir /r de baixo a apaga.
  FindFirst $R2 $R3 "$APPDATA\terminal-ia-v2\contas\*"
  ${DoWhile} $R3 != ""
    ${If} $R3 != "."
    ${AndIf} $R3 != ".."
      FindFirst $R4 $R5 "$APPDATA\terminal-ia-v2\contas\$R3\*"
      ${DoWhile} $R5 != ""
        ${If} $R5 != "."
        ${AndIf} $R5 != ".."
          RMDir "$APPDATA\terminal-ia-v2\contas\$R3\$R5"
        ${EndIf}
        FindNext $R4 $R5
      ${Loop}
      FindClose $R4
    ${EndIf}
    FindNext $R2 $R3
  ${Loop}
  FindClose $R2
  RMDir /r "$APPDATA\terminal-ia-v2"
  RMDir /r "$APPDATA\terminal-ia"
FunctionEnd

!endif ; BUILD_UNINSTALLER
