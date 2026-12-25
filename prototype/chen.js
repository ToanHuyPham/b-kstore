// BẢN NHÁP: nút Chèn trong màn hình Viết: đính kèm file, link tới Tài liệu, Sơ đồ ngay trong bài, vẽ ASCII. Không lưu gì.
(()=>{
const {P,S,$,ic,esc,attr,toast,nav,render,ty,block,figure,TXT,saveW}=window.APP;
Object.assign(P,{clip:'M16 7l-7 7a2 2 0 0 0 3 3l7-7a4 4 0 0 0-6-6l-7 7a6 6 0 0 0 9 9l6-6',ascii:'M3 5h18v14H3zM7 9h4M7 12h10M7 15h6',
 abox:'M5 5h14v14H5z',aline:'M4 7h10v10h6',aarr:'M4 7h10v10h4M16 14l3 3-3 3',atext:'M5 6h14M12 6v13M9 19h6',aera:'M8 20h12M5 15l9-9 5 5-6 6H8z',file:'M6 3h8l4 4v14H6zM14 3v4h4',plus:P.plus||'M12 5v14M5 12h14',x:'M6 6l12 12M18 6L6 18'});
const OKK={md:'md',txt:'txt',pdf:'pdf',docx:'docx',xlsx:'xlsx',pptx:'pptx',html:'html',htm:'html',epub:'epub',png:'png',jpg:'jpg',jpeg:'jpg',gif:'png',webp:'png',mp3:'mp3',m4a:'mp3',wav:'mp3',mp4:'mp4',webm:'mp4'};
const flat=b=>{b.docs=b.sec.flatMap(s=>s.l);b.done=b.docs.filter(x=>x.st==='done').length};
const kb=n=>n>1e6?(n/1e6).toFixed(1)+' MB':Math.max(1,Math.round(n/1e3))+' KB';
const BX=d=>DOCS.indexOf(d)>=0?`${d.b.t} › ${d.sec}`:'';
// các mẩu chèn vào bài. contenteditable=false để không gõ lọt vào giữa
const chipAtt=(d,sz)=>`<a class="x-att" data-doc="${d.id}" contenteditable="false" title="Bấm đúp để mở">${ic('clip')}<b>${d.t}.${d.ext||d.k}</b><small>${ty(d)}${sz?' · '+sz:''}</small></a>`;
const chipRef=d=>`<a class="x-ref" data-doc="${d.id}" contenteditable="false" title="${attr(BX(d))}. Bấm đúp để mở">${ic(d.k==='sodo'?'map':'file')}${d.t}</a>`;
const emb=d=>`<figure class="x-emb" data-emb="${d.id}" contenteditable="false">${d.g.n.length?window.SDstill(d.g):'<div class="x-emb0">Sơ đồ trống</div>'}<figcaption>${ic('map')}<b>${d.t}</b><span>Bấm đúp để mở và sửa sơ đồ</span></figcaption></figure>`;
const asc=t=>`<pre class="ascii" contenteditable="false" title="Bấm đúp để sửa hình">${esc(t)}</pre>`;

// giữ chỗ con trỏ trong bài trước khi mở hộp thoại, để chèn đúng chỗ
let R=null,R0=null;const keep=()=>{const s=getSelection(),b=$('wb');R=s.rangeCount&&b?.contains(s.anchorNode)?s.getRangeAt(0).cloneRange():R0};
document.addEventListener('selectionchange',()=>{const s=getSelection();if(s.rangeCount&&$('wb')?.contains(s.anchorNode))R0=s.getRangeAt(0).cloneRange()});
document.addEventListener('mousedown',e=>{if(e.target.closest('.w-ins [data-more]'))e.preventDefault()});
const inline=h=>{const b=$('wb');b.focus();const s=getSelection();s.removeAllRanges();if(R&&b.contains(R.startContainer))s.addRange(R);else{s.selectAllChildren(b);s.collapseToEnd()}
 document.execCommand('insertHTML',false,h+'&nbsp;');saveW()};

document.body.insertAdjacentHTML('beforeend','<dialog id="cdl" class="x-dlg x-cdl"></dialog><input type="file" id="catt" multiple hidden>');
const C=$('cdl');
const dlg=(h,body,foot,wide)=>{C.className='x-dlg x-cdl'+(wide?' wide':'');C.innerHTML=`<header><h2>${h}</h2><button class="ib" data-cx aria-label="Đóng">${ic('x')}</button></header><div class="x-db">${body}</div><footer>${foot}</footer>`;C.showModal()};

// ---- Đính kèm file: file thành một Tài liệu ngay sau bài, bài có link tới nó
const att=files=>{const w=S.w;if(!w)return;const l=w.sec.l;let at=w.d?l.indexOf(w.d)+1:l.length,n=0,out=[];
 for(const f of files){const ext=f.name.split('.').pop().toLowerCase(),k=OKK[ext];
  if(!k){toast(`Không đính kèm được ${f.name}: loại .${ext} không đọc được trong app`);continue}
  const d={id:DOCS.length,b:w.b,sec:w.sec.t,t:attr(f.name.replace(/\.[^.]+$/,'')),k,ext,st:'new',old:[],body:'',att:true,...(k==='pdf'?{pg:12}:{})};
  DOCS.push(d);l.splice(at++,0,d);out.push(chipAtt(d,kb(f.size)));n++}
 if(!n)return;flat(w.b);block(`<p>${out.join(' ')}</p><p><br></p>`);toast(`Đã thêm ${n} file vào Mục ${w.sec.t}, ngay sau bài này. File gốc trên máy không đổi`)};
$('catt').onchange=e=>{att([...e.target.files]);e.target.value=''};

// ---- Link tới Tài liệu khác trong Thư viện
const refList=q=>{const k=q.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/đ/g,'d').toLowerCase(),me=S.w?.d;
 const hit=DOCS.filter(d=>d!==me&&d.b&&(d.t+' '+d.b.t).normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/đ/g,'d').toLowerCase().includes(k)).slice(0,40);
 return hit.length?hit.map(d=>`<button class="x-pick" data-cref="${d.id}">${ic(d.k==='sodo'?'map':'file')}<span><b>${d.t}</b><small>${d.b.t} › ${d.sec} · ${ty(d)}</small></span></button>`).join(''):'<p class="x-sum">Không thấy Tài liệu nào.</p>'};
