#Requires -Version 5.1
<#
  BIM-AZIM installer.

  Per-user install (no admin rights needed, except the one noted exception below). Downloads the
  BIM-AZIM source, builds the MCP server, and then for each engine it detects on this machine:

  - Revit (2020-2027, detected via C:\Program Files\Autodesk\Revit <year>): builds the plugin for
    every detected year and writes its .addin manifest to the PER-USER addin folder
    (%APPDATA%\Autodesk\Revit\Addins\<year>) - no admin rights needed.
  - Navisworks Manage (2020-2027): builds the plugin for every detected year and copies the DLL
    into that Navisworks install's own Plugins folder under Program Files - this DOES need admin
    rights (Navisworks has no per-user plugin folder); if that copy fails, the built DLL's path is
    printed so you can copy it yourself, or re-run this installer as Administrator.
  - Tekla Structures: builds the bridge IF Tekla Structures is detected (its Open API DLLs are
    proprietary and only exist inside a real Tekla install - this installer cannot bundle them).
  - Unreal Engine: installs the standalone Unreal MCP server's npm dependencies (no build step).
    Its C++ editor plugin (plugins/Unreal/) is NOT built or deployed by this installer - no local
    Unreal Engine install can be assumed, so that half stays a manual step, see its own README.

  Finally it registers the MCP server(s) with any supported AI clients found on this machine.

  Usage:
    irm https://raw.githubusercontent.com/mostafamabdelazem99/BIM-AZIM/main/install.ps1 | iex
#>

$ErrorActionPreference = "Stop"

$RepoZipUrl  = "https://github.com/mostafamabdelazem99/BIM-AZIM/archive/refs/heads/main.zip"
$InstallRoot = Join-Path $env:LOCALAPPDATA "BimAzim"
$AppDir      = Join-Path $InstallRoot "app"
$ServerEntry = Join-Path $AppDir "server\build\index.js"

function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Write-Ok($text)   { Write-Host "    [ok] $text" -ForegroundColor Green }
function Write-Warn2($text) { Write-Host "    [skip] $text" -ForegroundColor Yellow }

function Test-CommandExists($name) {
    return [bool](Get-Command $name -ErrorAction SilentlyContinue)
}

function Ensure-Node {
    Write-Step "Checking for Node.js"
    if (Test-CommandExists "node") {
        Write-Ok "Node.js found: $(node --version)"
        return
    }
    Write-Host "    Node.js not found - installing via winget (this may take a minute)..."
    winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements --silent
    $env:PATH = "$env:ProgramFiles\nodejs;$env:PATH"
    if (-not (Test-CommandExists "node")) {
        throw "Node.js install did not complete. Install it manually from https://nodejs.org and re-run this installer."
    }
    Write-Ok "Node.js installed: $(node --version)"
}

function Get-DotnetPath {
    $candidates = @(
        "$env:ProgramFiles\dotnet\dotnet.exe",
        "${env:ProgramFiles(x86)}\dotnet\dotnet.exe"
    )
    foreach ($c in $candidates) { if (Test-Path $c) { return $c } }
    if (Test-CommandExists "dotnet") { return (Get-Command dotnet).Source }
    return $null
}

function Get-RevitYears {
    # 2025+ installers no longer write a registry key for Revit, so this probes the filesystem —
    # same reasoning BIM-Bot's own installer uses (see plugins/Revit/BimAzimPlugin's porting notes).
    $years = @()
    foreach ($year in 2020..2027) {
        if (Test-Path "C:\Program Files\Autodesk\Revit $year") { $years += $year }
    }
    return $years
}

function Get-NavisworksYears {
    $years = @()
    foreach ($year in 2020..2027) {
        if (Test-Path "C:\Program Files\Autodesk\Navisworks Manage $year") { $years += $year }
    }
    return $years
}

function Get-AutoCadYears {
    $years = @()
    foreach ($year in 2021..2027) {
        if (Test-Path "C:\Program Files\Autodesk\AutoCAD $year") { $years += $year }
    }
    return $years
}

function Get-SketchUpVersions {
    $root = "C:\Program Files\SketchUp"
    if (-not (Test-Path $root)) { return @() }
    return Get-ChildItem $root -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^SketchUp (\d{4})$' } |
        ForEach-Object { $Matches[1] }
}

function Get-MaxYears {
    $years = @()
    foreach ($year in 2021..2027) {
        if (Test-Path "C:\Program Files\Autodesk\3ds Max $year") { $years += $year }
    }
    return $years
}

