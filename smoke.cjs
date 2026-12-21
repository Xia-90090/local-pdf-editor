const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),assert=require('node:assert');
const {PDFDocument}=require(path.resolve(process.env.PDF_MODULES||'node_modules','pdf-lib/dist/pdf-lib.min.js'));
(async()=>{
 const dir=fs.mkdtempSync(path.resolve('dist/test-')),url=path.join(dir,'url'),file=path.join(dir,'sample.pdf');
 const pdf=await PDFDocument.create();
 pdf.addPage().drawText('Sample');
 fs.writeFileSync(file,await pdf.save());
 const child=spawn(path.resolve('dist/PDF编辑.exe'),['--test-server',url,file]);
 try{
  for(let i=0;i<100&&!fs.existsSync(url);i++)await new Promise(r=>setTimeout(r,100));
  const base=fs.readFileSync(url,'utf8').trim();
  async function call(route,opts){const res=await fetch(base+route,opts);assert.equal(res.status,200,route);return res}
  assert((await (await call('')).text()).includes('PDFLib'));
  const info=await (await call('initial')).json();
  assert.equal(info.name,'sample.pdf');
  const doc=await PDFDocument.load(await (await call('file/'+info.token)).arrayBuffer());
  assert.equal(doc.getPageCount(),1);
  doc.addPage();
  await call('write/'+info.token,{method:'POST',body:await doc.save()});
  assert.equal((await PDFDocument.load(fs.readFileSync(file))).getPageCount(),2);
  console.log('PASS: embedded editor, open, save, reopen');
 }finally{child.kill();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e.message);process.exitCode=1});
