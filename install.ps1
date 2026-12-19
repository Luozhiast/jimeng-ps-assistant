$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = $null
foreach ($cand in @((Join-Path $here 'com.jimeng.psassistant'), (Join-Path $here 'cep\com.jimeng.psassistant'))) {
  if (Test-Path (Join-Path $cand 'CSXS\manifest.xml')) { $src = $cand; break }
}
if (-not $src) {
  Write-Host '[x] 找不到 com.jimeng.psassistant（需含 CSXS\manifest.xml），请在完整仓库或解压后的包里运行。'
  exit 1
}

$cepRoot = Join-Path $env:APPDATA 'Adobe\CEP\extensions'
$dst = Join-Path $cepRoot 'com.jimeng.psassistant'
New-Item -ItemType Directory -Path $cepRoot -Force | Out-Null
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
Copy-Item -Recurse -Force $src $dst

$dbg = Join-Path $dst '.debug'
if (Test-Path $dbg) { Remove-Item -Force $dbg }

# 未签名 CEP 扩展需要开启调试模式
foreach ($v in '9','10','11','12','13') {
  $k = "HKCU:\Software\Adobe\CSXS.$v"
  if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
  Set-ItemProperty -Path $k -Name PlayerDebugMode -Value '1'
}

Write-Host ''
Write-Host '[OK] 插件已安装到：' $dst
Write-Host ''

$cli = Join-Path $env:USERPROFILE 'bin\dreamina-canvas.exe'
if (Test-Path $cli) {
  Write-Host '[OK] 检测到即梦 CLI：' $cli
} else {
  Write-Host '[!] 未检测到即梦 CLI（默认路径 %USERPROFILE%\bin\dreamina-canvas.exe）。'
  Write-Host '    请先安装即梦画布 CLI 并登录：'
  Write-Host '      PowerShell: irm https://jimeng.jianying.com/canvas-cli/install.ps1 | iex'
  Write-Host '    安装后运行：dreamina-canvas auth login'
  Write-Host '    若 CLI 装在其它位置，可在面板底部“设置 → CLI 路径”里修改。'
}

Write-Host ''
Write-Host '安装完成：请完全退出并重新启动 Photoshop，'
Write-Host '然后打开菜单「增效工具」→「即梦 PS 助手」（或「窗口 → 扩展功能」）。'