function Get-CsiProductYears($productFolderPrefix) {
    # VERIFY: CSI products install under "C:\Program Files\Computers and Structures\<Product> <version>"
    # historically (e.g. "SAP2000 24", "ETABS 21", "SAFE 21") — folder-name format (year vs. major
    # version number) varies by CSI product/release; this is informational only (see Build-CsiBridge
    # below — the bridge itself needs none of these paths to build, since it's late-bound COM).
    $root = "C:\Program Files\Computers and Structures"
    if (-not (Test-Path $root)) { return @() }
    return Get-ChildItem $root -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like "$productFolderPrefix*" } |
        ForEach-Object { $_.Name }
}

function Get-RobotStructuralAnalysisPath {
    # VERIFY: Autodesk Robot Structural Analysis installs under
    # "C:\Program Files\Autodesk\Robot Structural Analysis Professional <year>" historically;
    # informational only, same reasoning as Get-CsiProductYears above.
    $root = "C:\Program Files\Autodesk"
    if (-not (Test-Path $root)) { return $null }
    return Get-ChildItem $root -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like "Robot Structural Analysis*" } |
        Select-Object -First 1 -ExpandProperty Name
}

function Get-TeklaStructuresBin {
    # Tekla Structures installs as C:\Program Files\Tekla Structures\<version>\nt\bin on 64-bit builds.
    $root = "C:\Program Files\Tekla Structures"
    if (-not (Test-Path $root)) { return $null }
    $hit = Get-ChildItem $root -Directory -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName "nt\bin" } |
        Where-Object { Test-Path (Join-Path $_ "Tekla.Structures.Model.dll") } |
        Select-Object -First 1
    return $hit
}

function Download-Source {
    Write-Step "Downloading BIM-AZIM source"
    New-Item -ItemType Directory -Force -Path $InstallRoot | Out-Null
    $zipPath = Join-Path $InstallRoot "source.zip"
    Invoke-WebRequest -Uri $RepoZipUrl -OutFile $zipPath -UseBasicParsing

    $extractDir = Join-Path $InstallRoot "source-extract"
    if (Test-Path $extractDir) { Remove-Item $extractDir -Recurse -Force }
    Expand-Archive -Path $zipPath -DestinationPath $extractDir -Force
    Remove-Item $zipPath -Force

    $extractedRepoDir = Get-ChildItem $extractDir -Directory | Select-Object -First 1
    if (-not $extractedRepoDir) { throw "Downloaded archive did not contain the expected folder." }

    # Move CONTENTS into $AppDir rather than moving the extracted folder itself: if $AppDir
    # already exists (a previous install, or a partial cleanup), Move-Item onto an existing
    # directory nests the source inside it instead of replacing it - this avoids that entirely,
    # regardless of why $AppDir might still be there.
    New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
    Get-ChildItem $AppDir -Force | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    Get-ChildItem $extractedRepoDir.FullName -Force | Move-Item -Destination $AppDir -Force

    Remove-Item $extractDir -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path (Join-Path $AppDir "server\package.json"))) {
        throw "Source did not land correctly at $AppDir (missing server/package.json) - installer bug, please report this."
    }
    Write-Ok "Source placed at $AppDir"
}

function Build-Server {
    Write-Step "Building the MCP server"
    Push-Location (Join-Path $AppDir "server")
    try {
        & npm install --no-fund --no-audit | Out-Null
        & npm run build | Out-Null
    } finally {
        Pop-Location
    }
    if (-not (Test-Path $ServerEntry)) { throw "Server build did not produce $ServerEntry" }
    Write-Ok "Server built at $ServerEntry"
}

function Build-UnrealServer {
    Write-Step "Setting up the Unreal Engine server"
    $unrealDir = Join-Path $AppDir "unreal\server"
    $unrealEntry = Join-Path $unrealDir "src\index.js"
    if (-not (Test-Path $unrealEntry)) {
        Write-Warn2 "unreal/server not found in this checkout - skipping"
        return $false
    }

    # Plain CommonJS, no build step - but it DOES have real npm dependencies
    # (@modelcontextprotocol/sdk, zod) that must be installed, or every AI client config this
    # installer writes an entry for will point at a server that crashes on launch.
    Push-Location $unrealDir
    try {
        & npm install --no-fund --no-audit | Out-Null
    } finally {
        Pop-Location
    }

    if (-not (Test-Path (Join-Path $unrealDir "node_modules\@modelcontextprotocol"))) {
        Write-Warn2 "npm install did not produce node_modules for unreal/server - the BIM-AZIM-Unreal client entry will not work"
        return $false
    }
    Write-Ok "Unreal server dependencies installed ($unrealEntry)"
    return $true
}

