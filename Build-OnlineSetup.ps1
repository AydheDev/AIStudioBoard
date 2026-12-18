# On the release signing PC, after building StudioBoard-Setup.exe.
param([string]$Build="$PSScriptRoot\publish")
$ErrorActionPreference='Stop'
$folder=(Resolve-Path -LiteralPath $Build).Path
$setup=Get-Item -LiteralPath (Join-Path $folder 'StudioBoard-Setup.exe')
$version=$setup.VersionInfo.FileVersion
if($setup.Length -gt 512MB){throw 'Setup exceeds the online installer download limit'}
$expected=(Get-Content -LiteralPath "$PSScriptRoot\package.json" -Raw|ConvertFrom-Json).version
if($setup.VersionInfo.FileDescription -ne 'Studio Board Setup' -or $version -ne "$expected.0"){throw 'Check the offline installer version'}
$hash=(Get-FileHash -LiteralPath $setup.FullName).Hash
$manifest=Join-Path $folder 'setup.sig'
$handle=[Security.Cryptography.CngKey]::Open('StudioBoard.Release.v1')
$key=[Security.Cryptography.ECDsaCng]::new($handle)
try{
    $publicKey=[Convert]::ToBase64String($key.ExportSubjectPublicKeyInfo())
    if(!(Get-Content "$PSScriptRoot\AutoUpdate.cs" -Raw).Contains($publicKey)){throw 'Unexpected signing key'}
    $data=[Text.Encoding]::UTF8.GetBytes("Studio Board Setup Windows x64`n$version`n$hash")
    $signature=[Convert]::ToBase64String($key.SignData($data,[Security.Cryptography.HashAlgorithmName]::SHA256))
    [IO.File]::WriteAllText($manifest,"$version`n$hash`n$signature",[Text.Encoding]::ASCII)
}finally{$key.Dispose();$handle.Dispose()}
$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$flags=@('/nologo','/platform:x64','/optimize+','/r:System.Windows.Forms.dll','/r:System.Drawing.dll')
$test=Join-Path $folder 'CheckOnlineSetup.exe'
$online=Join-Path $folder 'StudioBoard-Online-Setup.exe'
& $csc @flags /target:exe /main:Tests "/out:$test" "$PSScriptRoot\OnlineSetup\Setup.cs" "$PSScriptRoot\OnlineSetup\Tests.cs"
if($LASTEXITCODE){throw 'Could not compile installer checks'}
& $test $manifest $setup.FullName
if($LASTEXITCODE){throw 'Installer verification failed'}
& $csc @flags /target:winexe "/win32icon:$PSScriptRoot\Studio.ico" "/out:$online" "$PSScriptRoot\OnlineSetup\Setup.cs"
if($LASTEXITCODE){throw 'Could not build online installer'}
Get-FileHash -LiteralPath $online
