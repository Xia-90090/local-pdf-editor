const $=s=>document.querySelector(s), panels=[...document.querySelectorAll('.panel')];
const state={docs:[{name:'',pages:[]},{name:'',pages:[]}],sources:new Map(),history:[],redo:[],carry:null,busy:false,dirty:false,savedContent:[null,null]};
let serial=0, target=null, mouse={x:0,y:0}, modalPage=null, zoom=1, renderTask=null, modalSerial=0;
const uid=()=>++serial;
var thumbnailObserver,cleanupTimer;
const snapshot=()=>state.docs.map(d=>({name:d.name,pages:structuredClone(d.pages)}));
function documentContent(doc){return JSON.stringify(doc.pages.map(p=>({source:p.source,index:p.index,rotation:p.rotation||0,annotations:p.annotations||[],ocr:p.ocr||null})));}
function hasUnsaved(docs=state.docs,saved=state.savedContent){return docs.some((doc,i)=>saved?.[i]!=null?documentContent(doc)!==saved[i]:doc.pages.length>0);}
function history(s){state.redo=[];state.history.push(s);if(state.history.length>60)state.history.shift();state.dirty=true;}
function toast(t,success=false){const el=$('#toast'),host=$('#modal').open?$('#modal'):document.body;host.append(el);el.textContent='';el.classList.toggle('saveSuccess',success);el.style.display='block';clearTimeout(toast.timer);const token=toast.token=(toast.token||0)+1;if(success){const canvas=document.createElement('canvas');canvas.width=219;canvas.height=274;canvas.setAttribute('aria-label','猫猫戴上墨镜');el.append(canvas);const label=document.createElement('span');label.textContent=t;el.append(label);playToastCat(canvas,token).finally(()=>{if(toast.token===token)toast.timer=setTimeout(()=>el.style.display='none',800);});}else{el.textContent=t;toast.timer=setTimeout(()=>el.style.display='none',4200);}}
async function playToastCat(canvas,token){try{const images=await catImages,ctx=canvas.getContext('2d');let elapsed=0;for(let i=0;i<catFrames.length;i++){const start=elapsed;elapsed+=catFrames[i].duration;if(elapsed<=500)continue;if(toast.token!==token||!canvas.isConnected)return;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(images[i],0,0);await new Promise(resolve=>setTimeout(resolve,(elapsed-Math.max(start,500))/1.75));}}catch{canvas.remove();}}

function status(t){$('#status').textContent=t;}
function controls(){const c=!!state.carry;document.body.classList.toggle('carrying',c);$('#copy').disabled=!c;$('#trash').disabled=!c;$('#undo').disabled=(!state.history.length&&!c)||state.busy;$('#redo').disabled=!state.redo.length||c||state.busy;panels.forEach((p,i)=>{p.querySelector('.save').disabled=c||state.busy||!state.docs[i].pages.length;p.querySelector('.upload').disabled=c||state.busy;p.querySelector('.removeFile').disabled=c||state.busy;p.querySelector('.removeFile').hidden=!state.docs[i].name&&!state.docs[i].pages.length;});$('#ghost').style.display=c?'block':'none';renderCarryFan();if(!c){target=null;$('#indicator').style.display='none';}status(state.busy?'正在处理 PDF，请稍候…':c?'已拾取页面 · 点击蓝色指示线插入，或点击复制 / 删除':'共 '+state.docs.reduce((a,d)=>a+d.pages.length,0)+' 页');}
panels.forEach((p,i)=>{p.innerHTML=`<div class="panelhead"><span class="letter">${i?'B':'A'}</span><b>${i?'右侧':'左侧'}文件</b><span class="count"></span><button class="btn primary save">保存</button></div><div class="uploadWrap"><button class="removeFile" title="移除当前文件" aria-label="移除当前文件" hidden>×</button><button class="upload"><span class="icon">⇧</span><strong>将 PDF 拖到这里</strong><small>或点击选择文件</small></button></div><input type="file" accept="application/pdf,.pdf" hidden><div class="grid"></div>`;const input=p.querySelector('input'),upload=p.querySelector('.upload');upload.onclick=()=>input.click();input.onchange=()=>{if(input.files[0])load(input.files[0],i);input.value='';};upload.ondragover=e=>{e.preventDefault();if(!state.busy&&!state.carry)upload.classList.add('dragover');};upload.ondragleave=()=>upload.classList.remove('dragover');upload.ondrop=e=>{e.preventDefault();upload.classList.remove('dragover');if(e.dataTransfer.files.length!==1)return toast('请每次导入一个 PDF 文件');load(e.dataTransfer.files[0],i);};p.querySelector('.save').onclick=()=>save(i);p.querySelector('.removeFile').onclick=()=>{if(state.busy||state.carry)return;history(layoutSnapshot());state.docs[i]={name:'',pages:[]};draw();toast('已移除当前文件，可撤销恢复');};p.querySelector('.grid').onclick=e=>{if(state.carry){locate(e.clientX,e.clientY);if(target&&target.side===i)place(target.side,target.index);}};});
window.addEventListener('dragover',e=>e.preventDefault());window.addEventListener('drop',e=>e.preventDefault());
function draw(){thumbnailObserver?.disconnect();if(thumbnailObserver)thumbnailQueue.clear();panels.forEach((p,i)=>{const d=state.docs[i];p.querySelector('.count').textContent=d.pages.length+' 页';p.querySelector('.upload strong').textContent=d.name||'将 PDF 拖到这里';p.querySelector('.upload small').textContent=d.name?'拖入或点击可替换文件':'或点击选择文件';const grid=p.querySelector('.grid');grid.replaceChildren();if(!d.pages.length){const empty=document.createElement('div');empty.className='empty';empty.textContent=state.carry?'点击这里，插入页面':d.name?'暂无页面，可从另一侧移入':'等待你的第一份 PDF';grid.append(empty);}d.pages.forEach((page,index)=>{const src=state.sources.get(page.source),card=document.createElement('article');card.className='card'+(state.carry?.pendingIds.includes(page.id)?' pickedPlaceholder':'');card.dataset.index=index;card.innerHTML='<div class="sheet"><button class="preview" title="单击编辑"><img alt="页面预览"><span class="editLabel">单击编辑</span></button><button class="drag" title="单击拾取，再次单击放置">⠿ 单击拾取</button></div><div class="caption"><span></span><span></span></div>';card.querySelector('img').src=(page.thumb||src.thumbs[page.index]);card.querySelector('.caption span').textContent=String(index+1).padStart(2,'0');card.querySelector('.caption span:last-child').textContent=src.name+' · '+(page.index+1);card.querySelector('.preview').onclick=()=>{if(!state.carry)preview(page);};card.querySelector('.drag').onclick=e=>{e.stopPropagation();if(!state.carry||e.ctrlKey||e.metaKey)pick(i,index,e);else{locate(e.clientX,e.clientY);if(target)place(target.side,target.index);}};grid.append(card);watchThumbnail(card,page);});if(state.carry&&d.pages.length){const end=document.createElement('div');end.className='appendSlot';end.innerHTML='<span>＋</span><small>单击插入到最后</small>';grid.append(end);}});controls();}
async function load(file,side,handle=null){if(state.busy||state.carry)return toast('请先放下当前页面或等待处理完成');if(!file.name.toLowerCase().endsWith('.pdf'))return toast('请选择 PDF 文件');if(state.docs[side].pages.length&&!confirm('替换此侧文件？打开后将重新开始记录页面撤销历史。'))return;state.busy=true;controls();let loading=null;try{const bytes=new Uint8Array(await file.arrayBuffer());const lib=await loadEditablePDF(bytes);const fields=lib.getForm().getFields();if(fields.some(f=>!(f instanceof PDFLib.PDFSignature)))throw new Error('此文件含交互表单，请先打印为普通 PDF 后导入，以保留填写内容。');const restored=fields.length?new Map():readEditorLayers(lib);const displayBytes=restored.size?await lib.save({updateFieldAppearances:false}):bytes.slice();loading=pdfjs.getDocument({data:displayBytes,cMapUrl:assetRoot+'cmaps/',cMapPacked:true,standardFontDataUrl:assetRoot+'standard_fonts/',wasmUrl:assetRoot+'wasm/',useWorkerFetch:false,isEvalSupported:false});const pdf=await loading.promise,thumbs=Array(pdf.numPages).fill('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22420%22 height=%22594%22%3E%3Crect width=%22420%22 height=%22594%22 fill=%22white%22/%3E%3C/svg%3E');const id=uid();state.sources.set(id,{name:file.name,lib,pdf,thumbs,originalBytes:fields.length?bytes:null,signed:fields.some(f=>f instanceof PDFLib.PDFSignature&&f.acroField.dict.has(PDFLib.PDFName.of('V')))});state.history=[];state.redo=[];fileHandles[side]=handle;state.docs[side]={name:file.name,pages:thumbs.map((_,index)=>({id:uid(),source:id,index,...restored.get(index)}))};state.savedContent[side]=documentContent(state.docs[side]);scheduleCleanup();toast('已导入 '+pdf.numPages+' 页');}catch(e){if(loading)loading.destroy();toast('导入失败：'+e.message);}finally{state.busy=false;draw();if(!multiFileMode&&state.docs[side].pages.length){activeSide=side;await preview(state.docs[side].pages[0]);}syncDocumentTabs();}}
function pick(side,index,e){const page=state.docs[side].pages[index];if(state.carry?.pendingIds.includes(page.id))return;const before=state.carry?.before||layoutSnapshot();if(state.carry){state.carry.pages.push(page);state.carry.pendingIds.push(page.id);}else state.carry={page,pages:[page],pendingIds:[page.id],before,copied:false};$('#ghost img').src=page.thumb||state.sources.get(page.source).thumbs[page.index];moveGhost(e.clientX,e.clientY);draw();}
function moveGhost(x,y){mouse={x,y};$('#ghost').style.left=Math.min(x+17,innerWidth-125)+'px';$('#ghost').style.top=Math.min(y+16,innerHeight-185)+'px';}
function locate(x,y){target=null;$('#indicator').style.display='none';if(!state.carry)return;const hit=document.elementFromPoint(x,y),grid=hit?.closest('.grid');if(!grid)return;const append=hit.closest('.appendSlot');if(append){const side=Number(grid.closest('.panel').dataset.side),r=append.getBoundingClientRect();target={side,index:state.docs[side].pages.length};Object.assign($('#indicator').style,{display:'block',left:(r.left-8)+'px',top:r.top+'px',height:r.height+'px'});return;}const side=Number(grid.closest('.panel').dataset.side),cards=[...grid.querySelectorAll('.card')],box=grid.getBoundingClientRect();let chosen,idx=0,left=box.left+box.width/2,top=box.top+20,height=100,best=Infinity;for(const card of cards){const r=card.getBoundingClientRect(),cy=(r.top+r.bottom)/2,dist=Math.abs(y-cy)*3+Math.max(r.left-x,0,x-r.right);if(dist<best){best=dist;chosen={r,index:Number(card.dataset.index)};}}if(chosen){const {r,index}=chosen,after=x>(r.left+r.right)/2;idx=index+(after?1:0);left=after?r.right+8:r.left-10;top=r.top;height=r.height-20;if(y>cards[cards.length-1].getBoundingClientRect().bottom){const r=cards[cards.length-1].getBoundingClientRect();idx=cards.length;left=r.right+8;top=r.top;height=r.height-20;}}target={side,index:idx};Object.assign($('#indicator').style,{display:'block',left:left+'px',top:top+'px',height:height+'px'});}
document.addEventListener('pointermove',e=>{if(state.carry){moveGhost(e.clientX,e.clientY);locate(e.clientX,e.clientY);}});
window.addEventListener('scroll',()=>{if(state.carry)locate(mouse.x,mouse.y);},{passive:true});
function place(side,index){const c=state.carry;history(c.before);const removedBefore=state.docs[side].pages.slice(0,index).filter(p=>c.pendingIds.includes(p.id)).length;for(const d of state.docs)d.pages=d.pages.filter(p=>!c.pendingIds.includes(p.id));state.docs[side].pages.splice(index-removedBefore,0,...c.pages);if(!state.docs[side].name)state.docs[side].name='新建文件.pdf';state.carry=null;draw();toast('页面已插入');}
$('#copy').onclick=()=>{const c=state.carry;if(!c)return;c.pendingIds=[];c.pages=c.pages.map(page=>({...structuredClone(page),id:uid()}));c.page=c.pages[0];c.copied=true;draw();toast('原页已归位 · 继续携带 '+c.pages.length+' 页副本');};
$('#trash').onclick=()=>{if(!state.carry)return;const c=state.carry;history(c.before);for(const d of state.docs)d.pages=d.pages.filter(p=>!c.pendingIds.includes(p.id));state.carry=null;draw();toast(c.copied?'已丢弃副本，原页保留':'页面已删除，可撤销');};
function cancel(){if(!state.carry)return;state.docs=state.carry.before;state.carry=null;draw();toast('已取消，页面已归位');}
$('#undo').onclick=()=>{if(state.busy)return;if(state.carry)return cancel();if(state.history.length){restoreHistory(state.history,state.redo);toast('已撤销上一步');}};
const catImages=Promise.all(catFrames.map(frame=>new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=frame.data;})));
$('#saving').addEventListener('cancel',e=>e.preventDefault());
async function playSavingCat(){const images=await catImages,canvas=$('#savingCat'),ctx=canvas.getContext('2d');let index=0;for(const frame of catFrames){ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(images[index++],0,0);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await new Promise(resolve=>setTimeout(resolve,frame.duration));}await new Promise(resolve=>setTimeout(resolve,800));}
async function save(side){if(hasSignedSource(side)){activeSide=side;return saveAppFile(true);}if(state.busy||state.carry)return;state.busy=true;controls();$('#savingTitle').textContent='正在保存 PDF';$('#savingText').textContent='正在生成文件，请稍候…';$('#saving').showModal();const animation=playSavingCat().catch(()=>{});try{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const doc=await PDFLib.PDFDocument.create();for(const page of state.docs[side].pages){const [copy]=await doc.copyPages(state.sources.get(page.source).lib,[page.index]);doc.addPage(copy);await exportAnnotations(doc,copy,page);await exportOcrText(doc,copy,page);copy.setRotation(PDFLib.degrees((copy.getRotation().angle+(page.rotation||0))%360));await new Promise(resolve=>setTimeout(resolve,0));}const bytes=await doc.save(),url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),a=document.createElement('a');a.href=url;a.download=state.docs[side].name.replace(/\.pdf$/i,'')+'_已编辑.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);const message='已生成 '+state.docs[side].pages.length+' 页 PDF，请查看浏览器下载';$('#savingTitle').textContent='PDF 已生成';$('#savingText').textContent=message;await animation;toast(message);}catch(e){await animation;toast('保存失败：'+e.message);}finally{$('#saving').close();state.busy=false;controls();}}
async function preview(page){continuousJump=true;continuousKey='';modalPage=page;selected=-1;zoom=1;setTool('select');if(!$('#modal').open)$('#modal').showModal();activeSide=state.docs.findIndex(d=>d.pages.includes(page));showCtrlBadge();syncPageNav();await renderLarge();}
async function renderLarge(anchor=null){const token=++modalSerial;if(renderTask){renderTask.cancel();try{await renderTask.promise;}catch{}renderTask=null;}const source=state.sources.get(modalPage.source);$('#modalTitle').textContent=source.name+' · 第 '+(modalPage.index+1)+' 页';$('#zoomLabel').textContent=Math.round(zoom*100)+'%';$('#zoomSlider').value=Math.round(zoom*100);const page=await source.pdf.getPage(modalPage.index+1);if(token!==modalSerial||!$('#modal').open)return;const base=page.getViewport({scale:1}),scale=$('.viewer').clientHeight/base.height*zoom;const cssWidth=base.width*scale,cssHeight=base.height*scale,dpr=Math.min(Math.max(devicePixelRatio||1,2),3,Math.sqrt(24000000/(cssWidth*cssHeight)),8192/Math.max(cssWidth,cssHeight)),viewport=page.getViewport({scale:scale*dpr}),canvas=$('#large');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.width=cssWidth+'px';canvas.style.height=cssHeight+'px';prepareContinuousPages();renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport});try{await renderTask.promise;if(token===modalSerial){setupInk(base);positionZoom(anchor);await renderSelectableText(modalPage,continuousSlots.get(modalPage.id));}}catch(e){if(e.name!=='RenderingCancelledException')toast('预览失败：'+e.message);}}
$('#plus').onclick=()=>changeZoom(zoom+.25);$('#minus').onclick=()=>changeZoom(zoom-.25);$('#close').onclick=()=>{commitText();$('#modal').close();};$('#modal').addEventListener('close',()=>{commitText();++modalSerial;renderTask?.cancel();updateThumbnail();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.carry)cancel();if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())&&!$('#modal').open){e.preventDefault();$(e.shiftKey||e.key.toLowerCase()==='y'?'#redo':'#undo').click();}});
window.addEventListener('beforeunload',e=>{commitText();if(state.busy||state.carry||hasUnsaved()||documentTabs.some(t=>t.id!==activeDocumentTab&&t.saved&&hasUnsaved(t.saved.docs,t.saved.savedContent))){e.preventDefault();e.returnValue='';}});
let tool='select',selected=-1,gesture=null,pageSize={width:1,height:1};
$('#annotationTools').innerHTML=`<button data-tool="select">选择 / 移动</button><button data-tool="text">添加文本框</button><button data-tool="highlight">高亮笔</button><label>简单形状 <select id="shape"><option value="rect">矩形</option><option value="ellipse">圆圈</option><option value="triangle">三角形</option></select></label><button data-tool="shape">绘制形状</button><button id="inkUndo">撤销标注</button><button id="inkDelete">删除选中</button><span id="textOptions"><label>字体 <select id="font"><option value="Microsoft YaHei">微软雅黑</option><option value="SimSun">宋体</option><option value="SimHei">黑体</option><option value="KaiTi">楷体</option><option value="Arial">Arial</option><option value="Times New Roman">Times New Roman</option><option value="Courier New">Courier New</option></select></label><label>字号 <input id="fontSize" type="number" min="8" max="144" value="20"></label><label>加粗<input id="bold" type="checkbox"></label><label>文字 <input id="textColor" type="color" value="#20332e"></label><textarea id="textValue" placeholder="输入文字（支持换行）">请输入文字</textarea></span><span id="highlightOptions"><label class="alphaRow">透明度<span class="alphaSlider"><output id="penAlphaValue">68%</output><input id="penAlpha" type="range" min="0" max="100" value="68" aria-label="高亮笔透明度"></span></label><label>线条 <select id="penMode"><option value="curve">曲线</option><option value="line" selected>直线</option></select></label><label>笔头 <select id="penTip"><option value="round">圆形绘画</option><option value="square">方形绘画</option></select></label><label>颜色 <input id="highlightColor" type="color" value="#ffe600"></label><label>粗细 <input id="penWidth" type="number" min="2" max="80" value="18"></label></span><span id="shapeOptions"><label>边框 <input id="strokeColor" type="color" value="#e54b4b"></label><label>无边框<input id="noStroke" type="checkbox"></label><label>填充 <input id="fillColor" type="color" value="#ffdc83"></label><label>无填充<input id="noFill" type="checkbox" checked></label><label>边框粗细 <input id="strokeWidth" type="number" min="1" max="30" value="2"></label></span><div id="toolHint"></div>`;
function setTool(value){tool=value;document.body.dataset.pdfTool=value;for(const b of document.querySelectorAll('[data-tool]'))b.classList.toggle('active',b.dataset.tool===value);const kind=value==='select'?(inlineEdit?.annotation?.type||modalPage?.annotations?.[selected]?.type):value;$('#textOptions').hidden=kind!=='text';$('#highlightOptions').hidden=kind!=='highlight';if($('#signatureOptions'))$('#signatureOptions').hidden=kind!=='signature';$('#shapeOptions').hidden=!['shape','rect','ellipse','triangle'].includes(kind);
const optionsPanel=$('#annotationTools .optionRow');
if(optionsPanel) optionsPanel.hidden=!optionsPanel.querySelector('span[id$=Options]:not([hidden])');$('#toolHint').textContent=value==='text'?'点击页面放置文本框并直接输入；单击已有文字即可编辑。':value==='highlight'?'按住鼠标涂画；高亮笔半透明，不遮住原文。':value==='shape'?'在页面按住并拖出形状。':'点击标注进行选择，拖动可移动；选中后可调整样式或删除；Ctrl+C 复制，Ctrl+V 粘贴。';updateToolCursor();}

