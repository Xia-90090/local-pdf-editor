const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
process.chdir(__dirname);
const modules = process.env.PDF_MODULES || 'node_modules';
for (const [name, version] of Object.entries(require('./package.json').dependencies)) {
  if (JSON.parse(fs.readFileSync(path.join(modules,name,'package.json'))).version !== version)
    throw Error('Unexpected dependency version for '+name);
}
require('./build-web.cjs');
require('./build-desktop.cjs');
const out = 'dist';
fs.mkdirSync(out,{recursive:true});
let notices = fs.readFileSync('LICENSE','utf8')+'\n'+fs.readFileSync('outputs/pdf编辑/第三方许可.txt','utf8');
for (const dir of ['cmaps','standard_fonts','wasm']) {
  const base = path.join(modules,'pdfjs-dist',dir);
  for (const file of fs.readdirSync(base).filter(f=>/^LICENSE/.test(f))) {
    notices += '\n\npdfjs-dist/'+dir+'/'+file+'\n'+fs.readFileSync(path.join(base,file),'utf8');
  }
}
fs.writeFileSync('dist/Notices.txt',notices);
const compiler = path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
function compile(...args) {
  execFileSync(compiler,['/nologo','/optimize+','/codepage:65001','/reference:System.Web.Extensions.dll',...args.map(a=>a.replace(/(desktop|dist)\//g,"$1\\"))],{stdio:'inherit'});
}
compile('/target:exe','/out:PdfMcp.exe','/resource:mcp-tools.json,tools.json','PdfMcp.cs');
compile('/target:winexe','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
  '/win32icon:app.ico','/out:dist/PDF编辑.exe','/resource:Editor.html,Editor.html',
  '/resource:PdfMcp.exe,PdfMcp.exe','/resource:ocr.ps1,ocr.ps1',
  '/resource:dist/Notices.txt,Notices.txt','EditorApp.cs');
fs.copyFileSync('dist/PDF编辑.exe','LocalPDFEditor-Setup-1.8.1.exe');
for(const file of ['安装应用.cmd','移除应用关联.cmd']) fs.copyFileSync(file,path.join(out,file));