function Build-TeklaBridge {
    Write-Step "Checking for Tekla Structures"
    $teklaBin = Get-TeklaStructuresBin
    if (-not $teklaBin) {
        Write-Warn2 "Tekla Structures not detected - skipping the Tekla bridge. Install Tekla Structures and re-run this installer to enable it."
        return $false
    }
    Write-Ok "Found Tekla Structures bin folder: $teklaBin"

    $dotnetExe = Get-DotnetPath
    if (-not $dotnetExe) {
        Write-Warn2 ".NET SDK not found - skipping the Tekla bridge build. Install the .NET 8 SDK (https://dotnet.microsoft.com/download) and re-run this installer."
        return $false
    }

    Write-Step "Building the Tekla bridge against your local Tekla Open API"
    $proj = Join-Path $AppDir "plugins\Tekla\BimAzim.TeklaBridge\BimAzim.TeklaBridge.csproj"
    $buildOutput = & $dotnetExe build $proj -c Release -p:TeklaStructuresBin="$teklaBin" 2>&1
    $builtExe = Get-ChildItem (Join-Path $AppDir "plugins\Tekla\BimAzim.TeklaBridge\bin\Release") -Recurse -Filter "BimAzim.TeklaBridge.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($LASTEXITCODE -ne 0 -or -not $builtExe) {
        Write-Warn2 "Tekla bridge build did not produce an .exe - see plugins/Tekla/README.md 'Known gaps'; the Open API surface may differ for your Tekla version and need a code fix."
        Write-Host "      Last lines of dotnet build output:" -ForegroundColor DarkGray
        $buildOutput | Select-Object -Last 15 | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray }
        return $false
    }
    Write-Ok "Tekla bridge built: $($builtExe.FullName)"
    return $true
}

function Build-CsiBridge {
    Write-Step "Checking for CSI SAP2000 / ETABS / SAFE"
    $sap2000 = Get-CsiProductYears "SAP2000"
    $etabs = Get-CsiProductYears "ETABS"
    $safe = Get-CsiProductYears "SAFE"
    if ($sap2000.Count -gt 0) { Write-Ok "Found SAP2000: $($sap2000 -join ', ')" } else { Write-Warn2 "No SAP2000 install detected" }
    if ($etabs.Count -gt 0) { Write-Ok "Found ETABS: $($etabs -join ', ')" } else { Write-Warn2 "No ETABS install detected" }
    if ($safe.Count -gt 0) { Write-Ok "Found SAFE: $($safe -join ', ')" } else { Write-Warn2 "No SAFE install detected" }

    $dotnetExe = Get-DotnetPath
    if (-not $dotnetExe) {
        Write-Warn2 ".NET SDK not found - skipping the CSI bridge build. Install the .NET 8 SDK (https://dotnet.microsoft.com/download) and re-run this installer."
        return $false
    }

    # Unlike the Tekla bridge, this one needs none of SAP2000/ETABS/SAFE installed to build - it
    # talks to whichever is running entirely through late-bound COM (see plugins/CSI/BimAzim.CsiBridge/
    # CsiConnection.cs). So it's always built if the .NET SDK is present; which product it actually
    # attaches to at runtime is chosen via the BIMAZIM_CSI_PRODUCT env var (sap2000/etabs/safe) when
    # you start plugins/CSI/BimAzim.CsiBridge/bin/Release/net48/BimAzim.CsiBridge.exe.
    Write-Step "Building the CSI bridge (SAP2000 / ETABS / SAFE)"
    $proj = Join-Path $AppDir "plugins\CSI\BimAzim.CsiBridge\BimAzim.CsiBridge.csproj"
    $buildOutput = & $dotnetExe build $proj -c Release 2>&1
    $builtExe = Join-Path $AppDir "plugins\CSI\BimAzim.CsiBridge\bin\Release\net48\BimAzim.CsiBridge.exe"
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $builtExe)) {
        Write-Warn2 "CSI bridge build did not produce an .exe - see plugins/CSI/README.md"
        Write-Host "      Last lines of dotnet build output:" -ForegroundColor DarkGray
        $buildOutput | Select-Object -Last 15 | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray }
        return $false
    }
    Write-Ok "CSI bridge built: $builtExe"
    return $true
}

