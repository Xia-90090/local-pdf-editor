# Local PDF Editor

[简体中文](README.md) | **English** | [Download the latest release](https://github.com/Xia-90090/local-pdf-editor/releases/latest) | [MIT](LICENSE)

Reorder pages, annotate PDFs, add handwritten signatures and search scanned text offline on Windows. **This version has a Simplified Chinese interface.**

![Search results highlighted in a sample cycling guide](pdf-search.jpg)

## Get started

Use 64-bit Windows 10 or 11 with [Microsoft Edge](https://www.microsoft.com/edge/download) and [.NET Framework 4.8 or later](https://dotnet.microsoft.com/download/dotnet-framework/net48). Edge does not need to be your default browser.

1. Run the [installer](https://github.com/Xia-90090/local-pdf-editor/releases/download/v1.8.1/LocalPDFEditor-Setup-1.8.1.exe) without renaming it, then open **PDF编辑** from Start.
2. **Open a PDF.** Use **页调整** to reorder, rotate or delete pages. Switch to **页编辑** to add text boxes, highlights or handwritten signatures.
3. **Save a copy.** Reopen it and select a new text box with the arrow tool to edit it again. Original page text and flattened annotations cannot be edited this way.

**Search a scan** by clicking **文字识别** first, then pressing **Ctrl+F**. Use **Enter** and **Shift+Enter** to move between matches. Install the relevant Windows OCR language pack and check the recognized text for errors.

## Organize pages

Select **页调整** to see thumbnails. Click **单击拾取** on a page, then click its destination to move it. Hold **Ctrl** to pick up multiple pages.

![Page thumbnails in the cycling guide with controls to copy or delete pages](pdf-pages.jpg)

## Optional system check

Unsure whether your PC is ready? Extract the [checker ZIP](https://github.com/Xia-90090/local-pdf-editor/releases/download/v1.8.1/LocalPDFEditor-Check.zip) and double-click [CheckEnvironment.cmd](CheckEnvironment.cmd). The latest source tree includes the same script.

The script uses Windows PowerShell to check Windows, Edge and .NET and list OCR languages. **[OK]** means detected, **[!]** means a requirement was not met and **[?]** means manual verification is needed. OCR is optional. The check runs only when you start it. It never changes settings or uploads results.

## Installation and privacy

- Save your work and close older versions before upgrading. The installer is unsigned. Compare Get-FileHash results with SHA256SUMS.txt on the release page.
- Installation adds an Open With entry. Run **移除应用关联.cmd** to remove the association and shortcut. Program files and user data remain.
- The editor stores data locally. Recovery drafts may contain entire documents. Protect drafts and signatures under **%LOCALAPPDATA%\LocalPDFEditor**. Covering text does not securely redact it. Editing can invalidate digital signatures.
- **连接ChatGPT Codex** registers a local MCP server in your Codex configuration. Connected AI tools can read and modify open files and may send content to their provider. Connect only trusted clients and close unrelated documents first.

## Build and test

Use Windows x64, Node.js 24 with npm and the .NET Framework C# compiler. From the repository root run

~~~powershell
npm install --ignore-scripts --omit=optional
npm run build
node smoke.cjs
~~~

The build embeds PDF.js, pdf-lib, the UI and native helpers. It writes the setup executable at the root and runnable files under **dist/**. The smoke test creates a temporary PDF, starts the test server, saves a second page and checks the reopened file. It does not install the app.

**app.js** and **template.html** define the interface. **EditorApp.cs**, **PdfMcp.cs** implement the Windows host and MCP server. Use synthetic files when reporting bugs. Include the OS, Edge version and steps to reproduce.

Project code is under [MIT](LICENSE). PDF.js (Apache-2.0), pdf-lib (MIT), fonts, CMaps and codecs retain their own terms. See **Notices.txt** in the Windows package.
