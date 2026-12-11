<#
  npm run publicar: publica a versão do package.json como release do GitHub, de onde o app instalado se atualiza.
  Vem do publish-0.1.8.ps1 do Terminal IA 0.1, sem nada fixo: versão, repositório e nomes dos arquivos saem do package.json,
  e as notas, de notas-da-versao/<versão>.md.

  Antes de enviar qualquer coisa, recusa se: faltar um dos 4 arquivos em pacote/ (instalador, portátil, .blockmap e
  latest.yml); o latest.yml for de outra versão ou não bater com o instalador (url, path, sha512 e tamanho); houver mudança
  em arquivo acompanhado pelo git ou arquivo novo no que entra no pacote; o HEAD ainda não estiver no main do GitHub
  (origin/main); a tag da versão já existir fora do HEAD, ou com algo além das notas mudado depois dela; o pacote for
  mais antigo que o último commit de código; a pessoa não digitar a versão.
  No GitHub, antes de criar a release: a tag não pode ter release publicada, a versão tem de ser mais nova que a
  publicada como a mais recente, e a tag, se já existe lá, tem de estar no commit publicado. Depois, como no 0.1:
  rascunho, envio dos 4 arquivos (conferindo tamanho e sha256 de cada um), publicar como a mais recente e conferir.

  -Simular: faz todas as conferências locais e mostra o plano, sem rede, sem credencial e sem pedir a versão.
  A credencial vem só de GH_TOKEN ou GITHUB_TOKEN, e nunca é mostrada nem gravada.
  -Raiz e -Pacote: outra cópia do repositório e outra pasta do pacote (os testes usam pastas temporárias).