function Build-RobotBridge {
    Write-Step "Checking for Autodesk Robot Structural Analysis"
    $robotFound = Get-RobotStructuralAnalysisPath
    if ($robotFound) { Write-Ok "Found: $robotFound" } else { Write-Warn2 "No Robot Structural Analysis install detected" }

    $dotnetExe = Get-DotnetPath
    if (-not $dotnetExe) {
        Write-Warn2 ".NET SDK not found - skipping the Robot bridge build. Install the .NET 8 SDK (https://dotnet.microsoft.com/download) and re-run this installer."
        return $false
    }

    # Same reasoning as the CSI bridge above - late-bound COM via RobotOM, no local install needed
    # to build (see plugins/Robot/BimAzim.RobotBridge/RobotConnection.cs).
    Write-Step "Building the Robot bridge"
    $proj = Join-Path $AppDir "plugins\Robot\BimAzim.RobotBridge\BimAzim.RobotBridge.csproj"
    $buildOutput = & $dotnetExe build $proj -c Release 2>&1
    $builtExe = Join-Path $AppDir "plugins\Robot\BimAzim.RobotBridge\bin\Release\net48\BimAzim.RobotBridge.exe"
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $builtExe)) {
        Write-Warn2 "Robot bridge build did not produce an .exe - see plugins/Robot/README.md"
        Write-Host "      Last lines of dotnet build output:" -ForegroundColor DarkGray
        $buildOutput | Select-Object -Last 15 | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray }
        return $false
    }
    Write-Ok "Robot bridge built: $builtExe"
    return $true
}

function Build-SimpleComBridge($label, $projRelativePath, $exeRelativePath, $readmeRelativePath) {
    # Shared by the ETAP and AGi32 bridges below - both are late-bound COM like CSI/Robot (no
    # product install needed to build), but with lower confidence in the exact automation surface
    # (see each plugin's README). No detection step: there's nothing reliable to check for these
    # two products' install paths, and building doesn't need them anyway.
    $dotnetExe = Get-DotnetPath
    if (-not $dotnetExe) {
        Write-Warn2 ".NET SDK not found - skipping the $label bridge build. Install the .NET 8 SDK (https://dotnet.microsoft.com/download) and re-run this installer."
        return $false
    }

    Write-Step "Building the $label bridge"
    $proj = Join-Path $AppDir $projRelativePath
    $buildOutput = & $dotnetExe build $proj -c Release 2>&1
    $builtExe = Join-Path $AppDir $exeRelativePath
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $builtExe)) {
        Write-Warn2 "$label bridge build did not produce an .exe - see $readmeRelativePath"
        Write-Host "      Last lines of dotnet build output:" -ForegroundColor DarkGray
        $buildOutput | Select-Object -Last 15 | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray }
        return $false
    }
    Write-Ok "$label bridge built: $builtExe"
    return $true
}

function Build-EtapBridge {
    Build-SimpleComBridge "ETAP" "plugins\ETAP\BimAzim.EtapBridge\BimAzim.EtapBridge.csproj" "plugins\ETAP\BimAzim.EtapBridge\bin\Release\net48\BimAzim.EtapBridge.exe" "plugins/ETAP/README.md"
}

function Build-Agi32Bridge {
    Build-SimpleComBridge "AGi32" "plugins\AGi32\BimAzim.Agi32Bridge\BimAzim.Agi32Bridge.csproj" "plugins\AGi32\BimAzim.Agi32Bridge\bin\Release\net48\BimAzim.Agi32Bridge.exe" "plugins/AGi32/README.md"
}

function Build-HammerBridge {
    # Deliberately a skeleton, not a working bridge - see plugins/BentleyHammer/README.md. Still
    # built so the server/process exists and reports an honest "not implemented" error rather than
    # being entirely absent.
    Build-SimpleComBridge "Bentley HAMMER (skeleton)" "plugins\BentleyHammer\BimAzim.HammerBridge\BimAzim.HammerBridge.csproj" "plugins\BentleyHammer\BimAzim.HammerBridge\bin\Release\net48\BimAzim.HammerBridge.exe" "plugins/BentleyHammer/README.md"
}

$RevitTfmByYear = @{
    2020 = 'net47'; 2021 = 'net48'; 2022 = 'net48'; 2023 = 'net48'; 2024 = 'net48'
    2025 = 'net8.0-windows'; 2026 = 'net8.0-windows'; 2027 = 'net10.0-windows'
}

