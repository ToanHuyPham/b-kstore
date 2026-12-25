// BẢN NHÁP. Ba hướng giao diện, mỗi hướng ba màn hình. Không lưu gì.
{
const $=i=>document.getElementById(i),app=$('app');
const P={search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5 21 21',trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',gear:'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM9 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',mark:'M6 3h12v18l-6-5-6 5z',plus:'M12 5v14M5 12h14',moon:'M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z',sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',out:'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6',save:'M12 4v11M8 11l4 4 4-4M5 16v4h14v-4',swap:'M4 8h13l-3-3M20 16H7l3 3',down:'M6 9l6 6 6-6'};
const ic=n=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
const ST={done:'Đã đọc',now:'Đang đọc',new:'Chưa đọc'};
const st=s=>`<svg class="st" viewBox="0 0 14 14" role="img" aria-label="${ST[s]}">${s==='done'?'<circle cx="7" cy="7" r="7" fill="currentColor"/><path d="M4 7.200l2.200 2.200L10.200 5" stroke="var(--page,var(--bg))" stroke-width="1.700" fill="none"/>':`<circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" stroke-width="1.500"/>${s==='now'?'<path d="M7 1a6 6 0 0 1 0 12z" fill="currentColor"/>':''}`}</svg>`;
const KD={md:'Markdown',docx:'Word',pdf:'PDF',html:'HTML',txt:'Text',png:'Ảnh',jpg:'Ảnh'};
const kd=d=>d.pg?`PDF, ${d.pg} Trang`:KD[d.k];
const VN={A:'Kệ sách',B:'Ba cột',C:'Gáy sách'},SC={home:'Màn hình chính',book:'Mở Sách',read:'Đọc'},FS=[14,16,18,20,24];
const u=new URLSearchParams(location.search),pick=(k,o,d)=>k in o?k:d;
const S={v:pick(u.get('variant'),VN,'A'),s:pick(u.get('screen'),SC,'home'),d:+(u.get('doc')??5),th:u.get('theme')==='dark'?'dark':'light',fs:2,tag:'',open:new Set(['docker'])};
if(!DOCS[S.d])S.d=5;
const PG={5:23},BM={5:[{pg:47,n:'Compose mẫu'}],11:[{pg:0,n:'Cấu hình reverse proxy'}]};
S.b=DOCS[S.d].b;
const NOW=DOCS[5];
const tool=(a,n,l,c='')=>`<button class="ib ${c}" data-act="${a}" title="${l}" aria-label="${l}">${ic(n)}</button>`;
const theme=()=>tool('theme',S.th==='dark'?'sun':'moon','Đổi giao diện sáng, tối');
const sys=()=>tool('nop','trash','Thùng rác')+tool('nop','gear','Cài đặt');
const isBm=d=>(BM[d.id]||[]).some(b=>b.pg===(d.k==='pdf'?PG[d.id]||1:0));
const nb=(d,k)=>d.b.docs[d.b.docs.indexOf(d)+k];
const pgc=d=>d.pg?`<label class="pgc">Trang <input id="pg" value="${PG[d.id]||1}" inputmode="numeric" aria-label="Số Trang">/${d.pg}</label>`:'';
const rtools=d=>`${pgc(d)}${d.pg?'':`<button class="ib" data-act="fs-" aria-label="Chữ nhỏ hơn" title="Chữ nhỏ hơn">A−</button><button class="ib" data-act="fs+" aria-label="Chữ to hơn" title="Chữ to hơn">A+</button>`}${tool('bm','mark','Bookmark',isBm(d)?'on':'')}${tool('nop','save','Lưu file gốc')}${theme()}`;
const sheet=(d,n)=>`<div class="sheet">${d.id===5?PDF[((n-23)%3+3)%3]:`<h3>${d.t}</h3><p>Nội dung mẫu. Bản nháp chỉ có chữ thật trong Sách Học Docker.</p>`}<footer><span>${d.t}</span><span>${n}</span></footer></div>`;
const body=d=>d.body||`<p>Nội dung mẫu. Bản nháp chỉ có chữ thật trong Sách Học Docker.</p>`;
const text=d=>`<article class="doc"><h1>${d.t}</h1>${d.k==='docx'?'<div class="hint"><span>Bố cục có thể khác bản gốc.</span><button data-act="nop">Lưu file gốc</button></div>':''}${body(d)}</article>`;
const books=()=>BOOKS.filter(b=>!S.tag||b.n.includes(S.tag));
const TAGS=['Học','Công việc','Nhà','Đi chơi'];
const tags=()=>`<button data-tag="" class="${S.tag?'':'on'}">Tất cả</button>`+TAGS.map(t=>`<button data-tag="${t}" class="${S.tag===t?'on':''}">${t}</button>`).join('');
const pdfPages=(d,k)=>Array.from({length:k},(_,i)=>(PG[d.id]||1)+i).filter(n=>n<=d.pg).map(n=>sheet(d,n)).join('');
const go=(s,id)=>`data-go="${s}:${id}"`;
const next=b=>b.docs.find(d=>d.st==='now')||b.docs.find(d=>d.st==='new')||b.docs[0];

const V={
A:{
 home:()=>`<div class="a-home" data-scr><header class="a-top"><h1>Thư viện của tôi</h1><button class="a-find" data-act="find" aria-label="Tìm">${ic('search')}<span>Tìm trong mọi Sách</span><kbd>Ctrl K</kbd></button>${sys()}${theme()}</header>
 <section class="a-first"><button ${go('book','docker')} aria-label="Mở Sách Học Docker" style="position:relative">${cover(NOW.b)}<span class="rib" style="height:${20+70*NOW.b.done/NOW.b.docs.length}%"></span></button>
 <div class="a-now"><p>Đang đọc dở, trong ${NOW.b.t}</p><h2>${NOW.t}</h2><p>Trang ${PG[5]}/${NOW.pg}, ${NOW.b.when.toLowerCase()}</p><button class="big" ${go('read',5)}>Đọc tiếp ${ic('next')}</button></div>
 <div class="a-also">${DOCS.filter(d=>d.st==='now'&&d.b!==NOW.b).slice(0,2).map(d=>`<button ${go('read',d.id)}><span class="t"><small>Cũng đang dở</small>${d.t}</span>${cover(d.b)}</button>`).join('')}</div></section>
 <nav class="chips" aria-label="Lọc theo Nhãn">${tags()}</nav>
 <section class="a-shelf">${books().map(b=>`<button class="a-bk" ${go('book',b.id)}><span style="position:relative;display:block;width:150px">${cover(b)}</span><em>${b.done}/${b.docs.length} đã đọc</em></button>`).join('')}<div class="a-bk"><button class="a-new" data-act="nop">${ic('plus')}Tạo Sách</button></div></section></div>`,
 book:()=>{const b=S.b;return `<div class="a-book" data-scr><div class="bar"><button class="back" ${go('home',0)}>${ic('back')}Thư viện</button><span class="sp"></span>${tool('find','search','Tìm')}${theme()}</div>
 <div class="a-spread"><div>${cover(b)}<h1>${b.t}</h1><p style="margin:0 0 6px">${b.ds}</p><p style="margin:0;color:var(--mut)">${b.n.join(', ')}. Đã đọc ${b.done}/${b.docs.length}.</p>
 <button class="big" ${go('read',next(b).id)}>${b.done||next(b).st==='now'?'Đọc tiếp':'Bắt đầu đọc'}: ${next(b).t}</button>
 <div class="acts"><button data-act="nop">${ic('plus')}Thêm file</button><button data-act="nop">${ic('out')}Xuất sách</button><button data-act="nop">${ic('gear')}Sửa Sách</button></div></div>
 <div class="a-toc">${b.sec.map(s=>`<h2>${s.t}</h2>${s.l.map(d=>`<button ${go('read',d.id)} class="${d.st==='now'?'now':''}">${st(d.st)}<span>${d.t}</span><i></i><span class="kd">${kd(d)}</span></button>`).join('')}`).join('')}</div></div></div>`},
 read:()=>{const d=DOCS[S.d],l=d.b.docs,i=l.indexOf(d),p=nb(d,-1),n=nb(d,1);const e=a=>a.map(x=>`<button ${go('read',x.id)} title="${x.t}" aria-label="${x.t}"></button>`).join('');
 return `<div class="a-read"><div class="bar"><button class="back" ${go('book',d.b.id)}>${ic('back')}Mục lục</button><span class="ttl">${d.b.t}, ${d.sec}</span><span class="sp"></span>${rtools(d)}</div>
 <div class="edge">${e(l.slice(0,i))}</div><main class="a-pg" data-scr>${d.pg?pdfPages(d,3):text(d)}<div class="nx">${p?`<button ${go('read',p.id)}><small>Trước</small>${p.t}</button>`:''}${n?`<button ${go('read',n.id)}><small>Tiếp</small>${n.t}</button>`:`<button ${go('book',d.b.id)}><small>Hết Sách</small>Về Mục lục</button>`}</div></main><div class="edge">${e(l.slice(i+1))}</div></div>`}},
B:{
 tree:()=>`<aside><button class="b-find" data-act="find">${ic('search')}Tìm<kbd>Ctrl K</kbd></button>
 <button class="b-row ${S.s==='home'?'on':''}" ${go('home',0)}><span>Tất cả Sách</span><small>${BOOKS.length}</small></button>
 <button class="b-row" ${go('read',5)} style="margin-bottom:12px"><span>Đọc tiếp: ${NOW.t}</span><small>Tr. ${PG[5]}</small></button>
 ${BOOKS.map(b=>{const o=S.open.has(b.id);return `<button class="b-row bk ${S.s==='book'&&S.b===b?'on':''}" ${go('book',b.id)} aria-expanded="${o}"><i class="sq" style="background:${b.bg};box-shadow:0 0 0 1px var(--line)"></i><span>${b.t}</span><small>${b.done}/${b.docs.length}</small></button>`+(o?b.sec.map(s=>`<div class="b-sec">${s.t}</div>`+s.l.map(d=>`<button class="b-row d ${S.s==='read'&&S.d===d.id?'on':''}" ${go('read',d.id)}>${st(d.st)}<span>${d.t}</span></button>`).join('')).join(''):'')}).join('')}
 <div class="b-foot"><button class="b-row" data-act="nop">${ic('plus')}<span>Tạo Sách</span></button><button class="b-row" data-act="nop">${ic('trash')}<span>Thùng rác</span><small>2</small></button><button class="b-row" data-act="nop">${ic('gear')}<span>Cài đặt</span></button><div class="b-sec" style="padding-left:8px">Backup lần cuối: 08:31 hôm nay</div></div></aside>`,
 home:()=>`<div class="b two">${V.B.tree()}<main class="b-main"><div class="bar"><div class="crumb"><b>Tất cả Sách</b></div><span class="sp"></span><div class="chips" style="margin:0;font-size:13px">${tags()}</div>${theme()}</div><div class="b-scr" data-scr><div class="b-pad" style="padding-top:8px">
 <table class="li"><thead><tr><th>Sách</th><th>Nhãn</th><th>Đã đọc</th><th>Đọc gần nhất</th></tr></thead><tbody>${books().map(b=>`<tr ${go('book',b.id)}><td><button><i class="sq" style="background:${b.bg};width:20px;height:27px;border-radius:2px;box-shadow:0 0 0 1px var(--line)"></i>${b.t}</button></td><td>${b.n.join(', ')}</td><td><span class="pb"><u style="width:${100*b.done/b.docs.length}%"></u></span>${b.done}/${b.docs.length}</td><td>${b.when}</td></tr>`).join('')}</tbody></table></div></div></main></div>`,
 book:()=>{const b=S.b;return `<div class="b two">${V.B.tree()}<main class="b-main"><div class="bar"><div class="crumb"><button ${go('home',0)}>Tất cả Sách</button>/<b>${b.t}</b></div><span class="sp"></span>${tool('nop','plus','Thêm file')}${tool('nop','out','Xuất sách')}${theme()}</div><div class="b-scr" data-scr><div class="b-pad"><h1>${b.t}</h1><p style="margin:0;color:var(--mut)">${b.ds}</p>
 <table class="li"><thead><tr><th>Tài liệu</th><th>Loại</th><th>Trạng thái đọc</th></tr></thead><tbody>${b.sec.map(s=>`<tr class="gr"><td colspan="3">${s.t}</td></tr>`+s.l.map(d=>`<tr ${go('read',d.id)}><td><button>${st(d.st)}${d.t}</button></td><td>${kd(d)}</td><td>${ST[d.st]}</td></tr>`).join('')).join('')}</tbody></table>
 <button class="drop" data-act="nop">Kéo file vào đây, hoặc bấm để chọn file</button></div></div></main></div>`},
 read:()=>{const d=DOCS[S.d],bm=BM[d.id]||[];return `<div class="b">${V.B.tree()}<main class="b-main"><div class="bar"><div class="crumb"><button ${go('book',d.b.id)}>${d.b.t}</button>/<span>${d.sec}</span>/<b>${d.t}</b></div><span class="sp"></span>${rtools(d)}<button class="ib" data-act="prev" aria-label="Tài liệu trước" title="Tài liệu trước">${ic('back')}</button><button class="ib" data-act="next" aria-label="Tài liệu tiếp" title="Tài liệu tiếp">${ic('next')}</button></div>
 <div class="b-scr" data-scr><div class="b-paper">${isBm(d)?`<span class="b-mk" title="Có Bookmark">${ic('mark')}</span>`:''}<div class="in">${d.pg?pdfPages(d,3):text(d)}</div></div></div></main>
 <aside class="b-info"><h3>Bookmark</h3>${bm.length?bm.map(x=>`<button class="b-bm" ${x.pg?`data-pg="${x.pg}"`:'data-act="nop"'}>${x.n||'Không có ghi chú'}<small>${x.pg?`Trang ${x.pg}`:'Trong bài'}</small></button>`).join(''):'<div class="b-sec" style="padding-left:8px">Chưa có. Bấm Ctrl + B để đánh dấu.</div>'}
 <h3 style="margin-top:22px">Thông tin</h3><dl><dt>Loại</dt><dd>${kd(d)}</dd><dt>Trạng thái</dt><dd>${ST[d.st]}</dd><dt>Ngày thêm</dt><dd>02/01/2027</dd></dl><button class="line" data-act="nop">${ic('save')}Lưu file gốc</button><button class="line" data-act="nop">${ic('swap')}Thay file</button><button class="line" data-act="nop">${ic('trash')}Xóa</button></aside></div>`}},
C:{
 home:()=>`<div class="c"><section class="c-stage"><div class="bar"><strong>BookStore</strong><span class="sp"></span>${tool('find','search','Tìm, Ctrl K')}${sys()}${theme()}</div>
 <div class="c-hero"><div><h1>${NOW.t}</h1><p>Bạn đang ở Trang ${PG[5]}/${NOW.pg}, trong Sách ${NOW.b.t}. Đọc lần cuối ${NOW.b.when.toLowerCase()}.</p><button class="big" ${go('read',5)}>Đọc tiếp ${ic('next')}</button></div><div class="c-peek" aria-hidden="true">${sheet(NOW,PG[5])}</div></div></section>
 <section class="c-table"><div class="c-spines">${books().map((b,i)=>`<button class="sp" ${go('book',b.id)} style="background:${b.bg};color:${b.fg};width:${56+b.docs.length*6}px;height:${[272,250,262,244,268,254,240][BOOKS.indexOf(b)]}px" aria-label="${b.t}, ${b.done}/${b.docs.length} đã đọc"><b>${b.t}</b><em>${b.done}/${b.docs.length}</em></button>`).join('')}<button class="sp new" data-act="nop" style="height:240px">${ic('plus')}<b style="font-size:19px">Tạo Sách</b></button><nav class="c-tags" aria-label="Lọc theo Nhãn">${tags()}</nav></div></section></div>`,
 book:()=>{const b=S.b;return `<div class="c"><section class="c-stage"><div class="bar"><button class="back" ${go('home',0)}>${ic('back')}Cất lên kệ</button><span class="sp"></span>${tool('find','search','Tìm, Ctrl K')}${tool('nop','plus','Thêm file')}${tool('nop','out','Xuất sách')}${theme()}</div>
 <div class="c-hero"><div><h1>${b.t}</h1><p>${b.ds}</p><div class="seg" role="img" aria-label="${b.done}/${b.docs.length} đã đọc">${b.docs.map(d=>`<u class="${d.st}"></u>`).join('')}</div><p style="font-size:15px">${b.done}/${b.docs.length} đã đọc</p><button class="big" ${go('read',next(b).id)}>${b.done?'Đọc tiếp':'Bắt đầu'}: ${next(b).t}</button></div><div class="c-peek" style="width:min(270px,100%);height:auto;align-self:center">${cover(b)}</div></div></section>
 <section class="c-table"><div class="c-strip">${b.sec.map(s=>`<section><h2>${s.t}</h2><div>${s.l.map(d=>`<button class="th ${d.st==='now'?'now':''} ${/png|jpg/.test(d.k)?'img':''}" ${go('read',d.id)}><b>${d.t}</b><i></i><span>${kd(d).replace(' Trang',' tr.')}${st(d.st).replace('var(--page,var(--bg))','#fff')}</span></button>`).join('')}</div></section>`).join('')}</div></section></div>`},
 read:()=>{const d=DOCS[S.d];return `<div class="c"><section class="c-stage"><div class="bar"><button class="back" ${go('book',d.b.id)}>${ic('back')}${d.b.t}</button><span class="ttl" style="color:var(--mut);font-weight:400">${d.t}</span><span class="sp"></span>${rtools(d)}</div>
 <div class="c-body"><button class="flip l" data-act="fl-" aria-label="Lật về trước">${ic('back')}</button>${d.pg?`<div class="c-two">${pdfPages(d,2)}</div>`:`<div class="c-flow" data-scr id="flow">${text(d)}</div>`}<button class="flip r" data-act="fl+" aria-label="Lật tới">${ic('next')}</button></div></section>
 <nav class="c-table" aria-label="Mục lục"><div class="c-mini">${d.b.sec.map(s=>`<span>${s.t}</span>${s.l.map(x=>`<button ${go('read',x.id)} class="${x===d?'on':''}">${st(x.st).replace('var(--page,var(--bg))','var(--tb)')}${x.t}</button>`).join('')}`).join('')}</div></nav></div>`}}};

let last='';
const render=()=>{
 const key=[S.v,S.s,S.d,S.b.id].join(),old=app.querySelector('[data-scr]'),keep=key===last&&old?[old.scrollTop,old.scrollLeft]:[0,0];last=key;
 document.body.dataset.v=S.v;document.body.dataset.th=S.th;document.body.style.setProperty('--fs',FS[S.fs]+'px');document.documentElement.style.colorScheme=S.th;
 app.innerHTML=V[S.v][S.s]();
 const n=app.querySelector('[data-scr]');if(n)[n.scrollTop,n.scrollLeft]=keep;
 app.querySelector('.c-mini .on')?.scrollIntoView({inline:'center',block:'nearest'});
 app.querySelector('aside .on')?.scrollIntoView({block:'nearest'});
 $('proto').innerHTML=`<button data-pv="-1" aria-label="Hướng trước">←</button><b>${S.v}. ${VN[S.v]}</b><button data-pv="1" aria-label="Hướng sau">→</button><hr class="opt">${Object.entries(SC).map(([k,n])=>`<button class="opt ${S.s===k?'on':''}" data-ps="${k}">${n}</button>`).join('')}<hr class="opt"><button class="opt" data-pt>${S.th==='dark'?'Xem bản sáng':'Xem bản tối'}</button>`;
 try{history.replaceState(null,'',`?variant=${S.v}&screen=${S.s}&doc=${S.d}&theme=${S.th}`)}catch(e){}
};
let tm;const toast=t=>{$('toast').textContent=t;$('toast').classList.add('on');clearTimeout(tm);tm=setTimeout(()=>$('toast').classList.remove('on'),1800)};
const nav=(s,id)=>{S.s=s;if(s==='book'){S.b=BOOKS.find(b=>b.id===id);S.open.has(id)&&S.v==='B'&&last.includes('book')&&last.endsWith(id)?S.open.delete(id):S.open.add(id)}if(s==='read'){S.d=+id;S.b=DOCS[S.d].b;S.open.add(S.b.id);if(DOCS[S.d].st==='new')DOCS[S.d].st='now'}render()};
const step=k=>{const n=nb(DOCS[S.d],k);n?nav('read',n.id):k>0?(nav('book',S.b.id),toast('Hết Sách')):toast('Đây là Tài liệu đầu tiên')};
const setPg=n=>{const d=DOCS[S.d];PG[d.id]=Math.min(d.pg,Math.max(1,n||PG[d.id]||1));render()};
const flip=k=>{const d=DOCS[S.d],f=$('flow');if(d.pg){const c=PG[d.id]||1;if(k>0?c+2>d.pg:c<=1)return step(k);return setPg(c+2*k)}
 const w=f.clientWidth+76,max=f.scrollWidth-f.clientWidth-4;if(k>0?f.scrollLeft>=max:f.scrollLeft<=0)return step(k);f.scrollTo({left:Math.round(f.scrollLeft/w+k)*w,behavior:'smooth'})};
const act={theme(){S.th=S.th==='dark'?'light':'dark';render()},find(){$('dlg').showModal();$('q').select();find()},nop(){toast('Bản nháp, nút này chưa chạy')},
 'fs+'(){S.fs=Math.min(4,S.fs+1);render()},'fs-'(){S.fs=Math.max(0,S.fs-1);render()},next(){step(1)},prev(){step(-1)},'fl+'(){flip(1)},'fl-'(){flip(-1)},
 bm(){const d=DOCS[S.d],pg=d.pg?PG[d.id]||1:0,l=BM[d.id]||=[],i=l.findIndex(b=>b.pg===pg);i<0?l.push({pg,n:''}):l.splice(i,1);l.sort((a,b)=>a.pg-b.pg);render();toast(i<0?'Đã đánh dấu':'Đã bỏ Bookmark')}};
document.addEventListener('click',e=>{const t=e.target.closest('[data-go],[data-act],[data-tag],[data-pg],[data-pv],[data-ps],[data-pt]');if(!t)return;const x=t.dataset;
 if(x.go){const [s,id]=x.go.split(':');$('dlg').close();nav(s,id)}else if(x.act)act[x.act]();else if('tag' in x){S.tag=x.tag;render()}else if(x.pg)setPg(+x.pg);
 else if(x.pv)vary(+x.pv);else if(x.ps){S.s=x.ps;render()}else if('pt' in x)act.theme()});
const vary=k=>{const K=Object.keys(VN);S.v=K[(K.indexOf(S.v)+k+3)%3];render()};
document.addEventListener('change',e=>{if(e.target.id==='pg')setPg(parseInt(e.target.value))});
document.addEventListener('keydown',e=>{const c=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
 if(c&&k==='k'){e.preventDefault();act.find()}else if(c&&k==='b'&&S.s==='read'){e.preventDefault();act.bm()}
 else if(c&&S.s==='read'&&k==='arrowright')step(1);else if(c&&S.s==='read'&&k==='arrowleft')step(-1);
 else if(!c&&!$('dlg').open&&!/INPUT|TEXTAREA/.test(e.target.tagName)){if(k==='arrowright')vary(1);if(k==='arrowleft')vary(-1)}});
// tìm không dấu
const norm=s=>s.normalize('NFC').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
const plain=d=>{const t=document.createElement('template');t.innerHTML=(d.body||'').replace(/<\/(p|h2|pre|td|tr|th)>/g,' $&');return t.content.textContent.replace(/\s+/g,' ').normalize('NFC')};
const esc=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const find=()=>{const q=norm($('q').value.trim());if(q.length<2){$('res').innerHTML='<p>Gõ từ 2 ký tự. Thử "reverse proxy" hoặc "cau hinh".</p>';return}
 const r=DOCS.map(d=>{const t=plain(d),i=norm(t).indexOf(q),n=norm(d.t).includes(q);return (i>=0||n)&&{d,t,i}}).filter(Boolean).slice(0,30);
 $('res').innerHTML=r.map(({d,t,i})=>`<button ${go('read',d.id)}><b>${d.t}</b><small>${d.b.t} › ${d.sec}</small>${i>=0?`<span>${i>40?'…':''}${esc(t.slice(Math.max(0,i-40),i))}<mark>${esc(t.slice(i,i+q.length))}</mark>${esc(t.slice(i+q.length,i+q.length+70))}…</span>`:''}</button>`).join('')||`<p>Không tìm thấy "${esc($('q').value)}".</p>`};
$('q').addEventListener('input',find);
$('q').addEventListener('keydown',e=>{if(e.key==='Enter')$('res').querySelector('button')?.click()});
$('dlg').addEventListener('click',e=>{if(e.target===$('dlg'))$('dlg').close()});
render();document.fonts?.ready.then(render);
}