const ref=()=>{keep();dlg('Link tới Tài liệu',`<label class="x-q">${ic('search')}<input id="cq" placeholder="Tìm theo tên Tài liệu hoặc Sách" autocomplete="off"></label><div class="x-picks" id="cl">${refList('')}</div><p class="x-sum">Đổi tên hay chuyển Tài liệu sang Mục khác thì link vẫn đúng.</p>`,
 '<span class="b-gap"></span><button class="b-btn" data-cx>Hủy</button>');$('cq').oninput=e=>{$('cl').innerHTML=refList(e.target.value)};$('cq').focus()};

// ---- Sơ đồ ngay trong bài: chọn sơ đồ có sẵn hoặc tạo mới
const sd=()=>{keep();const L=DOCS.filter(d=>d.k==='sodo'&&d.g);
 dlg('Chèn Sơ đồ',`<div class="x-sds"><button class="x-sdc new" data-csd="new">${ic('plus')}<b>Sơ đồ mới</b><small>Tạo trong Mục ${S.w?.sec.t||''}, vẽ sau</small></button>${L.map(d=>`<button class="x-sdc" data-csd="${d.id}"><span class="x-sdt">${d.g.n.length?window.SDstill(d.g):''}</span><b>${d.t}</b><small>${d.b.t}</small></button>`).join('')}</div>
 <p class="x-sum">Sơ đồ là một Tài liệu riêng. Sửa sơ đồ thì hình trong bài tự đổi theo.</p>`,'<span class="b-gap"></span><button class="b-btn" data-cx>Hủy</button>',true)};
const putSd=id=>{let d;if(id==='new'){const w=S.w,l=w.sec.l;d={id:DOCS.length,b:w.b,sec:w.sec.t,t:'Sơ đồ mới',k:'sodo',st:'done',own:true,old:[],body:'',g:{n:[],e:[],ink:[]}};
 DOCS.push(d);l.splice(w.d?l.indexOf(w.d)+1:l.length,0,d);flat(w.b);toast(`Đã tạo "Sơ đồ mới" trong Mục ${w.sec.t}. Bấm đúp vào hình để vẽ`)}else d=DOCS[+id];
 C.close();restore();figure(emb(d))};