function Build-RevitPlugin {
    Write-Step "Checking for Autodesk Revit"
    $years = Get-RevitYears
    if ($years.Count -eq 0) {
        Write-Warn2 "No Revit install detected (checked C:\Program Files\Autodesk\Revit <year> for 2020-2027)"
        return @()
    }
    Write-Ok "Found Revit: $($years -join ', ')"

    $dotnetExe = Get-DotnetPath
    if (-not $dotnetExe) {
        Write-Warn2 ".NET SDK not found - skipping the Revit plugin build. Install the .NET 8 SDK (https://dotnet.microsoft.com/download) and re-run this installer."
        return @()
    }

    $proj = Join-Path $AppDir "plugins\Revit\BimAzimPlugin\BimAzimPlugin.csproj"
    $templatePath = Join-Path $AppDir "plugins\Revit\BimAzimPlugin\Deploy\BimAzim.addin.template"
    $installed = @()

    foreach ($year in $years) {
        Write-Step "Building the Revit plugin for $year ($($RevitTfmByYear[$year]))"
        $buildOutput = & $dotnetExe build $proj -c Release -p:RevitVersion=$year 2>&1
        $buildFailed = ($LASTEXITCODE -ne 0)

        $dllPath = Join-Path $AppDir "plugins\Revit\BimAzimPlugin\bin\R$year\Release\$($RevitTfmByYear[$year])\BimAzimPlugin.dll"
        if ($buildFailed -or -not (Test-Path $dllPath)) {
            Write-Warn2 "Revit $year build did not produce $dllPath - see plugins/Revit/README.md"
            Write-Host "      Last lines of dotnet build output:" -ForegroundColor DarkGray
            $buildOutput | Select-Object -Last 15 | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray }
            continue
        }

        # Per-user addin folder (not %ProgramData%) so this installer never needs admin rights.
        $addinDir = Join-Path $env:APPDATA "Autodesk\Revit\Addins\$year"
        New-Item -ItemType Directory -Force -Path $addinDir | Out-Null
        # -Encoding UTF8 is required here: Windows PowerShell 5.1's default Get-Content encoding
        # mis-decodes non-ASCII bytes in a no-BOM UTF-8 file, corrupting any em-dash etc. in the
        # template into mojibake in the written .addin file.
        $content = (Get-Content -Raw -Encoding UTF8 $templatePath) -replace '(?s)<!--.*?-->\s*', ''
        $content = $content -replace [regex]::Escape('{{ASSEMBLY_PATH}}'), $dllPath
        $content | Out-File -Encoding utf8 -Force (Join-Path $addinDir "BimAzim.addin")

        Write-Ok "Revit $year plugin installed ($addinDir\BimAzim.addin -> $dllPath)"
        $installed += $year
    }
    return $installed
}

$NavisTfm = 'net48'

function Build-NavisworksPlugin {
    Write-Step "Checking for Navisworks Manage"
    $years = Get-NavisworksYears
    if ($years.Count -eq 0) {
        Write-Warn2 "No Navisworks Manage install detected (checked C:\Program Files\Autodesk\Navisworks Manage <year> for 2020-2027)"
        return @()
    }
    Write-Ok "Found Navisworks Manage: $($years -join ', ')"

    $dotnetExe = Get-DotnetPath
    if (-not $dotnetExe) {
        Write-Warn2 ".NET SDK not found - skipping the Navisworks plugin build. Install the .NET 8 SDK (https://dotnet.microsoft.com/download) and re-run this installer."
        return @()
    }

    $proj = Join-Path $AppDir "plugins\Navisworks\BimAzimNavisPlugin\BimAzimNavisPlugin.csproj"
    $installed = @()

    foreach ($year in $years) {
        Write-Step "Building the Navisworks plugin for $year"
        $buildOutput = & $dotnetExe build $proj -c Release -p:NavisYear=$year 2>&1
        $buildFailed = ($LASTEXITCODE -ne 0)

        $dllPath = Join-Path $AppDir "plugins\Navisworks\BimAzimNavisPlugin\bin\N$year\Release\$NavisTfm\BimAzimNavisPlugin.dll"
        if ($buildFailed -or -not (Test-Path $dllPath)) {
            Write-Warn2 "Navisworks $year build did not produce $dllPath - see plugins/Navisworks/README.md"
            Write-Host "      Last lines of dotnet build output:" -ForegroundColor DarkGray
            $buildOutput | Select-Object -Last 15 | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray }
            continue
        }

        # Navisworks loads AddInPlugins from its own install's Plugins folder, which normally
        # needs admin rights to write to (unlike Revit's per-user addin folder). Try it; if it
        # fails, tell the user exactly what to do instead of silently skipping.
        $pluginDir = "C:\Program Files\Autodesk\Navisworks Manage $year\Plugins\BimAzimNavisPlugin"
        try {
            # Copy the WHOLE output folder, not just the main DLL - BimAzimNavisPlugin.dll
            # references dependencies (e.g. Newtonsoft.Json.dll) that live alongside it and must
            # ship with it, or Navisworks fails to load the plugin with a missing-assembly error.
            New-Item -ItemType Directory -Force -Path $pluginDir -ErrorAction Stop | Out-Null
            $outputDir = Split-Path $dllPath -Parent
            Copy-Item (Join-Path $outputDir "*") $pluginDir -Force -Exclude "*.pdb" -ErrorAction Stop
            Write-Ok "Navisworks $year plugin installed ($pluginDir)"
            $installed += $year
        } catch {
            Write-Warn2 "Could not write to $pluginDir (needs admin rights). Built files are at: $(Split-Path $dllPath -Parent)"
            Write-Host "      Run this installer as Administrator, or manually copy that whole folder's contents (all .dll files, not just BimAzimNavisPlugin.dll) into the folder above." -ForegroundColor DarkGray
        }
    }
    return $installed
}

