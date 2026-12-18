# PowerShell 7, NSIS 3, an official Windows x64 Node.js distribution and a published app.
param(
    [string]$Executable="$PSScriptRoot\publish\Studio Board.exe",
    [string]$MakeNSIS="makensis.exe",
    [string]$Node=(Get-Command node.exe -CommandType Application -TotalCount 1).Source,
    [switch]$IsolatedTest
)
$ErrorActionPreference='Stop'
$exe=Get-Item -LiteralPath $Executable
$version=([version]$exe.VersionInfo.FileVersion).ToString(3)
if($exe.VersionInfo.ProductName -ne 'Studio Board' -or $version -ne (Get-Content "$PSScriptRoot/package.json" -Raw|ConvertFrom-Json).version){throw 'Wrong Studio Board build'}
$nodePath=(Get-Item -LiteralPath $Node).FullName
$signature=Get-AuthenticodeSignature -LiteralPath $nodePath
if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike 'CN=OpenJS Foundation,*'){throw 'Use an official signed Node.js executable'}
$nodeVersion=& $nodePath -p 'process.versions.node'
if(([version]$nodeVersion).Major -lt 24 -or (& $nodePath -p 'process.arch') -ne 'x64'){throw 'Use Node.js 24+ x64'}
$compiler=(Get-Command $MakeNSIS -CommandType Application -TotalCount 1).Source
$root=Split-Path $compiler
if(!(Test-Path "$root\COPYING")){$root=Split-Path $root}
$notices=Join-Path $exe.DirectoryName 'runtime-notices'
[void][IO.Directory]::CreateDirectory($notices)
$dotnet=Split-Path (Get-Command dotnet.exe -CommandType Application -TotalCount 1).Source
Copy-Item -LiteralPath "$dotnet\LICENSE.txt" -Destination "$notices\DotNet-license.txt"
Copy-Item -LiteralPath "$dotnet\ThirdPartyNotices.txt" -Destination "$notices\DotNet-notices.txt"
Copy-Item -LiteralPath "$root\COPYING" -Destination "$notices\NSIS.txt"
Invoke-WebRequest "https://raw.githubusercontent.com/nodejs/node/v$nodeVersion/LICENSE" -OutFile "$notices\Node-runtime.txt" -TimeoutSec 30
if(!(Select-String -LiteralPath "$notices\Node-runtime.txt" -SimpleMatch 'Copyright Node.js contributors' -Quiet)){throw 'Node license unavailable'}
# Stage the complete Windows vendor directory, including sandbox helpers.
# Only packaging uses npm. Setup and repair both work offline.
$cliVersion='0.179.0'
$stage=Join-Path $exe.DirectoryName "codex-$cliVersion"
& npm.cmd install --prefix "$stage" --registry=https://registry.npmjs.org --ignore-scripts --no-save --no-audit --no-fund "@openai/codex@$cliVersion"
if($LASTEXITCODE){throw 'Unable to obtain the pinned Codex CLI package'}
$cli=Get-ChildItem -LiteralPath "$stage\node_modules" -Recurse -Filter codex.exe -File | Where-Object {$_.FullName -like '*\vendor\x86_64-pc-windows-msvc\*'} | Select-Object -First 1
if(!$cli){throw 'Windows x64 Codex package not found'}
$vendor=$cli.Directory.Parent.FullName
if($cli.Directory.Name -ne 'bin'){throw "Unexpected layout $($cli.FullName)"}
$reported=& $cli.FullName --version
if($LASTEXITCODE -or $reported -ne "codex-cli $cliVersion"){throw 'Codex CLI version mismatch'}
Write-Host "Bundling $reported"
Invoke-WebRequest "https://raw.githubusercontent.com/openai/codex/rust-v$cliVersion/LICENSE" -OutFile "$notices\Codex-license.txt" -TimeoutSec 30
Invoke-WebRequest "https://raw.githubusercontent.com/openai/codex/rust-v$cliVersion/NOTICE" -OutFile "$notices\Codex-notice.txt" -TimeoutSec 30
$file=if($IsolatedTest){'Test-Setup.exe'}else{'StudioBoard-Setup.exe'}
$output=Join-Path $exe.DirectoryName $file
$flags=@('/V2',"/DOUTPUT=$output","/DVERSION=$version","/DEXE=$($exe.FullName)","/DNODE=$nodePath","/DCODEX=$vendor","/DNOTICES=$notices")
if($IsolatedTest){$flags+='/DISOLATED_TEST'}
& $compiler @flags "$PSScriptRoot\StudioBoard.nsi"
if($LASTEXITCODE -or !(Test-Path -LiteralPath $output)){throw 'NSIS compilation failed'}
Get-FileHash -LiteralPath $output