#>
[CmdletBinding()]
param(
  [switch]$Simular,
  [string]$Raiz = '',
  [string]$Pacote = ''
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 1
# Aqui, e não no param(): no Windows PowerShell com -File (o npm run publicar), $PSScriptRoot ainda é vazio no param().
if (-not $Raiz) { $Raiz = Split-Path -Parent $PSScriptRoot }

function Recusar([string]$motivo) {
  [Console]::Error.WriteLine("Não publicado: $motivo")
  exit 1
}

Write-Output 'Fez o ensaio da atualização (README)? Publicar envia a versão para todos em até 4 horas.'

# ---- versão, repositório e arquivos, do package.json

$pkg = Get-Content -LiteralPath (Join-Path $Raiz 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$versao = [string]$pkg.version
if ($versao -notmatch '^\d+\.\d+\.\d+$') { Recusar "a versão do package.json ($versao) não é do tipo 1.2.3." }
$publish = $pkg.build.publish
if ($publish.provider -ne 'github' -or -not $publish.owner -or -not $publish.repo) { Recusar 'o package.json não diz o repositório do GitHub (build.publish).' }
$repositorio = "$($publish.owner)/$($publish.repo)"
$tag = "v$versao"
if (-not $Pacote) { $Pacote = Join-Path $Raiz $pkg.build.directories.output }

$instalador = $pkg.build.win.artifactName.Replace('${version}', $versao).Replace('${arch}', 'x64').Replace('${ext}', 'exe')
$portatil = $pkg.build.portable.artifactName.Replace('${version}', $versao)
$arquivos = @($instalador, $portatil, "$instalador.blockmap", 'latest.yml')

# ---- notas da versão

$arquivoNotas = Join-Path (Join-Path $Raiz 'notas-da-versao') "$versao.md"
if (-not (Test-Path -LiteralPath $arquivoNotas -PathType Leaf)) { Recusar "faltam as notas da versão: escreva notas-da-versao\$versao.md." }
$notas = (Get-Content -LiteralPath $arquivoNotas -Raw -Encoding UTF8)
if (-not $notas -or -not $notas.Trim()) { Recusar "as notas da versão (notas-da-versao\$versao.md) estão vazias." }
$notas = $notas.Trim()

# ---- os 4 arquivos do pacote e o latest.yml

foreach ($nome in $arquivos) {
  if (-not (Test-Path -LiteralPath (Join-Path $Pacote $nome) -PathType Leaf)) { Recusar "falta $nome em $Pacote. Rode npm run dist." }
}
$caminhoInstalador = Join-Path $Pacote $instalador
$fluxo = [IO.File]::OpenRead($caminhoInstalador)
try { $sha512 = [Convert]::ToBase64String([Security.Cryptography.SHA512]::Create().ComputeHash($fluxo)) } finally { $fluxo.Dispose() }
$tamanho = (Get-Item -LiteralPath $caminhoInstalador).Length

$yml = Get-Content -LiteralPath (Join-Path $Pacote 'latest.yml') -Encoding UTF8
$valor = { param($chave) @($yml | Where-Object { $_ -match "^\s*(- )?$chave\s*:" } | ForEach-Object { ($_ -replace "^\s*(- )?$chave\s*:\s*", '').Trim().Trim("'").Trim('"') }) }
$versaoYml = @(& $valor 'version')
if ($versaoYml.Count -ne 1 -or $versaoYml[0] -ne $versao) { Recusar "o latest.yml é da versão $($versaoYml -join ', '), não da $versao. Rode npm run dist de novo." }
# O electron-updater baixa o files[].url (o path é o nome antigo do mesmo campo): os dois têm de ser o instalador.
$caminhoYml = @(& $valor 'path')
if ($caminhoYml.Count -ne 1 -or $caminhoYml[0] -ne $instalador) { Recusar "o latest.yml aponta para $($caminhoYml -join ', '), não para $instalador." }
$urlsYml = @(& $valor 'url')
$outraUrl = @($urlsYml | Where-Object { $_ -ne $instalador })
if ($urlsYml.Count -eq 0 -or $outraUrl.Count -gt 0) { Recusar "o latest.yml aponta para $(if ($outraUrl.Count) { $outraUrl -join ', ' } else { 'nenhum arquivo' }), não para $instalador." }
$shasYml = @(& $valor 'sha512')
if ($shasYml.Count -eq 0 -or @($shasYml | Where-Object { $_ -ne $sha512 }).Count -gt 0) { Recusar "o sha512 do latest.yml não é o do $instalador. Rode npm run dist de novo." }
$tamanhosYml = @(& $valor 'size')
if ($tamanhosYml.Count -eq 0) { Recusar 'o latest.yml não diz o tamanho do instalador. Rode npm run dist de novo.' }
if (@($tamanhosYml | Where-Object { $_ -ne [string]$tamanho }).Count -gt 0) { Recusar "o tamanho no latest.yml não é o do $instalador." }

# ---- git: tudo commitado, o HEAD já no main do GitHub e o pacote gerado depois do código

# No Windows PowerShell, com 'Stop', o que o git escreve no stderr viraria erro fatal antes do Recusar. O nome não pode
# ser "Git": função vem antes de programa, e "& git" chamaria a própria função, sem fim.
function NoRepositorio { $ErrorActionPreference = 'Continue'; & git.exe -C $Raiz @args 2>$null }
$commit = (NoRepositorio rev-parse HEAD)
if ($LASTEXITCODE -ne 0 -or -not $commit) { Recusar "$Raiz não é um repositório git." }
$commit = $commit.Trim()
# Recusa qualquer mudança em arquivo acompanhado e arquivo novo no que entra no pacote (scripts/build.mjs, o build do
# package.json e o tsconfig.json que o esbuild lê; um electron-builder.* na raiz trocaria a configuração). Arquivos da
# pessoa fora disso (.claude/, CLAUDE.md, dist-0.1/...) não atrapalham.
$entradas = @('src', 'assets', 'build', 'scripts', 'notas-da-versao', 'package.json', 'package-lock.json', 'tsconfig.json')
$estado = @(NoRepositorio -c core.quotepath=false status --porcelain --untracked-files=normal)
if ($LASTEXITCODE -ne 0) { Recusar 'não foi possível ler o git status.' }
$mudancas = @($estado | Where-Object { $_ } | Where-Object {
  if (-not $_.StartsWith('?? ')) { return $true }
  $topo = ($_.Substring(3).Trim('"') -split '/')[0]
  ($entradas -contains $topo) -or ($topo -like 'electron-builder.*')
})
if ($mudancas.Count -gt 0) { Recusar "há mudanças não commitadas (git status): $($mudancas[0].Trim())." }
NoRepositorio merge-base --is-ancestor HEAD refs/remotes/origin/main | Out-Null
if ($LASTEXITCODE -ne 0) { Recusar 'Envie o main para o GitHub antes de publicar.' }
# A tag do npm version fica no commit da versão, e as notas vêm num commit depois: tudo bem, desde que, depois da tag, só
# as notas tenham mudado. Senão a release apontaria para um código diferente do que está no instalador. A release é
# publicada no commit da tag, se ela existe; senão, no HEAD.
$alvo = $commit
$commitDaTag = NoRepositorio rev-parse --verify --quiet "refs/tags/$tag^{commit}"
if ($LASTEXITCODE -eq 0 -and $commitDaTag -and $commitDaTag.Trim() -ne $commit) {
  $commitDaTag = $commitDaTag.Trim()
  $mover = "Mova a tag para o HEAD: git tag -f -a $tag -m $tag (e envie a tag de novo)."
  NoRepositorio merge-base --is-ancestor $commitDaTag HEAD | Out-Null
  if ($LASTEXITCODE -ne 0) { Recusar "a tag $tag está num commit ($($commitDaTag.Substring(0, 7))) fora do HEAD. $mover" }
  $depois = @(NoRepositorio diff --name-only $commitDaTag HEAD | Where-Object { $_ -and $_ -notlike 'notas-da-versao/*' })
  if ($depois.Count -gt 0) { Recusar "depois da tag $tag ($($commitDaTag.Substring(0, 7))) mudou mais que as notas: $($depois[0]). $mover" }
  $alvo = $commitDaTag
}
# Pacote velho: gerado antes do último commit que mexeu em algo além das notas.
$ultimoCodigo = NoRepositorio log -1 --format=%ct HEAD -- . ':(exclude)notas-da-versao'
if ($ultimoCodigo) {
  $pacoteEm = (New-Object DateTimeOffset ((Get-Item -LiteralPath $caminhoInstalador).LastWriteTimeUtc)).ToUnixTimeSeconds()
  if ($pacoteEm -lt [long]([string]$ultimoCodigo).Trim()) { Recusar 'O pacote é mais antigo que o código. Rode npm run dist de novo.' }
}

# ---- o plano

$sha256 = @{}
foreach ($nome in $arquivos) { $sha256[$nome] = (Get-FileHash -LiteralPath (Join-Path $Pacote $nome) -Algorithm SHA256).Hash.ToLowerInvariant() }
Write-Output "Terminal IA $versao (tag $tag) no commit $($alvo.Substring(0, 7)), para github.com/$repositorio"
foreach ($nome in $arquivos) { Write-Output ("  {0}  {1} bytes  sha256 {2}" -f $nome, (Get-Item -LiteralPath (Join-Path $Pacote $nome)).Length, $sha256[$nome]) }
Write-Output "Notas: notas-da-versao\$versao.md ($(@($notas -split "`n").Count) linhas)"
Write-Output 'Passos: conferir no GitHub que a tag não tem release publicada, que a versão é mais nova que a publicada e que'
Write-Output '        a tag (se existe) é deste commit; criar a release em rascunho; enviar os 4 arquivos e conferir tamanho e'
Write-Output '        sha256 de cada um; publicar como a mais recente; conferir /releases/latest.'

# ---- confirmação

# Publicar de verdade pede a versão digitada. TERMINAL_IA_TESTE_CONFIRMAR só existe nos testes: faz o -Simular pedir também.
if (-not $Simular -or $env:TERMINAL_IA_TESTE_CONFIRMAR -eq '1') {
  Write-Host -NoNewline "Para publicar, digite a versão ($versao): "
  $digitada = [Console]::In.ReadLine()
  if ([Console]::IsInputRedirected) { Write-Host '' }
  if ($null -eq $digitada -or -not $digitada.Trim()) { Recusar 'a versão não foi digitada.' }
  if ($digitada.Trim() -ne $versao) { Recusar "a versão digitada ($($digitada.Trim())) não é a $versao." }
}
if ($Simular) {
  Write-Output 'Simulação: as conferências locais passaram. Nada foi enviado.'
  exit 0
}

# ---- publicar (rede)

$credencial = if ($env:GH_TOKEN) { $env:GH_TOKEN } else { $env:GITHUB_TOKEN }
if (-not $credencial) { Recusar 'defina GH_TOKEN ou GITHUB_TOKEN com uma credencial que possa criar releases.' }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$cabecalhos = @{ Authorization = "Bearer $credencial"; 'User-Agent' = 'TerminalIA-release'; Accept = 'application/vnd.github+json' }
$api = "https://api.github.com/repos/$repositorio"
$nada = 'Nada foi publicado: confira a internet e a credencial e rode npm run publicar de novo.'
$rascunho = 'A versão ficou como rascunho no GitHub, invisível para os apps. Rode npm run publicar de novo para continuar.'

function GitHub([string]$metodo, [string]$uri, [string]$json = '', [string]$arquivo = '') {
  $p = @{ Method = $metodo; Uri = $uri; Headers = $cabecalhos; TimeoutSec = 600 }
  if ($arquivo) { $p.InFile = $arquivo; $p.ContentType = 'application/octet-stream' }
  elseif ($json) { $p.Body = [Text.Encoding]::UTF8.GetBytes($json); $p.ContentType = 'application/json; charset=utf-8' }
  Invoke-RestMethod @p
}
function NaoExiste($erro) { $r = $erro.Exception.Response; return ($null -ne $r -and [int]$r.StatusCode -eq 404) }

# O app só atualiza para cima: a versão tem de ser mais nova que a publicada como a mais recente.
function ConferirMaisNova([string]$situacao) {
  try { $ultima = GitHub Get "$api/releases/latest" }
  catch { if (NaoExiste $_) { return }; Recusar "não foi possível ler a release mais recente ($($_.Exception.Message)). $situacao" }
  $publicada = ([string]$ultima.tag_name).TrimStart('v')
  if ($publicada -notmatch '^\d+\.\d+\.\d+$') { Recusar "a release mais recente ($($ultima.tag_name)) não tem versão do tipo 1.2.3. $situacao" }
  if ([version]$versao -le [version]$publicada) { Recusar "a versão $versao não é mais nova que a publicada ($($ultima.tag_name)). $situacao" }
}

# Numa variável, e não em @(...): no Windows PowerShell a lista viria como um item só.
try { $existentes = GitHub Get "$api/releases?per_page=100" } catch { Recusar "não foi possível ler as releases ($($_.Exception.Message)). $nada" }
$release = $existentes | Where-Object { $_.tag_name -eq $tag } | Select-Object -First 1
if ($release -and -not $release.draft) { Recusar "a tag $tag já tem release publicada: ela não é alterada." }
$situacao = if ($release) { $rascunho } else { $nada }
ConferirMaisNova $situacao
# A tag no GitHub (o git push --follow-tags a envia) tem de estar no commit que vai ser publicado.
try {
  $ref = GitHub Get "$api/git/ref/tags/$tag"
  $doGitHub = [string]$ref.object.sha
  if ($ref.object.type -eq 'tag') { $doGitHub = [string](GitHub Get "$api/git/tags/$doGitHub").object.sha }
  if ($doGitHub -ne $alvo) { Recusar "a tag $tag no GitHub está no commit $($doGitHub.Substring(0, 7)), não no $($alvo.Substring(0, 7)), que é o publicado. $situacao" }
} catch {
  if (-not (NaoExiste $_)) { Recusar "não foi possível ler a tag $tag no GitHub ($($_.Exception.Message)). $situacao" }
}
if (-not $release) {
  $dados = @{ tag_name = $tag; target_commitish = $alvo; name = "Terminal IA $versao"; body = $notas; draft = $true; prerelease = $false } | ConvertTo-Json
  try { $release = GitHub Post "$api/releases" $dados } catch { Recusar "não foi possível criar a release ($($_.Exception.Message)). $nada" }
}
Write-Output "Release em rascunho: $($release.id)"

# Cada arquivo: o que já está no rascunho igual ao do pacote fica; outro, ou um envio que parou no meio, é apagado e
# enviado de novo. Duas tentativas; depois, diz qual arquivo apagar à mão.
function EnviarArquivo([string]$nome) {
  $arquivo = Get-Item -LiteralPath (Join-Path $Pacote $nome)
  $esperado = "sha256:$($sha256[$nome])"
  $envio = "https://uploads.github.com/repos/$repositorio/releases/$($release.id)/assets?name=$([uri]::EscapeDataString($nome))"
  $falha = ''
  for ($tentativa = 1; $tentativa -le 2; $tentativa++) {
    try {
      $lista = GitHub Get "$api/releases/$($release.id)/assets?per_page=100"
      $asset = $lista | Where-Object { $_.name -eq $nome } | Select-Object -First 1
      if ($asset -and $asset.state -eq 'uploaded' -and $asset.size -eq $arquivo.Length -and $asset.digest -eq $esperado) { return }
      if ($asset) { GitHub Delete "$api/releases/assets/$($asset.id)" | Out-Null }
      Write-Host "Enviando $nome ($($arquivo.Length) bytes)"
      $asset = GitHub Post $envio -arquivo $arquivo.FullName
      if ($asset.size -eq $arquivo.Length -and $asset.digest -eq $esperado) { return }
      $falha = 'o arquivo no GitHub não é o do pacote'
    } catch {
      $falha = $_.Exception.Message
    }
  }
  Recusar "não foi possível enviar o $nome ($falha). $rascunho Se o erro voltar, apague o arquivo $nome do rascunho da release $tag no GitHub (Releases, editar o rascunho) e rode de novo."
}
foreach ($nome in $arquivos) {
  EnviarArquivo $nome
  Write-Output "Conferido: $nome"
}

ConferirMaisNova $rascunho
try { GitHub Patch "$api/releases/$($release.id)" '{"draft":false,"make_latest":"true"}' | Out-Null }
catch { Recusar "não foi possível publicar a release ($($_.Exception.Message)). $rascunho" }
try { $ultima = GitHub Get "$api/releases/latest" }
catch { Recusar "a release $tag foi publicada, mas não deu para conferir ($($_.Exception.Message)). Confira no GitHub." }
if ($ultima.tag_name -ne $tag -or $ultima.draft) { Recusar "a release $tag foi publicada, mas ainda não aparece como a mais recente. Confira no GitHub." }
Write-Output "Publicada: $($ultima.html_url)"