function Build-AutoCadPlugin {
    Write-Step "Checking for Autodesk AutoCAD"
    $years = Get-AutoCadYears
    if ($years.Count -eq 0) {
        Write-Warn2 "No AutoCAD install detected (checked C:\Program Files\Autodesk\AutoCAD <year> for 2021-2027)"
        return $false
    }
    Write-Ok "Found AutoCAD: $($years -join ', ')"

    $dotnetExe = Get-DotnetPath
    if (-not $dotnetExe) {
        Write-Warn2 ".NET SDK not found - skipping the AutoCAD plugin build. Install the .NET 8 SDK (https://dotnet.microsoft.com/download) and re-run this installer."
        return $false
    }

    # Only one band so far (AutoCAD 2025/2026, net8.0-windows) - see plugins/AutoCAD/README.md.
    Write-Step "Building the AutoCAD plugin (2025/2026 band)"
    $proj = Join-Path $AppDir "plugins\AutoCAD\BimAzimAutoCadPlugin\BimAzimAutoCadPlugin.csproj"
    $buildOutput = & $dotnetExe build $proj -c Release 2>&1
    $dllPath = Join-Path $AppDir "plugins\AutoCAD\BimAzimAutoCadPlugin\bin\Release\net8.0-windows\BimAzimAutoCadPlugin.dll"
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $dllPath)) {
        Write-Warn2 "AutoCAD plugin build did not produce $dllPath - see plugins/AutoCAD/README.md"
        Write-Host "      Last lines of dotnet build output:" -ForegroundColor DarkGray
        $buildOutput | Select-Object -Last 15 | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray }
        return $false
    }

    # Per-user ApplicationPlugins bundle - AutoCAD's equivalent of Revit's per-user .addin
    # manifest: auto-loaded on startup, no admin rights needed.
    $bundleRoot = Join-Path $env:APPDATA "Autodesk\ApplicationPlugins\BimAzim.bundle"
    $bundleContents = Join-Path $bundleRoot "Contents"
    New-Item -ItemType Directory -Force -Path $bundleContents | Out-Null
    Copy-Item (Join-Path (Split-Path $dllPath -Parent) "*") $bundleContents -Force -Exclude "*.pdb"

    $packageContents = @'
<?xml version="1.0" encoding="utf-8"?>
<ApplicationPackage SchemaVersion="1.0" AppVersion="0.1.0" Name="BIM-AZIM" Description="AI automation for AutoCAD" AppNameSpace="BimAzim" ProductCode="{B1A10000-A2D4-4C16-9C62-2F4D6AB10001}" UpgradeCode="{B1A10000-A2D4-4C16-9C62-2F4D6AB10002}">
  <CompanyDetails Name="BIM-AZIM" Url="https://mostafamabdelazem99.github.io/BIM-AZIM/" />
  <Components Description="BIM-AZIM AutoCAD plugin">
    <RuntimeRequirements OS="Win64" Platform="AutoCAD" SeriesMin="R24.0" SeriesMax="R26.0" />
    <ComponentEntry AppName="BimAzim" ModuleName="./Contents/BimAzimAutoCadPlugin.dll" AppDescription="BIM-AZIM AI automation" LoadOnAutoCADStartup="true" />
  </Components>
</ApplicationPackage>
'@
    $packageContents | Out-File -Encoding utf8 -Force (Join-Path $bundleRoot "PackageContents.xml")

    Write-Ok "AutoCAD plugin installed ($bundleRoot)"
    return $true
}

