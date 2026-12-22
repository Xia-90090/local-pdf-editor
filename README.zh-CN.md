# PDF 编辑器 · Local PDF Editor

[简体中文](README.md) | [English](README.en.md) | [下载最新版](https://github.com/Xia-90090/local-pdf-editor/releases/latest) | [MIT 许可](LICENSE)

一款适用于 Windows 的本地 PDF 编辑器，支持页面整理、文字批注、手写签名和离线 OCR 文字识别。

无需上传文件，即可在本机完成日常 PDF 编辑。

![在《城市骑行指南》中搜索“滨河绿道”，匹配文字在页面中高亮显示](pdf-search.jpg)

## 下载与使用

需要 64 位 Windows 10 或 11、[Microsoft Edge 浏览器](https://www.microsoft.com/edge/download) 和 [.NET Framework 4.8 或更高版本](https://dotnet.microsoft.com/download/dotnet-framework/net48)。Edge 无需设为默认浏览器。

1. 下载[安装程序](https://github.com/Xia-90090/local-pdf-editor/releases/download/v1.8.1/LocalPDFEditor-Setup-1.8.1.exe)，保留原文件名并双击安装。从开始菜单打开「PDF编辑」。
2. **打开 PDF。** 在「页调整」中拖动页面排序、旋转或删页。在「页编辑」中添加文本框、高亮或手写签名。
3. **另存为副本。** 重新打开后，用箭头工具选中新建的文本框即可继续修改。原文和已合并到页面的批注不能直接改写。

**搜索扫描件**　先点「文字识别」，再按 **Ctrl+F** 搜索。按 **Enter** 查找下一处，按 **Shift+Enter** 返回上一处。识别需要对应的 Windows OCR 语言包，请核对识别结果。

## 整理页面

点击「页调整」查看缩略图。点击「单击拾取」选中页面，再点击目标位置即可移动。按住 Ctrl 可连续选取多页。

![《城市骑行指南》的页面缩略图和复制、删除操作区](pdf-pages.jpg)

## 可选的环境检测

不确定电脑是否满足要求？[下载检测工具](https://github.com/Xia-90090/local-pdf-editor/releases/download/v1.8.1/LocalPDFEditor-Check.zip)，解压后双击 [CheckEnvironment.cmd](CheckEnvironment.cmd)。已下载最新源码的用户可直接运行根目录中的脚本。

工具通过 Windows PowerShell 检查系统、Edge 和 .NET，并列出 OCR 语言。**[OK]** 表示已检测到，**[!]** 表示配置不符合要求，**[?]** 表示需要手动确认。缺少 OCR 语言包不影响基本编辑。工具只在手动运行时检测，不修改设置，也不上传结果。

## 安装与数据安全

- 升级前请保存文件并关闭旧版。程序未经数字签名，可用 PowerShell 的 Get-FileHash 核对发行页的 SHA256SUMS.txt。
- 安装后会添加「打开方式」选项。运行 **移除应用关联.cmd** 可移除关联和快捷方式，程序文件和用户数据会保留。
- 程序在本机保存数据。恢复草稿可能包含完整文档，请妥善保管 **%LOCALAPPDATA%\LocalPDFEditor** 中的草稿和签名。色块遮盖无法彻底删除原文，修改文件也可能使数字签名失效。
- 「连接ChatGPT Codex」会在 Codex 配置中注册本机 MCP 服务。连接后，AI 客户端可读取和修改打开的文档，并可能将内容发送给服务提供方。请只连接可信客户端，先关闭无关文档。

## 从源码构建

准备 64 位 Windows、Node.js 24、npm 和 .NET Framework C# 编译器。在项目根目录执行

~~~powershell
npm install --ignore-scripts --omit=optional
npm run build
node smoke.cjs
~~~

根目录生成安装程序，**dist/** 生成可直接运行的文件。测试脚本创建临时 PDF，通过测试服务读入、增加一页、保存并重新检查页数，不执行安装。

界面代码见 **app.js** 和 **template.html**，Windows 主程序和 MCP 服务见 **EditorApp.cs** 和 **PdfMcp.cs**。反馈问题请附系统和 Edge 版本、复现步骤，并使用模拟文件。

项目代码采用 [MIT 许可](LICENSE)。PDF.js、pdf-lib、字体、字符映射及编解码组件保留各自许可，详见安装目录或 ZIP 内的 **Notices.txt**。