const restore=()=>{const b=$('wb'),s=getSelection();if(!b||OPT.done)return;b.focus();if(R&&b.contains(R.startContainer)){s.removeAllRanges();s.addRange(R)}};

// ---- Vẽ ASCII: lưới ký tự, kéo để vẽ hộp, đường, mũi tên; gõ chữ; tẩy
const AW=90,AH=26,TL=[['box','abox','Hộp','B'],['line','aline','Đường','L'],['arr','aarr','Mũi tên','A'],['text','atext','Chữ','T'],['era','aera','Tẩy','E']];
let G,U=[],tool='box',p0=null,cur=null,car=null,edEl=null,OPT={},cw=8,chh=18;
const blank=()=>Array.from({length:AH},()=>Array(AW).fill(' '));
const load=s=>{G=blank();s.replace(/\s+$/,'').split('\n').slice(0,AH).forEach((l,y)=>[...l].slice(0,AW).forEach((c,x)=>G[y][x]=c))};
const cp=g=>g.map(r=>r.slice());
const ok=(x,y)=>x>=0&&y>=0&&x<AW&&y<AH;
const put=(g,x,y,c)=>{if(!ok(x,y))return;const o=g[y][x];if(c==='-'&&/[|+]/.test(o)||c==='|'&&/[-+]/.test(o))c='+';else if(/[<>^v]/.test(o)&&/[-|]/.test(c))c=o;g[y][x]=c};
const hl=(g,a,b,y)=>{for(let x=Math.min(a,b);x<=Math.max(a,b);x++)put(g,x,y,'-')};
const vl=(g,a,b,x)=>{for(let y=Math.min(a,b);y<=Math.max(a,b);y++)put(g,x,y,'|')};
const shape=(g,a,b)=>{if(tool==='box'){const x0=Math.min(a.x,b.x),x1=Math.max(a.x,b.x),y0=Math.min(a.y,b.y),y1=Math.max(a.y,b.y);if(x1-x0<1||y1-y0<1)return;
  hl(g,x0,x1,y0);hl(g,x0,x1,y1);vl(g,y0,y1,x0);vl(g,y0,y1,x1);[[x0,y0],[x1,y0],[x0,y1],[x1,y1]].forEach(([x,y])=>g[y][x]='+')}
 else if(tool==='line'||tool==='arr'){if(a.x===b.x&&a.y===b.y)return;hl(g,a.x,b.x,a.y);vl(g,a.y,b.y,b.x);if(a.x!==b.x&&a.y!==b.y)g[a.y][b.x]='+';
  if(tool==='arr')g[b.y][b.x]=a.y!==b.y?(b.y>a.y?'v':'^'):(b.x>a.x?'>':'<')}};
const era=(g,c)=>{for(let dx=-1;dx<=1;dx++)if(ok(c.x+dx,c.y))g[c.y][c.x+dx]=' '};
const paintA=()=>{const g=p0&&cur&&tool!=='era'?(()=>{const t=cp(G);shape(t,p0,cur);return t})():G;$('ag').textContent=g.map(r=>r.join('')).join('\n');
 const k=$('acar');if(car){k.hidden=false;k.style.transform=`translate(${car.x*cw}px,${car.y*chh}px)`}else k.hidden=true;
 const h=$('ahov');if(cur&&!car&&!p0){h.hidden=false;h.style.transform=`translate(${cur.x*cw}px,${cur.y*chh}px)`}else h.hidden=true;
 $('apos').textContent=cur?`Cột ${cur.x+1}, dòng ${cur.y+1}`:''};
