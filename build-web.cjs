const fs=require('fs'),path=require('path');
const root=process.env.PDF_MODULES||'node_modules';
fs.mkdirSync('outputs/pdf编辑',{recursive:true});
const assets={};for(const dir of ['cmaps','standard_fonts','wasm'])for(const f of fs.readdirSync(path.join(root,'pdfjs-dist',dir))){if(/LICENSE/i.test(f))continue;assets[dir+'/'+f]=fs.readFileSync(path.join(root,'pdfjs-dist',dir,f)).toString('base64');}
const pdf=fs.readFileSync(path.join(root,'pdfjs-dist/build/pdf.min.mjs')).toString('base64'),worker=fs.readFileSync(path.join(root,'pdfjs-dist/build/pdf.worker.min.mjs')).toString('base64');
const boot=`const assets=${JSON.stringify(assets)};const assetRoot='https://offline.pdf-editor.invalid/';const decode=b=>Uint8Array.from(atob(b),c=>c.charCodeAt(0));const originalFetch=globalThis.fetch.bind(globalThis);globalThis.fetch=(input,init)=>{const url=typeof input==='string'?input:input.url||String(input);if(url.startsWith(assetRoot)){const data=assets[url.slice(assetRoot.length)];return Promise.resolve(data?new Response(decode(data),{headers:{'Content-Type':url.endsWith('.wasm')?'application/wasm':'application/octet-stream'}}):new Response('',{status:404}));}return originalFetch(input,init);};const pdfjs=await import(URL.createObjectURL(new Blob([decode('${pdf}')],{type:'text/javascript'})));pdfjs.GlobalWorkerOptions.workerSrc=URL.createObjectURL(new Blob([decode('${worker}')],{type:'text/javascript'}));`;
const esc=s=>s.replace(/<\/script/gi,'<\\/script');
const html=fs.readFileSync('template.html','utf8').replace('/*LIB*/',()=>esc(fs.readFileSync(path.join(root,'pdf-lib/dist/pdf-lib.min.js'),'utf8'))).replace('/*BOOT*/',()=>boot+'\nconst catFrames='+fs.readFileSync('cat-frames.json','utf8')+';').replace('/*APP*/',()=>fs.readFileSync('app.js','utf8'));
fs.writeFileSync('outputs/pdf编辑/pdf编辑.html',html);
fs.writeFileSync('outputs/pdf编辑/第三方许可.txt','PDF.js (Apache-2.0)\n'+fs.readFileSync(path.join(root,'pdfjs-dist/LICENSE'),'utf8')+'\nPDF-LIB (MIT)\n'+fs.readFileSync(path.join(root,'pdf-lib/LICENSE.md'),'utf8'));
console.log('Built',html.length,'bytes');
