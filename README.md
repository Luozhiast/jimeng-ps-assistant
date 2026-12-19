# 即梦 PS 助手（CEP 插件）

在 Photoshop 面板里直接使用即梦画布 CLI（`dreamina-canvas`，消耗当前登录账号的即梦积分）完成：
选模型 / 写提示词 / 报价 → 确认生成 → 下载产物 → 预览 → 置入 PS 当前文档的新图层（按选区对齐）。
同时支持把即梦画布上已有节点当前显示的主图“置入 PS”。

> 仅支持 **Windows + Photoshop 2026/2027（CEP 11/12）**。

## 目录结构

```
cep/com.jimeng.psassistant/
  CSXS/manifest.xml      # CEP 12 清单（PHXS 21.0–99.9，--enable-nodejs --mixed-context）
  .debug                 # 调试端口 8088（仅本机开发用，分享包中已删除）
  index.html             # 面板 UI
  css/style.css
  js/cli.js              # CLI 封装（child_process.spawn，JSON 输出）
  js/panel.js            # 面板逻辑（登录、画布、生成、预览、置入）
  jsx/host.jsx           # Photoshop JSX：docInfo / exportSelection / placeImage / cleanBadge / version
install.ps1 / install.bat # 一键安装到用户 CEP 扩展目录并开启调试模式
AGENT-INSTALL.md         # 面向 Agent 的自动安装指引
使用说明.md              # 面向用户的安装与使用说明
_test/                   # 本机自检脚本与输出（不纳入版本管理）
```

## 依赖

- Photoshop 2026 或 2027（CEP 11/12 运行时由 PS 自带）。
- 即梦画布 CLI 已安装并登录。默认安装路径 `%USERPROFILE%\bin\dreamina-canvas.exe`（可在面板“设置 → CLI 路径”修改）。
  - 安装（PowerShell）：`irm https://jimeng.jianying.com/canvas-cli/install.ps1 | iex`
  - 登录：`dreamina-canvas auth login`；验证：`dreamina-canvas auth account --format json`
- 无需另装 Node.js（CEP `--enable-nodejs` 自带 Node 运行时）。

## 安装

方式一（推荐）：解压/克隆后运行仓库根目录的 `install.bat`（或 `powershell -ExecutionPolicy Bypass -File .\install.ps1`）。脚本会：
1. 复制 `cep\com.jimeng.psassistant` 到 `%APPDATA%\Adobe\CEP\extensions\com.jimeng.psassistant`；
2. 移除 `.debug`（不开放调试端口）；
3. 写入 `HKCU:\Software\Adobe\CSXS.{9..13}` 的 `PlayerDebugMode=1`（未签名 CEP 扩展必需）。

方式二（手动）：
1. 把 `cep\com.jimeng.psassistant` 复制或 Junction 到 `%APPDATA%\Adobe\CEP\extensions\com.jimeng.psassistant`；
2. 开启 CEP 调试模式：
   ```powershell
   foreach ($v in '9','10','11','12','13') { New-Item -Path "HKCU:\Software\Adobe\CSXS.$v" -Force | Out-Null; Set-ItemProperty -Path "HKCU:\Software\Adobe\CSXS.$v" -Name PlayerDebugMode -Value '1' }
   ```

安装后完全重启 Photoshop，入口：`增效工具` → `即梦 PS 助手`（或 `窗口 → 扩展功能`）。

## 使用

