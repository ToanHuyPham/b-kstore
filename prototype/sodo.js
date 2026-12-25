// BẢN NHÁP: Sơ đồ (vẽ hệ thống, sơ đồ tư duy) và Bút vẽ khi đọc. Chỉ có ở hướng B. Không lưu gì.
(()=>{
const {P,KD,TY,S,$,app,ic,esc,attr,more,go,V,theme,toast,nav,render,act,clock}=window.APP;
Object.assign(P,{sel:'M6 3l12 9-5.5 1.2L9.5 19z',hand:'M8 12V6a1.5 1.5 0 0 1 3 0v5m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v6m0-3a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.5-2.7L4 14.5a1.6 1.6 0 0 1 2.4-2.1L8 14',
 wire:'M7.5 16.5l9-9M3 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0M15 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0',hl:'M14 4l6 6-8 8H8v-4zM8 14l-4 6h6',erase:'M9 20h11M5 15l9-10 6 6-8 9H9z',
 fit:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',draw:'M4 20l3.5-1L19 7.5 16.5 5 5 16.5zM14 7l3 3',zin:'M5 12h14M12 5v14',zout:'M5 12h14',
 map:'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M3 5h4l3 5M3 19h4l3-5M21 5h-4l-3 5M21 19h-4l-3-5'});
Object.assign(KD,{sodo:'Sơ đồ'});Object.assign(TY,{sodo:'Sơ đồ'});

// loại khối: tên, hình, màu
const SK={net:['Internet','M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9.3 4.4 4.4 0 0 0 7 18z','#2F6FB0'],
 fw:['Firewall','M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19','#C2410C'],
 rt:['Router','M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM7 10h9m-2.5-2.5L16 10l-2.5 2.5M17 14H8m2.5 2.5L8 14l2.5-2.5','#2F6FB0'],
 sw:['Switch','M3 8h18v8H3zM6.5 12h.01M9.5 12h.01M12.5 12h.01M15.5 12h.01M18 12h.01','#2F6FB0'],
 sv:['Server','M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.01M8 16.5h.01','#2E7D5B'],
 vm:['VM, container','M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9','#2E7D5B'],
 db:['NAS, database','M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3','#7C4DBA'],
 pc:['Máy tính','M3 4h18v12H3zM8 20h8M12 16v4','#6F675D'],
 ap:['Wi-Fi','M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01','#2F6FB0'],
 idea:['Ô ý','M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z',''],note:['Ghi chú','M5 4h14v11l-5 5H5zM14 20v-5h5','']};
const DEV=['net','fw','rt','sw','sv','vm','db','pc','ap'];
const COL=['#DC2626','#2563EB','#16A34A'],CN=['đỏ','xanh dương','xanh lá'];
const TIP={sel:'Bấm đúp chỗ trống để thêm ô ý. Chọn một ô rồi bấm Tab để thêm nhánh, Shift Tab để thêm nhánh bên trái.',hand:'Kéo để di chuyển trang. Trang không có mép, kéo về phía nào cũng được.',
 wire:'Kéo từ khối này sang khối kia để nối dây.',pen:'Vẽ tự do để khoanh, gạch lên sơ đồ.',hl:'Tô dạ quang lên chỗ cần chú ý.',erase:'Bấm hoặc kéo qua nét vẽ để xóa.',add:'Bấm vào chỗ muốn đặt khối.'};

// đo chữ để khối vừa với tên
const F={t:'600 14px "Be Vietnam Pro",sans-serif',s:'12.5px Consolas,monospace',i:'500 14.5px "Be Vietnam Pro",sans-serif',r:'700 17px "Be Vietnam Pro",sans-serif',n:'14px "Be Vietnam Pro",sans-serif'};
const cv=document.createElement('canvas').getContext('2d');
const mw=(t,f)=>{cv.font=f;return cv.measureText(t).width};
const wrap=(t,max,f)=>t.split('\n').flatMap(p=>{const o=[];let l='';for(const w of p.split(' ')){const x=l?l+' '+w:w;if(l&&mw(x,f)>max){o.push(l);l=w}else l=x}o.push(l);return o});
const isRoot=(G,n)=>n.k==='idea'&&!G.e.some(e=>e.b===n.id&&G.n.find(m=>m.id===e.a)?.k==='idea');
const size=(G,n)=>{if(n.k==='note'){n.L=wrap(n.t||' ',196,F.n);n.w=220;n.h=Math.max(48,22+n.L.length*20)}
 else if(n.k==='idea'){n.r=isRoot(G,n);n.w=Math.max(n.r?120:64,mw(n.t||' ',n.r?F.r:F.i)+(n.r?44:30));n.h=n.r?50:38}
 else{n.w=Math.max(150,64+Math.max(mw(n.t||' ',F.t),n.s?mw(n.s,F.s):0));n.h=n.s?58:46}};
const clip=(a,b,m)=>{const dx=b.x-a.x,dy=b.y-a.y;if(!dx&&!dy)return a;const t=Math.min((a.w/2+m)/Math.abs(dx||1e-9),(a.h/2+m)/Math.abs(dy||1e-9));return {x:a.x+dx*t,y:a.y+dy*t}};
const pts=p=>{const v=p.match(/-?[\d.]+/g).map(Number),o=[];for(let i=0;i<v.length;i+=2)o.push([v[i],v[i+1]]);return o};

// vẽ ra SVG: dây nối, khối, rồi nét vẽ nằm trên cùng
const art=(G,sel={})=>{G.n.forEach(n=>size(G,n));const Lb=[],by=id=>G.n.find(n=>n.id===id);
 const E=G.e.map((e,i)=>{const a=by(e.a),b=by(e.b);if(!a||!b)return'';let p,mx,my;
  if(a.k==='idea'&&b.k==='idea'){const s=b.x>=a.x?1:-1,x1=a.x+s*a.w/2,x2=b.x-s*b.w/2,cx=(x1+x2)/2;p=`M${x1} ${a.y}C${cx} ${a.y} ${cx} ${b.y} ${x2} ${b.y}`;mx=cx;my=(a.y+b.y)/2}
  else{const u=clip(a,b,4),v=clip(b,a,e.arr?8:4);p=`M${u.x} ${u.y}L${v.x} ${v.y}`;mx=(u.x+v.x)/2;my=(u.y+v.y)/2}
  const lw=e.t?mw(e.t,F.s)+14:0;
  if(e.t)Lb.push(`<g class="sd-e${sel.e===i?' on':''}" data-e="${i}"><rect class="lb" x="${mx-lw/2}" y="${my-11}" width="${lw}" height="22" rx="5"/><text class="lt" x="${mx}" y="${my+4.5}" text-anchor="middle">${esc(e.t)}</text></g>`);
  return `<g class="sd-e${sel.e===i?' on':''}" data-e="${i}"><path class="hit" d="${p}"/><path class="ln${e.dash?' dash':''}" d="${p}"${e.arr?' marker-end="url(#sda)"':''}/></g>`}).join('');
 const N=G.n.map(n=>{const x=n.x-n.w/2,y=n.y-n.h/2,on=sel.n===n.id?' on':'';
  const box=`<rect class="bx" x="${x}" y="${y}" width="${n.w}" height="${n.h}" rx="${n.k==='idea'?n.h/2:n.k==='note'?4:10}"/>`;
  if(n.k==='note')return `<g class="sd-n note${on}" data-n="${n.id}">${box}${n.L.map((l,i)=>`<text x="${x+12}" y="${y+26+i*20}">${esc(l)}</text>`).join('')}</g>`;
  if(n.k==='idea')return `<g class="sd-n idea${n.r?' root':''}${on}" data-n="${n.id}">${box}<text x="${n.x}" y="${n.y+(n.r?6:5)}" text-anchor="middle">${esc(n.t)}</text></g>`;
  return `<g class="sd-n dev${on}" data-n="${n.id}">${box}<path class="ic" d="${SK[n.k][1]}" transform="translate(${x+14} ${n.y-12})" stroke="${SK[n.k][2]}"/><text class="t" x="${x+50}" y="${n.s?n.y-4:n.y+5}">${esc(n.t)}</text>${n.s?`<text class="s" x="${x+50}" y="${n.y+15}">${esc(n.s)}</text>`:''}</g>`}).join('');
 const I=G.ink.map((s,i)=>`<path class="ink" data-ink="${i}" d="${s.p}" stroke="${s.c}" stroke-width="${s.w}"${s.o?` opacity="${s.o}"`:''}/>`).join('');
 return `<defs><marker id="sda" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>${E}${N}${Lb.join('')}${I}`};
const bbox=G=>{G.n.forEach(n=>size(G,n));let a=[1e9,1e9,-1e9,-1e9];const add=(x,y)=>{a=[Math.min(a[0],x),Math.min(a[1],y),Math.max(a[2],x),Math.max(a[3],y)]};
 G.n.forEach(n=>{add(n.x-n.w/2,n.y-n.h/2);add(n.x+n.w/2,n.y+n.h/2)});G.ink.forEach(s=>pts(s.p).forEach(([x,y])=>add(x,y)));return a[0]>a[2]?[-200,-100,200,100]:a};
// bản tĩnh: dùng cho Bản cũ, tìm kiếm và khi lưu ra .svg
const still=G=>{const [x0,y0,x1,y1]=bbox(G),m=24;return `<svg class="sd-art sd-still" viewBox="${x0-m} ${y0-m} ${x1-x0+2*m} ${y1-y0+2*m}" role="img" aria-label="Sơ đồ">${art(G)}</svg>`};

// sơ đồ tư duy: nhánh bên phải hoặc bên trái của ô gốc, tự xếp cho khỏi chồng nhau
const layout=(G,r)=>{const vs=new Set([r.id]),kids=id=>G.e.filter(e=>e.a===id).map(e=>G.n.find(n=>n.id===e.b)).filter(n=>n&&n.k==='idea'&&!vs.has(n.id)&&vs.add(n.id));
 const tree=n=>{n.K=kids(n.id);n.K.forEach(tree)};tree(r);
 const H=n=>n._h=Math.max(n.h,n.K.reduce((s,c)=>s+H(c),0)+12*Math.max(0,n.K.length-1));
 const put=(n,K,dir,g)=>{let y=n.y-(K.reduce((s,c)=>s+c._h,0)+g*Math.max(0,K.length-1))/2;for(const c of K){c.x=Math.round(n.x+dir*(n.w/2+56+c.w/2));c.y=Math.round(y+c._h/2);y+=c._h+g;put(c,c.K,dir,12)}};
 for(const s of ['r','l']){const K=r.K.filter(c=>(c.side||'r')===s);K.forEach(H);put(r,K,s==='r'?1:-1,22)}
 G.n.forEach(n=>{delete n.K;delete n._h})};
const layoutAll=G=>{G.n.forEach(n=>size(G,n));G.n.filter(n=>isRoot(G,n)).forEach(r=>layout(G,r))};

// trạng thái của màn hình sơ đồ
const SD=window.SD={t:'sel',c:0,sel:{},und:[],red:[],doc:null,tmp:''};
const doc=()=>DOCS[S.d],G=()=>doc().g;
const wpt=e=>{const r=$('sd').getBoundingClientRect(),c=doc().cam;return {x:c.x+(e.clientX-r.left)/c.z,y:c.y+(e.clientY-r.top)/c.z}};
const draw=()=>{const s=$('sd');if(!s)return;const d=doc(),c=d.cam,W=s.clientWidth||800,H=s.clientHeight||600;
 s.setAttribute('viewBox',`${c.x} ${c.y} ${W/c.z} ${H/c.z}`);s.innerHTML=art(d.g,SD.sel)+SD.tmp;
 const w=$('sdw'),g=24*c.z;w.style.backgroundSize=`${g}px ${g}px`;w.style.backgroundPosition=`${-c.x*c.z}px ${-c.y*c.z}px`;
 w.classList.toggle('empty',!d.g.n.length&&!d.g.ink.length);$('sdz').textContent=Math.round(c.z*100)+'%'};
const fit=(d,quiet)=>{const s=$('sd'),W=s.clientWidth,H=s.clientHeight,[x0,y0,x1,y1]=bbox(d.g),L=96,R=24,T=72,B=56,
 z=Math.min(1.2,Math.max(.3,Math.min((W-L-R)/(x1-x0||1),(H-T-B)/(y1-y0||1))));d.cam={z,x:(x0+x1)/2-(L+(W-L-R)/2)/z,y:(y0+y1)/2-(T+(H-T-B)/2)/z};if(!quiet)draw()};
const zoom=(k,px,py)=>{const c=doc().cam,r=$('sd').getBoundingClientRect();px??=r.width/2;py??=r.height/2;const z=Math.min(3,Math.max(.25,c.z*k)),wx=c.x+px/c.z,wy=c.y+py/c.z;doc().cam={z,x:wx-px/z,y:wy-py/z};draw()};
const snap=()=>JSON.stringify({n:G().n.map(({id,k,x,y,t,s,side})=>({id,k,x,y,t,s,side})),e:G().e,ink:G().ink});
const commit=()=>{SD.und.push(snap());if(SD.und.length>100)SD.und.shift();SD.red=[]};
// lần sửa đầu tiên: bản lúc mở thành Bản cũ, giống quy tắc Sửa của Bài viết
let tm;const changed=()=>{const d=doc();if(!SD.old){SD.old=true;d.old.unshift({at:clock(),why:'Sửa sơ đồ',t:d.t,body:SD.body0,g:SD.g0})}
 $('sv').textContent='Đang lưu…';clearTimeout(tm);tm=setTimeout(()=>{d.body=still(d.g);if($('sv'))$('sv').textContent='Đã lưu lúc '+clock()},700)};
const load=j=>{const o=JSON.parse(j);Object.assign(G(),o);if(SD.sel.n!=null&&!o.n.some(n=>n.id===SD.sel.n)||SD.sel.e>=o.e.length)SD.sel={};panel();draw();changed()};
const undo=()=>{if(!SD.und.length)return toast('Không còn gì để lùi');SD.red.push(snap());load(SD.und.pop())};
const redo=()=>{if(!SD.red.length)return;SD.und.push(snap());load(SD.red.pop())};
const sel=o=>{SD.sel=o;panel()};
const edit=()=>{const i=$('sdi-t');if(i){i.focus();i.select()}};
const nid=()=>Math.max(0,...G().n.map(n=>n.id))+1;
const addN=(k,x,y)=>{const n={id:nid(),k,x:Math.round(x),y:Math.round(y),t:k==='idea'?'Ý mới':k==='note'?'Ghi chú':SK[k][0],s:''};G().n.push(n);return n};
const parentOf=id=>{const e=G().e.find(e=>e.b===id);return e&&G().n.find(n=>n.id===e.a)};
// Tab: thêm nhánh. Ô ý thì tự xếp lại, khối thiết bị thì đặt bên dưới, cạnh nhánh trước
const kid=(p,side)=>{commit();const g=G();size(g,p);const ks=g.e.filter(e=>e.a===p.id).map(e=>g.n.find(n=>n.id===e.b)).filter(Boolean);let n;
 if(p.k==='idea'||p.k==='note'){n=addN('idea',p.x+(side==='l'?-200:200),p.y);if(isRoot(g,p)||p.k==='note')n.side=side||'r';g.e.push({a:p.id,b:n.id});layoutAll(g)}
 else{const l=ks.at(-1);if(l)size(g,l);n=addN(p.k,l?l.x+l.w+40:p.x,l?l.y:p.y+140);g.e.push({a:p.id,b:n.id})}
 sel({n:n.id});changed();draw();edit()};
const sib=n=>{const p=parentOf(n.id);if(p)return kid(p,n.side);commit();const m=addN(n.k,n.x,n.y+n.h+48);sel({n:m.id});changed();draw();edit()};
const del=()=>{const g=G(),s=SD.sel;commit();
 if(s.e!=null)g.e.splice(s.e,1);
 else{const gone=new Set([s.n]),n=g.n.find(x=>x.id===s.n);if(n?.k==='idea'){let more=true;while(more){more=false;for(const e of g.e)if(gone.has(e.a)&&!gone.has(e.b)&&g.n.find(x=>x.id===e.b)?.k==='idea'){gone.add(e.b);more=true}}}
  g.n=g.n.filter(x=>!gone.has(x.id));g.e=g.e.filter(e=>!gone.has(e.a)&&!gone.has(e.b))}
 sel({});changed();draw()};
const sdTool=t=>{SD.t=t;const w=$('sdw');if(!w)return;w.dataset.t=t.split(':')[0];document.querySelectorAll('[data-sdt]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.sdt===t));
 document.querySelectorAll('[data-sdc]').forEach(b=>b.setAttribute('aria-pressed',t==='pen'&&+b.dataset.sdc===SD.c));$('sdtip').textContent=TIP[t.split(':')[0]]};
const panel=()=>{const p=$('sdp');if(!p)return;const g=G(),n=SD.sel.n!=null&&g.n.find(x=>x.id===SD.sel.n),e=SD.sel.e!=null&&g.e[SD.sel.e],X=`<button class="ib danger" data-sd="del" title="Xóa, phím Delete" aria-label="Xóa">${ic('trash')}</button>`;
 p.hidden=!n&&!e;SD.pend=true;
 if(n)p.innerHTML=`<h3>${n.k==='idea'?'Ô ý':n.k==='note'?'Ghi chú':'Khối'}</h3>${n.k==='note'?`<label>Nội dung<textarea id="sdi-t" rows="4">${esc(n.t)}</textarea></label>`:`<label>Tên<input id="sdi-t" value="${attr(n.t)}"></label>`}
 ${DEV.includes(n.k)?`<label>Dòng phụ<input id="sdi-s" value="${attr(n.s||'')}" placeholder="IP, port, ghi chú"></label><label>Loại<select id="sdi-k">${DEV.map(k=>`<option value="${k}"${k===n.k?' selected':''}>${SK[k][0]}</option>`).join('')}</select></label>`:''}
 <div class="sd-row"><button class="b-btn" data-sd="kid" title="Phím Tab">${ic('plus')}Thêm nhánh</button>${X}</div>`;
 else if(e)p.innerHTML=`<h3>Dây nối</h3><label>Nhãn<input id="sdi-e" value="${attr(e.t||'')}" placeholder="VLAN 10, 443/tcp, trunk"></label><label class="ck"><input type="checkbox" id="sdi-d"${e.dash?' checked':''}>Nét đứt</label><label class="ck"><input type="checkbox" id="sdi-a"${e.arr?' checked':''}>Mũi tên</label><div class="sd-row">${X}</div>`};

// màn hình đọc của Sơ đồ: cũng là chỗ sửa, tự lưu
window.SDstill=g=>{if(g.auto){layoutAll(g);delete g.auto}return still(g)};
window.SDV=d=>{const b=d.b,T=(t,n,l)=>`<button class="ib" data-sdt="${t}" title="${l}" aria-label="${l}">${ic(n)}</button>`;
 const lib=[...DEV,'idea','note'].map(k=>`<button data-sdt="add:${k}" title="Thêm ${SK[k][0]}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${SK[k][1]}"${SK[k][2]?` style="stroke:${SK[k][2]}"`:''}/></svg><span>${SK[k][0]}</span></button>`).join('');
 const menu=more(`<button class="line" data-sd="name">${ic('pen')}Đổi tên</button><button class="line" data-act="olds">${ic('old')}Bản cũ${d.old.length?` (${d.old.length})`:''}</button><hr><button class="line" data-act="nop">${ic('save')}Lưu file gốc (.svg)</button><button class="line" data-act="nop">${ic('out')}Xuất ảnh PNG</button><hr><button class="line danger" data-act="nop">${ic('trash')}Xóa</button>`);
 return `<div class="b">${V.B.side()}<main class="b-main"><div class="b-top"><div class="crumb"><button ${go('book',b.id)}>${b.t}</button>${ic('next')}<span>${d.sec}</span>${ic('next')}<b>${d.t}</b></div><span class="b-gap"></span><span class="b-save" id="sv" role="status"></span>${theme()}${menu}</div>
 <div class="sd" id="sdw" data-t="${SD.t.split(':')[0]}"><svg id="sd" class="sd-art" tabindex="0" role="img" aria-label="Sơ đồ ${attr(d.t)}"></svg>
 <div class="sd-bar" role="toolbar" aria-label="Công cụ vẽ">${T('sel','sel','Chọn, kéo khối. Phím V')}${T('hand','hand','Kéo trang. Hoặc giữ Space')}<hr>${T('wire','wire','Nối dây. Phím C')}${T('pen','draw','Bút. Phím P')}<span class="sd-cols">${COL.map((c,i)=>`<button data-sdc="${i}" title="Bút ${CN[i]}" aria-label="Bút ${CN[i]}"><i style="background:${c}"></i></button>`).join('')}</span>${T('hl','hl','Bút dạ quang')}${T('erase','erase','Tẩy nét vẽ. Phím E')}<hr><button class="ib" data-sd="undo" title="Lùi lại, Ctrl Z" aria-label="Lùi lại">${ic('undo')}</button><button class="ib" data-sd="redo" title="Làm lại, Ctrl Y" aria-label="Làm lại">${ic('redo')}</button></div>
 <div class="sd-lib" role="toolbar" aria-label="Thêm khối">${lib}</div>
 <div class="sd-zoom"><button class="ib" data-sd="zout" title="Thu nhỏ, Ctrl −" aria-label="Thu nhỏ">${ic('zout')}</button><button class="sd-pc" data-sd="z1" id="sdz" title="Về 100%">100%</button><button class="ib" data-sd="zin" title="Phóng to, Ctrl +" aria-label="Phóng to">${ic('zin')}</button><button class="ib" data-sd="fit" title="Vừa màn hình, Ctrl 0" aria-label="Vừa màn hình">${ic('fit')}</button></div>
 <aside class="sd-panel" id="sdp" hidden></aside><p class="sd-tip" id="sdtip"></p></div></main></div>`};

const INK={},IK={t:'pen',c:0};
const stroke=(q,t,c)=>({p:'M'+q.map(([x,y])=>`${+x.toFixed(1)} ${+y.toFixed(1)}`).join('L'),...(t==='hl'?{c:'#FACC15',w:16,o:.45}:{c:COL[c],w:3})});
const inkSvg=L=>L.map(s=>`<path d="${s.p}" stroke="${s.c}" stroke-width="${s.w}"${s.o?` opacity="${s.o}"`:''}/>`).join('');
window.sdMount=()=>{if(S.s!=='read'||S.v!=='B')return;const d=doc();
 if(d.k==='sodo'&&$('sd')){if(SD.doc!==d.id){SD.doc=d.id;SD.sel={};SD.und=[];SD.red=[];SD.old=false;if(d.g.auto){layoutAll(d.g);delete d.g.auto}d.body=SD.body0=still(d.g);SD.g0=snap();if(!d.cam)fit(d,true)}
  sdTool(SD.t);panel();draw();return}
 const r=app.querySelector('.b-read');if(!r)return;const L=INK[d.id]||[];if(!L.length&&!S.ink)return;
 r.insertAdjacentHTML('afterbegin',`<svg class="b-ink${S.ink?' on':''}" id="ink" aria-hidden="true">${inkSvg(L)}</svg>`);
 if(S.ink)app.querySelector('.b-main').insertAdjacentHTML('beforeend',`<div class="ink-bar" role="toolbar" aria-label="Bút">${COL.map((c,i)=>`<button class="ikc" data-ik="c${i}" aria-pressed="${IK.t==='pen'&&IK.c===i}" title="Bút ${CN[i]}" aria-label="Bút ${CN[i]}"><i style="background:${c}"></i></button>`).join('')}<button class="ib" data-ik="hl" aria-pressed="${IK.t==='hl'}" title="Bút dạ quang" aria-label="Bút dạ quang">${ic('hl')}</button><button class="ib" data-ik="erase" aria-pressed="${IK.t==='erase'}" title="Tẩy" aria-label="Tẩy">${ic('erase')}</button><button class="ib" data-ik="undo" title="Lùi lại" aria-label="Lùi lại">${ic('undo')}</button><hr><button class="b-btn" data-ik="clear">Xóa hết</button><button class="big" data-ik="done">Xong</button></div>`)};
act.ink=()=>{S.ink=!S.ink;render();if(S.ink)toast('Vẽ thẳng lên trang. Nét vẽ lưu riêng, File gốc không đổi')};

// chuột: kéo trang, kéo khối, nối dây, vẽ, tẩy
let drag=null,space=false,ik=null;
const near=(L,x,y,r)=>L.findIndex(s=>pts(s.p).some(([a,b])=>Math.hypot(a-x,b-y)<r+s.w/2));
const eraseAt=e=>{const p=wpt(e),I=G().ink,i=near(I,p.x,p.y,10/doc().cam.z);if(i<0)return;if(!drag.c){commit();drag.c=1}I.splice(i,1);changed();draw()};
const inkAt=e=>{const s=$('ink'),r=s.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
const inkErase=e=>{const L=INK[S.d]||[],[x,y]=inkAt(e),i=near(L,x,y,10);if(i>=0){L.splice(i,1);$('ink').innerHTML=inkSvg(L)}};
document.addEventListener('pointerdown',e=>{
 const k=e.target.closest?.('#ink.on');if(k){e.preventDefault();k.setPointerCapture(e.pointerId);if(IK.t==='erase'){ik={k:'erase'};inkErase(e)}else{ik={q:[inkAt(e)],el:document.createElementNS('http://www.w3.org/2000/svg','path')};k.append(ik.el)}return}
 const s=e.target.closest?.('#sd');if(!s)return;const d=doc(),p=wpt(e),t=SD.t,nEl=e.target.closest('[data-n]'),eEl=e.target.closest('[data-e]');s.focus({preventScroll:true});
 const pan={k:'pan',x:e.clientX,y:e.clientY,c:{...d.cam}};
 if(e.button===1||t==='hand'||space)drag=pan;
 else if(t==='pen'||t==='hl')drag={k:'ink',q:[[p.x,p.y]]};
 else if(t==='erase'){drag={k:'erase'};eraseAt(e)}
 else if(t==='wire'){if(nEl)drag={k:'wire',a:+nEl.dataset.n}}
 else if(t.startsWith('add:')){commit();const n=addN(t.slice(4),p.x,p.y);sdTool('sel');sel({n:n.id});changed();draw();edit();return}
 else if(nEl){const n=G().n.find(x=>x.id===+nEl.dataset.n);sel({n:n.id});drag={k:'move',n,dx:p.x-n.x,dy:p.y-n.y};draw()}
 else if(eEl){sel({e:+eEl.dataset.e});draw()}
 else{if(SD.sel.n!=null||SD.sel.e!=null){sel({});draw()}drag=pan}
 if(drag){s.setPointerCapture(e.pointerId);e.preventDefault()}});
document.addEventListener('pointermove',e=>{
 if(ik){if(ik.k==='erase')return inkErase(e);ik.q.push(inkAt(e));const o=stroke(ik.q,IK.t,IK.c);ik.el.setAttribute('d',o.p);ik.el.setAttribute('stroke',o.c);ik.el.setAttribute('stroke-width',o.w);if(o.o)ik.el.setAttribute('opacity',o.o);return}
 if(!drag)return;const d=doc(),p=wpt(e);
 if(drag.k==='pan'){d.cam.x=drag.c.x-(e.clientX-drag.x)/d.cam.z;d.cam.y=drag.c.y-(e.clientY-drag.y)/d.cam.z;draw()}
 else if(drag.k==='move'){if(!drag.m){commit();drag.m=true}drag.n.x=Math.round((p.x-drag.dx)/4)*4;drag.n.y=Math.round((p.y-drag.dy)/4)*4;draw()}
 else if(drag.k==='ink'){drag.q.push([p.x,p.y]);const o=stroke(drag.q,SD.t,SD.c);SD.tmp=`<path class="ink" d="${o.p}" stroke="${o.c}" stroke-width="${o.w}"${o.o?` opacity="${o.o}"`:''}/>`;draw()}
 else if(drag.k==='wire'){const a=G().n.find(n=>n.id===drag.a);SD.tmp=`<path class="sd-tmp" d="M${a.x} ${a.y}L${p.x} ${p.y}"/>`;draw()}
 else if(drag.k==='erase')eraseAt(e)});
document.addEventListener('pointerup',e=>{
 if(ik){if(ik.q?.length>1)(INK[S.d]||=[]).push(stroke(ik.q,IK.t,IK.c));else ik.el?.remove();ik=null;return}
 if(!drag)return;const x=drag;drag=null;SD.tmp='';
 if(x.k==='ink'&&x.q.length>1){commit();G().ink.push(stroke(x.q,SD.t,SD.c));changed()}
 else if(x.k==='wire'){const b=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-n]'),id=b&&+b.dataset.n;
  if(id&&id!==x.a&&!G().e.some(q=>q.a===x.a&&q.b===id||q.b===x.a&&q.a===id)){commit();G().e.push({a:x.a,b:id});sel({e:G().e.length-1});changed()}}
 else if(x.k==='move'&&x.m)changed();
 draw()});
document.addEventListener('wheel',e=>{if(!e.target.closest?.('#sd'))return;e.preventDefault();const c=doc().cam,r=$('sd').getBoundingClientRect();
 if(e.ctrlKey)zoom(Math.exp(-e.deltaY*.0018),e.clientX-r.left,e.clientY-r.top);else{c.x+=(e.shiftKey?e.deltaY:e.deltaX)/c.z;c.y+=(e.shiftKey?0:e.deltaY)/c.z;draw()}},{passive:false});
document.addEventListener('dblclick',e=>{if(!e.target.closest?.('#sd'))return;const nEl=e.target.closest('[data-n]');
 if(nEl){sel({n:+nEl.dataset.n});draw();edit()}else if(SD.t==='sel'){commit();const p=wpt(e),n=addN('idea',p.x,p.y);sel({n:n.id});changed();draw();edit()}});

// ô bên phải: sửa tên, dòng phụ, loại, nhãn dây
document.addEventListener('input',e=>{const t=e.target;if(!t.closest?.('#sdp'))return;if(SD.pend){commit();SD.pend=false}
 const g=G(),n=g.n.find(x=>x.id===SD.sel.n),w=g.e[SD.sel.e];
 if(t.id==='sdi-t')n.t=t.value;else if(t.id==='sdi-s')n.s=t.value;else if(t.id==='sdi-k')n.k=t.value;else if(t.id==='sdi-e')w.t=t.value;else if(t.id==='sdi-d')w.dash=t.checked;else if(t.id==='sdi-a')w.arr=t.checked;
 if(n?.k==='idea'&&t.id==='sdi-t')layoutAll(g);
 changed();draw()});
const SDA={undo,redo,zin:()=>zoom(1.25),zout:()=>zoom(.8),z1:()=>zoom(1/doc().cam.z),fit:()=>fit(doc()),del,
 kid(){const n=G().n.find(x=>x.id===SD.sel.n);if(n)kid(n)},
 name(){const d=doc(),v=prompt('Tên sơ đồ',d.t.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"'));if(v?.trim()){d.t=attr(v.trim()).slice(0,200);render();toast('Đã đổi tên')}}};
document.addEventListener('click',e=>{const b=e.target.closest('[data-sd],[data-sdt],[data-sdc],[data-sdnew],[data-ik]');if(!b)return;const x=b.dataset;
 if(x.sdt)sdTool(x.sdt);else if(x.sdc){SD.c=+x.sdc;sdTool('pen')}else if(x.sd)SDA[x.sd]();
 else if(x.sdnew!=null){const bk=S.b,sec=bk.sec[+x.sdnew],d={id:DOCS.length,b:bk,sec:sec.t,t:'Sơ đồ mới',k:'sodo',st:'done',own:true,old:[],body:'',g:{n:[],e:[],ink:[]}};
  DOCS.push(d);sec.l.push(d);bk.docs=bk.sec.flatMap(s=>s.l);bk.done=bk.docs.filter(y=>y.st==='done').length;SD.t='sel';nav('read',d.id);toast('Đã tạo Sơ đồ mới. Đổi tên trong nút ⋯')}
 else if(x.ik){const L=INK[S.d]||=[];
  if(x.ik==='done'){S.ink=false;render();if(L.length)toast('Đã lưu Nét vẽ. File gốc không đổi')}
  else if(x.ik==='clear'){if(L.length&&confirm('Xóa hết Nét vẽ trên Tài liệu này?')){L.length=0;$('ink').innerHTML=''}}
  else if(x.ik==='undo'){L.pop();$('ink').innerHTML=inkSvg(L)}
  else{if(x.ik[0]==='c'){IK.t='pen';IK.c=+x.ik[1]}else IK.t=x.ik;document.querySelectorAll('[data-ik]').forEach(y=>y.hasAttribute('aria-pressed')&&y.setAttribute('aria-pressed',y===b))}}});

// phím: chạy trước phím của app để mũi tên không đổi hướng bản nháp
document.addEventListener('keydown',e=>{if(S.s!=='read'||doc()?.k!=='sodo'||!$('sd')||$('dlg').open||$('olds').open)return;
 const k=e.key,c=e.ctrlKey||e.metaKey,inp=/INPUT|TEXTAREA|SELECT/.test(e.target.tagName),stop=()=>{e.preventDefault();e.stopImmediatePropagation()},n=G().n.find(x=>x.id===SD.sel.n);
 if(inp){if(e.target.id==='sdi-t'&&n&&(k==='Tab'||k==='Enter'&&e.target.tagName==='INPUT')){stop();if(k==='Tab')kid(n,e.shiftKey?'l':undefined);else $('sd').focus()}else if(k==='Escape'){stop();$('sd').focus()}return}
 if(c&&k.toLowerCase()==='z'){stop();e.shiftKey?redo():undo()}else if(c&&k.toLowerCase()==='y'){stop();redo()}
 else if(c&&(k==='='||k==='+')){stop();zoom(1.25)}else if(c&&k==='-'){stop();zoom(.8)}else if(c&&k==='0'){stop();fit(doc())}
 else if(c)return;
 else if(k==='Tab'&&n){stop();kid(n,e.shiftKey?'l':undefined)}
 else if(k==='Enter'&&n){stop();sib(n)}
 else if(k==='F2'&&n){stop();edit()}
 else if((k==='Delete'||k==='Backspace')&&(n||SD.sel.e!=null)){stop();del()}
 else if(k.startsWith('Arrow')){stop();if(n){commit();const s=e.shiftKey?24:4;n.x+=k==='ArrowLeft'?-s:k==='ArrowRight'?s:0;n.y+=k==='ArrowUp'?-s:k==='ArrowDown'?s:0;changed();draw()}}
 else if(k==='Escape'){stop();sel({});sdTool('sel');draw()}
 else if(k===' '&&e.target.tagName!=='BUTTON'){stop();if(!space){space=true;$('sdw').dataset.t='hand'}}
 else{const m={v:'sel',h:'hand',c:'wire',p:'pen',e:'erase'}[k.toLowerCase()];if(m){stop();sdTool(m)}}},true);
document.addEventListener('keyup',e=>{if(e.key===' '&&space){space=false;const w=$('sdw');if(w)w.dataset.t=SD.t.split(':')[0]}});
document.fonts?.ready.then(()=>{if($('sd'))draw()});
render();
})();