function Deploy-SketchUpPlugin {
    Write-Step "Checking for SketchUp"
    $versions = Get-SketchUpVersions
    if ($versions.Count -eq 0) {
        Write-Warn2 "No SketchUp install detected (checked C:\Program Files\SketchUp\SketchUp <year>)"
        return @()
    }
    Write-Ok "Found SketchUp: $($versions -join ', ')"

    $installed = @()
    foreach ($version in $versions) {
        $versionDir = Join-Path $env:APPDATA "SketchUp\SketchUp $version"
        if (-not (Test-Path $versionDir)) {
            Write-Warn2 "SketchUp $version's per-user folder wasn't found at $versionDir yet - it's created the first time SketchUp $version actually runs. Run SketchUp $version once, then re-run this installer."
            continue
        }
        $pluginsDir = Join-Path $versionDir "SketchUp\Plugins"
        New-Item -ItemType Directory -Force -Path $pluginsDir | Out-Null
        Copy-Item (Join-Path $AppDir "plugins\SketchUp\bimazim_sketchup.rb") $pluginsDir -Force
        Copy-Item (Join-Path $AppDir "plugins\SketchUp\bimazim_sketchup") $pluginsDir -Recurse -Force
        Write-Ok "SketchUp $version plugin installed ($pluginsDir)"
        $installed += $version
    }
    return $installed
}

function Deploy-MaxPlugin {
    Write-Step "Checking for 3ds Max"
    $years = Get-MaxYears
    if ($years.Count -eq 0) {
        Write-Warn2 "No 3ds Max install detected (checked C:\Program Files\Autodesk\3ds Max <year>)"
        return @()
    }
    Write-Ok "Found 3ds Max: $($years -join ', ')"

    $installed = @()
    foreach ($year in $years) {
        # 3ds Max's per-user startup-scripts folder. The "ENU" (English) locale segment differs
        # for non-English installs - see plugins/3dsMax/README.md if this doesn't match yours.
        $startupDir = Join-Path $env:LOCALAPPDATA "Autodesk\3dsMax\$year - 64bit\ENU\scripts\startup"
        New-Item -ItemType Directory -Force -Path $startupDir | Out-Null
        Copy-Item (Join-Path $AppDir "plugins\3dsMax\startup_bimazim.py") $startupDir -Force
        Copy-Item (Join-Path $AppDir "plugins\3dsMax\bimazim_max") $startupDir -Recurse -Force
        Write-Ok "3ds Max $year plugin installed ($startupDir)"
        $installed += $year
    }
    return $installed
}

function Configure-AiClients {
    Write-Step "Registering BIM-AZIM with every MCP-compatible AI client on this machine"
    # Ported from BIM-Bot's own multi-client config writer (ai client config, repair-on-restale,
    # TOML/YAML/JSON schema handling for 10 clients) - see server/scripts/configure-bimazim.cjs.
    $nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
    if (-not $nodeExe) { $nodeExe = Join-Path $env:ProgramFiles "nodejs\node.exe" }
    $configureScript = Join-Path $AppDir "server\scripts\configure-bimazim.cjs"

    & $nodeExe $configureScript --node $nodeExe --server $ServerEntry 2>&1 | ForEach-Object {
        if ($_ -match '^\s*(.+?): (added|repaired|removed)') { Write-Ok $_ }
        elseif ($_ -match '^\s*(.+?): (not installed|no .+ file|no BIM-AZIM entry)') { Write-Warn2 $_ }
        else { Write-Host "    $_" -ForegroundColor DarkGray }
    }
}

# ---- main ----

Write-Host ""
Write-Host "  BIM-AZIM installer" -ForegroundColor Magenta
Write-Host "  AI automation for Revit, Navisworks, Tekla, Unreal, AutoCAD, SketchUp, 3ds Max, SAP2000, ETABS, SAFE and Robot" -ForegroundColor DarkGray
Write-Host ""

Ensure-Node
Download-Source
Build-Server
$unrealReady = Build-UnrealServer
$revitYears = Build-RevitPlugin
$navisYears = Build-NavisworksPlugin
$teklaReady = Build-TeklaBridge
$csiReady = Build-CsiBridge
$robotReady = Build-RobotBridge
$etapReady = Build-EtapBridge
$agi32Ready = Build-Agi32Bridge
$hammerReady = Build-HammerBridge
$autocadReady = Build-AutoCadPlugin
$sketchupVersions = Deploy-SketchUpPlugin
$maxYears = Deploy-MaxPlugin
Configure-AiClients

