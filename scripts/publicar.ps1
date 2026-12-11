<#
  npm run publicar: publica a versão do package.json como release do GitHub, de onde o app instalado se atualiza.
  Vem do publish-0.1.8.ps1 do Terminal IA 0.1, sem nada fixo: versão, repositório e nomes dos arquivos saem do package.json,
  e as notas, de notas-da-versao/<versão>.md.

  Antes de enviar qualquer coisa, recusa se faltar um dos 4 arquivos em pacote/ (instalador, portátil, .blockmap e
  latest.yml), se o latest.yml for de outra versão ou não bater com o instalador (sha512 e tamanho), se houver mudança
  não commitada, se o HEAD ainda não estiver no main do GitHub (origin/main) ou se a tag da versão já existir fora do
  HEAD, ou com algo além das notas mudado depois dela.
  Depois, como no 0.1: confere que a tag não tem release publicada, cria a release em rascunho no HEAD, envia os 4
  arquivos, confere tamanho e sha256 de cada um no GitHub, publica como a mais recente e confere /releases/latest.

  -Simular: faz todas as conferências locais e mostra o plano, sem rede e sem credencial.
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
$caminhoYml = @(& $valor 'path')
if ($caminhoYml.Count -ne 1 -or $caminhoYml[0] -ne $instalador) { Recusar "o latest.yml aponta para $($caminhoYml -join ', '), não para $instalador." }
$shasYml = @(& $valor 'sha512')
if ($shasYml.Count -eq 0 -or @($shasYml | Where-Object { $_ -ne $sha512 }).Count -gt 0) { Recusar "o sha512 do latest.yml não é o do $instalador. Rode npm run dist de novo." }
$tamanhosYml = @(& $valor 'size')
if (@($tamanhosYml | Where-Object { $_ -ne [string]$tamanho }).Count -gt 0) { Recusar "o tamanho no latest.yml não é o do $instalador." }

# ---- git: tudo commitado, e o HEAD já no main do GitHub

# No Windows PowerShell, com 'Stop', o que o git escreve no stderr viraria erro fatal antes do Recusar. O nome não pode
# ser "Git": função vem antes de programa, e "& git" chamaria a própria função, sem fim.
function NoRepositorio { $ErrorActionPreference = 'Continue'; & git.exe -C $Raiz @args 2>$null }
$commit = (NoRepositorio rev-parse HEAD)
if ($LASTEXITCODE -ne 0 -or -not $commit) { Recusar "$Raiz não é um repositório git." }
$commit = $commit.Trim()
$mudancas = @(NoRepositorio status --porcelain)
if ($LASTEXITCODE -ne 0) { Recusar 'não foi possível ler o git status.' }
if ($mudancas.Count -gt 0) { Recusar "há mudanças não commitadas (git status): $($mudancas[0].Trim())." }
NoRepositorio merge-base --is-ancestor HEAD refs/remotes/origin/main | Out-Null
if ($LASTEXITCODE -ne 0) { Recusar 'Envie o main para o GitHub antes de publicar.' }
# A tag do npm version fica no commit da versão, e as notas vêm num commit depois: tudo bem, desde que, depois da tag, só
# as notas tenham mudado. Senão a release apontaria para um código diferente do que está no instalador.
$commitDaTag = NoRepositorio rev-parse --verify --quiet "refs/tags/$tag^{commit}"
if ($LASTEXITCODE -eq 0 -and $commitDaTag -and $commitDaTag.Trim() -ne $commit) {
  $commitDaTag = $commitDaTag.Trim()
  $mover = "Mova a tag para o HEAD: git tag -f -a $tag -m $tag (e envie a tag de novo)."
  NoRepositorio merge-base --is-ancestor $commitDaTag HEAD | Out-Null
  if ($LASTEXITCODE -ne 0) { Recusar "a tag $tag está num commit ($($commitDaTag.Substring(0, 7))) fora do HEAD. $mover" }
  $depois = @(NoRepositorio diff --name-only $commitDaTag HEAD | Where-Object { $_ -and $_ -notlike 'notas-da-versao/*' })
  if ($depois.Count -gt 0) { Recusar "depois da tag $tag ($($commitDaTag.Substring(0, 7))) mudou mais que as notas: $($depois[0]). $mover" }
}

# ---- o plano

$sha256 = @{}
foreach ($nome in $arquivos) { $sha256[$nome] = (Get-FileHash -LiteralPath (Join-Path $Pacote $nome) -Algorithm SHA256).Hash.ToLowerInvariant() }
Write-Output "Terminal IA $versao (tag $tag) no commit $($commit.Substring(0, 7)), para github.com/$repositorio"
foreach ($nome in $arquivos) { Write-Output ("  {0}  {1} bytes  sha256 {2}" -f $nome, (Get-Item -LiteralPath (Join-Path $Pacote $nome)).Length, $sha256[$nome]) }
Write-Output "Notas: notas-da-versao\$versao.md ($(@($notas -split "`n").Count) linhas)"
Write-Output 'Passos: conferir que a tag não tem release publicada; criar a release em rascunho no commit; enviar os 4 arquivos;'
Write-Output '        conferir tamanho e sha256 de cada um no GitHub; publicar como a mais recente; conferir /releases/latest.'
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

# Numa variável, e não em @(...): no Windows PowerShell a lista viria como um item só.
$existentes = Invoke-RestMethod -Uri "$api/releases?per_page=100" -Headers $cabecalhos
$release = $existentes | Where-Object { $_.tag_name -eq $tag } | Select-Object -First 1
if ($release -and -not $release.draft) { Recusar "a tag $tag já tem release publicada: ela não é alterada." }
if (-not $release) {
  $dados = @{ tag_name = $tag; target_commitish = $commit; name = "Terminal IA $versao"; body = $notas; draft = $true; prerelease = $false } | ConvertTo-Json
  $release = Invoke-RestMethod -Method Post -Uri "$api/releases" -Headers $cabecalhos -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($dados))
}
Write-Output "Release em rascunho: $($release.id)"
foreach ($nome in $arquivos) {
  $arquivo = Get-Item -LiteralPath (Join-Path $Pacote $nome)
  $asset = $release.assets | Where-Object { $_.name -eq $nome } | Select-Object -First 1
  if (-not $asset) {
    Write-Output "Enviando $nome ($($arquivo.Length) bytes)"
    $envio = "https://uploads.github.com/repos/$repositorio/releases/$($release.id)/assets?name=$([uri]::EscapeDataString($nome))"
    $asset = Invoke-RestMethod -Method Post -Uri $envio -Headers $cabecalhos -ContentType 'application/octet-stream' -InFile $arquivo.FullName -TimeoutSec 600
  }
  if ($asset.size -ne $arquivo.Length -or $asset.digest -ne "sha256:$($sha256[$nome])") {
    Recusar "o $nome no GitHub não é o do pacote. Apague o rascunho da release no GitHub e rode de novo."
  }
  Write-Output "Conferido: $nome"
}
Invoke-RestMethod -Method Patch -Uri "$api/releases/$($release.id)" -Headers $cabecalhos -ContentType 'application/json' -Body '{"draft":false,"make_latest":"true"}' | Out-Null
$ultima = Invoke-RestMethod -Uri "$api/releases/latest" -Headers $cabecalhos
if ($ultima.tag_name -ne $tag -or $ultima.draft) { Recusar "a release $tag foi publicada, mas ainda não aparece como a mais recente. Confira no GitHub." }
Write-Output "Publicada: $($ultima.html_url)"
