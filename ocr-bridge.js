// Windows OCR sometimes drops short continuation lines. Recheck only ink in empty row gaps.
async function recoverShortRows(canvas,result,recognize){
  if(!result.language?.startsWith('zh')||!result.words.length)return;
  const groups=new Map();
  for(const w of result.words){
    if(!groups.has(w.line))groups.set(w.line,[]);
    groups.get(w.line).push(w);
  }
  const rows=Array.from(groups.values(),words=>({
    words,top:Math.min(...words.map(w=>w.y)),bottom:Math.max(...words.map(w=>w.y+w.height))
  })).sort((a,b)=>a.top-b.top);
  const heights=result.words.filter(w=>/\p{Script=Han}/u.test(w.text)).map(w=>w.height).sort((a,b)=>a-b);
  const h=heights[heights.length>>1],W=canvas.width;
  if(!h||h<8)return;
  const ctx=canvas.getContext('2d'),patches=[];
  let bottom=0;
  for(let i=0;i+1<rows.length&&patches.length<10;i++){
    const row=rows[i],next=rows[i+1];
    bottom=Math.max(bottom,row.bottom);
    const y=Math.ceil(bottom+h*.16),height=Math.floor(next.top-h*.16)-y;
    if(height<h*.8||height>h*4||row.words.length<4||row.bottom-row.top>h*1.7)continue;
    const data=ctx.getImageData(0,y,W,height).data;
    let l=W,r=0,t=height,b=0,ink=0;
    for(let j=0;j<height;j++){
      let count=0,left=W,right=0;
      for(let x=0;x<W;x++){
        if(data[4*(j*W+x)]>145)continue;
        count++;left=Math.min(left,x);right=x;
      }
      if(count<3)continue;
      l=Math.min(l,left);r=Math.max(r,right);t=Math.min(t,j);b=j;ink+=count;
    }
    if(ink<h*h*.045||b-t<h*.5||b-t>h*1.55||r-l>h*10||r-l<h*.4)continue;
    // Give the short fragment real adjacent text as context. Discard that prefix in the result.
    const prefix=row.words.slice(-6),start=prefix[0].x,end=Math.max(...prefix.map(w=>w.x+w.width));
    if(end-start>h*12||end<=start)continue;
    patches.push({row,start,end,x:Math.max(0,l-h*.23),y,width:r-l+h*.6,height,cy:y+(t+b)/2});
  }
  if(!patches.length)return;
  const sheet=document.createElement('canvas'),stride=Math.ceil(4*h);
  sheet.width=Math.ceil(h*26);sheet.height=stride*patches.length;
  if(sheet.width>2500||sheet.height>2500)return;
  const g=sheet.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,sheet.width,sheet.height);
  for(const [i,p] of patches.entries()){
    const middle=(i+.5)*stride,py=(p.row.top+p.row.bottom)/2;
    p.dx=h+p.end-p.start;p.dy=middle-p.cy;
    g.drawImage(canvas,p.start,py-h*.78,p.end-p.start,1.56*h,h,middle-h*.78,p.end-p.start,h*1.56);
    g.drawImage(canvas,p.x,p.y,p.width,p.height,p.dx,p.y+p.dy,p.width,p.height);
  }
  const extra=await recognize(sheet);
  if(!extra?.ok)return;
  for(const [i,p] of patches.entries()){
    const found=extra.words.filter(w=>Math.floor((w.y+w.height/2)/stride)===i&&w.x>=p.dx-1&&w.x<p.dx+p.width&&Math.abs(w.y+w.height/2-(i+.5)*stride)<h*.85)
      .sort((a,b)=>a.x-b.x).map(w=>({...w,x:w.x-p.dx+p.x,y:w.y-p.dy,line:p.row.words[0].line+.5}));
    if(found.some(w=>/\p{Script=Han}/u.test(w.text)))result.words.splice(result.words.indexOf(p.row.words.at(-1))+1,0,...found);
  }
}
const ocrDialog=document.createElement('dialog');ocrDialog.id='ocrDialog';ocrDialog.style.cssText='width:340px;height:auto;padding:24px;background:#fff;text-align:center';ocrDialog.innerHTML='<strong>本地文字识别</strong><p id="ocrProgress">准备识别…</p><button class="btn" id="ocrCancel">取消</button>';document.body.append(ocrDialog);
async function recognizeDocument(){if(state.busy||state.carry||!state.docs[activeSide].pages.length)return;commitText();const pages=[...state.docs[activeSide].pages],before=contentSnapshot();let cancelled=false,ticket=null,changed=0,skipped=0;state.busy=true;controls();ocrDialog.showModal();const cancel=()=>{cancelled=true;$('#ocrProgress').textContent='正在取消…';};$('#ocrCancel').onclick=cancel;ocrDialog.oncancel=e=>{e.preventDefault();cancel();};try{for(let i=0;i<pages.length;i++){if(cancelled)break;$('#ocrProgress').textContent='正在识别第 '+(i+1)+' / '+pages.length+' 页（离线）';const model=pages[i],page=await state.sources.get(model.source).pdf.getPage(model.index+1),content=await page.getTextContent();if(content.items.some(t=>t.str?.trim())||model.ocr?.words?.length){skipped++;continue;}const base=page.getViewport({scale:1}),scale=Math.min(3,2500/Math.max(base.width,base.height)),v=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);await page.render({canvasContext:canvas.getContext('2d'),viewport:v}).promise;if(cancelled)break;const recognize=async image=>{const blob=await new Promise(r=>image.toBlob(r,'image/png'));ticket=await (await nativeCall('ocr/start',{method:'POST',body:blob})).json();let result;for(;;){await new Promise(r=>setTimeout(r,250));if(cancelled){await nativeCall('ocr/cancel?id='+ticket.id,{method:'POST'});ticket=null;break;}result=await (await nativeCall('ocr/status?id='+ticket.id)).json();if(result){ticket=null;break;}}return result;};const result=await recognize(canvas);if(result?.ok&&!cancelled){
  try{await recoverShortRows(canvas,result,recognize);}
  catch(error){console.warn('OCR row recovery skipped',error);}
  const bounds=new Map();
  for(const w of result.words){
    if(!/\p{Script=Han}/u.test(w.text))continue;
    const prev=bounds.get(w.line);
    if(!prev||prev.height<w.height)bounds.set(w.line,w);
  }
  for(const w of result.words){
    const ref=bounds.get(w.line);
    if(ref&&w.height<ref.height&&Math.abs(w.y-ref.y)<ref.height&&/^[，。；：、！？（）《》【】]+$/.test(w.text)){
      w.y=ref.y;w.height=ref.height;
    }
  }
}canvas.width=canvas.height=0;if(cancelled)break;if(!result.ok)throw Error(result.error);if(result.words.length){if(!changed)history(before);model.ocr={language:result.language,words:result.words.map(w=>({...w,x:w.x/scale,y:w.y/scale,width:w.width/scale,height:w.height/scale}))};changed++;}}toast(cancelled?'已取消；已完成 '+changed+' 页':changed?'文字识别完成：'+changed+' 页，可选中复制，保存后保留':skipped===pages.length?'文件已有可复制文字，无需重复识别':'未识别到文字，请检查扫描清晰度');}catch(e){toast('文字识别失败：'+e.message);}finally{if(ticket)await nativeCall('ocr/cancel?id='+ticket.id,{method:'POST'}).catch(()=>{});ocrDialog.close();state.busy=false;state.dirty=hasUnsaved();draw();if($('#modal').open)await renderLarge();syncDocumentTabs();}if(skipped===pages.length&&!cancelled)showOcrReview();}
for(const id of ['appPrint','homePrint']){const b=document.createElement('button');b.className='btn';b.textContent='文字识别';b.id=id==='appPrint'?'appOcr':'homeOcr';b.title='离线识别当前PDF的扫描页，文字可选中复制并保存';b.onclick=recognizeDocument;$('#'+id).after(b);}

