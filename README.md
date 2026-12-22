# Local PDF Editor · PDF 编辑

[简体中文](README.zh-CN.md) · [Releases](https://github.com/Xia-90090/local-pdf-editor/releases) · [MIT](LICENSE)

A Windows desktop editor with a Simplified Chinese interface. Organize pages, annotate a document and search scanned text without uploading the PDF for ordinary editing.

## Optional system check

**Microsoft Edge is required.** It does not have to be your default browser. The editor looks for Edge in standard Windows program folders. If you only have WebView2, install [Microsoft Edge](https://www.microsoft.com/edge/download).

- Download the [system check ZIP](https://github.com/Xia-90090/local-pdf-editor/releases/download/v1.8.1/LocalPDFEditor-Check.zip), extract it and double-click **CheckEnvironment.cmd**. The [same script](CheckEnvironment.cmd) is in the latest source tree.
- The installer never runs this check. It uses Windows PowerShell, displays results in Chinese or English, and does not install anything, change settings, read PDFs or upload results.
- **[OK]** means detected, **[!]** indicates a missing prerequisite or unsupported configuration, and **[?]** means the check was inconclusive. Check for 64-bit Windows 10/11, Edge and [.NET Framework 4.8 or later](https://dotnet.microsoft.com/download/dotnet-framework/net48). This checks components and versions only.
- OCR languages are optional. Add missing OCR components in Windows language settings for scans. Basic editing requires neither Codex nor Node.js.

## Install on Windows

1. Use 64-bit Windows 10 or 11 with Microsoft Edge and .NET Framework 4.8. Close older editor windows after saving.
2. Download **LocalPDFEditor-Setup-1.8.1.exe** from Releases. Keep the filename intact and run it. The build is unsigned. Compare the result of `Get-FileHash .\LocalPDFEditor-Setup-1.8.1.exe` with SHA256SUMS.txt.
3. Open **PDF编辑** from Start. Installation registers an Open With option for the current user. Choose your default PDF app separately.

For a portable launch, extract the Windows ZIP and run **PDF编辑.exe**. Both modes store data in the Windows user profile. Run **移除应用关联.cmd** to unregister the app and remove its shortcut. This leaves program files, signatures, recovery data and any Codex configuration in place.

## Try it

- Open a copy of a PDF. Use **页调整** to reorder, rotate or remove pages. Switch to **页编辑** for text boxes, highlighting, pen strokes and handwritten signatures.
- Press **Ctrl+F** to search, then **Enter** or **Shift+Enter** to navigate. For scans, run **文字识别** first. Windows OCR needs the relevant language pack. Check the result, especially short lines.
- Save a copy and reopen it. The arrow tool edits text boxes created with this version. Existing page text and flattened annotations cannot be edited as new text boxes. Changes may invalidate digital signatures.

## Data and integration

The C# host serves the interface on loopback in Edge. Recovery drafts can contain entire documents. Protect **%LOCALAPPDATA%\LocalPDFEditor** and the Edge profile. Drawing over text does not securely redact it.

**连接ChatGPT Codex** is optional. It configures a local MCP bridge in the Codex configuration. Tools can read and modify open files. Data requested by an AI client may reach its provider. Only connect a trusted client and close unrelated files first.

## Build and test

Use Windows x64, Node.js 24 with npm and the .NET Framework C# compiler. From the repository root run

~~~powershell
npm install --ignore-scripts --omit=optional
npm run build
node smoke.cjs
~~~

The build embeds PDF.js, pdf-lib, the UI and native helpers. It writes the setup executable at the root and runnable files under **dist/**. The smoke test creates a temporary PDF, starts the test server, saves a second page and checks the reopened file. It does not install the app.

**app.js**, **template.html** contain the browser UI and asset builder. **EditorApp.cs**, **PdfMcp.cs** implement the Windows host and MCP server. Use synthetic files when reporting bugs. Include the OS, Edge version and steps to reproduce.

Project code is under [MIT](LICENSE). PDF.js (Apache-2.0), pdf-lib (MIT), fonts, CMaps and codecs retain their own terms. See **Notices.txt** in the Windows package.