const cell=e=>{const r=$('ag').getBoundingClientRect();return {x:Math.max(0,Math.min(AW-1,Math.floor((e.clientX-r.left)/cw))),y:Math.max(0,Math.min(AH-1,Math.floor((e.clientY-r.top)/chh)))}};
const snap=()=>{U.push(cp(G));if(U.length>60)U.shift()};
const setTool=t=>{tool=t;car=null;C.querySelectorAll('[data-at]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.at===t));$('agw').dataset.t=t;
 $('ahint').textContent={box:'Kéo để vẽ hộp. Hai đường cắt nhau tự thành dấu +.',line:'Kéo để vẽ đường. Đi ngang trước, rồi xuống, tự bẻ góc.',arr:'Kéo để vẽ đường có mũi tên ở cuối.',text:'Bấm vào một ô rồi gõ. Enter xuống dòng, phím mũi tên để di chuyển, Esc để thôi.',era:'Kéo để tẩy.'}[t];paintA()};
const trim=()=>{let L=G.map(r=>r.join('').replace(/\s+$/,''));while(L.length&&!L[0])L.shift();while(L.length&&!L[L.length-1])L.pop();
 const m=Math.min(...L.filter(x=>x).map(x=>x.match(/^ */)[0].length));return L.map(x=>x.slice(m)).join('\n')};
const ascii=(el,o)=>{OPT=o||{};edEl=el||null;if(!el&&!OPT.done)keep();load(el?el.textContent:OPT.text||'');U=[];p0=cur=car=null;
 dlg(OPT.title||(el?'Sửa hình ASCII':'Vẽ ASCII'),`<div class="x-at" role="toolbar">${TL.map(([t,i,n,k])=>`<button class="wt" data-at="${t}" title="${n} (${k})">${ic(i)}${n}</button>`).join('')}<span class="wsep"></span><button class="wt" data-au title="Lùi lại (Ctrl+Z)">${ic('undo')}</button><button class="wt" data-aclr title="Xóa hết">${ic('trash')}Xóa hết</button><span class="b-gap"></span><small id="apos"></small></div>
 <div class="x-agw" id="agw"><div class="x-agi"><pre id="ag" aria-label="Lưới vẽ ASCII ${AW} cột, ${AH} dòng"></pre><i id="acar" hidden></i><i id="ahov" hidden></i></div></div><p class="x-sum" id="ahint"></p>`,
 `<small class="x-sum">${OPT.done?'Bìa co theo khung, chữ đơn giản như + - | / \\ dễ nhìn nhất.':'Lưu trong file .md thành khối code, mở bằng app nào cũng thấy đúng hình.'}</small><span class="b-gap"></span><button class="b-btn" data-cx>Hủy</button><button class="big" data-aok>${OPT.ok||(el?'Cập nhật':'Chèn vào bài')}</button>`,true);
 const m=document.createElement('span');m.textContent='M'.repeat(20);$('ag').append(m);cw=m.getBoundingClientRect().width/20;m.remove();
 chh=parseFloat(getComputedStyle($('ag')).lineHeight)||18;$('agw').style.setProperty('--cw',cw+'px');$('agw').style.setProperty('--ch',chh+'px');setTool('box')};
C.addEventListener('pointerdown',e=>{if(!e.target.closest('#agw'))return;e.preventDefault();const c=cell(e);
 if(tool==='text'){car={...c,x0:c.x};paintA();return}car=null;snap();p0=c;cur=c;if(tool==='era'){era(G,c)}$('ag').setPointerCapture(e.pointerId);paintA()});
C.addEventListener('pointermove',e=>{if(!$('ag'))return;if(!e.target.closest('#agw')&&!p0){cur=null;paintA();return}const c=cell(e);if(cur&&c.x===cur.x&&c.y===cur.y)return;cur=c;if(p0&&tool==='era')era(G,c);paintA()});
C.addEventListener('pointerup',()=>{if(!p0)return;if(tool!=='era'){if(p0.x===cur.x&&p0.y===cur.y)U.pop();else shape(G,p0,cur)}p0=null;paintA()});
C.addEventListener('keydown',e=>{if(!$('ag'))return;const k=e.key,cz=e.ctrlKey||e.metaKey;e.stopPropagation();
 if(cz&&k.toLowerCase()==='z'){e.preventDefault();if(U.length){G=U.pop();paintA()}return}
 if(car){if(k==='Escape'){e.preventDefault();car=null;paintA();return}
  const mv={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[k];
  if(mv){e.preventDefault();car.x=Math.max(0,Math.min(AW-1,car.x+mv[0]));car.y=Math.max(0,Math.min(AH-1,car.y+mv[1]));paintA();return}
  if(k==='Enter'){e.preventDefault();car.y=Math.min(AH-1,car.y+1);car.x=car.x0;paintA();return}
  if(k==='Backspace'){e.preventDefault();snap();car.x=Math.max(0,car.x-1);G[car.y][car.x]=' ';paintA();return}
  if(k==='Delete'){e.preventDefault();snap();G[car.y][car.x]=' ';paintA();return}
  if(k.length===1&&!cz){e.preventDefault();snap();G[car.y][car.x]=k;car.x=Math.min(AW-1,car.x+1);paintA();return}return}
 const t=TL.find(x=>x[3].toLowerCase()===k.toLowerCase());if(t&&!cz&&!e.target.closest('input')){e.preventDefault();setTool(t[0])}});
C.addEventListener('cancel',e=>{if(car){e.preventDefault();car=null;paintA()}});

// ---- bấm trong hộp thoại
C.addEventListener('click',e=>{const t=e.target,x=t.closest('[data-cx],[data-cref],[data-csd],[data-at],[data-au],[data-aclr],[data-aok]');if(!x)return;const d=x.dataset;
 if('cx' in d){C.close();restore()}
 else if(d.cref){C.close();inline(chipRef(DOCS[+d.cref]))}
 else if(d.csd)putSd(d.csd);
 else if(d.at)setTool(d.at);
 else if('au' in d){if(U.length){G=U.pop();paintA()}}
 else if('aclr' in d){snap();G=blank();paintA()}
 else if('aok' in d){const s=trim();if(!s){toast('Chưa vẽ gì');return}C.close();
  if(OPT.done){OPT.done(s);return}
  if(edEl&&edEl.isConnected){edEl.textContent=s;saveW();toast('Đã cập nhật hình')}else{restore();block(asc(s)+'<p><br></p>')}}});

// ---- Hình vẽ tay ngay trong bài: khung vẽ nằm giữa bài, vẽ tại chỗ. Lưu thành ảnh .svg đi kèm file .md
const SKC=[['currentColor','đen'],['#DC2626','đỏ'],['#2563EB','xanh dương'],['#16A34A','xanh lá']],SKW=800;
let SK=null;// {f:figure, t:'pen'|'hl'|'era', c:màu, ops:[], pts}
const skNew=()=>`<figure class="x-sk" contenteditable="false" title="Bấm đúp để vẽ tiếp"><svg viewBox="0 0 ${SKW} 300" role="img" aria-label="Hình vẽ tay"></svg></figure>`;
const skBar=()=>`<div class="x-skbar" id="skbar" role="toolbar" aria-label="Vẽ tay">${SKC.map((c,i)=>`<button class="ikc" data-sk="c${i}" aria-pressed="${SK.t==='pen'&&SK.c===c[0]}" title="Bút ${c[1]}"><i style="background:${c[0]==='currentColor'?'var(--ink)':c[0]}"></i></button>`).join('')}
 <button data-sk="hl" aria-pressed="${SK.t==='hl'}" title="Bút tô sáng">${ic('hl')}</button><button data-sk="era" aria-pressed="${SK.t==='era'}" title="Tẩy">${ic('aera')}</button><span class="wsep"></span>
 <button data-sk="undo" title="Lùi lại (Ctrl+Z)">${ic('undo')}</button><button data-sk="clr" title="Xóa hết">${ic('trash')}</button><span class="wsep"></span><button data-sk="del" title="Bỏ hình này khỏi bài">${ic('x')}</button><button class="big" data-sk="done">Xong</button></div><div class="x-skh" id="skh" title="Kéo để đổi chiều cao"></div>`;
const skPlace=()=>{if(!SK)return;const r=SK.f.getBoundingClientRect(),b=$('skbar'),h=$('skh');if(!b)return;b.style.left=(r.right-b.offsetWidth-8)+'px';b.style.top=Math.max(64,SK.f.classList.contains('side')?r.top-b.offsetHeight-8:r.top+8)+'px';h.style.left=r.left+'px';h.style.width=r.width+'px';h.style.top=(r.bottom-5)+'px'};
const skOn=f=>{skOff(false);fgHide();SK={f,t:'pen',c:'currentColor',ops:[]};f.classList.add('on');document.body.insertAdjacentHTML('beforeend',skBar());skPlace()};
const skOff=(save=true)=>{if(!SK)return;SK.f.classList.remove('on');$('skbar')?.remove();$('skh')?.remove();const f=SK.f;SK=null;
 if(f.isConnected&&!f.querySelector('path')){f.remove();toast('Khung vẽ trống nên đã bỏ')}if(save)saveW()};
const skRe=()=>{$('skbar').outerHTML=skBar().replace(/<div class="x-skh".*$/s,'');skPlace()};
const skPt=e=>{const s=SK.f.querySelector('svg'),r=s.getBoundingClientRect(),vb=s.viewBox.baseVal;return [Math.round((e.clientX-r.left)/r.width*vb.width*10)/10,Math.round((e.clientY-r.top)/r.height*vb.height*10)/10]};
const skD=p=>'M'+p.map(q=>q.join(' ')).join('L');
document.addEventListener('pointerdown',e=>{
 if(SK&&e.target.closest('#skh')){e.preventDefault();const s=SK.f.querySelector('svg'),vb=s.viewBox.baseVal,y0=e.clientY,h0=vb.height,k=vb.width/s.getBoundingClientRect().width;
  const mv=ev=>{vb.height=Math.max(120,Math.min(1200,Math.round(h0+(ev.clientY-y0)*k)));skPlace()},up=()=>{removeEventListener('pointermove',mv);removeEventListener('pointerup',up);saveW()};
  addEventListener('pointermove',mv);addEventListener('pointerup',up);return}
 if(!SK)return;if(e.target.closest('#skbar'))return;
 if(!e.target.closest('figure.x-sk.on')){skOff();return}
 e.preventDefault();const s=SK.f.querySelector('svg');s.setPointerCapture(e.pointerId);
 if(SK.t==='era'){SK.er=true;return}
 const p=document.createElementNS('http://www.w3.org/2000/svg','path'),hl=SK.t==='hl';p.setAttribute('fill','none');p.setAttribute('stroke',hl?'#FACC15':SK.c);p.setAttribute('stroke-width',hl?16:3);
 p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');if(hl)p.setAttribute('stroke-opacity','.4');
 SK.pts=[skPt(e)];p.setAttribute('d',skD(SK.pts)+'l0 0');hl?s.prepend(p):s.append(p);SK.cur=p},true);
document.addEventListener('pointermove',e=>{if(!SK)return;
 if(SK.er){const [x,y]=skPt(e),pt=new DOMPoint(x,y);for(const n of [...SK.f.querySelectorAll('path')].reverse()){const w=n.getAttribute('stroke-width');n.setAttribute('stroke-width',Math.max(+w,22));const hit=n.isPointInStroke(pt);n.setAttribute('stroke-width',w);if(hit){SK.ops.push({del:n,at:n.nextSibling});n.remove();break}}return}
 if(!SK.cur)return;const q=skPt(e),l=SK.pts[SK.pts.length-1];if(Math.hypot(q[0]-l[0],q[1]-l[1])<2)return;SK.pts.push(q);SK.cur.setAttribute('d',skD(SK.pts))});
document.addEventListener('pointerup',()=>{if(!SK)return;if(SK.cur){SK.ops.push({add:SK.cur});SK.cur=null;saveW()}if(SK.er){SK.er=false;saveW()}});
document.addEventListener('click',e=>{const b=e.target.closest('[data-sk]');if(!b||!SK)return;const k=b.dataset.sk,s=SK.f.querySelector('svg');
 if(k[0]==='c'&&k.length===2){SK.t='pen';SK.c=SKC[+k[1]][0];skRe()}else if(k==='hl'||k==='era'){SK.t=k;skRe()}
 else if(k==='undo')skUndo();else if(k==='clr'){if(!s.querySelector('path'))return;[...s.querySelectorAll('path')].forEach(x=>{SK.ops.push({del:x,at:null});x.remove()});saveW()}
 else if(k==='del'){const f=SK.f;skOff(false);f.remove();saveW();toast('Đã bỏ hình vẽ khỏi bài. Lùi lại bằng Ctrl+Z ngoài khung')}else if(k==='done')skOff()});
const skUndo=()=>{const o=SK.ops.pop();if(!o)return;if(o.add)o.add.remove();else{const s=SK.f.querySelector('svg');o.at&&o.at.parentNode===s?s.insertBefore(o.del,o.at):s.append(o.del)}saveW()};
document.addEventListener('keydown',e=>{if(!SK)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.stopImmediatePropagation();skUndo()}else if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();skOff()}},true);
addEventListener('scroll',skPlace,true);addEventListener('resize',skPlace);
// hình bên phải hẹp hơn nên khung cũng hẹp hơn, để nét vẽ không bị mảnh đi
const sk=()=>{keep();restore();const g=figure(skNew());if(g)g.querySelector('svg').setAttribute('viewBox','0 0 400 300');const f=g||[...$('wb').querySelectorAll('figure.x-sk')].find(x=>!x.querySelector('path'));if(f){f.scrollIntoView({block:'center'});skOn(f)}};
// rời màn hình Viết thì tắt khung vẽ
new MutationObserver(()=>{if(SK&&!SK.f.isConnected){$('skbar')?.remove();$('skh')?.remove();SK=null}}).observe(document.body,{childList:true,subtree:true});
// ---- đổi chỗ hình: bên phải đoạn chữ, hay chiếm cả dòng. Nút hiện khi rê chuột lên hình trong bài
Object.assign(P,{side:'M4 6h8M4 10h8M4 14h8M4 18h16M15 5h5v9h-5z',full:'M4 4h16v10H4zM4 18h16'});
let FG=null;
const fgBtn=()=>$('fside')||(document.body.insertAdjacentHTML('beforeend','<button class="x-fside" id="fside" hidden></button>'),$('fside'));
const fgHide=()=>{const b=$('fside');if(b)b.hidden=true;FG=null};
const fgPlace=()=>{const b=$('fside');if(!FG||!b||b.hidden)return;if(!FG.isConnected){fgHide();return}const r=FG.getBoundingClientRect();b.style.left=(r.left+8)+'px';b.style.top=(r.top+8)+'px'};
const fgShow=f=>{const b=fgBtn(),s=f.classList.contains('side');FG=f;b.innerHTML=s?ic('full')+'Cả dòng':ic('side')+'Bên phải';
 b.title=s?'Cho hình chiếm cả dòng, nằm dưới đoạn chữ':'Đặt hình bên phải đoạn chữ ngay trên nó';b.hidden=false;fgPlace()};
