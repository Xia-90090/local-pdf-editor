@echo off
setlocal DisableDelayedExpansion
title Local PDF Editor - System Check
set "LPE_CHECK=%~f0"
set "PSHOST=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PSHOST%" (
  echo Windows PowerShell is unavailable. Please check the README manually.
  if /i not "%~1"=="--quiet" pause
  exit /b 2
)
"%PSHOST%" -NoLogo -NoProfile -NonInteractive -Command "try { $body=[IO.File]::ReadAllText($env:LPE_CHECK).Split([string[]]@('#'+'--CHECK--'),2,[StringSplitOptions]::None)[1]; & ([scriptblock]::Create($body)) } catch { Write-Host 'Check unavailable. See README.'; exit 2 }"
set "result=%errorlevel%"
if /i not "%~1"=="--quiet" pause
exit /b %result%
#--CHECK--
$ErrorActionPreference = 'Stop'
$zh = [Globalization.CultureInfo]::CurrentUICulture.Name -like 'zh*'
function Label($cn,$en) { if ($zh) { $cn } else { $en } }
$script:status = 0
function Report($item,$test,$hint) {
    try {
        $detail = & $test
        if ($detail) {
            Write-Host "[OK] $item  $detail" -ForegroundColor Green
        } else {
            Write-Host "[!]  $item  $hint" -ForegroundColor Yellow
            $script:status = [Math]::Max(1,$script:status)
        }
    } catch {
        Write-Host "[?]  $item " (Label '无法确认，请手动检查。' 'Unable to verify. Check manually.') -ForegroundColor Yellow
        $script:status = 2
    }
}
Write-Host (Label 'PDF 编辑 | 本机环境检测' 'Local PDF Editor | System check') -ForegroundColor Cyan
Write-Host (Label '仅查看，不会安装软件或更改设置。' 'Read only. No installation or settings changes.')
Write-Host ''
Report 'Windows 10 / 11' {
    $os = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    if ([Environment]::Is64BitOperatingSystem -and $os.InstallationType -eq 'Client' -and [int]$os.CurrentBuildNumber -ge 10240) {
        "64-bit, build $($os.CurrentBuildNumber)"
    }
} (Label '建议使用 64 位 Windows 10 或 11。' 'Use 64-bit Windows 10 or 11.')
Report 'Microsoft Edge' {
    foreach ($base in @(${env:ProgramFiles(x86)},$env:ProgramW6432,$env:ProgramFiles)) {
        if (!$base) { continue }
        $exe = Join-Path $base 'Microsoft\Edge\Application\msedge.exe'
        if (Test-Path -LiteralPath $exe -PathType Leaf) {
            return ('v' + (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion)
        }
    }
} (Label '未在标准位置找到 Edge 浏览器。请安装 Microsoft Edge。' 'Browser missing from standard paths. Install Microsoft Edge.')
Report '.NET Framework' {
    $release = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full').Release
    if ($release -ge 528040) { "4.8+ (Release $release)" }
} (Label '请检查是否安装了 4.8 或更高版本。' 'Check that version 4.8 or later is installed.')
Write-Host ''
Write-Host (Label '可选功能 | 不影响基本编辑' 'Optional | Basic editing does not require OCR') -ForegroundColor Cyan
try {
    $langs = @([Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
    if ($langs.Count) { Write-Host ('OCR   ' + ($langs -join ', ')) }
    else { Write-Host (Label '未发现 OCR 语言包。' 'No OCR languages found.') }
    Write-Host (Label '缺少所需语言时，请在 Windows 语言设置中添加 OCR 组件。' 'For missing languages, add OCR in Windows language settings.')
} catch { Write-Host (Label '无法读取 OCR 语言列表。' 'OCR languages could not be checked.') }
Write-Host ''
if ($script:status -eq 0) {
    Write-Host (Label '基础检查通过。' 'Basic checks passed.') -ForegroundColor Green
} else {
    Write-Host (Label '请查看上方提示和 README。' 'Review the messages above and the README.') -ForegroundColor Yellow
}
exit $script:status
