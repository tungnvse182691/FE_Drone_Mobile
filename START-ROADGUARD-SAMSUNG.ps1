[CmdletBinding()]
param(
    [switch]$Reconnect,
    [switch]$Open
)

$ErrorActionPreference = 'Stop'
$serial = 'RF8N81002TD'
$package = 'com.hoanghai.roadguard.dev'
$scheme = 'exp+roadguard-dev'
$port = 8081
$metroUrl = "http://127.0.0.1:$port"
$apiUrl = 'https://roadguardsystem.tail79aea8.ts.net/api/v1'

$adb = (Get-Command adb.exe -CommandType Application -ErrorAction SilentlyContinue |
    Select-Object -First 1).Source
if (!$adb) {
    $sdkRoots = $env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, 'D:\Android\SDK'
    foreach ($sdkRoot in $sdkRoots) {
        if (!$sdkRoot) { continue }
        $candidate = Join-Path $sdkRoot 'platform-tools\adb.exe'
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $adb = $candidate
            break
        }
    }
}
if (!$adb) {
    throw 'ADB was not found. Add Android SDK platform-tools to PATH or set ANDROID_HOME.'
}

function Invoke-Adb {
    param([string[]]$Arguments)

    $process = [Diagnostics.Process]::new()
    try {
        $process.StartInfo.FileName = $adb
        $process.StartInfo.Arguments = $Arguments -join ' '
        $process.StartInfo.UseShellExecute = $false
        $process.StartInfo.CreateNoWindow = $true
        $process.StartInfo.RedirectStandardOutput = $true
        $process.StartInfo.RedirectStandardError = $true
        [void]$process.Start()
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        if (!$process.WaitForExit(15000)) {
            $process.Kill()
            throw 'ADB did not respond within 15 seconds. Close any active phone-mirroring session, reconnect Samsung USB and run again.'
        }
        if ($process.ExitCode -ne 0) {
            throw ('ADB failed (exit {0}). {1}' -f $process.ExitCode, $errors.GetAwaiter().GetResult().Trim())
        }
        $output.GetAwaiter().GetResult() -split '\r?\n'
    } finally {
        $process.Dispose()
    }
}

$deviceList = Invoke-Adb @('devices', '-l')
$samsung = $deviceList | Where-Object { $_ -match "^$serial\s" } | Select-Object -First 1
if (!$samsung) {
    throw "Samsung Note20 ($serial) is not connected. Use a data USB cable and enable USB debugging."
}
if ($samsung -match '\sunauthorized(\s|$)') {
    throw "Unlock Samsung $serial and accept the Allow USB debugging prompt."
}
if ($samsung -notmatch "^$serial\s+device\s" -or $samsung -notmatch '\bmodel:SM_N980F\b') {
    throw "ADB did not report Samsung $serial as a ready SM-N980F. Reconnect USB and run again."
}

$installedPackage = Invoke-Adb @('-s', $serial, 'shell', 'pm', 'path', $package)
if (-not ($installedPackage -match '^package:')) {
    throw "RoadGuard Dev Client ($package) is missing or inaccessible on Samsung $serial."
}

if (!$Reconnect -and !$Open) {
    $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1).Source
    $expoCli = Join-Path $PSScriptRoot 'node_modules\expo\bin\cli'
    if (!$node -or !(Test-Path -LiteralPath $expoCli -PathType Leaf)) {
        throw 'Node.js or the local Expo CLI is missing. Restore the project prerequisites.'
    }
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        throw "Port $port is in use. Stop the old Metro with Ctrl+C, or use -Reconnect -Open if RoadGuard Metro is already running."
    }
}

Invoke-Adb @('-s', $serial, 'reverse', "tcp:$port", "tcp:$port") | Out-Null
Write-Host ('Samsung {0} is ready. USB reverse tcp:{1} -> tcp:{1}.' -f $serial, $port)

if ($Open) {
    try {
        $status = Invoke-WebRequest -UseBasicParsing -Uri "$metroUrl/status" -TimeoutSec 5
        $content = $status.Content
        if ($content -is [byte[]]) { $content = [Text.Encoding]::UTF8.GetString($content) }
        if ($content.Trim() -ne 'packager-status:running') { throw 'Unexpected Metro response.' }
    } catch {
        throw "RoadGuard Metro is not responding at $metroUrl. Start this script without flags first."
    }
    $devUrl = '{0}://expo-development-client/?url={1}' -f $scheme, [uri]::EscapeDataString($metroUrl)
    $launch = Invoke-Adb @('-s', $serial, 'shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', $devUrl, '-p', $package)
    if (-not ($launch -match '^Status:\s+ok\s*$')) {
        throw "Could not open $package on Samsung $serial."
    }
    $launch
    return
}
if ($Reconnect) { return }

Write-Host "Backend: $apiUrl"
Write-Host "When Metro is ready, open RoadGuard Dev Client ($package) on Samsung."
Write-Host "In its launcher, open $metroUrl. To open the right app from another PowerShell window, run:"
Write-Host ('  & "{0}" -Reconnect -Open' -f $MyInvocation.MyCommand.Path)
Write-Host 'Press r in Metro to reload. Press Ctrl+C to stop Metro.'

$priorApiUrl = $env:EXPO_PUBLIC_API_BASE_URL
$priorAdbSerial = $env:ANDROID_SERIAL
Push-Location -LiteralPath $PSScriptRoot
try {
    $env:EXPO_PUBLIC_API_BASE_URL = $apiUrl
    $env:ANDROID_SERIAL = $serial
    & $node $expoCli start --dev-client --localhost --port $port --scheme $scheme
    if ($LASTEXITCODE -ne 0) { throw "Expo Metro exited with code $LASTEXITCODE." }
} finally {
    $env:EXPO_PUBLIC_API_BASE_URL = $priorApiUrl
    $env:ANDROID_SERIAL = $priorAdbSerial
    Pop-Location
}