document.addEventListener('mouseover',e=>{const t=e.target;if(t.closest?.('#fside'))return;const f=t.closest?.('#wb figure');
 if(f&&f!==SK?.f){if(f!==FG||$('fside').hidden)fgShow(f)}else if(FG)fgHide()});
document.addEventListener('click',e=>{if(!e.target.closest('#fside')||!FG)return;const f=FG;
 if(f.classList.contains('side')){f.classList.remove('side');let n=f.nextElementSibling;while(n?.matches('figure.side'))n=n.nextElementSibling;if(TXT(n))n.after(f)}
 else{const p=f.previousElementSibling;if(TXT(p))p.before(f);f.classList.add('side')}
 saveW();f.scrollIntoView({block:'nearest'});fgShow(f)});
addEventListener('scroll',fgPlace,true);addEventListener('resize',fgPlace);
window.CHEN={att:k=>k==='file'?(keep(),$('catt').click()):ref(),sd,ascii,sk};

// ---- trong bài: bấm đúp để mở; khi đọc thì bấm một lần
document.addEventListener('dblclick',e=>{const w=e.target.closest('#wb');if(!w)return;const p=e.target.closest('pre.ascii');if(p){e.preventDefault();ascii(p);return}
 const z=e.target.closest('figure.x-sk');if(z){e.preventDefault();if(!z.classList.contains('on'))skOn(z);return}
 const o=e.target.closest('[data-doc],[data-emb]');if(o)nav('read',+(o.dataset.doc??o.dataset.emb))});
