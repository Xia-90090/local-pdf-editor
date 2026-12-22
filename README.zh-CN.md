# PDF 编辑 · Local PDF Editor

[English](README.md) · [下载发行版](https://github.com/Xia-90090/local-pdf-editor/releases) · [MIT 许可](LICENSE)

适用于 Windows 的中文桌面 PDF 编辑器。日常编辑、页面整理和扫描件文字识别都可以在本机完成。

## 可选的环境检测

**需要安装 Microsoft Edge 浏览器**，无需设为默认浏览器。编辑器在 Windows 标准程序目录中查找 Edge。仅有 WebView2 时，请另装 [Microsoft Edge](https://www.microsoft.com/edge/download)。

- 下载 [环境检测工具 ZIP](https://github.com/Xia-90090/local-pdf-editor/releases/download/v1.8.1/LocalPDFEditor-Check.zip)，解压后双击 **CheckEnvironment.cmd**。已下载最新源码的用户可直接双击根目录中的[同名脚本](CheckEnvironment.cmd)。
- 检测完全自愿。安装时不会运行，工具也不会安装组件、修改设置、读取 PDF 或上传结果。检测需要 Windows PowerShell，结果按系统界面语言显示中文或英文。
- **[OK]** 表示找到对应组件，**[!]** 表示未满足建议配置，**[?]** 表示无法确认。请按需检查 64 位 Windows 10/11、Edge 和 [.NET Framework 4.8 或更高版本](https://dotnet.microsoft.com/download/dotnet-framework/net48)。检测只检查组件和版本，不测试实际启动。
- OCR 语言包仅用于扫描件识别。缺少语言时可在 Windows 语言设置中添加。日常编辑无需 Codex 或 Node.js。

## 安装与移除

1. 使用 64 位 Windows 10 或 11，需有 Microsoft Edge 和 .NET Framework 4.8。先保存文件并关闭旧版窗口。
2. 从发行页下载 **LocalPDFEditor-Setup-1.8.1.exe**，保留原文件名并双击运行。安装程序未经数字签名，可用 PowerShell 的 Get-FileHash 命令与 SHA256SUMS.txt 核对。
3. 从开始菜单打开 **PDF编辑**。安装程序会为当前用户添加「打开方式」选项。如需默认打开 PDF，请在 Windows 中自行选择。

也可以解压 Windows ZIP，直接运行 **PDF编辑.exe**。两种方式都会在用户目录保存数据。运行 **移除应用关联.cmd** 可移除关联及快捷方式，程序文件、签名、草稿和已配置的 Codex 连接会保留。

## 第一次编辑

- 打开 PDF 副本，在「页调整」里拖动排序、旋转或删除页面。切换到「页编辑」添加文本框、高亮、手写笔迹或签名。
- 按 **Ctrl+F** 搜索，按 **Enter** 或 **Shift+Enter** 前后跳转。扫描件先点「文字识别」，需要系统安装相应的 OCR 语言包。请校对识别结果，尤其是中文短行。
- 另存副本后重新打开，用箭头工具选中本版新增的文本框即可继续修改。原文和已合并到页面的旧批注无法直接当作文本框编辑。修改可能使数字签名失效。

## 隐私和可选连接

程序通过本机回环地址在 Edge 中显示界面。恢复草稿可能含完整原文，请妥善保管 **%LOCALAPPDATA%\LocalPDFEditor** 下的草稿、签名及 Edge 用户数据。用色块遮住内容仍可能保留底层文字。

点击「连接ChatGPT Codex」会在 Codex 配置中注册本机 MCP 服务。连接后工具可以读取和修改打开的文档，AI 客户端请求的内容可能发送到服务提供方。请只连接可信客户端，并先关闭无关文件。

## 从源码构建

准备 64 位 Windows、Node.js 24、npm 和 .NET Framework C# 编译器。在项目根目录执行

~~~powershell
npm install --ignore-scripts --omit=optional
npm run build
node smoke.cjs
~~~

根目录生成安装程序，**dist/** 生成可直接运行的文件。测试脚本创建临时 PDF，通过测试服务读入、增加一页、保存并重新检查页数，不执行安装。

**app.js**, **template.html** 存放界面和资源构建脚本，**EditorApp.cs**, **PdfMcp.cs** 存放 Windows 主程序、OCR、草稿恢复和 MCP 桥接代码。反馈问题请附系统和 Edge 版本、复现步骤，并使用模拟文件。

项目代码采用 [MIT 许可](LICENSE)。PDF.js、pdf-lib、字体、字符映射及编解码组件保留各自许可，详见安装目录或 ZIP 内的 **Notices.txt**。