const ocrReview=document.createElement('dialog');ocrReview.id='ocrReview';ocrReview.style.cssText='width:620px;max-width:90vw;height:auto;padding:22px;background:white';ocrReview.innerHTML='<h3>已有文字：重新识别与校对</h3><p>可重新识别当前页，校对后复制。识别结果可能有错字，不会替换或保存到原文件。</p><p id="ocrReviewStatus"></p><textarea id="ocrReviewText" aria-label="可校对的识别结果" style="width:100%;height:280px;box-sizing:border-box" placeholder="点击重新识别当前页"></textarea><div style="display:flex;gap:10px;margin-top:12px"><button class="btn" id="ocrReviewStart">重新识别当前页</button><button class="btn" id="ocrReviewCopy" disabled>复制校对后的文字</button><button class="btn" id="ocrReviewClose">关闭</button></div>';document.body.append(ocrReview);
let reviewTicket=null,reviewCancelled=false,reviewBusy=false;
function showOcrReview(){if(reviewBusy)return;$('#ocrReviewText').value='';$('#ocrReviewCopy').disabled=true;$('#ocrReviewStatus').textContent='';ocrReview.showModal();}
async function closeOcrReview(){reviewCancelled=true;if(reviewTicket)await nativeCall('ocr/cancel?id='+reviewTicket,{method:'POST'}).catch(()=>{});ocrReview.close();}
$('#ocrReviewClose').onclick=closeOcrReview;ocrReview.oncancel=e=>{e.preventDefault();closeOcrReview();};
$('#ocrReviewStart').onclick=async()=>{if(reviewBusy)return;reviewBusy=true;reviewCancelled=false;$('#ocrReviewStart').disabled=true;$('#ocrReviewCopy').disabled=true;$('#ocrReviewStatus').textContent='正在本地识别…';try{const model=modalPage||state.docs[activeSide].pages[0],page=await state.sources.get(model.source).pdf.getPage(model.index+1),base=page.getViewport({scale:1}),v=page.getViewport({scale:Math.min(3,2500/Math.max(base.width,base.height))}),c=document.createElement('canvas');c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);await page.render({canvasContext:c.getContext('2d'),viewport:v}).promise;const blob=await new Promise(r=>c.toBlob(r,'image/png'));c.width=c.height=0;if(reviewCancelled)return;const ticket=await (await nativeCall('ocr/start',{method:'POST',body:blob})).json();reviewTicket=ticket.id;for(;;){if(reviewCancelled){await nativeCall('ocr/cancel?id='+ticket.id,{method:'POST'});return;}const result=await (await nativeCall('ocr/status?id='+ticket.id)).json();if(result){if(!result.ok)throw Error(result.error);let text='';for(let i=0;i<result.words.length;i++){const w=result.words[i],next=result.words[i+1];text+=w.text+(!next?'':next.line!==w.line?'\n':' ');}$('#ocrReviewText').value=cleanPdfCopiedText(text);$('#ocrReviewCopy').disabled=!text;$('#ocrReviewStatus').textContent='识别完成，请校对后复制。';break;}await new Promise(r=>setTimeout(r,250));}}catch(e){if(!reviewCancelled)$('#ocrReviewStatus').textContent='识别失败：'+e.message;}finally{reviewTicket=null;reviewBusy=false;$('#ocrReviewStart').disabled=false;}};
$('#ocrReviewCopy').onclick=async()=>{try{await navigator.clipboard.writeText($('#ocrReviewText').value);$('#ocrReviewStatus').textContent='已复制';}catch{$('#ocrReviewText').focus();$('#ocrReviewText').select();$('#ocrReviewStatus').textContent='请按 Ctrl+C 复制选中的文字';}};