document.addEventListener('click',e=>{if(e.target.closest('#wb'))return;const o=e.target.closest('.doc [data-doc],.doc figure[data-emb]');if(o){e.preventDefault();nav('read',+(o.dataset.doc??o.dataset.emb))}});

// sơ đồ trong bài luôn vẽ lại từ Tài liệu sơ đồ, nên sửa sơ đồ thì bài đổi theo
const fresh=()=>document.querySelectorAll('figure.x-emb[data-emb]').forEach(f=>{const d=DOCS[+f.dataset.emb];if(!d?.g)return;const o=f.querySelector('svg,.x-emb0'),h=d.g.n.length?window.SDstill(d.g):'<div class="x-emb0">Sơ đồ trống</div>';
 if(o)o.outerHTML=h;const b=f.querySelector('figcaption b');if(b)b.textContent=d.t.replace(/&quot;/g,'"')});
const SEEN=new WeakSet();new MutationObserver(()=>{const n=[...document.querySelectorAll('figure.x-emb')].filter(f=>!SEEN.has(f));if(n.length){n.forEach(f=>SEEN.add(f));fresh()}}).observe(window.APP.app||document.body,{childList:true,subtree:true});

// ---- bài mẫu: Ghi chú pfSense có đủ các mẩu chèn
const lab=BOOKS.find(b=>b.id==='lab');
if(lab){const sec=lab.sec.find(s=>s.t==='Cấu hình'),pf=sec?.l.find(d=>d.k==='md'),net=lab.sec[0].l[0];
 if(pf&&net){const a={id:DOCS.length,b:lab,sec:sec.t,t:'pfSense-book-2.7',k:'pdf',ext:'pdf',st:'new',old:[],body:'',att:true,pg:12};DOCS.push(a);sec.l.splice(sec.l.indexOf(pf)+1,0,a);flat(lab);
  pf.body=`${emb(net).replace('x-emb','x-emb side')}<p>Ghi lại cấu hình pfSense cho mạng ở nhà. Sơ đồ tổng thể nằm ở ${chipRef(net)}, ảnh bên cạnh tự cập nhật khi sửa sơ đồ.</p>
<p>WAN nhận IP động từ VNPT. Phía LAN, pfSense đi trunk xuống switch lõi rồi chia ba VLAN: 10 cho máy chủ và NAS, 20 cho máy tính, 30 cho Wi-Fi và khách.</p>
<h2>VLAN</h2><table><tbody><tr><th>VLAN</th><th>Dải</th><th>Dùng cho</th></tr><tr><td>10</td><td>10.0.10.0/24</td><td>Máy chủ, NAS</td></tr><tr><td>20</td><td>10.0.20.0/24</td><td>Máy tính</td></tr><tr><td>30</td><td>10.0.30.0/24</td><td>Wi-Fi, khách</td></tr></tbody></table>
<h2>Luồng ra Internet</h2><p>Vẽ nhanh bằng ASCII để dán được vào ticket hay chat:</p>${asc(`+---------+    trunk    +-----------+    VLAN 10    +---------+
| pfSense |------------>| Switch    |-------------->| Proxmox |
| 10.0.0.1|             | lõi       |               +---------+
+---------+             +-----------+
     ^                        |         VLAN 30    +---------+
     | WAN                    +------------------->| Wi-Fi   |
+---------+                                        +---------+
| Internet|
+---------+`)}
<h2>Tài liệu gốc</h2><p>${chipAtt(a,'8.4 MB')}</p><ul class="chk"><li>Tách VLAN 10, 20, 30</li><li>Chặn VLAN 30 vào 10.0.10.0/24</li><li>Bật backup cấu hình hằng tuần</li></ul>`;
  if(S.w&&S.w.d===pf){S.w.body=S.w.body0=pf.body;render()}}}