Write-Host ""
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host " BIM-AZIM is installed at: $InstallRoot" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host " MCP server:            ready ($ServerEntry)"
Write-Host " Revit plugin:           $(if ($revitYears.Count -gt 0) { "installed for $($revitYears -join ', ')" } else { 'not installed (no Revit detected or build failed - see messages above)' })"
Write-Host " Navisworks plugin:      $(if ($navisYears.Count -gt 0) { "installed for $($navisYears -join ', ')" } else { 'not installed (no Navisworks detected or build failed - see messages above)' })"
Write-Host " Tekla bridge:           $(if ($teklaReady) { 'built - see plugins/Tekla/README.md to start it' } else { 'not built (see message above)' })"
Write-Host " CSI bridge:             $(if ($csiReady) { 'built - see plugins/CSI/README.md to start it (one process per SAP2000/ETABS/SAFE)' } else { 'not built (see message above)' })"
Write-Host " Robot bridge:           $(if ($robotReady) { 'built - see plugins/Robot/README.md to start it' } else { 'not built (see message above)' })"
Write-Host " ETAP bridge:            $(if ($etapReady) { 'built (lowest-confidence bridge - see plugins/ETAP/README.md)' } else { 'not built (see message above)' })"
Write-Host " AGi32 bridge:           $(if ($agi32Ready) { 'built (unverified - see plugins/AGi32/README.md)' } else { 'not built (see message above)' })"
Write-Host " Bentley HAMMER bridge:  $(if ($hammerReady) { 'built - but a documented skeleton only, see plugins/BentleyHammer/README.md' } else { 'not built (see message above)' })"
Write-Host " EPANET bridge:          Python script, no build step - run plugins/EPANET/bimazim_epanet_bridge.py yourself (see its README)"
Write-Host " ArchiCAD / IES VE / Vectorworks: no BIM-AZIM build step - ArchiCAD needs its JSON command interface enabled; IES VE/Vectorworks need their bundled script run from each program's own console (see their READMEs)"
Write-Host " Autodesk Construction Cloud: no build step and no local plugin - it's a cloud API. Set BIMAZIM_ACC_TOKEN (see plugins/ACC/README.md) to enable it."
Write-Host " Unreal server:          $(if ($unrealReady) { 'dependencies installed - the C++ plugin itself is unverified, see plugins/Unreal/README.md' } else { 'not ready (see message above) - the BIM-AZIM-Unreal client entry will not work yet' })"
Write-Host " AutoCAD plugin:         $(if ($autocadReady) { 'installed - see plugins/AutoCAD/README.md' } else { 'not installed (no AutoCAD detected or build failed - see messages above)' })"
Write-Host " SketchUp plugin:        $(if ($sketchupVersions.Count -gt 0) { "installed for $($sketchupVersions -join ', ')" } else { 'not installed (no SketchUp detected - see messages above)' })"
Write-Host " 3ds Max plugin:         $(if ($maxYears.Count -gt 0) { "installed for $($maxYears -join ', ')" } else { 'not installed (no 3ds Max detected - see messages above)' })"
Write-Host " AI clients:             see 'Registering BIM-AZIM with every MCP-compatible AI client' above for exactly which ones got configured"
Write-Host ""
if ($revitYears.Count -gt 0) {
    Write-Host " Restart Revit so it picks up the new add-in (look for the 'BIM-AZIM' ribbon tab)." -ForegroundColor DarkGray
}
if ($navisYears.Count -gt 0) {
    Write-Host " Restart Navisworks Manage so it picks up the new add-in (Add-ins tab -> BIM-AZIM)." -ForegroundColor DarkGray
}
if ($autocadReady) {
    Write-Host " Restart AutoCAD so it picks up the new bundle (type BIMAZIM on the command line, or look for the BIM-AZIM ribbon tab)." -ForegroundColor DarkGray
}
if ($sketchupVersions.Count -gt 0) {
    Write-Host " Restart SketchUp so it loads the new extension (Extension Manager should list 'BIM-AZIM')." -ForegroundColor DarkGray
}
if ($maxYears.Count -gt 0) {
    Write-Host " Restart 3ds Max so it runs the new startup script (MAXScript listener will print 'BIM-AZIM: 3ds Max plugin loaded')." -ForegroundColor DarkGray
}
Write-Host " Restart your AI client(s), then ask them to call 'bimazim_engine_status' to confirm the connection."
Write-Host ""
