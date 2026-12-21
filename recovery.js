// Each window writes independent, atomic drafts. Restored documents always use Save As.
const writtenDrafts=new Map();
let writingDrafts=false;
function draftPages(docs){
  return docs.map(doc=>({name:doc.name,pages:doc.pages.map(page=>{
    const {thumb,...copy}=page;
    if(page===modalPage&&inlineEdit){
      copy.annotations=[...(copy.annotations||[])];
      const i=inlineEdit.index<0?copy.annotations.length:inlineEdit.index;
      copy.annotations[i]={...inlineEdit.annotation,text:editor.value};
    }
    return copy;
  })}));
}
async function checkpoint(){
  if(writingDrafts||tabSwitchBusy||state.busy||state.carry||gesture)return;
  writingDrafts=true;
  try{
    const dirty=new Set();
    for(const tab of [...documentTabs]){
      const data=tab.id===activeDocumentTab?state:tab.saved;
      if(!data)continue;
      const docs=draftPages(data.docs);
      if(!hasUnsaved(docs,data.savedContent))continue;
      dirty.add(tab.id);
      const fingerprint=JSON.stringify(docs);
      if(writtenDrafts.get(tab.id)===fingerprint)continue;
      const sources=[];
      for(const id of new Set(docs.flatMap(d=>d.pages.map(p=>p.source)))){
        const source=state.sources.get(id);
        sources.push({id,name:source.name,data:transferBase64(await source.pdf.getData())});
      }
      if(!documentTabs.includes(tab))continue;
      await nativeCall('draft/save?id='+tab.id,{method:'POST',body:JSON.stringify({docs,sources})});
      writtenDrafts.set(tab.id,fingerprint);
    }
    for(const id of writtenDrafts.keys()){
      if(dirty.has(id))continue;
      await nativeCall('draft/clear?id='+id,{method:'POST'});
      writtenDrafts.delete(id);
    }
  }catch{toast('自动恢复草稿保存失败，请手动保存');}
  finally{writingDrafts=false;}
}
async function recoverDrafts(){
  const list=await (await nativeCall('draft/list')).json();
  if(!Array.isArray(list))return;
  for(const id of list){
    const draft=await (await nativeCall('draft/read?id='+id)).json();
    const names=draft.docs.map(d=>d.name).filter(Boolean).join('、');
    if(!confirm('检测到上次异常退出的草稿：'+names+'。是否恢复为副本？')){
      if(confirm('是否永久丢弃这份草稿？取消可保留到下次启动。'))await nativeCall('draft/discard?id='+id,{method:'POST'});
      continue;
    }
    const sources=new Map();
    for(const item of draft.sources){
      const bytes=Uint8Array.from(atob(item.data),c=>c.charCodeAt(0));
      const lib=await loadEditablePDF(bytes);
      const pdf=await pdfjs.getDocument({data:bytes.slice(),cMapUrl:assetRoot+'cmaps/',cMapPacked:true,standardFontDataUrl:assetRoot+'standard_fonts/',wasmUrl:assetRoot+'wasm/',useWorkerFetch:false,isEvalSupported:false}).promise;
      const signed=lib.getForm().getFields().some(f=>f instanceof PDFLib.PDFSignature&&f.acroField.dict.has(PDFLib.PDFName.of('V')));
      sources.set(item.id,{id:uid(),name:item.name,lib,pdf,thumbs:Array(pdf.numPages).fill(''),signed,originalBytes:signed?bytes:null});
    }
    for(const doc of draft.docs){
      if(doc.name)doc.name=doc.name.replace(/\.pdf$/i,'')+'-恢复副本.pdf';
      for(const page of doc.pages){page.source=sources.get(page.source).id;page.id=uid();}
    }
    await leaveDocument();
    for(const source of sources.values())state.sources.set(source.id,source);
    const side=draft.docs[0].pages.length?0:1;
    const tab={id:uid(),saved:{docs:draft.docs,side,handles:[null,null],savedContent:[null,null],editing:true,scale:1,multi:draft.docs.every(d=>d.pages.length)}};
    if(documentTabs.length===1&&!state.docs.some(d=>d.pages.length))documentTabs.length=0;
    documentTabs.push(tab);
    activeDocumentTab=tab.id;
    await restoreDocument(tab);
    await checkpoint();
    if(writtenDrafts.has(tab.id))await nativeCall('draft/discard?id='+id,{method:'POST'});
  }
}
setInterval(checkpoint,10000);
window.addEventListener('pagehide',()=>{
  for(const id of writtenDrafts.keys())navigator.sendBeacon(new URL('draft/clear?id='+id,location.href),'');
});
if(location.protocol==='http:')await recoverDrafts().catch(()=>toast('无法读取恢复草稿，已保留供下次重试'));
