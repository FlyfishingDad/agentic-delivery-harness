[CmdletBinding()]
param([string]$Cache = (Join-Path $env:LOCALAPPDATA 'CatTD/toolchains'))
$ErrorActionPreference = 'Stop'
$lock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'dependencies.json') -Raw | ConvertFrom-Json
function Confirm-File([string]$File, [string]$Expected) {
    if ((Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -ne $Expected) { throw "Checksum mismatch $File" }
}
function Get-Pinned([string]$File, [string]$Url, [string]$Expected) {
    if (!(Test-Path -LiteralPath $File)) {
        $part = "$File.$([guid]::NewGuid()).part"
        Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $part
        Confirm-File $part $Expected
        Move-Item -LiteralPath $part -Destination $File
    }
    Confirm-File $File $Expected
}
New-Item -ItemType Directory -Force -Path $Cache | Out-Null
$node = Join-Path $Cache ('node-' + $lock.node.version + '.exe')
Get-Pinned $node $lock.node.url $lock.node.sha256
$archive = Join-Path $Cache ('luau-' + $lock.luau.version + '.zip')
Get-Pinned $archive $lock.luau.url $lock.luau.sha256
$dest = Join-Path $Cache $lock.luau.version
if (!(Test-Path -LiteralPath $dest)) {
    $temp = Join-Path $Cache ([guid]::NewGuid().ToString())
    Expand-Archive -LiteralPath $archive -DestinationPath $temp
    foreach ($file in $lock.luau.files.psobject.Properties) { Confirm-File (Join-Path $temp $file.Name) $file.Value }
    Move-Item -LiteralPath $temp -Destination $dest
}
foreach ($file in $lock.luau.files.psobject.Properties) { Confirm-File (Join-Path $dest $file.Name) $file.Value }
$env:CATTD_LUAU = $dest
$env:CATTD_NODE = $node
& $node -e "const z=require('node:zlib');if(z.zstdDecompressSync(z.zstdCompressSync(Buffer.from('ok'))).toString()!=='ok')process.exit(1);console.log(process.version)"
if ($LASTEXITCODE) { throw 'Node Zstandard prerequisite failed' }
Write-Output "Node: $node"
Write-Output "Luau: $dest"
