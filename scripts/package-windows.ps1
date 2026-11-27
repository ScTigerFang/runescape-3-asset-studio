$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw | ConvertFrom-Json).version
$artifacts = Join-Path $project 'artifacts'
$buildDir = Join-Path $artifacts ([guid]::NewGuid().ToString('N'))
$label = "RuneScape 3 Asset Studio by TigerFang"
$zipName = "RuneScape-3-Asset-Studio-v$version-Windows-x64.zip"
$zip = Join-Path $artifacts $zipName
if (Test-Path -LiteralPath $zip) { throw "A package already exists at $zip. Move it before rebuilding." }

$nodeVersion = 'v24.22.3'
$nodeArchiveHash = 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f'
$nodeFolder = "node-$nodeVersion-win-x64"
$nodeCache = Join-Path $artifacts "$nodeFolder.zip"
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$download = Join-Path $buildDir "$nodeFolder.zip"
$appDir = Join-Path $buildDir $label
New-Item -ItemType Directory -Path $appDir -Force | Out-Null

Push-Location -LiteralPath $project
try {
    & npm.cmd ci --ignore-scripts
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    & node scripts/build.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }

    if (-not (Test-Path -LiteralPath $nodeCache)) {
        Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$nodeVersion/$nodeFolder.zip" -OutFile $download
        if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $nodeArchiveHash) {
            throw 'The Node.js archive failed SHA-256 verification.'
        }
        Move-Item -LiteralPath $download -Destination $nodeCache
    }
    if ((Get-FileHash -LiteralPath $nodeCache -Algorithm SHA256).Hash -ne $nodeArchiveHash) {
        throw "The cached Node.js archive failed verification. Move it out of $artifacts and retry."
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $runtime = New-Item -ItemType Directory -Path (Join-Path $appDir 'runtime')
    $nodeZip = [IO.Compression.ZipFile]::OpenRead($nodeCache)
    try {
        foreach ($file in @('node.exe', 'LICENSE')) {
            $entry = $nodeZip.GetEntry("$nodeFolder/$file")
            if (-not $entry) { throw "The Node.js archive is missing $file." }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $runtime.FullName $file))
        }
    } finally { $nodeZip.Dispose() }

    $support = New-Item -ItemType Directory -Path (Join-Path $appDir 'source')
    Copy-Item -LiteralPath 'source/save_blend.py' -Destination $support.FullName
    Copy-Item -LiteralPath 'server.cjs', 'README.md' -Destination $appDir
    Copy-Item -LiteralPath 'dist' -Destination $appDir -Recurse
    & $compiler /nologo /target:winexe "/out:$appDir\$label.exe" "/win32icon:$project\src\studio.ico" /reference:System.Windows.Forms.dll "$project\source\Launcher.cs"
    if ($LASTEXITCODE -ne 0) { throw 'Windows launcher build failed.' }

    $stagedZip = Join-Path $buildDir $zipName
    Compress-Archive -LiteralPath $appDir -DestinationPath $stagedZip -CompressionLevel Optimal
    Move-Item -LiteralPath $stagedZip -Destination $zip
    $sha = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$zip.sha256" -Encoding ascii -Value "$sha  $zipName"
    Get-Item -LiteralPath $zip, "$zip.sha256"
} finally {
    Pop-Location
    $artifactRoot = (Resolve-Path -LiteralPath $artifacts).Path
    $scratch = (Resolve-Path -LiteralPath $buildDir).Path
    if ([IO.Path]::GetDirectoryName($scratch) -eq $artifactRoot) {
        Remove-Item -LiteralPath $scratch -Recurse -Force
    }
}