1. **账号**：面板顶部显示当前账号与积分；未登录时点 **登录即梦**，已登录可点 **切换账号**。点击后会在浏览器打开即梦授权页，完成授权后自动继续。
2. **画布**：下拉选择画布，或点“新建”在当前账号下创建一个新画布。
3. **选区**：勾选“使用选区作为参考图（图生图）”，面板会导出选区 PNG 上传到画布并作为参考；不勾选为文生图。无选区时整张文档作为参考。
4. **提示词 / 模型 / 分辨率 / 比例 / 数量 / 标题** 设置后点击 **生成（先报价，再确认）**。比例选 **智能（按选区/文档）** 时，会按 PS 选区（无选区时取整张文档）的宽高比自动匹配最接近的可用比例（CLI 本身没有即梦网页版“智能”比例的 `intelligent_ratio` 参数，这里在插件侧等价实现）。
5. 出现报价（如 4 积分）后点击 **确认生成**；面板提交后等待结果并下载，**不会自动置入 PS**，而是显示在下方 **生成结果预览** 框内。预览框可切换多张（上一张/下一张），满意后点 **置入 PS 新图层**（按当前选区或上次选区对齐；无选区则居中置入）；不满意点 **重新生成**（重新走报价→确认流程），或点 **放弃**。
6. **应用时本地去除左上角“AI生成”角标**（默认勾选）：即梦 CLI 的 `resource download` 无论账号是否关闭“去水印设置”都会返回带“AI生成”明水印的图（该设置只作用于即梦网页/APP 的导出）；插件在置入前用 Photoshop“内容识别填充”处理图片左上角角标区域（`jsx/host.jsx` 的 `jimeng_cleanBadge`），生成同目录 `*-clean.png` 后再置入新图层。该处理是本地修补、不是即梦官方导出，效果取决于角标处背景；可随时取消勾选改用原图。按即梦提示与相关法规，发布 AI 生成内容时仍需自行添加显式 AI 标识。
7. **画布产物**：列出当前画布图片节点，支持在搜索框按名称筛选；点击节点名称可把该节点图片下载到输出目录并在“生成结果预览”框中预览（多张候选可上一张/下一张翻看，再“置入 PS 新图层”）。状态为 success 的可直接一键“置入 PS”（同样走 `jimeng_placeImage`）。一个节点有多张候选产物时，直接“置入 PS”只取接口返回的第 1 张（节点资源顺序即候选顺序、首个为主选，对应即梦画布上节点当前显示的主图/预览图；在画布里切换节点预览图后置入的也会跟着变）。

## 配置

- 默认 CLI 路径：`%USERPROFILE%\bin\dreamina-canvas.exe`
- 默认输出目录：`文档\JimengAI\outputs`
- 二者均可在面板底部“设置”修改，保存在面板 localStorage（`jimeng.cliPath` / `jimeng.outDir` / `jimeng.projectId`）。

## 验证记录

- PS 2027 28.1.0.12 加载插件成功，账号/积分、模型列表、画布列表均可读取。
- 端到端：Seedream 5.5 1.5K 1:1 报价 4 积分 → 确认 → 生成成功 → 下载 → 置入新图层。
- JSX 功能：docInfo / 选区导出 / 置入图片 / 版本读取全部通过。
- 预览流程：模拟 CLI 响应走完 生成→报价→确认→下载→预览框显示→置入新图层；去角标时 `jimeng_cleanBadge` 输出 `*-clean.png`，左上角“AI生成”角标经内容识别填充去除。

## 故障排查

- 面板空白/加载失败：查看 `%TEMP%\CEP12-PHXS.log` 与 `%TEMP%\CEPHtmlEngine12-PHXS-*.panel.log`。
- 调试（.debug 开启时）：`http://127.0.0.1:8088/json/list` 可查看面板页；`_test\cdp-eval.mjs`、`_test\cdp-shot.mjs` 可在面板中执行 JS / 截图。
- 面板卡在“账号读取中…”：多为面板 JS 未加载成功（检查 cli.js 是否导出 `window.JimengCli`、CEP 是否允许 mixed-context + nodejs）。
- CLI 凭据错误（40013 credential_store_permission_denied）：在受限沙箱外运行，或直接用已登录用户账户运行 PS。
- “下载失败: The request conflicts with the current state.”（CLI error code 7，diagnostics: The download destination already exists.）：`resource download --output <目录>` 的目标文件 `dreamina-<resourceId>.<ext>` 已存在导致。插件已在 `js/cli.js` 的 `downloadResource` 中先清理同名旧文件再下载，重复点击“置入 PS”也会重新下载覆盖，不再报错。

## 许可证

本项目采用 [GNU General Public License v3.0](LICENSE)（GPL-3.0）开源。你可以自由使用、修改和分发，但分发修改版时必须以相同许可证开源并保留版权与许可声明。
