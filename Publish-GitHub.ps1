# Run after testing and pushing the release commit. Requires an authenticated GitHub CLI.
param([string]$Build="$PSScriptRoot\publish",[string]$ReleaseNotes='')
$ErrorActionPreference='Stop'
$repo='AydheDev/AIStudioBoard'
$version=(Get-Content "$PSScriptRoot/package.json" -Raw|ConvertFrom-Json).version
$tag="v$version"
$head=git -C $PSScriptRoot rev-parse HEAD
if($LASTEXITCODE -or !$head -or (git -C $PSScriptRoot status --porcelain)){throw 'Use a clean release checkout'}
$remote=gh api "repos/$repo/commits/main" --jq '.sha'
if($LASTEXITCODE -or $remote -ne $head){throw 'Push the release commit to main first'}
$tags=git -C $PSScriptRoot ls-remote --tags "https://github.com/$repo.git" "refs/tags/$tag"
if($LASTEXITCODE -or $tags){throw 'Check the existing release tag before publishing'}
$setup=Get-Item -LiteralPath (Join-Path $Build 'StudioBoard-Setup.exe')
$binary=Get-Item -LiteralPath (Join-Path $Build 'assets/StudioBoard-win-x64.exe')
$manifest=Get-Item -LiteralPath (Join-Path $Build 'assets/stable.json')
$r=Get-Content -LiteralPath $manifest.FullName -Raw|ConvertFrom-Json
if($r.Version -ne "$version.0" -or $binary.VersionInfo.FileVersion -ne $r.Version -or $setup.VersionInfo.FileVersion -ne $r.Version -or (Get-FileHash -LiteralPath $binary.FullName).Hash -ne $r.Hash){throw 'Release versions or binary hash do not match'}
$publicKey=[regex]::Match((Get-Content "$PSScriptRoot/AutoUpdate.cs" -Raw),'PublicKey="([^"]+)"').Groups[1].Value
$verifier=[Security.Cryptography.ECDsa]::Create()
try{
    $n=0
    $verifier.ImportSubjectPublicKeyInfo([Convert]::FromBase64String($publicKey),[ref]$n)
    $bytes=[Text.Encoding]::UTF8.GetBytes("Studio Board Windows x64`n$($r.Version)`n$($r.Hash)")
    if(!$verifier.VerifyData($bytes,[Convert]::FromBase64String($r.Signature),[Security.Cryptography.HashAlgorithmName]::SHA256)){throw 'Invalid release signature'}
}finally{$verifier.Dispose()}
$setupHash=(Get-FileHash -LiteralPath $setup.FullName).Hash
& "$PSScriptRoot/Build-OnlineSetup.ps1" -Build $Build
$online=Get-Item -LiteralPath (Join-Path $Build 'StudioBoard-Online-Setup.exe')
$proof=Get-Item -LiteralPath (Join-Path $Build 'setup.sig')
$onlineHash=(Get-FileHash -LiteralPath $online.FullName).Hash
$notes=@"
## Windows x64

[Online installer](https://github.com/$repo/releases/download/$tag/StudioBoard-Online-Setup.exe) · [Offline installer](https://github.com/$repo/releases/download/$tag/StudioBoard-Setup.exe)

Exit Studio Board from the system tray, then run **StudioBoard-Online-Setup.exe** on each PC. It pulls the latest stable installer from GitHub, verifies it and opens setup. To install this specific version without an internet connection, use **StudioBoard-Setup.exe**. Both include .NET and Node.js in the installation and keep local projects and conversations. Windows may show an unknown publisher warning because setup has no Authenticode certificate. Use Microsoft Edge WebView2 and sign in to Codex on each PC.

Starting with 0.6.5, Studio Board checks GitHub for a newer signed release at launch. See the [guide](https://github.com/$repo/blob/main/Guide.md) for details.

Online setup SHA-256 **$onlineHash**

Offline setup SHA-256 **$setupHash**
"@
if($ReleaseNotes.Trim()){$notes=$ReleaseNotes.Trim()+"`n`n"+$notes}
$files=@($setup.FullName,$binary.FullName,$manifest.FullName,$online.FullName,$proof.FullName)
gh release create $tag @files --repo $repo --target $head --title "Studio Board $version" --notes $notes --latest
if($LASTEXITCODE){throw 'Release creation failed. Check GitHub for a partial draft before retrying.'}