// ---- mở thẳng từ địa chỉ (trang tổng hợp): ?c=menu|ascii|sd|ref
const cq=new URLSearchParams(window.Q0||location.search).get('c');
if(cq)addEventListener('load',()=>setTimeout(()=>{if(S.s!=='write')return;
 if(cq==='menu')document.querySelector('.w-ins')?.classList.add('open');
 else if(cq==='ascii'){ascii();load(`+--------+      +--------+
| Laptop |----->| Switch |
+--------+      +--------+`);paintA();setTool('arr')}
 else if(cq==='sk'){const b=$('wb');getSelection().selectAllChildren(b.querySelector('ul.chk li'));getSelection().collapseToEnd();R0=getSelection().getRangeAt(0).cloneRange();sk();const s=SK?.f.querySelector('svg');if(s){s.setAttribute('viewBox','0 0 400 150');s.innerHTML=`<path fill="none" stroke="#FACC15" stroke-opacity=".4" stroke-width="16" stroke-linecap="round" d="M60 70L330 70"/><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M70 60L80 85L95 55M110 58L110 86M125 86L125 58L145 86L145 58M165 58L165 86L185 86M200 58L200 86L222 86"/><path fill="none" stroke="#DC2626" stroke-width="3" stroke-linecap="round" d="M420 150C420 90 560 80 600 130C640 180 560 230 480 220C410 210 400 170 430 140"/><path fill="none" stroke="#2563EB" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M340 90L420 130M405 112L420 130L398 134"/>`.replace(/ d="([^"]+)"/g,(m,d)=>` d="${d.replace(/[\d.]+/g,n=>n/2)}"`);saveW()}}
 else if(cq==='sd')sd();else if(cq==='ref')ref()},300));
})();