function saveInkHistory(){history(snapshot());}
function clampValue(id,min,max){return Math.max(min,Math.min(max,Number($(id).value)||min));}
function styleFor(type){if(type==='text')return {text:$('#textValue').value,font:$('#font').value,size:clampValue('#fontSize',8,144),bold:$('#bold').checked,color:$('#textColor').value};if(type==='highlight')return {color:$('#highlightColor').value,width:clampValue('#penWidth',2,80),mode:$('#penMode').value,tip:$('#penTip').value,opacity:1-clampValue('#penAlpha',0,100)/100};return {stroke:$('#noStroke').checked?null:$('#strokeColor').value,fill:$('#noFill').checked?null:$('#fillColor').value,width:clampValue('#strokeWidth',1,30)};}
function drawMarks(ctx,marks,w,h){ctx.save();ctx.scale(w/pageSize.width,h/pageSize.height);for(const a of marks||[]){ctx.save();if(a.type==='text'){ctx.fillStyle=a.color;ctx.font=`${a.bold?'bold ':''}${a.size}px "${a.font}"`;ctx.textBaseline='alphabetic';const metrics=ctx.measureText('Hg国'),ascent=metrics.fontBoundingBoxAscent??a.size*.9,descent=metrics.fontBoundingBoxDescent??a.size*.25,baseline=(a.size*1.3-ascent-descent)/2+ascent;ctx.beginPath();ctx.rect(a.x,a.y,a.w||10000,a.h||10000);ctx.clip();textLines(a,ctx).forEach((line,i)=>ctx.fillText(line,a.x,a.y+baseline+i*a.size*1.3));}else if(a.type==='signature'){drawSignature(ctx,a);}else if(a.type==='highlight'){ctx.globalAlpha=a.opacity??.32;ctx.strokeStyle=a.color;ctx.lineWidth=a.width;ctx.lineCap=a.tip==='square'?'square':'round';ctx.lineJoin=a.tip==='square'?'miter':'round';ctx.beginPath();(a.mode==='line'&&a.points.length>1?[a.points[0],a.points[a.points.length-1]]:a.points).forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));if(a.points.length===1)ctx.lineTo(a.points[0].x+.1,a.points[0].y);ctx.stroke();}else{ctx.strokeStyle=a.stroke;ctx.lineWidth=a.width;ctx.beginPath();if(a.type==='ellipse')ctx.ellipse(a.x+a.w/2,a.y+a.h/2,Math.abs(a.w/2),Math.abs(a.h/2),0,0,Math.PI*2);else if(a.type==='triangle'){ctx.moveTo(a.x+a.w/2,a.y);ctx.lineTo(a.x+a.w,a.y+a.h);ctx.lineTo(a.x,a.y+a.h);ctx.closePath();}else ctx.rect(a.x,a.y,a.w,a.h);if(a.fill){ctx.fillStyle=a.fill;ctx.fill();}if(a.stroke)ctx.stroke();}ctx.restore();}ctx.restore();}
function bounds(a){if(a.type==='text'){const c=$('#ink').getContext('2d');c.font=`${a.bold?'bold ':''}${a.size}px "${a.font}"`;return {x:a.x,y:a.y,w:a.w||Math.max(20,...a.text.split('\n').map(t=>c.measureText(t).width)),h:a.h||a.text.split('\n').length*a.size*1.3};}if(a.type==='highlight'){const xs=a.points.map(p=>p.x),ys=a.points.map(p=>p.y);return {x:Math.min(...xs)-a.width/2,y:Math.min(...ys)-a.width/2,w:Math.max(...xs)-Math.min(...xs)+a.width,h:Math.max(...ys)-Math.min(...ys)+a.width};}return a;}
function setupInk(base){pageSize={width:base.width,height:base.height};const c=$('#ink'),b=$('#large');c.width=b.width;c.height=b.height;c.style.width=b.style.width;c.style.height=b.style.height;$('#pageStage').style.width=b.style.width;$('#pageStage').style.height=b.style.height;paintInk();syncInkButtons();updateToolCursor();}
function paintInk(){const c=$('#ink'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);syncTextDisplay();if(selected<0)multiSelected.clear();const visibleSelection=multiSelected.size?[...multiSelected]:[selected];for(const index of visibleSelection){if(inlineEdit&&index===inlineEdit.index)continue;if(!modalPage?.annotations?.[index])continue;const a=bounds(inlineEdit&&index===inlineEdit.index?inlineEdit.annotation:modalPage.annotations[index]),s=c.width/pageSize.width;ctx.save();ctx.strokeStyle='#287cdd';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.strokeRect(a.x*s-3,a.y*s-3,a.w*s+6,a.h*s+6);if(['rect','ellipse','triangle','signature'].includes(modalPage.annotations[index].type)){ctx.setLineDash([]);ctx.fillStyle='white';for(const [hx,hy] of [[0,0],[.5,0],[1,0],[0,.5],[1,.5],[0,1],[.5,1],[1,1]]){ctx.fillRect((a.x+a.w*hx)*s-4,(a.y+a.h*hy)*s-4,8,8);ctx.strokeRect((a.x+a.w*hx)*s-4,(a.y+a.h*hy)*s-4,8,8);}}ctx.restore();}}
function pos(e){const r=$('#ink').getBoundingClientRect(),u=(e.clientX-r.left)/r.width,v=(e.clientY-r.top)/r.height,angle=modalPage?.rotation||0,point=angle===90?{x:v,y:1-u}:angle===180?{x:1-u,y:1-v}:angle===270?{x:1-v,y:u}:{x:u,y:v};return {x:Math.max(0,Math.min(pageSize.width,point.x*pageSize.width)),y:Math.max(0,Math.min(pageSize.height,point.y*pageSize.height))};}
function syncStyle(a){if(a.type==='text'){$('#textValue').value=a.text;$('#font').value=a.font;$('#fontSize').value=a.size;$('#bold').checked=a.bold;$('#textColor').value=a.color;}else if(a.type==='highlight'){$('#highlightColor').value=a.color;$('#penWidth').value=a.width;$('#penMode').value=a.mode||'curve';$('#penTip').value=a.tip||'round';$('#penAlpha').value=Math.round((1-(a.opacity??.32))*100);$('#penAlphaValue').textContent=$('#penAlpha').value+'%';}else if(a.type==='signature'){return;}else{$('#strokeColor').value=a.stroke||'#e54b4b';$('#noStroke').checked=!a.stroke;$('#fillColor').value=a.fill||'#ffdc83';$('#noFill').checked=!a.fill;$('#strokeWidth').value=a.width;$('#shape').value=a.type;}for(const row of document.querySelectorAll('.widthPresets'))row.sync?.();}
let inlineEdit=null;const inkHistories=new Map();
const icons={select:'<path d="m5 3 14 9-7 1-3 7z"/>',text:'<path d="M4 5h16M12 5v15M8 20h8"/>',highlight:'<path d="m7 15 10-10a1.8 1.8 0 0 1 2.6 0l.4.4a1.8 1.8 0 0 1 0 2.6L10 18zM7 15l3 3-3 2H4v-3z"/><path d="M3 22h15" stroke-width="2.5"/>',shape:'<rect x="3" y="3" width="12" height="12" rx="2"/><circle cx="16" cy="16" r="5"/>',undo:'<path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12"/>',redo:'<path d="m16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12"/>',trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'};
function iconButton(button,key,label){button.innerHTML=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`;button.classList.add('iconAction');button.setAttribute('aria-label',label);button.dataset.tip=label;}
const bar=document.createElement('div');bar.className='iconRow';const options=document.createElement('div');options.className='optionRow';const tools=$('#annotationTools');
for(const [key,label] of [['select','选择 / 移动'],['text','添加文本框'],['highlight','高亮笔'],['shape','简单形状']]){const b=$(`[data-tool="${key}"]`);iconButton(b,key,label);bar.append(b);b.onclick=()=>{commitText();selected=-1;setTool(key);paintInk();};}
for(const [id,key,label] of [['inkUndo','undo','撤销 · Ctrl+Z'],['inkRedo','redo','重做 · Ctrl+Shift+Z / Ctrl+Y'],['inkDelete','trash','删除选中']]){let b=$('#'+id);if(!b){b=document.createElement('button');b.id=id;}iconButton(b,key,label);bar.append(b);}
const shapeLabel=$('#shape').parentElement;$('#shapeOptions').prepend(shapeLabel);$('#textValue').hidden=true;
for(const id of ['textOptions','highlightOptions','shapeOptions'])options.append($('#'+id));const hint=$('#toolHint');tools.replaceChildren(bar,options,hint);
$('#shape').onchange=()=>{commitText();if(selected>=0&&['rect','ellipse','triangle'].includes(modalPage.annotations[selected].type)){const before=structuredClone(modalPage.annotations);modalPage.annotations[selected].type=$('#shape').value;recordInk(before);paintInk();}else setTool('shape');};
const editor=document.createElement('textarea');editor.id='inlineText';editor.placeholder='输入文字';editor.spellcheck=false;editor.hidden=true;editor.setAttribute('aria-label','页面文本框');$('#pageStage').append(editor);
function inkStack(){if(!inkHistories.has(modalPage.id))inkHistories.set(modalPage.id,{undo:[],redo:[]});return inkHistories.get(modalPage.id);}
function recordInk(before){if(JSON.stringify(before)===JSON.stringify(modalPage.annotations||[]))return;const h=inkStack();h.undo.push(before);h.redo=[];if(h.undo.length>100)h.undo.shift();state.dirty=true;syncInkButtons();}
function syncInkButtons(){if(!modalPage)return;const h=inkStack();$('#inkUndo').disabled=!h.undo.length&&!inlineEdit;$('#inkRedo').disabled=!h.redo.length;$('#inkDelete').disabled=selected<0;}
function beginText(index,p){commitText();const a=index>=0?modalPage.annotations[index]:newTextAt(p);inlineEdit={index,annotation:structuredClone(a)};selected=index;syncStyle(a);setTool('select');editor.value=a.text;editor.hidden=false;sizeEditor();paintInk();editor.focus();editor.setSelectionRange(editor.value.length,editor.value.length);syncInkButtons();}
function layoutText(node,a){const s=parseFloat($('#ink').style.width)/pageSize.width;a.w??=Math.min(300,pageSize.width-a.x);a.h??=a.size*1.3;Object.assign(node.style,{boxSizing:'border-box',left:a.x*s+'px',top:a.y*s+'px',fontFamily:'"'+a.font+'"',fontSize:a.size*s+'px',fontWeight:a.bold?'700':'400',color:a.color,lineHeight:'1.3',width:a.w*s+'px',height:a.h*s+'px',overflow:'auto'});}
function sizeEditor(){if(!inlineEdit)return;growTextBox(inlineEdit.annotation);layoutText(editor,inlineEdit.annotation);syncResizeHandles();}
function textLines(a,ctx){const lines=[];for(const para of a.text.split('\n')){let line='';for(const char of para){if(line&&a.w&&ctx.measureText(line+char).width>a.w){lines.push(line);line=char;}else line+=char;}lines.push(line);}return lines;}
editor.oninput=()=>{if(inlineEdit)inlineEdit.annotation.text=editor.value;sizeEditor();}; // Commit only on explicit outside clicks or actions; native font/color pickers may blur the editor.
for(const control of document.querySelectorAll('#textOptions input,#textOptions select'))control.addEventListener('input',()=>{if(!inlineEdit)return;const text=inlineEdit.annotation.text;Object.assign(inlineEdit.annotation,styleFor('text'),{text});sizeEditor();});
function commitText(){if(!inlineEdit)return;const edit=inlineEdit;inlineEdit=null;editor.hidden=true;const before=structuredClone(modalPage.annotations||[]);modalPage.annotations??=[];edit.annotation.text=editor.value;if(edit.index<0){modalPage.annotations.push(edit.annotation);selected=modalPage.annotations.length-1;}else{modalPage.annotations[edit.index]=edit.annotation;selected=edit.index;}recordInk(before);paintInk();syncInkButtons();}
function travelInk(redo){commitText();const h=inkStack(),from=redo?h.redo:h.undo,to=redo?h.undo:h.redo;if(!from.length)return;if(from.at(-1)?.rotationEntry){to.push({rotationEntry:true,rotation:modalPage.rotation||0});modalPage.rotation=from.pop().rotation;selected=-1;multiSelected.clear();continuousJump=true;for(const slot of continuousSlots.values())delete slot.querySelector('.pagePreview').dataset.ready;renderLarge().then(()=>{updateThumbnail();syncInkButtons();});return;}to.push(structuredClone(modalPage.annotations||[]));modalPage.annotations=from.pop();selected=-1;gesture=null;state.dirty=true;paintInk();syncInkButtons();}
$('#inkUndo').onclick=()=>travelInk(false);$('#inkRedo').onclick=()=>travelInk(true);
$('#inkDelete').onclick=deleteSelection;
function hitInk(p){for(let i=(modalPage.annotations||[]).length-1;i>=0;i--){const mark=modalPage.annotations[i];if(mark.type==='text'){if(hitText(mark,p))return i;continue;}const b=bounds(mark);if(p.x>=b.x-5&&p.x<=b.x+b.w+5&&p.y>=b.y-5&&p.y<=b.y+b.h+5)return i;}return -1;}
$('#ink').onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();commitText();const p=pos(e);modalPage.annotations??=[];const resizeEdge=tool==='select'?shapeEdge(p):'',hit=resizeEdge?selected:hitInk(p);if(tool==='text'){beginText(-1,p);return;}if(tool==='signature'){placeSignature(p);return;}const before=structuredClone(modalPage.annotations);if(tool==='select'){if(hit<0||!multiSelected.has(hit)){multiSelected.clear();if(hit>=0)groupMembers(hit).forEach(i=>multiSelected.add(i));}selected=hit;if(selected>=0){syncStyle(modalPage.annotations[selected]);gesture={start:p,original:structuredClone(modalPage.annotations[selected]),move:true,before,moved:false,resizeEdge:multiSelected.size>1?'':resizeEdge,indices:multiSelected.size?[...multiSelected]:[selected]};}setTool('select');}else{const type=tool==='shape'?$('#shape').value:tool,a={type,...styleFor(type),x:p.x,y:p.y};if(type==='highlight')a.points=[p];else{a.w=0;a.h=0;}modalPage.annotations.push(a);selected=modalPage.annotations.length-1;gesture={start:p,before};}$('#ink').setPointerCapture(e.pointerId);paintInk();syncInkButtons();};
$('#ink').onpointermove=e=>{if(!gesture)return;const p=pos(e),a=modalPage.annotations[selected];if(gesture.move){const dx=p.x-gesture.start.x,dy=p.y-gesture.start.y,o=gesture.original;if(Math.abs(dx)+Math.abs(dy)<2&&!gesture.moved)return;gesture.moved=true;if(gesture.resizeEdge){let l=o.x,t=o.y,r=o.x+o.w,b=o.y+o.h;const edge=gesture.resizeEdge;if(edge.includes('w'))l=Math.max(0,Math.min(r-5,o.x+dx));if(edge.includes('e'))r=Math.min(pageSize.width,Math.max(l+5,o.x+o.w+dx));if(edge.includes('n'))t=Math.max(0,Math.min(b-5,o.y+dy));if(edge.includes('s'))b=Math.min(pageSize.height,Math.max(t+5,o.y+o.h+dy));Object.assign(a,{x:l,y:t,w:r-l,h:b-t});}else{for(const i of gesture.indices){const item=modalPage.annotations[i],original=gesture.before[i];item.x=original.x+dx;item.y=original.y+dy;if(item.points)item.points=original.points.map(q=>({x:q.x+dx,y:q.y+dy}));}}if(a.points)a.points=o.points.map(q=>({x:q.x+dx,y:q.y+dy}));}else if(a.type==='highlight'){if(a.mode==='line')a.points=[gesture.start,p];else a.points.push(p);}else{a.x=Math.min(p.x,gesture.start.x);a.y=Math.min(p.y,gesture.start.y);a.w=Math.abs(p.x-gesture.start.x);a.h=Math.abs(p.y-gesture.start.y);}paintInk();};
function finishInk(){if(!gesture)return;const g=gesture,a=modalPage.annotations[selected];gesture=null;if(g.move&&!g.moved&&a.type==='text'&&multiSelected.size<=1&&!a.groupId){beginText(selected);return;}if(!g.move&&a.type!=='highlight'&&(a.w<2||a.h<2)){modalPage.annotations.splice(selected,1);selected=-1;}recordInk(g.before);if(['rect','ellipse','triangle'].includes(a.type))setTool('select');paintInk();syncInkButtons();}
$('#ink').onpointerup=finishInk;$('#ink').onpointercancel=finishInk;
for(const input of document.querySelectorAll('#textOptions input,#textOptions select,#highlightOptions input,#highlightOptions select,#shapeOptions input'))input.onchange=()=>{if(inlineEdit){const text=inlineEdit.annotation.text;Object.assign(inlineEdit.annotation,styleFor('text'),{text});sizeEditor();return;}if(selected<0)return;const before=structuredClone(modalPage.annotations),a=modalPage.annotations[selected],text=a.text;Object.assign(a,styleFor(a.type));if(a.type==='text'){a.text=text;growTextBox(a);}recordInk(before);paintInk();};
document.addEventListener('keydown',e=>{if(!$('#modal').open||$('#signatureDialog')?.open||e.isComposing)return;if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();e.stopImmediatePropagation();travelInk(e.key.toLowerCase()==='y'||e.shiftKey);}if(e.key==='Escape'&&inlineEdit){e.preventDefault();commitText();selected=-1;multiSelected.clear();setTool('select');paintInk();syncInkButtons();}},{capture:true});

function updateThumbnail(){if(!modalPage)return;const c=document.createElement('canvas');c.width=$('#large').width;c.height=$('#large').height;const ctx=c.getContext('2d');ctx.drawImage($('#large'),0,0);drawMarks(ctx,modalPage.annotations,c.width,c.height);const small=document.createElement('canvas');small.width=420;small.height=Math.round(420*c.height/c.width);const rotated=document.createElement('canvas');copyRotatedCanvas(c,rotated,modalPage.rotation||0);small.height=Math.round(420*rotated.height/rotated.width);small.getContext('2d').drawImage(rotated,0,0,small.width,small.height);modalPage.thumb=small.toDataURL('image/jpeg',.88);draw();}
async function exportAnnotations(doc,page,model){
  if(!model.annotations?.length)return;
  const editable=model.annotations.filter(a=>a.type==='text'&&a.text);
  const permanent=model.annotations.filter(a=>a.type!=='text');
  if(permanent.length)await drawExportLayer(doc,page,{...model,annotations:permanent});
  if(!editable.length)return;
  const name=PDFLib.PDFName.of('LocalPDFTextV1');
  const stream=page.getContentStream(false);
  const data={rotation:model.rotation||0,annotations:editable};
  stream.dict.set(name,PDFLib.PDFHexString.fromText(JSON.stringify(data)));
  await drawExportLayer(doc,page,{...model,annotations:editable});
}
function readEditorLayers(lib){
  const restored=new Map(),tag=PDFLib.PDFName.of('LocalPDFTextV1');
  for(const [index,page] of lib.getPages().entries()){
    const contents=page.node.Contents();
    if(!(contents instanceof PDFLib.PDFArray))continue;
    const remove=[];
    let metadata;
    for(let i=0;i<contents.size();i++){
      const marker=contents.lookup(i)?.dict?.get(tag);
      if(!marker)continue;
      remove.push(i);
      if(marker instanceof PDFLib.PDFHexString){
        try{metadata=JSON.parse(marker.decodeText());}catch{metadata=null;break;}
      }
    }
    if(!metadata||![0,90,180,270].includes(metadata.rotation)||!Array.isArray(metadata.annotations))continue;
    if(!metadata.annotations.every(a=>a?.type==='text'&&typeof a.text==='string'&&typeof a.font==='string'&&typeof a.color==='string'&&[a.x,a.y,a.size,a.w,a.h].every(Number.isFinite)&&a.size>0))continue;
    for(const i of remove.reverse()){
      const imageKey=contents.lookup(i).dict.get(PDFLib.PDFName.of('LocalPDFTextImage'));
      if(imageKey instanceof PDFLib.PDFName){
        const resources=page.node.Resources()?.lookup(PDFLib.PDFName.of('XObject'));
        if(resources instanceof PDFLib.PDFDict)resources.delete(imageKey);
      }
      contents.remove(i);
    }
    page.setRotation(PDFLib.degrees((page.getRotation().angle-metadata.rotation+360)%360));
    restored.set(index,metadata);
  }
  return restored;
}
async function drawExportLayer(doc,page,model){const source=state.sources.get(model.source),original=await source.pdf.getPage(model.index+1),v=original.getViewport({scale:1}),old=pageSize;pageSize={width:v.width,height:v.height};const c=document.createElement('canvas'),scale=Math.min(3,6000/Math.max(v.width,v.height));c.width=Math.ceil(v.width*scale);c.height=Math.ceil(v.height*scale);drawMarks(c.getContext('2d'),model.annotations,c.width,c.height);pageSize=old;const image=await doc.embedPng(c.toDataURL('image/png')),r=((page.getRotation().angle%360)+360)%360,b=page.getCropBox();page.drawImage(image,{x:b.x+(r===90||r===180?b.width:0),y:b.y+(r===180||r===270?b.height:0),width:r===90||r===270?b.height:b.width,height:r===90||r===270?b.width:b.height,rotate:PDFLib.degrees(r)});if(model.annotations[0].type==='text'){
    const objects=page.node.normalizedEntries().XObject;
    const key=objects.entries().find(([,ref])=>ref===image.ref)?.[0];
    if(key)page.getContentStream().dict.set(PDFLib.PDFName.of('LocalPDFTextImage'),key);
    await exportAnnotationText(doc,page,model);
  }
}
let textDrag=null;
function textRegion(e){const p=pos(e),a0=inlineEdit.annotation,sc=parseFloat($('#ink').style.width)/pageSize.width,r={width:a0.w*sc,height:a0.h*sc},x=(p.x-a0.x)*sc,y=(p.y-a0.y)*sc,b=6;let edge=(y<b?'n':y>r.height-b?'s':'')+(x<b?'w':x>r.width-b?'e':'');if(edge)return edge;const a=inlineEdit.annotation,scale=r.width/a.w,ctx=$('#ink').getContext('2d');ctx.font=`${a.bold?'bold ':''}${a.size}px "${a.font}"`;const lines=textLines({...a,text:editor.value||'输入文字'},ctx),row=Math.floor((y+editor.scrollTop)/(a.size*scale*1.3));return row>=0&&row<lines.length&&x<=ctx.measureText(lines[row]).width*scale+10?'text':'move';}
function regionCursor(region){return region==='text'?'text':region==='move'?'move':region+'-resize';}
editor.addEventListener('pointerdown',e=>{if(e.button!==0||!inlineEdit)return;const region=textRegion(e);editor.style.cursor=regionCursor(region);if(region==='text')return;e.preventDefault();inlineEdit.annotation.text=editor.value;textDrag={id:e.pointerId,x:e.clientX,y:e.clientY,original:structuredClone(inlineEdit.annotation),region};editor.setPointerCapture(e.pointerId);});
editor.addEventListener('pointermove',e=>{if(!inlineEdit)return;if(!textDrag){editor.style.cursor=regionCursor(textRegion(e));return;}e.preventDefault();const scale=parseFloat($('#ink').style.width)/pageSize.width,delta=rotationDelta(e.clientX-textDrag.x,e.clientY-textDrag.y),dx=delta.x/scale,dy=delta.y/scale,o=textDrag.original,a=inlineEdit.annotation,r=textDrag.region;if(r==='move'){a.x=Math.max(0,Math.min(pageSize.width-a.w,o.x+dx));a.y=Math.max(0,Math.min(pageSize.height-a.h,o.y+dy));}else{let left=o.x,top=o.y,right=o.x+o.w,bottom=o.y+o.h;if(r.includes('w'))left=Math.max(0,Math.min(right-40,o.x+dx));if(r.includes('e'))right=Math.min(pageSize.width,Math.max(left+40,o.x+o.w+dx));if(r.includes('n'))top=Math.max(0,Math.min(bottom-24,o.y+dy));if(r.includes('s'))bottom=Math.min(pageSize.height,Math.max(top+24,o.y+o.h+dy));Object.assign(a,{x:left,y:top,w:right-left,h:bottom-top});}sizeEditor();paintInk();});
editor.addEventListener('pointerup',()=>{textDrag=null;});editor.addEventListener('pointercancel',()=>{textDrag=null;});

$('.viewer').addEventListener('pointerdown',e=>{if(isViewerScrollbar(e))return;if(e.target.closest('#pageStage'))return;commitText();selected=-1;setTool('select');paintInk();syncInkButtons();});

const toolCursor=document.createElement('div');toolCursor.id='toolCursor';toolCursor.setAttribute('aria-hidden','true');toolCursor.style.cssText='position:fixed;pointer-events:none;z-index:1000;display:none;box-sizing:border-box;';$('#modal').append(toolCursor);let cursorPoint=null;
function updateToolCursor(){const canvas=$('#ink'),custom=tool==='text'||tool==='highlight';canvas.style.cursor=custom?'none':tool==='shape'?'crosshair':selectionCursor();if(!cursorPoint||!custom||!$('#modal').open||document.elementFromPoint(cursorPoint.x,cursorPoint.y)!==canvas){toolCursor.style.display='none';return;}const {x,y}=cursorPoint;toolCursor.style.display='block';if(tool==='text'){const a=newTextAt(pos({clientX:x,clientY:y})),r=canvas.getBoundingClientRect(),scale=parseFloat(canvas.style.width)/pageSize.width,screen=pageScreenPoint(a.x,a.y);Object.assign(toolCursor.style,{transformOrigin:'0 0',transform:'rotate('+(modalPage.rotation||0)+'deg)',left:screen.x+'px',top:screen.y+'px',width:a.w*scale+'px',height:a.h*scale+'px',border:'0',outline:'1.5px dashed #287cdd',outlineOffset:'0',borderRadius:'0',background:'rgba(255,255,255,.9)',color:a.color,font:(a.bold?'bold ':'normal ')+a.size*scale+'px '+JSON.stringify(a.font),lineHeight:'1.3',textAlign:'left',boxShadow:'none'});toolCursor.innerHTML='<span style="display:block;width:0;height:1em;border-left:1px solid currentColor;position:absolute;left:0;top:.15em"></span>';}else{toolCursor.style.outline='none';toolCursor.style.transform='none';const size=clampValue('#penWidth',2,80)*parseFloat(canvas.style.width)/pageSize.width,color=$('#highlightColor').value;Object.assign(toolCursor.style,{left:(x-size/2)+'px',top:(y-size/2)+'px',width:size+'px',height:size+'px',border:'1px solid '+color,borderRadius:$('#penTip').value==='round'?'50%':'0',background:color+Math.round((1-clampValue('#penAlpha',0,100)/100)*255).toString(16).padStart(2,'0'),boxShadow:'0 0 0 1px rgba(30,50,40,.25)'});toolCursor.textContent='';}}
$('#modal').addEventListener('pointermove',e=>{cursorPoint={x:e.clientX,y:e.clientY};updateToolCursor();});$('#modal').addEventListener('pointerleave',()=>{cursorPoint=null;updateToolCursor();});$('#modal').addEventListener('close',()=>{cursorPoint=null;updateToolCursor();});$('.viewer').addEventListener('scroll',updateToolCursor,{passive:true});window.addEventListener('resize',updateToolCursor);for(const id of ['penWidth','penTip','highlightColor']){$('#'+id).addEventListener('input',updateToolCursor);$('#'+id).addEventListener('change',updateToolCursor);}

const editorBody=document.createElement('div');editorBody.id='editorBody';$('#modal').append(editorBody);editorBody.append($('#annotationTools'),$('.viewer'));const zoomSurface=document.createElement('div');zoomSurface.id='zoomSurface';$('.viewer').append(zoomSurface);zoomSurface.append($('#pageStage'));const dock=document.createElement('div');dock.id='zoomDock';const slider=document.createElement('input');slider.type='range';slider.id='zoomSlider';slider.min='50';slider.max='400';slider.value='100';slider.step='5';slider.setAttribute('aria-label','缩放比例');dock.append($('#minus'),slider,$('#plus'),$('#zoomLabel'));$('#modal').append(dock);
function zoomAnchor(x,y){const v=$('.viewer'),r=v.getBoundingClientRect(),p=$('#pageStage').getBoundingClientRect();x??=r.left+v.clientWidth/2;y??=r.top+v.clientHeight/2;return {u:(x-p.left)/p.width,v:(y-p.top)/p.height,x:x-r.left,y:y-r.top};}
function positionZoom(anchor){positionContinuousPages(anchor);if(inlineEdit)sizeEditor();updateToolCursor();return;const v=$('.viewer');zoomSurface.style.padding=`${v.clientHeight/2}px ${v.clientWidth/2}px`;if(anchor){const p=$('#pageStage').getBoundingClientRect(),r=v.getBoundingClientRect();v.scrollLeft+=p.left-r.left+anchor.u*p.width-anchor.x;v.scrollTop+=p.top-r.top+anchor.v*p.height-anchor.y;}else{v.scrollLeft=$('#pageStage').offsetWidth/2;v.scrollTop=$('#pageStage').offsetHeight/2;}if(inlineEdit)sizeEditor();updateToolCursor();}
let zoomWorking=false,queuedZoom=null;
async function changeZoom(value,x,y,recenter=false){const next=Math.max(.5,Math.min(4,value));if(next===zoom&&!zoomWorking)return;const anchor=zoomAnchor(recenter?undefined:x,recenter?undefined:y);if(recenter){const ratio=zoom>1?Math.min(1,(zoom-next)/(zoom-1)):1;anchor.u+=(.5-anchor.u)*ratio;anchor.v+=(.5-anchor.v)*ratio;}queuedZoom={value:next,anchor};if(zoomWorking)return;zoomWorking=true;try{while(queuedZoom){const pending=queuedZoom;queuedZoom=null;zoom=pending.value;await renderLarge(pending.anchor);}}finally{zoomWorking=false;}}
slider.addEventListener('input',()=>changeZoom(Number(slider.value)/100));window.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();e.stopImmediatePropagation();if(!$('#modal').open||$('#signatureDialog')?.open||state.busy||!modalPage||!e.deltaY)return;const p=$('#pageStage').getBoundingClientRect(),inside=e.clientX>=p.left&&e.clientX<=p.right&&e.clientY>=p.top&&e.clientY<=p.bottom;changeZoom((queuedZoom?.value??zoom)+(e.deltaY<0?.1:-.1),inside?e.clientX:undefined,inside?e.clientY:undefined,false);},{passive:false,capture:true});

const multiSelected=new Set();
function deleteSelection(){commitText();const indices=multiSelected.size?[...multiSelected]:selected>=0?[selected]:[];if(!indices.length)return;const before=structuredClone(modalPage.annotations);for(const i of indices.sort((a,b)=>b-a))modalPage.annotations.splice(i,1);multiSelected.clear();selected=-1;recordInk(before);paintInk();syncInkButtons();setTool('select');}
function multiPointer(e){if(e.button!==0)return;if(!(e.ctrlKey||e.metaKey))return;e.preventDefault();e.stopImmediatePropagation();const previous=selected;commitText();if(!multiSelected.size&&previous>=0)multiSelected.add(previous);const hit=hitInk(pos(e));if(hit>=0){const members=groupMembers(hit);if(members.every(i=>multiSelected.has(i)))members.forEach(i=>multiSelected.delete(i));else members.forEach(i=>multiSelected.add(i));}selected=multiSelected.size?[...multiSelected].at(-1):-1;gesture=null;setTool('select');paintInk();syncInkButtons();}
$('#ink').addEventListener('pointerdown',multiPointer,{capture:true});editor.addEventListener('pointerdown',multiPointer,{capture:true});
document.addEventListener('keydown',e=>{if(!$('#modal').open||$('#signatureDialog')?.open||e.isComposing||!['Backspace','Delete'].includes(e.key))return;const target=e.target;if(target instanceof Element&&target.closest('input,textarea,select,[contenteditable="true"]'))return;e.preventDefault();deleteSelection();},{capture:true});

let viewPan=null,panSpace=false;
document.addEventListener('keydown',e=>{if(!$('#modal').open||e.code!=='Space'||e.target.closest?.('input,textarea,select'))return;e.preventDefault();panSpace=true;updateToolCursor();});document.addEventListener('keyup',e=>{if(e.code==='Space'){panSpace=false;updateToolCursor();}});window.addEventListener('blur',()=>{panSpace=false;viewPan=null;$('.viewer').classList.remove('panning');});
$('.viewer').addEventListener('pointerdown',e=>{if(isViewerScrollbar(e))return;if(tool==='select'&&!panSpace&&e.target.closest?.('.pdfTextLayer'))return;if(e.button!==0||e.ctrlKey||e.metaKey||(e.target===editor||e.target.closest?.('.resizeHandle')))return;if(e.target.closest?.('.continuousPage')&&!e.target.closest?.('#pageStage'))return;const onCanvas=e.target===$('#ink');if(!panSpace&&!(tool==='select'&&(!onCanvas||hitInk(pos(e))<0)))return;e.preventDefault();e.stopImmediatePropagation();commitText();selected=-1;multiSelected.clear();setTool('select');paintInk();syncInkButtons();const v=$('.viewer');viewPan={id:e.pointerId,x:e.clientX,y:e.clientY,left:v.scrollLeft,top:v.scrollTop};v.setPointerCapture(e.pointerId);v.classList.add('panning');toolCursor.style.display='none';},{capture:true});
$('.viewer').addEventListener('pointermove',e=>{if(!viewPan)return;e.preventDefault();const v=$('.viewer');v.scrollLeft=viewPan.left-(e.clientX-viewPan.x);v.scrollTop=viewPan.top-(e.clientY-viewPan.y);},{capture:true});
function endPan(){viewPan=null;$('.viewer').classList.remove('panning');updateToolCursor();}$('.viewer').addEventListener('pointerup',endPan);$('.viewer').addEventListener('pointercancel',endPan);$('#modal').addEventListener('close',()=>{panSpace=false;endPan();});

const textDisplay=document.createElement('div');textDisplay.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:1';$('#pageStage').append(textDisplay);
const resizeHandles=[];for(const edge of ['n','s','w','e','nw','ne','sw','se']){const handle=document.createElement('div');handle.className='resizeHandle';handle.dataset.edge=edge;handle.style.cursor=edge+'-resize';handle.hidden=true;$('#pageStage').append(handle);handle.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();editor.dispatchEvent(new PointerEvent('pointerdown',{pointerId:e.pointerId,clientX:e.clientX,clientY:e.clientY,button:0,bubbles:false}));});resizeHandles.push(handle);}
function syncResizeHandles(){for(const handle of resizeHandles){handle.hidden=!inlineEdit||editor.hidden;if(handle.hidden)continue;const a=inlineEdit.annotation,s=parseFloat($('#ink').style.width)/pageSize.width,x=a.x*s,y=a.y*s,w=a.w*s,h=a.h*s,e=handle.dataset.edge,corner=e.length===2;Object.assign(handle.style,{left:(e.includes('w')?x-6:e.includes('e')?x+w-6:x+6)+'px',top:(e.includes('n')?y-6:e.includes('s')?y+h-6:y+6)+'px',width:(corner||e==='w'||e==='e'?12:Math.max(0,w-12))+'px',height:(corner||e==='n'||e==='s'?12:Math.max(0,h-12))+'px'});}}
function syncTextDisplay(){textDisplay.replaceChildren();for(const [i,a] of (modalPage?.annotations||[]).entries()){if(inlineEdit?.index===i)continue;if(a.type!=='text'){const layer=document.createElement('canvas');layer.width=$('#ink').width;layer.height=$('#ink').height;layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';drawMarks(layer.getContext('2d'),[a],layer.width,layer.height);textDisplay.append(layer);continue;}const node=document.createElement('textarea');node.className='stableText';node.readOnly=true;node.tabIndex=-1;node.setAttribute('aria-hidden','true');node.value=a.text;layoutText(node,a);textDisplay.append(node);}syncResizeHandles();}

const historyTop=document.createElement('div');historyTop.id='historyTop';historyTop.append($('#inkUndo'),$('#inkRedo'));$('.modalbar').append(historyTop);
let pageTurning=false;for(const [id,d,label] of [['pagePrev',-1,'上一页'],['pageNext',1,'下一页']]){const b=document.createElement('button');b.id=id;b.className='pageNav';b.setAttribute('aria-label',label);b.title=label;b.innerHTML=`<svg viewBox="0 0 40 30" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="${d<0?'M6 21 20 7l14 14':'M6 9l14 14L34 9'}"/></svg>`;b.onclick=()=>turnPage(d);$('#modal').append(b);}
function pageLocation(){const doc=state.docs.find(d=>d.pages.some(p=>p.id===modalPage?.id));return {doc,index:doc?.pages.findIndex(p=>p.id===modalPage.id)??-1};}
function syncPageNav(){positionPageArrows();const {doc,index}=pageLocation();$('#pagePrev').disabled=pageTurning||!doc||index<=0;$('#pageNext').disabled=pageTurning||!doc||index>=doc.pages.length-1;}
async function turnPage(direction){if(pageTurning||zoomWorking)return;const {doc,index}=pageLocation(),next=doc?.pages[index+direction];if(!next)return;pageTurning=true;syncPageNav();try{commitText();updateThumbnail();modalPage=next;selected=-1;multiSelected.clear();gesture=null;zoom=1;setTool('select');await renderLarge();}finally{pageTurning=false;syncPageNav();}}

const commonColors=[['黑色','#111111'],['白色','#ffffff'],['灰色','#808080'],['红色','#ef4444'],['橙色','#ff9800'],['黄色','#ffe600'],['绿色','#22aa66'],['蓝色','#2684ff'],['紫色','#a855f7'],['粉色','#ff71ad']];
let opacityBefore=null;
$('#penAlpha').oninput=()=>{$('#penAlphaValue').textContent=$('#penAlpha').value+'%';const a=modalPage?.annotations?.[selected];if(a?.type==='highlight'){opacityBefore??=structuredClone(modalPage.annotations);a.opacity=1-Number($('#penAlpha').value)/100;paintInk();}updateToolCursor();};
$('#penAlpha').onchange=()=>{if(opacityBefore){recordInk(opacityBefore);opacityBefore=null;}$('#penAlphaValue').textContent=$('#penAlpha').value+'%';};


for(const [id,values] of [['penWidth',[4,8,12,18,28]],['strokeWidth',[1,2,3,5,8]]]){const input=$('#'+id),row=document.createElement('div');row.className='widthPresets';row.setAttribute('aria-label',id==='penWidth'?'高亮笔常用粗细':'边框常用粗细');function sync(){for(const b of row.children){const active=Number(b.dataset.value)===Number(input.value);b.classList.toggle('chosen',active);b.setAttribute('aria-pressed',String(active));}}values.forEach((value,i)=>{const button=document.createElement('button');button.className='widthPreset';button.dataset.value=value;button.title='粗细 '+value;button.setAttribute('aria-label','粗细 '+value);button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16" fill="none" stroke="currentColor" stroke-width="'+[1,2,3.5,5.5,8][i]+'" stroke-linecap="round"/></svg>';button.onclick=()=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));sync();updateToolCursor();};row.append(button);});input.parentElement.after(row);input.addEventListener('input',sync);input.addEventListener('change',sync);row.sync=sync;sync();}
let ctrlHeld=false;
function showCtrlBadge(){document.body.classList.toggle('ctrlPicking',ctrlHeld&&!$('#modal').open);}
document.addEventListener('pointermove',e=>{mouse={x:e.clientX,y:e.clientY};ctrlHeld=e.ctrlKey||e.metaKey;showCtrlBadge();});document.addEventListener('keydown',e=>{if(e.key==='Control'||e.key==='Meta'){ctrlHeld=true;showCtrlBadge();}});document.addEventListener('keyup',e=>{if(e.key==='Control'||e.key==='Meta'){ctrlHeld=false;showCtrlBadge();}});window.addEventListener('blur',()=>{ctrlHeld=false;showCtrlBadge();});
function renderCarryFan(){const ghost=$('#ghost');for(const e of ghost.querySelectorAll('.fanPage'))e.remove();if(!state.carry)return;const pages=state.carry.pages,count=Math.min(pages.length,5);ghost.classList.toggle('multiple',pages.length>1);for(let i=0;i<count;i++){const page=pages[i],img=document.createElement('img');img.className='fanPage';img.alt='';img.src=page.thumb||state.sources.get(page.source).thumbs[page.index];const angle=count===1?0:(i-(count-1)/2)*11;img.style.transform='rotate('+angle+'deg)';img.style.zIndex=i;ghost.insertBefore(img,ghost.firstChild);}$('#ghost span').textContent=pages.length+' 页 · 单击放置';}
const colorPopup=document.createElement('div');colorPopup.id='colorPopup';colorPopup.hidden=true;colorPopup.setAttribute('role','dialog');colorPopup.setAttribute('aria-label','选择颜色');colorPopup.innerHTML='<div id="colorSV"><i id="colorDot"></i></div><input id="colorHue" type="range" min="0" max="360" aria-label="色相"><div class="hexRow"><button id="eyedropper" title="吸取 PDF 页面颜色" aria-label="吸色笔"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 8l3 3 3.5-3.5a3.54 3.54 0 0 0-5-5L12 6z" fill="currentColor"/><path d="m11 6 7 7M12 9l-8 8-.8 3.8L7 20l8-8M3.2 20.8 2 22"/></svg></button><span id="currentColor" role="img" aria-label="当前颜色预览"></span><input id="colorHex" type="hidden"><button id="colorClose" aria-label="关闭颜色选择">×</button></div><small>常用颜色</small><div class="colorPresets"></div>';$('#modal').append(colorPopup);let colorTarget=null,pickerH=0,pickerS=1,pickerV=1;
function parsePicker(hex){const [r,g,b]=hex.match(/[a-f0-9]{2}/gi).map(x=>parseInt(x,16)/255),max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;pickerV=max;pickerS=max?d/max:0;pickerH=d?60*(max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4):0;}
function pickerHex(){const c=pickerV*pickerS,x=c*(1-Math.abs(pickerH/60%2-1)),m=pickerV-c,rgb=pickerH<60?[c,x,0]:pickerH<120?[x,c,0]:pickerH<180?[0,c,x]:pickerH<240?[0,x,c]:pickerH<300?[x,0,c]:[c,0,x];return '#'+rgb.map(n=>Math.round((n+m)*255).toString(16).padStart(2,'0')).join('');}
function paintPicker(){const hue='hsl('+pickerH+' 100% 50%)';$('#colorSV').style.background='linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,transparent),'+hue;$('#colorDot').style.left=pickerS*100+'%';$('#colorDot').style.top=(1-pickerV)*100+'%';$('#colorHue').value=pickerH;$('#colorHex').value=pickerHex();$('#currentColor').style.background=pickerHex();$('#currentColor').title='当前颜色 '+pickerHex();$('#currentColor').setAttribute('aria-label','当前颜色 '+pickerHex());}
function applyPicker(commit=false){if(!colorTarget)return;colorTarget.value=pickerHex();if(colorTarget.id==='fillColor')$('#noFill').checked=false;if(colorTarget.id==='strokeColor')$('#noStroke').checked=false;colorTarget.dispatchEvent(new Event('input',{bubbles:true}));if(commit)colorTarget.dispatchEvent(new Event('change',{bubbles:true}));}
for(const [name,color]of commonColors){const b=document.createElement('button');b.className='colorSwatch';b.style.background=color;b.title=name;b.setAttribute('aria-label',name);b.onclick=()=>{parsePicker(color);paintPicker();applyPicker(true);};colorPopup.querySelector('.colorPresets').append(b);}
for(const id of ['textColor','highlightColor','strokeColor','fillColor'])$('#'+id).addEventListener('click',e=>{e.preventDefault();colorTarget=e.currentTarget;parsePicker(colorTarget.value);paintPicker();colorPopup.hidden=false;const r=colorTarget.getBoundingClientRect();colorPopup.style.left=Math.min(r.left,innerWidth-255)+'px';colorPopup.style.top=Math.max(8,Math.min(r.bottom+6,innerHeight-colorPopup.offsetHeight-12))+'px';});
function colorPosition(e){const r=$('#colorSV').getBoundingClientRect();pickerS=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));pickerV=1-Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));paintPicker();applyPicker();}
$('#colorSV').onpointerdown=e=>{e.preventDefault();$('#colorSV').setPointerCapture(e.pointerId);colorPosition(e);};$('#colorSV').onpointermove=e=>{if(e.buttons===1)colorPosition(e);};$('#colorSV').onpointerup=()=>applyPicker(true);$('#colorHue').oninput=()=>{pickerH=Number($('#colorHue').value);paintPicker();applyPicker();};$('#colorHue').onchange=()=>applyPicker(true);$('#colorHex').onchange=()=>{let value=$('#colorHex').value;if(/^[0-9a-f]{6}$/i.test(value))value='#'+value;if(/^#[0-9a-f]{6}$/i.test(value)){parsePicker(value);paintPicker();applyPicker(true);}else paintPicker();};$('#colorClose').onclick=()=>{colorPopup.hidden=true;};document.addEventListener('pointerdown',e=>{if(!colorPopup.hidden&&!colorPopup.contains(e.target)&&e.target!==colorTarget)colorPopup.hidden=true;},{capture:true});$('#modal').addEventListener('close',()=>{colorPopup.hidden=true;});

let sampling=false,sampleCanvas=null;const sampleHint=document.createElement('div');sampleHint.id='sampleHint';sampleHint.hidden=true;$('#modal').append(sampleHint);
function endSampling(){samplePreview.hidden=true;sampling=false;sampleCanvas=null;sampleHint.hidden=true;$('#modal').classList.remove('sampling');}
$('#eyedropper').onclick=()=>{if(!colorTarget)return;sampleCanvas=document.createElement('canvas');sampleCanvas.width=$('#large').width;sampleCanvas.height=$('#large').height;const ctx=sampleCanvas.getContext('2d',{willReadFrequently:true});ctx.drawImage($('#large'),0,0);const marks=structuredClone(modalPage.annotations||[]);if(inlineEdit){const a={...inlineEdit.annotation,text:editor.value};if(inlineEdit.index>=0)marks[inlineEdit.index]=a;else marks.push(a);}drawMarks(ctx,marks,sampleCanvas.width,sampleCanvas.height);sampling=true;colorPopup.hidden=true;$('#modal').classList.add('sampling');toolCursor.style.display='none';sampleHint.textContent='点击 PDF 页面吸取颜色 · Esc 或右键取消';sampleHint.hidden=false;};
window.addEventListener('pointerdown',e=>{if(!sampling)return;e.preventDefault();e.stopImmediatePropagation();if(e.button===2){endSampling();return;}if(e.button!==0)return;const r=$('#large').getBoundingClientRect();if(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom)return;const x=Math.min(sampleCanvas.width-1,Math.floor(pos(e).x/pageSize.width*sampleCanvas.width)),y=Math.min(sampleCanvas.height-1,Math.floor(pos(e).y/pageSize.height*sampleCanvas.height)),pixel=sampleCanvas.getContext('2d').getImageData(x,y,1,1).data,hex='#'+[...pixel].slice(0,3).map(n=>n.toString(16).padStart(2,'0')).join('');parsePicker(hex);paintPicker();applyPicker(true);endSampling();colorPopup.hidden=false;},{capture:true});window.addEventListener('keydown',e=>{if(sampling&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();endSampling();}},{capture:true});$('#modal').addEventListener('close',endSampling);

let signatureLibrary=[];try{signatureLibrary=JSON.parse(localStorage.getItem('pdfEditorSignatures')||'[]');if(!Array.isArray(signatureLibrary))signatureLibrary=[];}catch{}let selectedSignature=null,signatureStrokes=[],activeStroke=null;
icons.signature='<path d="m12 3 2-1 6 6-1 4-3 5M12 3l-4 4-2 6-1 7 5-2 5-6M8 7l4 2-2 5-3 2M12 9l3 3M15 12l2-2M3 22c3-3 5-1 7-2s3-4 5-3-1 4 1 4 3-2 5-1"/>';const signatureButton=document.createElement('button');signatureButton.dataset.tool='signature';iconButton(signatureButton,'signature','签名');bar.insertBefore(signatureButton,$('#inkDelete'));signatureButton.onclick=()=>{commitText();selected=-1;setTool('signature');renderSignatures();paintInk();};const signatureOptions=document.createElement('span');signatureOptions.id='signatureOptions';signatureOptions.hidden=true;options.append(signatureOptions);
const signatureDialog=document.createElement('dialog');signatureDialog.id='signatureDialog';signatureDialog.innerHTML='<h3>手写签名</h3><label class="signatureWidthRow">笔画粗细 <input id="signatureWidth" type="range" min="1" max="12" step="0.5" value="3"><output id="signatureWidthValue">3</output><span id="signatureWidthPreview"></span></label><canvas id="signaturePad" width="1000" height="380" aria-label="手写签名区域"></canvas><p>使用鼠标、手指或手写笔书写。签名保存在当前浏览器本机，可保存多个。</p><p id="signatureMessage"></p><div class="signatureActions"><button class="btn" id="signatureUndo">撤销笔画</button><button class="btn" id="signatureClear">清空</button><button class="btn" id="signatureCancel">取消</button><button class="btn primary" id="signatureSave">保存签名</button></div>';document.body.append(signatureDialog);
function drawSignature(ctx,a){ctx.save();ctx.translate(a.x,a.y);ctx.scale(a.w/a.sourceWidth,a.h/a.sourceHeight);ctx.strokeStyle='#111111';ctx.lineWidth=a.penWidth||2.5;ctx.lineCap='round';ctx.lineJoin='round';for(const stroke of a.strokes){if(!stroke.length)continue;ctx.beginPath();ctx.moveTo(stroke[0].x,stroke[0].y);if(stroke.length===1)ctx.lineTo(stroke[0].x+.1,stroke[0].y);else{for(let i=1;i<stroke.length-1;i++){const p=stroke[i],next=stroke[i+1];ctx.quadraticCurveTo(p.x,p.y,(p.x+next.x)/2,(p.y+next.y)/2);}const last=stroke[stroke.length-1];ctx.lineTo(last.x,last.y);}ctx.stroke();}ctx.restore();}
function persistSignatures(){try{localStorage.setItem('pdfEditorSignatures',JSON.stringify(signatureLibrary));return true;}catch{$('#signatureMessage').textContent='无法写入浏览器存储，本次会话仍可使用此签名。';return false;}}
function renderSignatures(){signatureOptions.replaceChildren();for(const sig of signatureLibrary){const row=document.createElement('div');row.className='signatureItem'+(selectedSignature?.id===sig.id?' selected':'');const pick=document.createElement('button');pick.className='signaturePick';pick.title='使用此签名';const c=document.createElement('canvas');c.width=280;c.height=100;const scale=Math.min(270/sig.sourceWidth,90/sig.sourceHeight);drawSignature(c.getContext('2d'),{...sig,x:(280-sig.sourceWidth*scale)/2,y:(100-sig.sourceHeight*scale)/2,w:sig.sourceWidth*scale,h:sig.sourceHeight*scale});pick.append(c);pick.onclick=()=>{selectedSignature=sig;selected=-1;setTool('signature');$('#toolHint').textContent='点击 PDF 放置签名；放置后可移动、缩放。';renderSignatures();};const remove=document.createElement('button');remove.className='signatureRemove';remove.textContent='×';remove.title='移除此保存的签名';remove.onclick=()=>{signatureLibrary=signatureLibrary.filter(s=>s.id!==sig.id);if(selectedSignature?.id===sig.id)selectedSignature=null;persistSignatures();renderSignatures();};row.append(pick,remove);signatureOptions.append(row);}const add=document.createElement('button');add.id='newSignature';add.textContent='＋ 新增签名';add.onclick=()=>{signatureStrokes=[];activeStroke=null;drawSignaturePad();$('#signatureMessage').textContent='';signatureDialog.showModal();};signatureOptions.append(add);}
function drawSignaturePad(){const c=$('#signaturePad'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);drawSignature(ctx,{x:0,y:0,w:c.width,h:c.height,sourceWidth:c.width,sourceHeight:c.height,penWidth:Number($('#signatureWidth').value),strokes:signatureStrokes});}
function signaturePoint(e){const r=$('#signaturePad').getBoundingClientRect();return {x:Math.max(0,Math.min(1000,(e.clientX-r.left)/r.width*1000)),y:Math.max(0,Math.min(380,(e.clientY-r.top)/r.height*380))};}
$('#signaturePad').onpointerdown=e=>{if(e.button!==0||activeStroke)return;e.preventDefault();activeStroke={id:e.pointerId,points:[signaturePoint(e)]};signatureStrokes.push(activeStroke.points);$('#signaturePad').setPointerCapture(e.pointerId);drawSignaturePad();};$('#signaturePad').onpointermove=e=>{if(activeStroke?.id!==e.pointerId)return;e.preventDefault();const events=e.getCoalescedEvents?.();for(const event of events?.length?events:[e]){const p=signaturePoint(event),last=activeStroke.points.at(-1);if(Math.hypot(p.x-last.x,p.y-last.y)<.7)continue;activeStroke.points.push({x:last.x+(p.x-last.x)*.75,y:last.y+(p.y-last.y)*.75});}drawSignaturePad();};$('#signaturePad').onpointerup=e=>{if(activeStroke?.id===e.pointerId){activeStroke.points.push(signaturePoint(e));drawSignaturePad();}activeStroke=null;};$('#signaturePad').onpointercancel=()=>{activeStroke=null;};$('#signatureUndo').onclick=()=>{signatureStrokes.pop();drawSignaturePad();};$('#signatureClear').onclick=()=>{signatureStrokes=[];activeStroke=null;drawSignaturePad();};$('#signatureCancel').onclick=()=>signatureDialog.close();
$('#signatureSave').onclick=()=>{const points=signatureStrokes.flat();if(points.length<2){$('#signatureMessage').textContent='请先写下签名。';return;}const xs=points.map(p=>p.x),ys=points.map(p=>p.y),padding=Number($('#signatureWidth').value)/2+4,left=Math.min(...xs)-padding,top=Math.min(...ys)-padding,w=Math.max(...xs)-left+padding,h=Math.max(...ys)-top+padding;const sig={id:Date.now()+'-'+Math.random().toString(36).slice(2),sourceWidth:w,sourceHeight:h,penWidth:Number($('#signatureWidth').value),strokes:signatureStrokes.map(stroke=>stroke.map(p=>({x:p.x-left,y:p.y-top})))};signatureLibrary.push(sig);selectedSignature=sig;const saved=persistSignatures();signatureDialog.close();setTool('signature');renderSignatures();$('#toolHint').textContent=(saved?'已保存签名。':'仅在本次会话保存。')+'点击 PDF 放置。';};
function placeSignature(p){if(!selectedSignature){$('#toolHint').textContent='请先新增或选择一个签名。';return;}const before=structuredClone(modalPage.annotations||[]),w=Math.min(160,pageSize.width),h=w*selectedSignature.sourceHeight/selectedSignature.sourceWidth;modalPage.annotations??=[];modalPage.annotations.push({...structuredClone(selectedSignature),type:'signature',x:Math.max(0,Math.min(p.x,pageSize.width-w)),y:Math.max(0,Math.min(p.y,pageSize.height-h)),w,h});selected=modalPage.annotations.length-1;recordInk(before);setTool('select');paintInk();syncInkButtons();}
renderSignatures();

setTool('select');

draw();
function autoScroll(){if(state.carry&&!$('#modal').open){if(mouse.y>innerHeight-115)window.scrollBy(0,12);else if(mouse.y<105)window.scrollBy(0,-12);}requestAnimationFrame(autoScroll);}autoScroll();



function shapeEdge(p){const a=modalPage?.annotations?.[selected];if(!a||!['rect','ellipse','triangle'].includes(a.type))return '';const tolerance=12*pageSize.width/parseFloat($('#ink').style.width);if(p.x<a.x-tolerance||p.x>a.x+a.w+tolerance||p.y<a.y-tolerance||p.y>a.y+a.h+tolerance)return '';return (Math.abs(p.y-a.y)<tolerance?'n':Math.abs(p.y-a.y-a.h)<tolerance?'s':'')+(Math.abs(p.x-a.x)<tolerance?'w':Math.abs(p.x-a.x-a.w)<tolerance?'e':'');}
function selectionCursor(){if(viewPan)return 'grabbing';if(panSpace)return 'grab';if(!cursorPoint||!modalPage)return 'default';if(gesture?.resizeEdge)return gesture.resizeEdge+'-resize';const p=pos({clientX:cursorPoint.x,clientY:cursorPoint.y}),edge=shapeEdge(p);return edge?edge+'-resize':hitInk(p)>=0?'move':'grab';}

document.addEventListener('contextmenu',e=>{if(state.carry){e.preventDefault();cancel();}});

$('#redo').onclick=()=>{if(state.busy||state.carry||!state.redo.length)return;restoreHistory(state.redo,state.history);toast('已重做上一步');};

function positionAlphaValue(){const input=$('#penAlpha'),out=$('#penAlphaValue');out.style.left='calc(8px + (100% - 16px) * '+Number(input.value)/100+')';}$('#penAlpha').addEventListener('input',positionAlphaValue);$('#penAlpha').addEventListener('change',positionAlphaValue);new MutationObserver(positionAlphaValue).observe($('#penAlphaValue'),{childList:true});positionAlphaValue();

for(const id of ['font','fontSize','textColor','bold']){ $('#'+id).addEventListener('input',updateToolCursor);$('#'+id).addEventListener('change',updateToolCursor);}

function alignMainHistory(){if(document.body.classList.contains('appLayout'))return;const save=panels[1].querySelector('.save').getBoundingClientRect(),header=$('header').getBoundingClientRect(),actions=$('header .topactions');actions.style.left=(save.right-header.left-actions.offsetWidth)+'px';actions.style.transform='translateY(-50%)';}window.addEventListener('resize',alignMainHistory);new ResizeObserver(alignMainHistory).observe($('.workspace'));alignMainHistory();

$('#signatureWidth').oninput=()=>{$('#signatureWidthValue').textContent=$('#signatureWidth').value;$('#signatureWidthPreview').style.height=$('#signatureWidth').value+'px';drawSignaturePad();};

const samplePreview=document.createElement('div');samplePreview.id='samplePreview';samplePreview.hidden=true;samplePreview.setAttribute('aria-hidden','true');samplePreview.innerHTML='<span></span><small></small>';$('#modal').append(samplePreview);
window.addEventListener('pointermove',e=>{if(!sampling||!sampleCanvas){samplePreview.hidden=true;return;}const r=$('#large').getBoundingClientRect();if(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom){samplePreview.hidden=true;return;}const x=Math.min(sampleCanvas.width-1,Math.floor(pos(e).x/pageSize.width*sampleCanvas.width)),y=Math.min(sampleCanvas.height-1,Math.floor(pos(e).y/pageSize.height*sampleCanvas.height)),data=sampleCanvas.getContext('2d').getImageData(x,y,1,1).data,color='#'+[...data].slice(0,3).map(v=>v.toString(16).padStart(2,'0')).join('');samplePreview.querySelector('span').style.background=color;samplePreview.querySelector('small').textContent=color;samplePreview.style.left=Math.min(e.clientX+14,innerWidth-114)+'px';samplePreview.style.top=Math.min(e.clientY+16,innerHeight-43)+'px';samplePreview.hidden=false;},{capture:true});

// Keep object copying separate from native text editing; clipboard survives page navigation.
let annotationClipboard=[],annotationPasteCount=0;
document.addEventListener('keydown',e=>{
 if(!$('#modal').open||$('#signatureDialog')?.open||e.isComposing||!(e.ctrlKey||e.metaKey)||e.altKey)return;
 const key=e.key.toLowerCase();if(!['c','v'].includes(key)||e.target.closest?.('input,textarea,select,[contenteditable="true"]')||sampling||gesture)return;
 if(key==='c'){if(selectionOnPdf())return;
  const indices=multiSelected.size?[...multiSelected].sort((a,b)=>a-b):selected>=0?[selected]:[];
  const marks=indices.map(i=>modalPage?.annotations?.[i]).filter(Boolean);if(!marks.length)return;
  annotationClipboard=structuredClone(marks);annotationPasteCount=0;e.preventDefault();e.stopImmediatePropagation();toast('已复制 '+marks.length+' 个对象');return;
 }
 if(!annotationClipboard.length||!modalPage)return;
 e.preventDefault();e.stopImmediatePropagation();commitText();
 const marks=structuredClone(annotationClipboard);const groups=new Map();for(const a of marks)if(a.groupId){if(!groups.has(a.groupId))groups.set(a.groupId,uid());a.groupId=groups.get(a.groupId);}const boxes=marks.map(bounds),left=Math.min(...boxes.map(b=>b.x)),top=Math.min(...boxes.map(b=>b.y)),right=Math.max(...boxes.map(b=>b.x+b.w)),bottom=Math.max(...boxes.map(b=>b.y+b.h));
 const offset=12*(++annotationPasteCount),dx=Math.max(-left,Math.min(offset,pageSize.width-right)),dy=Math.max(-top,Math.min(offset,pageSize.height-bottom));
 for(const a of marks){a.x+=dx;a.y+=dy;if(a.type==='highlight')for(const point of a.points){point.x+=dx;point.y+=dy;}}
 const before=structuredClone(modalPage.annotations||[]);modalPage.annotations||=[];const start=modalPage.annotations.length;modalPage.annotations.push(...marks);
 multiSelected.clear();marks.forEach((_,i)=>multiSelected.add(start+i));selected=start+marks.length-1;setTool('select');recordInk(before);paintInk();syncInkButtons();toast('已粘贴 '+marks.length+' 个对象');
},{capture:true});

function hitText(a,p){const ctx=$('#ink').getContext('2d');ctx.save();ctx.font=(a.bold?'bold ':'')+a.size+'px "'+a.font+'"';const lines=textLines(a,ctx),line=Math.floor((p.y-a.y)/(a.size*1.3));const text=lines[line];const hit=line>=0&&text?.trim()&&p.x>=a.x&&p.x<=a.x+ctx.measureText(text.trimEnd()).width&&p.y<=a.y+(line+1)*a.size*1.3;ctx.restore();return !!hit;}
function groupMembers(index){const marks=modalPage.annotations,id=marks[index]?.groupId;return id?marks.flatMap((a,i)=>a.groupId===id?[i]:[]):[index];}
function objectIndices(){return (multiSelected.size?[...multiSelected]:selected>=0?[selected]:[]).sort((a,b)=>a-b);}
function objectAction(action){commitText();const indices=objectIndices();if(!indices.length)return;const marks=modalPage.annotations;
 if(action==='copy'||action==='cut'){annotationClipboard=structuredClone(indices.map(i=>marks[i]));annotationPasteCount=0;if(action==='cut')deleteSelection();return;}
 if(action==='delete'){deleteSelection();return;}const before=structuredClone(marks);
 if(action==='group'){if(indices.length<2)return;const id=uid();indices.forEach(i=>marks[i].groupId=id);}
 if(action==='ungroup')indices.forEach(i=>delete marks[i].groupId);
 if(action==='front'||action==='back'){const picked=indices.map(i=>marks[i]),rest=marks.filter((_,i)=>!indices.includes(i));modalPage.annotations=action==='front'?[...rest,...picked]:[...picked,...rest];multiSelected.clear();picked.forEach(a=>multiSelected.add(modalPage.annotations.indexOf(a)));selected=[...multiSelected].at(-1);}
 recordInk(before);paintInk();syncInkButtons();setTool('select');}
const objectMenu=document.createElement('div');objectMenu.hidden=true;objectMenu.style.cssText='position:fixed;z-index:9999;background:white;border:1px solid #c5d2e6;border-radius:8px;padding:5px;box-shadow:0 5px 22px #20385833;min-width:150px';objectMenu.setAttribute('role','menu');
for(const [action,label] of [['copy','复制  Ctrl+C'],['cut','剪切  Ctrl+X'],['group','组合'],['ungroup','取消组合'],['front','置于顶层'],['back','置于底层'],['delete','删除']]){const b=document.createElement('button');b.textContent=label;b.dataset.action=action;b.setAttribute('role','menuitem');b.style.cssText='display:block;width:100%;text-align:left;padding:7px 12px;border:0;background:transparent';b.onclick=()=>{objectMenu.hidden=true;objectAction(action);};objectMenu.append(b);}$('#modal').append(objectMenu);
$('#pageStage').addEventListener('contextmenu',e=>{if(sampling)return;e.preventDefault();e.stopPropagation();commitText();const point=pos(e),current=modalPage.annotations?.[selected],box=current?.type==='text'?bounds(current):null,insideSelected=objectIndices().length===1&&box&&point.x>=box.x&&point.x<=box.x+box.w&&point.y>=box.y&&point.y<=box.y+box.h;const hit=insideSelected?selected:hitInk(point);if(hit<0){objectMenu.hidden=true;return;}if(!multiSelected.has(hit)){multiSelected.clear();groupMembers(hit).forEach(i=>multiSelected.add(i));}selected=hit;setTool('select');paintInk();syncInkButtons();objectMenu.querySelector('[data-action=group]').disabled=objectIndices().length<2;objectMenu.querySelector('[data-action=ungroup]').disabled=!objectIndices().some(i=>modalPage.annotations[i].groupId);objectMenu.hidden=false;objectMenu.style.left=Math.min(e.clientX,innerWidth-objectMenu.offsetWidth-8)+'px';objectMenu.style.top=Math.min(e.clientY,innerHeight-objectMenu.offsetHeight-8)+'px';});
document.addEventListener('pointerdown',e=>{if(!objectMenu.contains(e.target))objectMenu.hidden=true;},true);document.addEventListener('keydown',e=>{if(e.key==='Escape')objectMenu.hidden=true;if(!$('#modal').open||$('#signatureDialog').open||e.isComposing||e.target.closest?.('input,textarea,select,[contenteditable="true"]'))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='x'){if(!objectIndices().length)return;e.preventDefault();objectAction('cut');}},true);$('#modal').addEventListener('close',()=>objectMenu.hidden=true);

$('#ink').style.zIndex='2';

function newTextAt(p){const style=styleFor('text'),h=style.size*1.3,x=Math.max(0,Math.min(p.x,pageSize.width-20)),y=Math.max(0,Math.min(p.y,pageSize.height-h));return {type:'text',...style,text:'',x,y,w:Math.min(300,pageSize.width-x),h};}

function growTextBox(a){a.w??=Math.min(300,pageSize.width-a.x);const ctx=$('#ink').getContext('2d');ctx.save();ctx.font=(a.bold?'bold ':'')+a.size+'px "'+a.font+'"';const required=Math.max(1,textLines(a,ctx).length)*a.size*1.3;ctx.restore();a.h=Math.max(a.h||0,required);}

const fileHandles=[null,null];let activeSide=0,multiFileMode=false;
document.body.classList.add('appLayout','singleFile');
function showPageAdjust(multi=false){if(state.busy)return;if(state.carry)cancel();if($('#modal').open){commitText();$('#modal').close();}multiFileMode=multi;$('header h1').textContent='页调整';document.body.classList.toggle('singleFile',!multi);panels.forEach((p,i)=>p.classList.toggle('activeDocument',i===activeSide));$('#multiFiles').textContent=multi?'单文件页调整':'多文件间调整';draw();}
async function openAppFile(side=0){if(state.busy||state.carry)return;try{if(window.showOpenFilePicker){const [handle]=await showOpenFilePicker({types:[{description:'PDF 文件',accept:{'application/pdf':['.pdf']}}],multiple:false});await load(await handle.getFile(),side,handle);}else panels[side].querySelector('input').click();}catch(e){if(e.name!=='AbortError')toast('打开失败：'+e.message);}}
async function documentBytes(side){if($('#modal').open){commitText();updateThumbnail();}const original=unchangedSignedBytes(side);if(original)return original.slice();const doc=await PDFLib.PDFDocument.create();for(const page of state.docs[side].pages){const [copy]=await doc.copyPages(state.sources.get(page.source).lib,[page.index]);doc.addPage(copy);await exportAnnotations(doc,copy,page);await exportOcrText(doc,copy,page);copy.setRotation(PDFLib.degrees((copy.getRotation().angle+(page.rotation||0))%360));}return doc.save();}
async function saveAppFile(asNew=false){const side=activeSide;if(state.busy||state.carry||!state.docs[side].pages.length)return;commitText();const signedEdit=hasSignedSource(side)&&!unchangedSignedBytes(side);if(signedEdit){if(!confirm('此文件带有电子签名。修改后导出的副本无法保留原签名的有效性，是否继续另存副本？'))return;asNew=true;}state.busy=true;controls();try{let handle=fileHandles[side];if(asNew||!handle){if(window.showSaveFilePicker)handle=await showSaveFilePicker({suggestedName:signedEdit?(state.docs[side].name||'文档.pdf').replace(/\.pdf$/i,'-修改副本.pdf'):(state.docs[side].name||'文档.pdf'),types:[{description:'PDF 文件',accept:{'application/pdf':['.pdf']}}]});}state.busy=true;controls();commitText();const savedContent=documentContent(state.docs[side]);const bytes=await documentBytes(side);if(handle){const writer=await handle.createWritable();await writer.write(bytes);await writer.close();fileHandles[side]=handle;state.docs[side].name=handle.name;state.savedContent[side]=savedContent;state.dirty=hasUnsaved();toast('保存成功',true);}else{const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),link=document.createElement('a');link.href=url;link.download=state.docs[side].name||'文档.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);state.savedContent[side]=savedContent;state.dirty=hasUnsaved();toast('已下载保存；此浏览器不支持直接覆盖原文件');}}catch(e){if(e.name!=='AbortError')toast('保存失败：'+e.message);}finally{state.busy=false;draw();}}
async function printAppFile(){if(state.busy||state.carry||!state.docs[activeSide].pages.length)return;state.busy=true;controls();let pdf=null,frame=null;try{toast('正在准备打印…');pdf=await pdfjs.getDocument({data:await documentBytes(activeSide),cMapUrl:assetRoot+'cmaps/',cMapPacked:true,standardFontDataUrl:assetRoot+'standard_fonts/',wasmUrl:assetRoot+'wasm/',useWorkerFetch:false}).promise;frame=document.createElement('iframe');frame.style.cssText='position:fixed;width:1px;height:1px;left:-10000px;border:0';document.body.append(frame);const d=frame.contentDocument;d.open();d.write('<!doctype html><html><head><title>打印 PDF</title><style>@page{margin:0}body{margin:0}img{display:block;width:100%;height:100%;object-fit:contain}.page{break-after:page}.page:last-child{break-after:auto}</style></head><body></body></html>');d.close();for(let n=1;n<=pdf.numPages;n++){const page=await pdf.getPage(n),base=page.getViewport({scale:1}),printScale=Math.min(300/72,Math.sqrt(40000000/(base.width*base.height)),12000/Math.max(base.width,base.height)),view=page.getViewport({scale:printScale}),c=document.createElement('canvas');c.width=Math.ceil(view.width);c.height=Math.ceil(view.height);await page.render({canvasContext:c.getContext('2d'),viewport:view}).promise;const section=d.createElement('div');section.className='page';section.style.cssText='width:'+base.width+'pt;height:'+base.height+'pt;page:pdfPage'+n;const img=d.createElement('img');img.src=c.toDataURL('image/png');section.append(img);d.body.append(section);await img.decode();const style=d.createElement('style');style.textContent='@page pdfPage'+n+'{size:'+base.width+'pt '+base.height+'pt;margin:0}';d.head.append(style);c.width=c.height=0;}frame.tabIndex=-1;frame.contentWindow.addEventListener('keydown',handlePrintShortcut,true);frame.contentWindow.addEventListener('afterprint',()=>{window.focus();},{once:true});frame.contentWindow.print();window.focus();setTimeout(()=>frame.remove(),300000);}catch(e){frame?.remove();toast('打印失败：'+e.message);}finally{await pdf?.destroy();state.busy=false;controls();}}
function appButton(label,id,action){const b=document.createElement('button');b.className='btn';b.id=id;b.textContent=label;b.onclick=action;return b;}
const appActions=document.createElement('nav');appActions.id='appActions';appActions.append(appButton('保存','appSave',()=>saveAppFile()),appButton('另存为','appSaveAs',()=>saveAppFile(true)),appButton('打印','appPrint',printAppFile),appButton('页调整','appPages',()=>showPageAdjust()));$('.modalbar').prepend(appActions);$('#close').textContent='页调整';$('#close').onclick=()=>showPageAdjust();$('#close').hidden=true;
const multiButton=appButton('多文件间调整','multiFiles',()=>showPageAdjust(!multiFileMode));$('header .topactions').prepend(multiButton);
const homeActions=document.createElement('nav');homeActions.id='homeActions';homeActions.append(appButton('保存','homeSave',()=>saveAppFile()),appButton('另存为','homeSaveAs',()=>saveAppFile(true)),appButton('打印','homePrint',printAppFile),appButton('返回编辑','returnEditor',()=>{const pages=state.docs[activeSide].pages;if(pages.length)preview(pages.includes(modalPage)?modalPage:pages[0]);}));$('header').append(homeActions);
panels.forEach((p,i)=>{p.querySelector('.upload').onclick=()=>openAppFile(i);p.querySelector('.save').onclick=()=>{activeSide=i;saveAppFile();};});
document.addEventListener('keydown',e=>{if(!(e.ctrlKey||e.metaKey)||e.altKey||$('#signatureDialog').open)return;const k=e.key.toLowerCase();if(k==='s'){e.preventDefault();saveAppFile(e.shiftKey);}},true);
showPageAdjust();

const editHeading=document.createElement('strong');editHeading.id='editHeading';editHeading.textContent='页编辑';$('.modalbar').prepend(editHeading);$('#appPages').classList.add('primary');$('#returnEditor').classList.add('primary');

// Each document tab retains both page lists, history, file handles and current page.
const documentTabs=[{id:uid(),saved:null}],tabBars=[];let activeDocumentTab=documentTabs[0].id,tabSwitchBusy=false;
for(const parent of [document.body,$('#modal')]){const strip=document.createElement('div');strip.className='documentTabs';strip.setAttribute('role','tablist');parent.prepend(strip);tabBars.push(strip);}
function rememberDocument(){const tab=documentTabs.find(t=>t.id===activeDocumentTab);if(tab)tab.saved={docs:state.docs,history:state.history,redo:state.redo,dirty:hasUnsaved(),savedContent:[...state.savedContent],handles:[...fileHandles],side:activeSide,multi:multiFileMode,page:modalPage,editing:$('#modal').open,scale:zoom,scroll:{top:$('.viewer').scrollTop,left:$('.viewer').scrollLeft}};}
function syncDocumentTabs(){if(typeof documentTabs==='undefined')return;rememberDocument();scheduleCleanup();for(const bar of tabBars){bar.replaceChildren();for(const tab of documentTabs){const row=document.createElement('div');row.className='documentTab'+(tab.id===activeDocumentTab?' active':'');row.dataset.tabId=tab.id;const choose=document.createElement('button');choose.setAttribute('role','tab');choose.setAttribute('aria-selected',tab.id===activeDocumentTab?'true':'false');choose.textContent=tab.saved?.docs[tab.saved.side]?.name||'未打开文件';choose.title=choose.textContent;choose.onclick=()=>switchDocumentTab(tab.id);const close=document.createElement('button');close.className='closeDocumentTab';close.textContent='×';close.title='关闭此文件';close.onclick=()=>closeDocumentTab(tab.id);row.append(choose,close);bar.append(row);}const add=document.createElement('button');add.className='newDocumentTab';add.textContent='＋ 打开 PDF';add.onclick=openDocumentTab;bar.append(add);}}
async function leaveDocument(){if(state.carry)cancel();if($('#modal').open){commitText();updateThumbnail();rememberDocument();await new Promise(resolve=>{$('#modal').addEventListener('close',resolve,{once:true});$('#modal').close();});}else rememberDocument();}
async function restoreDocument(tab){const saved=tab.saved;Object.assign(state,{docs:saved?.docs||[{name:'',pages:[]},{name:'',pages:[]}],history:saved?.history||[],redo:saved?.redo||[],dirty:saved?.dirty||false,savedContent:saved?.savedContent?[...saved.savedContent]:[null,null],carry:null});fileHandles[0]=saved?.handles[0]||null;fileHandles[1]=saved?.handles[1]||null;activeSide=saved?.side||0;modalPage=saved?.page||null;selected=-1;multiSelected.clear();gesture=null;showPageAdjust(saved?.multi||false);const page=state.docs[activeSide].pages.includes(modalPage)?modalPage:state.docs[activeSide].pages[0];if(page&&saved?.editing){await preview(page);if(saved.scale!==1)await changeZoom(saved.scale);if(saved.scroll){const v=$('.viewer');v.scrollTo(saved.scroll.left,saved.scroll.top);}}syncDocumentTabs();}
async function switchDocumentTab(id){if(tabSwitchBusy||state.busy||id===activeDocumentTab)return;tabSwitchBusy=true;try{await leaveDocument();activeDocumentTab=id;await restoreDocument(documentTabs.find(t=>t.id===id));}finally{tabSwitchBusy=false;}}
async function addDocumentTab(file,handle=null){if(state.busy||tabSwitchBusy)return;tabSwitchBusy=true;try{await leaveDocument();const tab={id:uid(),saved:null};documentTabs.push(tab);activeDocumentTab=tab.id;await restoreDocument(tab);await load(file,0,handle);state.dirty=false;syncDocumentTabs();}finally{tabSwitchBusy=false;}}
async function openDocumentTab(){if(state.busy||tabSwitchBusy)return;try{if(window.showOpenFilePicker){const handles=await showOpenFilePicker({multiple:true,types:[{description:'PDF 文件',accept:{'application/pdf':['.pdf']}}]});for(const handle of handles)await addDocumentTab(await handle.getFile(),handle);}else{const input=document.createElement('input');input.type='file';input.accept='.pdf';input.multiple=true;input.onchange=async()=>{for(const file of input.files)await addDocumentTab(file);};input.click();}}catch(e){if(e.name!=='AbortError')toast('打开失败：'+e.message);}}
async function closeDocumentTab(id){if(state.busy||tabSwitchBusy)return;if(id===activeDocumentTab){commitText();rememberDocument();}const tab=documentTabs.find(t=>t.id===id);if(tab.saved&&hasUnsaved(tab.saved.docs,tab.saved.savedContent)&&!confirm('此文件有未保存的修改，仍要关闭吗？'))return;if(id!==activeDocumentTab){documentTabs.splice(documentTabs.indexOf(tab),1);syncDocumentTabs();return;}tabSwitchBusy=true;try{await leaveDocument();const index=documentTabs.indexOf(tab);documentTabs.splice(index,1);if(!documentTabs.length)documentTabs.push({id:uid(),saved:null});const next=documentTabs[Math.min(index,documentTabs.length-1)];activeDocumentTab=next.id;await restoreDocument(next);}finally{tabSwitchBusy=false;}}
syncDocumentTabs();

let fitResizeTimer;
window.addEventListener('resize',()=>{
  clearTimeout(fitResizeTimer);
  fitResizeTimer=setTimeout(()=>{if($('#modal').open&&modalPage)renderLarge();},160);
});
// Re-anchor horizontal scrolling when the window or the tool details change the available width.
let previousViewerWidth=0;
new ResizeObserver(()=>{
  const viewer=$('.viewer');
  if(!viewer.clientWidth||viewer.clientWidth===previousViewerWidth)return;
  const previousWidth=previousViewerWidth;
  previousViewerWidth=viewer.clientWidth;
  const slot=continuousSlots.get(modalPage?.id);
  if(!slot)return;
  const overflow=Math.max(0,slot.offsetWidth-viewer.clientWidth);
  viewer.scrollLeft=zoom<=1?0:Math.max(0,Math.min(overflow,viewer.scrollLeft+(previousWidth-viewer.clientWidth)/2));
}).observe($('.viewer'));

// Standard PDF revision-2 security: validate the empty user password before decrypting.
function pdfMD5(data){const length=Math.ceil((data.length+9)/64)*64,b=new Uint8Array(length);b.set(data);b[data.length]=128;const view=new DataView(b.buffer);view.setUint32(length-8,data.length*8,true);view.setUint32(length-4,Math.floor(data.length/536870912),true);let a0=0x67452301,b0=0xefcdab89,c0=0x98badcfe,d0=0x10325476;const shifts=[7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];for(let offset=0;offset<length;offset+=64){let a=a0,bv=b0,c=c0,d=d0;for(let i=0;i<64;i++){let f,g;if(i<16){f=(bv&c)|(~bv&d);g=i;}else if(i<32){f=(d&bv)|(~d&c);g=(5*i+1)%16;}else if(i<48){f=bv^c^d;g=(3*i+5)%16;}else{f=c^(bv|~d);g=(7*i)%16;}const shift=shifts[Math.floor(i/16)*4+i%4],n=(a+f+Math.floor(Math.abs(Math.sin(i+1))*4294967296)+view.getUint32(offset+g*4,true))|0;a=d;d=c;c=bv;bv=(bv+((n<<shift)|(n>>>(32-shift))))|0;}a0=(a0+a)|0;b0=(b0+bv)|0;c0=(c0+c)|0;d0=(d0+d)|0;}const out=new Uint8Array(16),v=new DataView(out.buffer);[a0,b0,c0,d0].forEach((n,i)=>v.setInt32(i*4,n,true));return out;}
function pdfRC4(key,data){const s=Uint8Array.from({length:256},(_,i)=>i);let j=0;for(let i=0;i<256;i++){j=(j+s[i]+key[i%key.length])&255;[s[i],s[j]]=[s[j],s[i]];}const out=new Uint8Array(data.length);let i=0;j=0;for(let n=0;n<data.length;n++){i=(i+1)&255;j=(j+s[i])&255;[s[i],s[j]]=[s[j],s[i]];out[n]=data[n]^s[(s[i]+s[j])&255];}return out;}
async function loadEditablePDF(bytes){const lib=await PDFLib.PDFDocument.load(bytes,{ignoreEncryption:true,updateMetadata:false});if(!lib.isEncrypted)return lib;const {PDFName,PDFDict,PDFArray,PDFRawStream,PDFString,PDFHexString}=PDFLib,ctx=lib.context,encRef=ctx.trailerInfo.Encrypt,enc=ctx.lookup(encRef),get=k=>enc.lookup(PDFName.of(k));if(get('R').asNumber()!==2||get('Filter').toString()!=='/Standard')throw Error('此 PDF 使用暂未支持的加密方式，尚不能编辑。');const pad=Uint8Array.from([40,191,78,94,78,117,138,65,100,0,78,86,255,250,1,8,46,46,0,182,208,104,62,128,47,12,169,254,100,83,105,122]),owner=get('O').asBytes(),id=ctx.lookup(ctx.trailerInfo.ID).lookup(0).asBytes(),seed=new Uint8Array(32+owner.length+4+id.length);seed.set(pad);seed.set(owner,32);new DataView(seed.buffer).setInt32(32+owner.length,get('P').asNumber(),true);seed.set(id,36+owner.length);const key=pdfMD5(seed).slice(0,5),user=get('U').asBytes(),check=pdfRC4(key,pad);if(!check.every((v,i)=>v===user[i]))throw Error('此 PDF 需要打开密码，目前尚未支持输入密码。');for(const [ref,object] of ctx.enumerateIndirectObjects()){if(ref===encRef||object===enc)continue;const seed=new Uint8Array(key.length+5);seed.set(key);seed[key.length]=ref.objectNumber&255;seed[key.length+1]=(ref.objectNumber>>8)&255;seed[key.length+2]=(ref.objectNumber>>16)&255;seed[key.length+3]=ref.generationNumber&255;seed[key.length+4]=(ref.generationNumber>>8)&255;const objectKey=pdfMD5(seed).slice(0,10);function walk(o){if(o instanceof PDFString||o instanceof PDFHexString)return PDFHexString.of(Array.from(pdfRC4(objectKey,o.asBytes()),x=>x.toString(16).padStart(2,'0')).join(''));if(o instanceof PDFRawStream){walk(o.dict);return PDFRawStream.of(o.dict,pdfRC4(objectKey,o.contents));}if(o instanceof PDFDict){for(const [k,v] of o.entries())o.set(k,walk(v));}else if(o instanceof PDFArray){for(let i=0;i<o.size();i++)o.set(i,walk(o.get(i)));}return o;}ctx.assign(ref,walk(object));}ctx.trailerInfo.Encrypt=undefined;ctx.delete(encRef);lib.isEncrypted=false;return lib;}


function contentSnapshot(){
  const docs=snapshot();
  docs[0].keepAnnotations=true;
  return docs;
}
function layoutSnapshot(){
  const docs=snapshot();
  docs[0].layoutOnly=true;
  return docs;
}
function restoreHistory(from,to){
  const docs=from.pop();
  if(docs[0].layoutOnly){
    to.push(layoutSnapshot());
    const live=new Map(state.docs.flatMap(d=>d.pages.map(p=>[p.id,p])));
    for(const d of docs)d.pages=d.pages.map(p=>live.get(p.id)||p);
    delete docs[0].layoutOnly;
  }else if(docs[0].keepAnnotations){
    to.push(contentSnapshot());
    const live=new Map(state.docs.flatMap(d=>d.pages.map(p=>[p.id,p])));
    for(const d of docs)for(const page of d.pages){
      if(live.has(page.id))page.annotations=live.get(page.id).annotations;
      delete page.thumb;
    }
    delete docs[0].keepAnnotations;
  }else to.push(snapshot());
  state.docs=docs;
  modalPage=docs.flatMap(d=>d.pages).find(p=>p.id===modalPage?.id)||null;
  state.dirty=hasUnsaved();
  draw();
}
function scheduleCleanup(){
  clearTimeout(cleanupTimer);
  cleanupTimer=setTimeout(releaseClosedSources,150);
}
function releaseClosedSources(){
  if(tabSwitchBusy||state.busy||state.carry){scheduleCleanup();return;}
  const sources=new Set(),pages=new Set();
  for(const tab of documentTabs){
    const t=tab.id===activeDocumentTab?state:tab.saved;
    if(!t)continue;
    for(const docs of [t.docs,...t.history,...t.redo]){
      for(const d of docs)for(const p of d.pages){sources.add(p.source);pages.add(p.id);}
    }
  }
  for(const [id,source] of state.sources){
    if(sources.has(id))continue;
    state.sources.delete(id);
    source.pdf.destroy().catch(()=>{});
  }
  for(const id of inkHistories.keys())if(!pages.has(id))inkHistories.delete(id);
  if(!sources.size){
    continuousObserver?.disconnect();
    continuousSlots.clear();
    continuousKey='';
    const stage=$('#pageStage');
    zoomSurface.replaceChildren(stage);
    for(const c of [$('#large'),$('#ink')])c.width=c.height=1;
    textDisplay.replaceChildren();
  }
}
const thumbnailQueue=new Map();
let thumbnailWorkers=0;
function watchThumbnail(card,page){
  if($('#modal').open)return;
  if(page.thumb||(!page.annotations?.length&&!page.rotation&&state.sources.get(page.source).thumbs[page.index]?.startsWith('data:image/jpeg')))return;
  thumbnailObserver??=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const card=entry.target;
      if(entry.isIntersecting&&card.isConnected)thumbnailQueue.set(card,card.thumbnailPage);
      else thumbnailQueue.delete(card);
    }
    runThumbnails();
  },{rootMargin:'300px'});
  card.thumbnailPage=page;
  thumbnailObserver.observe(card);
}
function runThumbnails(){
  while(thumbnailWorkers<2&&thumbnailQueue.size){
    const [card,model]=thumbnailQueue.entries().next().value;
    thumbnailQueue.delete(card);
    if(!card.isConnected||$('#modal').open)continue;
    thumbnailWorkers++;
    renderThumbnail(card,model).catch(()=>{}).finally(()=>{thumbnailWorkers--;runThumbnails();});
  }
}
async function renderThumbnail(card,model){
  const source=state.sources.get(model.source);
  if(!source)return;
  const page=await source.pdf.getPage(model.index+1);
  const base=page.getViewport({scale:1});
  const viewport=page.getViewport({scale:Math.min(420/base.width,560/base.height)});
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(viewport.width);
  canvas.height=Math.ceil(viewport.height);
  await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
  if(model.annotations?.length||model.rotation){
    const old=pageSize;
    pageSize={width:base.width,height:base.height};
    try{drawMarks(canvas.getContext('2d'),model.annotations,canvas.width,canvas.height);}
    finally{pageSize=old;}
    const rotated=document.createElement('canvas');
    copyRotatedCanvas(canvas,rotated,model.rotation||0);
    model.thumb=rotated.toDataURL('image/jpeg',.9);
    if(card.isConnected)card.querySelector('img').src=model.thumb;
    return;
  }
  source.thumbs[model.index]=canvas.toDataURL('image/jpeg',.9);
  if(card.isConnected&&!model.thumb)card.querySelector('img').src=source.thumbs[model.index];
  canvas.width=canvas.height=0;
}


function positionPageArrows(){if(!$('#modal').open)return;const view=$('.viewer').getBoundingClientRect(),modal=$('#modal').getBoundingClientRect();for(const id of ['pagePrev','pageNext'])$('#'+id).style.left=(view.left+view.width/2-modal.left)+'px';$('#pagePrev').style.top=(view.top-modal.top+8)+'px';$('#pageNext').style.bottom=(modal.bottom-view.bottom+8)+'px';}new ResizeObserver(positionPageArrows).observe($('.viewer'));

let continuousKey='',continuousJump=false,continuousSwitch=false,continuousGeneration=0,continuousObserver=null,continuousTimer;
const continuousSlots=new Map();$('#pagePrev').hidden=true;$('#pageNext').hidden=true;
function currentContinuousDimensions(page){const source=state.sources.get(page.source),original=source.lib.getPage(page.index),box=original.getCropBox(),rotation=((original.getRotation().angle+(page.rotation||0))%360+360)%360,width=rotation===90||rotation===270?box.height:box.width,height=rotation===90||rotation===270?box.width:box.height;const nativeRotation=((original.getRotation().angle%360)+360)%360,nativeHeight=nativeRotation%180?box.width:box.height,scale=$('.viewer').clientHeight*zoom/nativeHeight;return {width:width*scale,height:height*scale};}
function preserveContinuousPage(){const slot=continuousSlots.get(modalPage?.id);if(!slot||!$('#large').width)return;const c=slot.querySelector('canvas.pagePreview'),large=$('#large');const combined=document.createElement('canvas');combined.width=large.width;combined.height=large.height;combined.getContext('2d').drawImage(large,0,0);drawMarks(combined.getContext('2d'),modalPage.annotations||[],combined.width,combined.height);copyRotatedCanvas(combined,c,modalPage.rotation||0);c.dataset.ready=String(zoom);c.hidden=false;}
function prepareContinuousPages(){const {doc}=pageLocation();if(!doc)return;const key=doc.pages.map(p=>p.id).join(',');if(key!==continuousKey){continuousGeneration++;continuousObserver?.disconnect();continuousSlots.clear();const stage=$('#pageStage');stage.remove();zoomSurface.replaceChildren();continuousKey=key;continuousObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const page=doc.pages.find(p=>String(p.id)===entry.target.dataset.page);if(page&&page!==modalPage)renderContinuousPreview(page,entry.target);}}, {root:$('.viewer'),rootMargin:'250px'});for(const page of doc.pages){const slot=document.createElement('div');slot.className='continuousPage';slot.dataset.page=page.id;const preview=document.createElement('canvas');preview.className='pagePreview';slot.append(preview);slot.addEventListener('pointerdown',e=>{if(page===modalPage||e.button!==0||e.target.closest?.('.pdfTextLayer'))return;e.preventDefault();e.stopPropagation();activateContinuousPage(page);});zoomSurface.append(slot);continuousSlots.set(page.id,slot);continuousObserver.observe(slot);}continuousSlots.get(modalPage.id)?.append(stage);}for(const page of doc.pages){const slot=continuousSlots.get(page.id),size=currentContinuousDimensions(page);slot.style.width=size.width+'px';slot.style.setProperty('--page-width',slot.style.width);slot.style.height=size.height+'px';}const slot=continuousSlots.get(modalPage.id);if(slot){slot.append($('#pageStage'));applyPageRotation();slot.querySelector('.pagePreview').hidden=true;}}
function positionContinuousPages(anchor){prepareContinuousPages();const viewer=$('.viewer'),stage=$('#pageStage'),rect=stage.getBoundingClientRect(),view=viewer.getBoundingClientRect();if(anchor){viewer.scrollLeft+=rect.left-view.left+anchor.u*rect.width-anchor.x;viewer.scrollTop+=rect.top-view.top+anchor.v*rect.height-anchor.y;}else if(continuousJump){viewer.scrollTop=stage.parentElement.offsetTop;viewer.scrollLeft=Math.max(0,(stage.parentElement.offsetWidth-viewer.clientWidth)/2);continuousJump=false;}const {doc}=pageLocation();for(const page of doc?.pages||[]){const slot=continuousSlots.get(page.id),r=slot.getBoundingClientRect();if(page!==modalPage&&r.bottom>view.top-250&&r.top<view.bottom+250)renderContinuousPreview(page,slot);}}
async function renderContinuousPreview(page,slot){const c=slot.querySelector('.pagePreview'),requestedZoom=zoom,generation=continuousGeneration;if(slot.dataset.rendering||c.dataset.ready===String(zoom))return;slot.dataset.rendering='1';try{const pdfPage=await state.sources.get(page.source).pdf.getPage(page.index+1),base=pdfPage.getViewport({scale:1}),cssHeight=$('.viewer').clientHeight*requestedZoom,scale=cssHeight/base.height,ratio=Math.min(2,Math.sqrt(12000000/(base.width*scale*cssHeight))),view=pdfPage.getViewport({scale:scale*ratio}),canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);await pdfPage.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;if(generation!==continuousGeneration||requestedZoom!==zoom||page===modalPage)return;const savedSize=pageSize;pageSize={width:base.width,height:base.height};try{drawMarks(canvas.getContext('2d'),page.annotations||[],canvas.width,canvas.height);}finally{pageSize=savedSize;}copyRotatedCanvas(canvas,c,page.rotation||0);c.dataset.ready=String(zoom);await renderSelectableText(page,slot);}catch(e){console.warn('Page preview',e);}finally{delete slot.dataset.rendering;}}
async function activateContinuousPage(page){if(continuousSwitch||pageTurning||zoomWorking||gesture||textDrag||page===modalPage||!$('#modal').open)return;continuousSwitch=true;try{commitText();preserveContinuousPage();updateThumbnail();modalPage=page;selected=-1;multiSelected.clear();setTool('select');await renderLarge();syncPageNav();}finally{continuousSwitch=false;}}
$('.viewer').addEventListener('scroll',()=>{clearTimeout(continuousTimer);continuousTimer=setTimeout(()=>{if(!$('#modal').open||continuousSwitch||zoomWorking||pdfSelectionDrag)return;const viewer=$('.viewer').getBoundingClientRect(),center=(viewer.top+viewer.bottom)/2,{doc}=pageLocation();let best=null,distance=Infinity;for(const page of doc?.pages||[]){const slot=continuousSlots.get(page.id);if(!slot)continue;const r=slot.getBoundingClientRect(),d=center<r.top?r.top-center:center>r.bottom?center-r.bottom:0;if(d<distance){best=page;distance=d;}if(r.bottom<viewer.top-2*viewer.height||r.top>viewer.bottom+2*viewer.height){const c=slot.querySelector('.pagePreview');if(page!==modalPage&&c.width>1){c.width=c.height=1;delete c.dataset.ready;}}}if(best)activateContinuousPage(best);},80);},{passive:true});

function handlePrintShortcut(e){if((e.ctrlKey||e.metaKey)&&!e.altKey&&(e.code==='KeyP'||e.key.toLowerCase()==='p')){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)printAppFile();}}window.addEventListener('keydown',handlePrintShortcut,{capture:true});

function rotationDelta(x,y){const angle=modalPage?.rotation||0;return angle===90?{x:y,y:-x}:angle===180?{x:-x,y:-y}:angle===270?{x:-y,y:x}:{x,y};}
function applyPageRotation(){const stage=$('#pageStage'),w=parseFloat(stage.style.width),h=parseFloat(stage.style.height),r=modalPage?.rotation||0;stage.style.transformOrigin='0 0';stage.style.transform=r===90?'translate('+h+'px,0) rotate(90deg)':r===180?'translate('+w+'px,'+h+'px) rotate(180deg)':r===270?'translate(0,'+w+'px) rotate(270deg)':'none';}
function copyRotatedCanvas(source,target,angle){target.width=angle%180?source.height:source.width;target.height=angle%180?source.width:source.height;const ctx=target.getContext('2d');ctx.save();if(angle===90){ctx.translate(target.width,0);ctx.rotate(Math.PI/2);}if(angle===180){ctx.translate(target.width,target.height);ctx.rotate(Math.PI);}if(angle===270){ctx.translate(0,target.height);ctx.rotate(-Math.PI/2);}ctx.drawImage(source,0,0);ctx.restore();}
const rotatePageButton=document.createElement('button');rotatePageButton.id='rotatePage';rotatePageButton.className='btn';rotatePageButton.title='顺时针旋转当前页 90°';rotatePageButton.setAttribute('aria-label',rotatePageButton.title);rotatePageButton.innerHTML="<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"26\" height=\"26\" viewBox=\"0 0 32 32\" fill=\"none\">\n<path d=\"M5 16V13 M5 11V9.5H6.5 M8.5 9.5H11.5 M13.5 9.5H16.5V11 M16.5 13V16 M16.5 18V21 M16.5 23V26\" stroke=\"#24436b\" stroke-width=\"1.5\" stroke-linecap=\"butt\" stroke-linejoin=\"miter\" opacity=\".65\"/>\n<rect x=\"5\" y=\"16.5\" width=\"18.5\" height=\"11.5\" stroke=\"#24436b\" stroke-width=\"1.8\"/>\n<path d=\"M16 4a11 11 0 0 1 11 11\" stroke=\"#24436b\" stroke-width=\"2\" stroke-linecap=\"round\"/>\n<path d=\"m23 12 4 4 3-4\" stroke=\"#24436b\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</svg>\r\n";$('#zoomDock').prepend(rotatePageButton);rotatePageButton.onclick=async()=>{if(state.busy||zoomWorking||continuousSwitch)return;const target=mostVisiblePdfPage();if(target&&target!==modalPage)await activateContinuousPage(target);if(target&&target!==modalPage)return;commitText();history(contentSnapshot());const rotationHistory=inkStack();rotationHistory.undo.push({rotationEntry:true,rotation:modalPage.rotation||0});rotationHistory.redo=[];modalPage.rotation=((modalPage.rotation||0)+90)%360;for(const slot of continuousSlots.values())delete slot.querySelector('.pagePreview').dataset.ready;selected=-1;multiSelected.clear();continuousJump=true;await renderLarge();updateThumbnail();};

function pageScreenPoint(x,y){const r=$('#ink').getBoundingClientRect(),s=parseFloat($('#ink').style.width)/pageSize.width,a=modalPage.rotation||0;return a===90?{x:r.right-y*s,y:r.top+x*s}:a===180?{x:r.right-x*s,y:r.bottom-y*s}:a===270?{x:r.left+y*s,y:r.bottom-x*s}:{x:r.left+x*s,y:r.top+y*s};}

function isViewerScrollbar(e){const v=$('.viewer'),r=v.getBoundingClientRect(),left=r.left+v.clientLeft,top=r.top+v.clientTop;return e.clientX<left||e.clientX>=left+v.clientWidth||e.clientY<top||e.clientY>=top+v.clientHeight;}

// Dedicated scrollbar shares the viewer's scrollTop with wheel navigation.
const pdfScrollRail=document.createElement('div');pdfScrollRail.id='pdfScrollRail';pdfScrollRail.setAttribute('role','scrollbar');pdfScrollRail.setAttribute('aria-label','滚动 PDF 页面');pdfScrollRail.setAttribute('aria-orientation','vertical');pdfScrollRail.tabIndex=0;const pdfScrollThumb=document.createElement('div');pdfScrollThumb.id='pdfScrollThumb';pdfScrollRail.append(pdfScrollThumb);$('#editorBody').append(pdfScrollRail);let pdfScrollDrag=null;
function syncPdfScrollbar(){const v=$('.viewer'),range=Math.max(0,v.scrollHeight-v.clientHeight),height=pdfScrollRail.clientHeight,thumb=Math.min(height,Math.max(36,height*v.clientHeight/Math.max(v.scrollHeight,1)));pdfScrollThumb.style.height=thumb+'px';pdfScrollThumb.style.top=(range?v.scrollTop/range*(height-thumb):0)+'px';pdfScrollRail.setAttribute('aria-valuemin','0');pdfScrollRail.setAttribute('aria-valuemax',String(Math.round(range)));pdfScrollRail.setAttribute('aria-valuenow',String(Math.round(v.scrollTop)));pdfScrollThumb.style.visibility=range?'visible':'hidden';}
pdfScrollRail.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();const v=$('.viewer'),r=pdfScrollRail.getBoundingClientRect(),thumb=pdfScrollThumb.getBoundingClientRect();pdfScrollDrag={id:e.pointerId,offset:e.clientY>=thumb.top&&e.clientY<=thumb.bottom?e.clientY-thumb.top:thumb.height/2};pdfScrollRail.setPointerCapture(e.pointerId);pdfScrollRail.focus({preventScroll:true});dragPdfScroll(e);});
function dragPdfScroll(e){if(pdfScrollDrag?.id!==e.pointerId)return;const v=$('.viewer'),r=pdfScrollRail.getBoundingClientRect(),track=r.height-pdfScrollThumb.offsetHeight;v.scrollTop=Math.max(0,Math.min(1,(e.clientY-r.top-pdfScrollDrag.offset)/Math.max(1,track)))*(v.scrollHeight-v.clientHeight);syncPdfScrollbar();}
pdfScrollRail.addEventListener('pointermove',dragPdfScroll);for(const type of ['pointerup','pointercancel','lostpointercapture'])pdfScrollRail.addEventListener(type,()=>pdfScrollDrag=null);pdfScrollRail.addEventListener('wheel',e=>{if(e.ctrlKey||e.metaKey)return;e.preventDefault();$('.viewer').scrollTop+=e.deltaY;},{passive:false});pdfScrollRail.addEventListener('keydown',e=>{const v=$('.viewer'),amount={ArrowDown:40,ArrowUp:-40,PageDown:v.clientHeight,PageUp:-v.clientHeight}[e.key];if(amount!==undefined){e.preventDefault();v.scrollTop+=amount;}if(e.key==='Home'||e.key==='End'){e.preventDefault();v.scrollTop=e.key==='Home'?0:v.scrollHeight;}});$('.viewer').addEventListener('scroll',syncPdfScrollbar,{passive:true});const pdfScrollObserver=new ResizeObserver(syncPdfScrollbar);pdfScrollObserver.observe($('.viewer'));pdfScrollObserver.observe(zoomSurface);

function mostVisiblePdfPage(){const v=$('.viewer').getBoundingClientRect();let best=modalPage,area=-1;for(const page of pageLocation().doc?.pages||[]){const r=continuousSlots.get(page.id)?.getBoundingClientRect();if(!r)continue;const visible=Math.max(0,Math.min(v.right,r.right)-Math.max(v.left,r.left))*Math.max(0,Math.min(v.bottom,r.bottom)-Math.max(v.top,r.top));if(visible>area){area=visible;best=page;}}return best;}

const pagePosition=document.createElement('span');pagePosition.id='pagePosition';pagePosition.setAttribute('aria-label','当前页与总页数');$('#zoomDock').prepend(pagePosition);
function updatePagePosition(){const doc=state.docs[activeSide],page=$('#modal').open?mostVisiblePdfPage():modalPage;const total=doc?.pages.length||0,current=total?Math.max(1,doc.pages.indexOf(page)+1):0;pagePosition.textContent='第 '+current+' / '+total+' 页';}
let pagePositionFrame=0;function schedulePagePosition(){if(pagePositionFrame)return;pagePositionFrame=requestAnimationFrame(()=>{pagePositionFrame=0;updatePagePosition();});}$('.viewer').addEventListener('scroll',schedulePagePosition,{passive:true});new MutationObserver(schedulePagePosition).observe(zoomSurface,{childList:true,subtree:true});window.addEventListener('resize',schedulePagePosition);updatePagePosition();

// Selectable original text and local OCR. The layer is transparent and never changes page pixels.
async function renderSelectableText(model,slot){if(!slot)return;const source=state.sources.get(model.source),page=await source.pdf.getPage(model.index+1),base=page.getViewport({scale:1}),scale=$('.viewer').clientHeight*zoom/base.height,key=[scale,model.rotation||0,JSON.stringify(model.ocr||null)].join(':');let layer=slot.querySelector('.pdfTextLayer');if(layer?.dataset.key===key)return;if(layer)layer.remove();layer=document.createElement('div');layer.className='pdfTextLayer textLayer';layer.dataset.key=key;slot.append(layer);const viewport=page.getViewport({scale,rotation:(page.rotate+(model.rotation||0))%360});layer.style.setProperty('--total-scale-factor',scale);layer.style.width=viewport.width+'px';layer.style.height=viewport.height+'px';if(model.ocr?.words?.length){const holder=document.createElement('div');holder.style.cssText='position:absolute;inset:0;transform-origin:0 0';const r=model.rotation||0,w=base.width*scale,h=base.height*scale;holder.style.transform=r===90?'translate('+h+'px,0) rotate(90deg)':r===180?'translate('+w+'px,'+h+'px) rotate(180deg)':r===270?'translate(0,'+w+'px) rotate(270deg)':'';layer.append(holder);const context=document.createElement("canvas").getContext("2d");for(const [wordIndex,word] of model.ocr.words.entries()){const next=model.ocr.words[wordIndex+1],separator=!next||next.line!==word.line?'\n':(/[\p{Script=Han}，。；：、！？（）《》【】]$/u.test(word.text)&&/^[\p{Script=Han}，。；：、！？（）《》【】\d]/u.test(next.text)||/\d$/.test(word.text)&&/^\p{Script=Han}/u.test(next.text)?'':' ');const span=document.createElement('span');span.textContent=word.text+separator;span.style.cssText='left:'+word.x*scale+'px;top:'+word.y*scale+'px;font-size:'+word.height*scale+'px;font-family:Arial,"Microsoft YaHei";height:'+word.height*scale+'px;';holder.append(span);context.font=word.height*scale+'px Arial, "Microsoft YaHei"';const textWidth=context.measureText(word.text).width||1;span.style.transform='scaleX('+(word.width*scale/textWidth)+')';}}else{const text=await page.getTextContent();if(!layer.isConnected)return;const task=new pdfjs.TextLayer({textContentSource:text,container:layer,viewport});await task.render();} }
// Merge adjacent glyphs visually without changing the browser selection or copied text.
function paintPdfSelection(){
  const selection=getSelection(),range=selectionOnPdf()?selection.getRangeAt(0):null;
  for(const layer of document.querySelectorAll('#modal .pdfTextLayer')){
    layer.querySelector('.selectionBands')?.remove();
    layer.classList.remove('banded');
    if(!range||!range.intersectsNode(layer))continue;
    const boxes=[],part=document.createRange();
    for(const span of layer.querySelectorAll('span')){
      const node=span.firstChild;
      if(node?.nodeType!==3||!range.intersectsNode(node)||!node.textContent.trim())continue;
      part.setStart(node,node===range.startContainer?range.startOffset:0);
      part.setEnd(node,node===range.endContainer?range.endOffset:node.length);
      if(part.collapsed)continue;
      for(const r of part.getClientRects()){
        if(r.width<.5||!r.height)continue;
        let last=boxes.at(-1);
        const overlap=last&&Math.min(last.bottom,r.bottom)-Math.max(last.top,r.top);
        if(last&&overlap>.45*Math.min(last.bottom-last.top,r.height)&&
           Math.max(r.left-last.right,last.left-r.right)<1.5*Math.max(last.bottom-last.top,r.height)){
          last.left=Math.min(last.left,r.left);last.right=Math.max(last.right,r.right);
          last.top=Math.min(last.top,r.top);last.bottom=Math.max(last.bottom,r.bottom);
        }else boxes.push({left:r.left,top:r.top,right:r.right,bottom:r.bottom});
      }
    }
    if(!boxes.length)continue;
    const origin=layer.getBoundingClientRect(),bands=document.createElement('div');
    bands.className='selectionBands';bands.setAttribute('aria-hidden','true');
    for(const b of boxes){
      const band=document.createElement('div');
      band.style.cssText='position:absolute;background:#2d7deb;left:'+(b.left-origin.left)+'px;top:'+(b.top-origin.top)+'px;width:'+(b.right-b.left)+'px;height:'+(b.bottom-b.top)+'px';
      bands.append(band);
    }
    layer.append(bands);layer.classList.add('banded');
  }
}
document.addEventListener('selectionchange',paintPdfSelection);
function selectionOnPdf(){const s=getSelection();return s&&!s.isCollapsed&&s.anchorNode?.parentElement?.closest('.pdfTextLayer');}
window.addEventListener('pointermove',e=>{if(pdfSelectionDrag||tool!=='select'||!modalPage)return;const stage=$('#pageStage').getBoundingClientRect();const over=e.clientX>=stage.left&&e.clientX<=stage.right&&e.clientY>=stage.top&&e.clientY<=stage.bottom;const layer=continuousSlots.get(modalPage.id)?.querySelector('.pdfTextLayer');if(layer)layer.classList.toggle('annotationHit',over&&hitInk(pos(e))>=0);},{capture:true});
window.addEventListener('pointerdown',e=>{if(!e.target.closest?.('.pdfTextLayer')||tool!=='select'||panSpace)return;selected=-1;multiSelected.clear();commitText();paintInk();syncInkButtons();},{capture:true});
for(const [id,key,label] of [['undo','undo','撤销 · Ctrl+Z'],['redo','redo','重做 · Ctrl+Shift+Z / Ctrl+Y']]){iconButton($('#'+id),key,label);$('#'+id).classList.remove('historyIcon');}
async function exportOcrText(doc,copy,model){if(!model.ocr?.words?.length)return;const {PDFName}=PDFLib,ctx=doc.context,characters=[...new Set(model.ocr.words.flatMap(w=>Array.from(w.text)))],map=new Map(characters.map((c,i)=>[c,i+1]));const hex=n=>n.toString(16).padStart(4,'0').toUpperCase(),utf16=s=>Array.from({length:s.length},(_,i)=>hex(s.charCodeAt(i))).join('');let cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /OCRUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';for(let i=0;i<characters.length;i+=100){const chars=characters.slice(i,i+100);cmap+=chars.length+' beginbfchar\n'+chars.map(c=>'<'+hex(map.get(c))+'> <'+utf16(c)+'>').join('\n')+'\nendbfchar\n';}cmap+='endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';const unicode=ctx.register(ctx.flateStream(cmap)),descriptor=ctx.register(ctx.obj({Type:'FontDescriptor',FontName:'OCRUnicode',Flags:4,FontBBox:[0,-200,1000,1000],ItalicAngle:0,Ascent:800,Descent:-200,CapHeight:800,StemV:80})),descendant=ctx.register(ctx.obj({Type:'Font',Subtype:'CIDFontType2',BaseFont:'OCRUnicode',CIDSystemInfo:{Registry:PDFLib.PDFString.of('Adobe'),Ordering:PDFLib.PDFString.of('Identity'),Supplement:0},FontDescriptor:descriptor,DW:1000,...(model.ocr.glyphWidths?{W:characters.flatMap(c=>[map.get(c),[model.ocr.glyphWidths[c]??1000]])}:{}),CIDToGIDMap:'Identity'})),font=ctx.register(ctx.obj({Type:'Font',Subtype:'Type0',BaseFont:'OCRUnicode',Encoding:'Identity-H',DescendantFonts:[descendant],ToUnicode:unicode}));const name=copy.node.newFontDictionary('OCR',font),page=await state.sources.get(model.source).pdf.getPage(model.index+1),v=page.getViewport({scale:1});let stream='q\nBT\n/'+name.decodeText()+' 1 Tf\n3 Tr\n';for(const word of model.ocr.words){const chars=Array.from(word.text);if(!chars.length)continue;const p=v.convertToPdfPoint(word.x,word.y+(word.baseline??word.height*.82)),x=v.convertToPdfPoint(word.x+(word.fontSize??word.width/chars.length),word.y+word.height*.82),y=v.convertToPdfPoint(word.x,word.y+word.height*.82-word.height);stream+=[x[0]-p[0],x[1]-p[1],y[0]-p[0],y[1]-p[1],p[0],p[1]].map(n=>n.toFixed(4)).join(' ')+' Tm\n';if(word.advances){const unit=word.width/chars.length;stream+='['+chars.map((c,i)=>'<'+hex(map.get(c))+'> '+(1000-word.advances[i]/unit*1000).toFixed(4)).join(' ')+'] TJ\n';}else stream+='<'+chars.map(c=>hex(map.get(c))).join('')+'> Tj\n';}stream+='ET\nQ';const output=ctx.flateStream(stream);
if(model.ocr.glyphWidths)output.dict.set(PDFLib.PDFName.of('LocalPDFTextV1'),PDFLib.PDFBool.True);
copy.node.addContentStream(ctx.register(output));}

// Keep selection endpoints on the visual row under the pointer, including blank line ends.
let pdfSelectionDrag=null;
function pdfTextCaret(span,x){const node=span.firstChild;if(!node||node.nodeType!==3)return null;const length=node.textContent.length,range=document.createRange();let best=0,distance=Infinity;for(let i=0;i<=length;i++){range.setStart(node,i);range.setEnd(node,i);const r=range.getBoundingClientRect();const d=Math.abs(r.left-x);if(d<distance){distance=d;best=i;}}return {node,offset:best};}
function pdfVisualCaret(x,y){const spans=[...document.querySelectorAll('#modal .pdfTextLayer span')].filter(s=>s.firstChild?.nodeType===3&&s.textContent.trim()).map(span=>({span,rect:span.getBoundingClientRect()})).filter(v=>v.rect.width>0&&v.rect.height>0);if(!spans.length)return null;let closest=spans[0],distance=Infinity;for(const item of spans){const r=item.rect,d=y<r.top?r.top-y:y>r.bottom?y-r.bottom:0;if(d<distance){distance=d;closest=item;}}const center=(closest.rect.top+closest.rect.bottom)/2;const row=spans.filter(v=>center>=v.rect.top&&center<=v.rect.bottom);let chosen=closest,horizontal=Infinity;for(const item of row){const r=item.rect,d=x<r.left?r.left-x:x>r.right?x-r.right:0;if(d<horizontal){horizontal=d;chosen=item;}}return pdfTextCaret(chosen.span,x);}
function endPdfSelection(){pdfSelectionDrag=null;document.body.classList.remove('pdfSelecting');}
window.addEventListener('pointerdown',e=>{if(e.button!==0)return;const span=e.target.closest?.('.pdfTextLayer span');if(!span||tool!=='select'||panSpace){if(selectionOnPdf())getSelection().removeAllRanges();return;}const anchor=pdfTextCaret(span,e.clientX);if(!anchor)return;commitText();selected=-1;multiSelected.clear();paintInk();syncInkButtons();getSelection().setBaseAndExtent(anchor.node,anchor.offset,anchor.node,anchor.offset);pdfSelectionDrag={anchor,id:e.pointerId};document.body.classList.add('pdfSelecting');span.setPointerCapture(e.pointerId);e.preventDefault();e.stopImmediatePropagation();},{capture:true});
window.addEventListener('pointermove',e=>{if(!pdfSelectionDrag||e.pointerId!==pdfSelectionDrag.id)return;const end=pdfVisualCaret(e.clientX,e.clientY),start=pdfSelectionDrag.anchor;if(end&&start.node.isConnected)getSelection().setBaseAndExtent(start.node,start.offset,end.node,end.offset);e.preventDefault();e.stopImmediatePropagation();},{capture:true});
window.addEventListener('pointerup',e=>{if(!pdfSelectionDrag||e.pointerId!==pdfSelectionDrag.id)return;endPdfSelection();e.stopImmediatePropagation();},{capture:true});
window.addEventListener('pointercancel',endPdfSelection,{capture:true});window.addEventListener('blur',endPdfSelection);document.addEventListener('lostpointercapture',endPdfSelection,true);
window.addEventListener('dblclick',e=>{const span=e.target.closest?.('.pdfTextLayer span');if(!span||tool!=='select'||panSpace)return;const point=pdfTextCaret(span,e.clientX);if(!point)return;const text=point.node.textContent;let start=Math.min(point.offset,Math.max(0,text.length-1)),end=start;const word=c=>!!c&&/[\p{L}\p{N}_]/u.test(c);while(start>0&&word(text[start-1]))start--;while(end<text.length&&word(text[end]))end++;getSelection().setBaseAndExtent(point.node,start,point.node,end);e.preventDefault();},{capture:true});
// Copy plain text instead of positioned HTML fragments from the PDF text layer.
function cleanPdfCopiedText(text){return text.replace(/(\d)[ \t]+(?=[年月日])/g,'$1').replace(/([\p{Script=Han}])[ \t]+(?=[（《【])/gu,'$1').replace(/\u00a0/g,' ').replace(/(\S)[ \u3000]{2,}(?=\S)/g,'$1 ').replace(/([\p{Script=Han}])[ \t\u3000]+(?=[\p{Script=Han}])/gu,'$1').replace(/([\p{Script=Han}])[ \t\u3000]+(?=[，。；：、！？）》】])/gu,'$1').replace(/([（《【，。；：、！？）》】])[ \t\u3000]+(?=[\p{Script=Han}])/gu,'$1');}
document.addEventListener('copy',e=>{if(!selectionOnPdf()||!e.clipboardData)return;e.clipboardData.setData('text/plain',cleanPdfCopiedText(getSelection().toString()));e.preventDefault();});

// Preserve selectable Unicode text while retaining the exact rendered annotation appearance.
async function exportAnnotationText(doc,page,model){const ctx=document.createElement('canvas').getContext('2d');for(const a of model.annotations||[]){if(a.type!=='text'||!a.text)continue;const words=[],glyphWidths={};ctx.font=`${a.bold?'bold ':''}${a.size}px "${a.font}"`;const metrics=ctx.measureText('Hg国'),ascent=metrics.fontBoundingBoxAscent??a.size*.9,descent=metrics.fontBoundingBoxDescent??a.size*.25,baseline=(a.size*1.3-ascent-descent)/2+ascent;for(const [i,line] of textLines(a,ctx).entries()){const y=a.y+i*a.size*1.3;if(y+baseline>a.y+(a.h||10000))break;let width=0,text='';for(const ch of Array.from(line)){const advance=ctx.measureText(ch).width;if(width+advance>(a.w||10000)+.01)break;text+=ch;width+=advance;glyphWidths[ch]=advance/a.size*1000;}if(width>0)words.push({text,x:a.x,y,width,height:a.size*1.3,baseline,line:i,fontSize:a.size});}if(words.length)await exportOcrText(doc,page,{...model,ocr:{words,glyphWidths}});}}

function hasSignedSource(side){return state.docs[side].pages.some(p=>state.sources.get(p.source)?.signed);}
function unchangedSignedBytes(side){const pages=state.docs[side].pages,source=pages.length&&state.sources.get(pages[0].source);if(!source?.signed||!source.originalBytes||pages.length!==source.pdf.numPages)return null;return pages.every((p,i)=>p.source===pages[0].source&&p.index===i&&!(p.rotation||0)&&!p.annotations?.length&&!p.ocr)?source.originalBytes:null;}

const findBar=document.createElement('form');
findBar.id='pdfFind';
findBar.hidden=true;
findBar.innerHTML='<input type="search" aria-label="查找文字" placeholder="查找文字"><output aria-live="polite"></output><button type="button" class="btn" title="上一处 (Shift+Enter)">↑</button><button type="submit" class="btn" title="下一处 (Enter)">↓</button><button type="button" class="btn" title="关闭 (Esc)">×</button>';
$('#modal').append(findBar);
const findInput=findBar.querySelector('input'),findCount=findBar.querySelector('output');
let findVersion=0,findHits=[],findIndex=-1,findTimer;
function clearFind(){
  ++findVersion;
  clearTimeout(findTimer);
  findHits=[];
  findIndex=-1;
  findCount.textContent='';
  CSS.highlights?.delete('pdf-find');
  document.querySelector('.stableText.found')?.classList.remove('found');
}
function closeFind(){clearFind();findBar.hidden=true;}
$('#modal').addEventListener('close',closeFind);
function normalizedText(text){return text.toLowerCase().replace(/\s/g,'');}
async function searchDocument(){
  clearFind();
  const query=normalizedText(findInput.value),version=findVersion;
  if(!query)return;
  const pages=pageLocation().doc.pages;
  findCount.textContent='查找中…';
  try{
    for(const page of pages){
      const source=state.sources.get(page.source);
      const text=page.ocr?.words?.length?page.ocr.words.map(w=>w.text).join(''):
        (await (await source.pdf.getPage(page.index+1)).getTextContent()).items.map(i=>i.str||'').join('');
      if(version!==findVersion)return;
      const parts=[text,...(page.annotations||[]).filter(a=>a.type==='text').map(a=>a.text)];
      parts.forEach((part,i)=>{
        const value=normalizedText(part);
        for(let at=value.indexOf(query);at>=0;at=value.indexOf(query,at+query.length))
          findHits.push({page,annotation:i-1,at,length:query.length});
      });
    }
    if(findHits.length)await visitHit(1);
    else findCount.textContent='无结果';
  }catch{if(version===findVersion)findCount.textContent='查找失败';}
}
async function visitHit(step){
  if(!findHits.length)return;
  findIndex=(findIndex+step+findHits.length)%findHits.length;
  const hit=findHits[findIndex],version=findVersion;
  findCount.textContent=(findIndex+1)+' / '+findHits.length;
  CSS.highlights?.delete('pdf-find');
  document.querySelector('.stableText.found')?.classList.remove('found');
  if(modalPage!==hit.page)await activateContinuousPage(hit.page);
  if(version!==findVersion||modalPage!==hit.page||hit!==findHits[findIndex])return;
  const slot=continuousSlots.get(hit.page.id);
  if(hit.annotation>=0){
    const box=slot.querySelectorAll('.stableText')[hit.annotation];
    box?.classList.add('found');
    box?.scrollIntoView({block:'center',inline:'nearest'});
    return;
  }
  await renderSelectableText(hit.page,slot);
  if(version!==findVersion||hit!==findHits[findIndex])return;
  const range=new Range();
  let offset=0;
  for(const span of slot.querySelectorAll('.pdfTextLayer span')){
    const node=span.firstChild;
    if(node?.nodeType!==3)continue;
    for(let i=0;i<node.length;i++){
      if(/\s/.test(node.data[i]))continue;
      if(offset===hit.at)range.setStart(node,i);
      if(++offset===hit.at+hit.length){
        range.setEnd(node,i+1);
        CSS.highlights?.set('pdf-find',new Highlight(range));
        span.scrollIntoView({block:'center',inline:'nearest'});
        return;
      }
    }
  }
  slot.scrollIntoView({block:'start'});
}
findBar.onsubmit=e=>{e.preventDefault();visitHit(1);};
findBar.querySelector('button').onclick=()=>visitHit(-1);
findBar.querySelector('button:last-child').onclick=closeFind;
findInput.oninput=()=>{clearFind();findTimer=setTimeout(searchDocument,180);};
window.addEventListener('keydown',e=>{
  if(!$('#modal').open||e.isComposing||document.querySelector('dialog[open]:not(#modal)'))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
    e.preventDefault();e.stopImmediatePropagation();commitText();
    findBar.hidden=false;findInput.focus();findInput.select();searchDocument();
  }else if(!findBar.hidden&&e.key==='Escape'){
    e.preventDefault();e.stopImmediatePropagation();closeFind();
  }else if(e.target===findInput){
    e.stopImmediatePropagation();
    if(e.key==='Enter'){e.preventDefault();if(findHits.length)visitHit(e.shiftKey?-1:1);else searchDocument();}
  }
},true);
