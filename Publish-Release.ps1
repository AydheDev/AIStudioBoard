# Run explicitly with PowerShell 7 after validating a Windows release.
param([Parameter(Mandatory=$true)][string]$Executable,[string]$StageOnly)
$ErrorActionPreference='Stop'
$exe=Get-Item -LiteralPath $Executable
if($exe.VersionInfo.ProductName -ne 'Studio Board'){throw 'Wrong application'}
$version=([Version]$exe.VersionInfo.FileVersion).ToString()
if(([version]$version).Revision -ne 0){throw 'Use a three-part release version'}
$folder=if($StageOnly){[IO.Path]::GetFullPath($StageOnly,$PWD.Path)}else{Join-Path $env:LOCALAPPDATA 'StudioBoard/Releases'}
$dest=if($StageOnly){$folder}else{Join-Path $folder $version}
$hash=(Get-FileHash -LiteralPath $exe.FullName -Algorithm SHA256).Hash
$handle=[System.Security.Cryptography.CngKey]::Open('StudioBoard.Release.v1')
$signer=[System.Security.Cryptography.ECDsaCng]::new($handle)
try{
 $expected=[Convert]::ToBase64String($signer.ExportSubjectPublicKeyInfo())
 if(!(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'AutoUpdate.cs') -Raw).Contains($expected)){throw 'Unexpected signing key'}
 $data=[Text.Encoding]::UTF8.GetBytes("Studio Board Windows x64`n$version`n$hash")
 $signature=[Convert]::ToBase64String($signer.SignData($data,[System.Security.Cryptography.HashAlgorithmName]::SHA256))
}finally{$signer.Dispose();$handle.Dispose()}
[IO.Directory]::CreateDirectory($dest) | Out-Null
$file=Join-Path $dest $(if($StageOnly){'StudioBoard-win-x64.exe'}else{'Studio Board.exe'})
if(Test-Path -LiteralPath $file){
 if((Get-FileHash -LiteralPath $file).Hash -ne $hash){throw 'A different build has this version. Increase the release version first.'}
}else{Copy-Item -LiteralPath $exe.FullName -Destination $file}
$manifest=Join-Path $folder 'stable.json'
@{Version=$version;Hash=$hash;Signature=$signature}|ConvertTo-Json|Set-Content -LiteralPath "$manifest.new" -Encoding utf8
[IO.File]::Move("$manifest.new",$manifest,$true)
if($StageOnly){Write-Output "Staged signed release $version in $folder"}
else{Write-Output "Published signed release $version to $folder"}
