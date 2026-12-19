# Agent 安装指引（即梦 PS 助手）

本仓库内含 CEP 插件源码 `cep/com.jimeng.psassistant/`、`install.bat` / `install.ps1`、`使用说明.md`（若拿到的是分享压缩包，插件目录位于根目录 `com.jimeng.psassistant/`，`install.ps1` 会自动识别两种布局）。Agent 可按以下步骤自动完成，**但有两步必须由人完成：浏览器里的即梦账号授权、完全重启 Photoshop**（如你无人值守，请提醒用户操作）。

## 前置条件

- Windows 10/11；Photoshop 2026 或 2027（CEP 11/12）。无 Photoshop 则插件无法使用。
- 用户自己的即梦账号（需登录；生成扣该账号积分/会员额度）。
- 不需要安装 Node.js（CEP 自带 Node 运行时）；但 Agent 可用 Node 做备用下载（见下）。

## 步骤 1：安装即梦画布 CLI（若未安装）

```powershell
irm https://jimeng.jianying.com/canvas-cli/install.ps1 | iex
```

- 若 PowerShell 报 TLS 错误（如 schannel `SEC_E_NO_CREDENTIALS`），改用 Node 下载脚本再执行：
  ```powershell
  node -e "const https=require('https'),fs=require('fs');https.get('https://jimeng.jianying.com/canvas-cli/install.ps1',r=>r.pipe(fs.createWriteStream('install.ps1')))"
  powershell -ExecutionPolicy Bypass -File .\install.ps1
  ```
- 若脚本内部下载二进制失败，可用 Node 将 `install.ps1` 中列出的 `dreamina-canvas_windows_amd64.exe` 与 `skill.tar.gz` 下载到同一目录，再运行 `powershell -ExecutionPolicy Bypass -File install.ps1 -SourceDir <该目录>`。
- 默认安装到 `%USERPROFILE%\bin\dreamina-canvas.exe`，Skill 装到 `%USERPROFILE%\.agents\skills\dreamina-canvas-cli`（DSH 会自动登记该 Skill）。
- 验证：`& "$env:USERPROFILE\bin\dreamina-canvas.exe" --version` 输出 `OK`。

## 步骤 2：登录（需用户完成）

```powershell
& "$env:USERPROFILE\bin\dreamina-canvas.exe" auth login --no-browser --format json
```

- 返回 JSON 中有 `challenge.verificationUriComplete`（或 `verificationUri` + `userCode`）和设备码 `challenge.deviceCode`。把授权链接/用户码交给用户，让用户在该 URL 完成即梦账号登录授权。
- Agent 随后等待登录完成：
  ```powershell
  dreamina-canvas auth wait --device-code <deviceCode> --timeout 300s --format json
  ```
- 验证：`dreamina-canvas auth account --format json` 能看到 `displayName`、`availableCredits`。
- 注意：不要把用户的 token/凭据写进文件或汇报；登录必须由用户本人在浏览器同意。

## 步骤 3：安装 CEP 插件（无需管理员）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

脚本会：
1. 复制 `com.jimeng.psassistant` 到 `%APPDATA%\Adobe\CEP\extensions\com.jimeng.psassistant`（覆盖旧版，并移除 `.debug`，不开放 8088 调试端口）；
2. 写入 `HKCU:\Software\Adobe\CSXS.{9..13}` 的 `PlayerDebugMode=1`（未签名 CEP 扩展必需）。

验证：
- `Test-Path "$env:APPDATA\Adobe\CEP\extensions\com.jimeng.psassistant\CSXS\manifest.xml"` 为 True；
- `(Get-ItemProperty "HKCU:\Software\Adobe\CSXS.12").PlayerDebugMode` 为 `1`。

> 沙箱/受限环境：写 `%APPDATA%`、改 HKCU、运行 CLI 凭据命令常被沙箱拒绝；DSH 中需用 `danger-full-access` 权限执行（CLI 否则可能报 `40013 credential_store_permission_denied`）。

## 步骤 4：重启 Photoshop 并验证面板（需用户操作）

1. 请用户完全退出并重新打开 Photoshop（不是仅关闭文档）。
2. 用户菜单：`增效工具` → `即梦 PS 助手`（或 `窗口 → 扩展功能`）。
3. 面板首次打开会自动读取 CLI 账号/积分、模型、画布；若未登录，点顶部 `登录即梦`（会打开浏览器授权），或按步骤 2 先在 CLI 登录后点“刷新账号”。
4. 面板底部“设置”确认 CLI 路径为 `%USERPROFILE%\bin\dreamina-canvas.exe`；若 CLI 装在别处，修改该输入框（保存在面板 localStorage 的 `jimeng.cliPath`）。默认输出目录 `文档\JimengAI\outputs`（`jimeng.outDir`）。
5. 若面板空白/未出现：检查 `%APPDATA%\Adobe\CEP\extensions\com.jimeng.psassistant\CSXS\manifest.xml`，并查看 `%TEMP%\CEP12-PHXS.log`、`%TEMP%\CEPHtmlEngine12-PHXS-*.panel.log`。

## 使用提醒

- 该插件只调用本机 `dreamina-canvas.exe`，使用当前登录账号的即梦积分；不同用户各自登录、互不共享额度。
- 即梦 CLI 下载的图片带左上角“AI生成”角标（账号去水印设置只影响网页/APP 导出）；插件默认在置入前用 PS 内容识别填充本地修补该角标（可取消勾选）。这是本地处理非官方导出，对外发布 AI 内容时仍需遵守 AI 标识相关法规。
- 仅支持 Windows；插件通过 CEP 面板 + JSX 实现，需要 PS 2026/2027。
