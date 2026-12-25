// BẢN NHÁP. D là hướng đã chọn (Kệ sách + lật ngang + màn hình Viết). A, B, C giữ lại để so. Không lưu gì.
{
const $=i=>document.getElementById(i),app=$('app');
const P={search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5 21 21',trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',gear:'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM9 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',mark:'M6 3h12v18l-6-5-6 5z',plus:'M12 5v14M5 12h14',moon:'M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z',sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',out:'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6',save:'M12 4v11M8 11l4 4 4-4M5 16v4h14v-4',swap:'M4 8h13l-3-3M20 16H7l3 3',down:'M6 9l6 6 6-6',pen:'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',old:'M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4.500l3 2',ul:'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',ol:'M10 6h10M10 12h10M10 18h10M4 5l1.500-1v5M4 15.500c0-1.500 2.500-1.500 2.500 0 0 1-2.500 2-2.500 3.500h2.500',chk:'M4 4h6v6H4zM5.500 7l1.200 1.200L9 5.500M13 7h7M4 14h6v6H4zM13 17h7',tbl:'M4 5h16v14H4zM4 10h16M4 14.500h16M12 5v14',code:'M8 7l-5 5 5 5M16 7l5 5-5 5',link:'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',img:'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 9h.01',undo:'M8 6L3 11l5 5M3 11h11a6 6 0 0 1 6 6v1',redo:'M16 6l5 5-5 5M21 11H10a6 6 0 0 0-6 6v1',play:'M7 4l13 8-13 8z',pause:'M8 5v14M16 5v14'};
const ic=n=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
const ST={done:'Đã đọc',now:'Đang đọc',new:'Chưa đọc'};
const st=s=>`<svg class="st" viewBox="0 0 14 14" role="img" aria-label="${ST[s]}">${s==='done'?'<circle cx="7" cy="7" r="7" fill="currentColor"/><path d="M4 7.200l2.200 2.200L10.200 5" stroke="var(--page,var(--bg))" stroke-width="1.700" fill="none"/>':`<circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" stroke-width="1.500"/>${s==='now'?'<path d="M7 1a6 6 0 0 1 0 12z" fill="currentColor"/>':''}`}</svg>`;
const KD={md:'Markdown',docx:'Word',pdf:'PDF',html:'HTML',txt:'Text',png:'Ảnh',jpg:'Ảnh',xlsx:'Excel',epub:'EPUB',mp3:'Âm thanh',mp4:'Video'};
const kd=d=>d.own?'Bài viết':d.sl?`PowerPoint, ${d.pg} slide`:d.pg?`PDF, ${d.pg} Trang`:KD[d.k];
const VN={D:'Đã chọn',A:'Kệ sách',B:'Ba cột',C:'Gáy sách'},SC={home:'Màn hình chính',book:'Mở Sách',read:'Đọc',write:'Viết'},FS=[14,16,18,20,24];
const u=new URLSearchParams(location.search),pick=(k,o,d)=>k in o?k:d;
const S={v:pick(u.get('variant'),VN,'D'),s:pick(u.get('screen'),SC,'home'),d:+(u.get('doc')??5),th:u.get('theme')==='dark'?'dark':'light',fs:2,tag:'',open:new Set(['docker']),lay:new Set(),tab:{},w:null};
if(!DOCS[S.d])S.d=5;
const PG={5:23},BM={5:[{pg:47,n:'Compose mẫu'}],11:[{pg:0,n:'Cấu hình reverse proxy'}]};
S.b=DOCS[S.d].b;
const NOW=DOCS[5];
const tool=(a,n,l,c='')=>`<button class="ib ${c}" data-act="${a}" title="${l}" aria-label="${l}">${ic(n)}</button>`;
const theme=()=>tool('theme',S.th==='dark'?'sun':'moon','Đổi giao diện sáng, tối');
const sys=()=>tool('nop','trash','Thùng rác')+tool('nop','gear','Cài đặt');
const isBm=d=>(BM[d.id]||[]).some(b=>b.pg===(d.pg?PG[d.id]||1:0));
const nb=(d,k)=>d.b.docs[d.b.docs.indexOf(d)+k];
const pgc=d=>d.pg?`<label class="pgc">${d.sl?'Slide':'Trang'} <input id="pg" value="${PG[d.id]||1}" inputmode="numeric" aria-label="Số Trang">/${d.pg}</label>`:'';
const rtools=d=>`${pgc(d)}${d.pg?'':`<button class="ib" data-act="fs-" aria-label="Chữ nhỏ hơn" title="Chữ nhỏ hơn">A−</button><button class="ib" data-act="fs+" aria-label="Chữ to hơn" title="Chữ to hơn">A+</button>`}${tool('bm','mark','Bookmark',isBm(d)?'on':'')}${tool('nop','save','Lưu file gốc')}${theme()}`;
const sheet=(d,n)=>`<div class="sheet">${d.id===5?PDF[((n-23)%3+3)%3]:`<h3>${d.t}</h3><p>Nội dung mẫu. Bản nháp chỉ có chữ thật trong Sách Học Docker.</p>`}<footer><span>${d.t}</span><span>${n}</span></footer></div>`;
const body=d=>d.body||`<p>Nội dung mẫu. Bản nháp chỉ có chữ thật trong Sách Học Docker.</p>`;
const text=d=>`<article class="doc"><h1>${d.t}</h1>${d.k==='docx'&&S.v!=='D'?'<div class="hint"><span>Bố cục có thể khác bản gốc.</span><button data-act="nop">Lưu file gốc</button></div>':''}${body(d)}</article>`;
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
 <div class="acts">${S.v==='D'?'':`<button data-act="nop">${ic('plus')}Thêm file</button>`}<button data-act="nop">${ic('out')}Xuất sách</button><button data-act="nop">${ic('gear')}Sửa Sách</button></div></div>
 <div class="a-toc">${b.sec.map((s,i)=>`${S.v==='D'?`<div class="sec-h"><h2>${s.t}</h2><span><button data-act="nop">Thêm file</button><button data-new="${i}">Viết mới</button></span></div>`:`<h2>${s.t}</h2>`}${s.l.map(d=>`<button ${go('read',d.id)} class="${d.st==='now'?'now':''}">${st(d.st)}<span>${d.t}</span><i></i><span class="kd">${kd(d)}</span></button>`).join('')}`).join('')}</div></div></div>`},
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

/* ===== D. Đã chọn: màn hình chính và Mục lục của A, lật ngang của C, thêm màn hình Viết ===== */
const OFF={docx:'Word',xlsx:'Excel',pptx:'PowerPoint'},FLOW=/^(md|txt|docx|epub)$/,two=()=>innerWidth>1000;
const tb=(a,n,l,c='')=>`<button class="tb ${c}" data-act="${a}" title="${l}">${ic(n)}<span>${l}</span></button>`;
const mmss=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
const clock=()=>new Date().toTimeString().slice(0,5);
const grid=d=>{const n=S.tab[d.id]||0,s=d.sh[n],num=c=>/^[\d.]+$/.test(c);return `<main class="d-paper d-xl"><div class="xl" data-scr><table><thead><tr><th></th>${s.r[0].map((_,i)=>`<th>${'ABCDEFGH'[i]}</th>`).join('')}</tr></thead><tbody>${s.r.map((r,i)=>`<tr class="${i?'':'h'}"><th>${i+1}</th>${r.map(c=>`<td class="${num(c)?'n':''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="xt" role="tablist">${d.sh.map((x,i)=>`<button role="tab" aria-selected="${i===n}" data-tab="${i}">${x.n}</button>`).join('')}</div></main>`};
const media=d=>`<main class="d-paper d-pl">${d.k==='mp4'?`<div class="vid">${d.body}</div>`:''}<h1>${d.t}</h1><input type="range" id="sk" min="0" max="${d.dur}" value="${d.at}" aria-label="Vị trí đang phát"><div class="pl"><span id="ti">${mmss(d.at)} / ${mmss(d.dur)}</span><button class="ib" data-act="rw" title="Lùi 10 giây" aria-label="Lùi 10 giây">−10</button><button class="play" data-act="play" title="Phát hoặc dừng, phím cách" aria-label="Phát hoặc dừng">${ic('play')}</button><button class="ib" data-act="fw" title="Tới 10 giây" aria-label="Tới 10 giây">+10</button><label>Tốc độ <select id="rate">${['0,75','1','1,25','1,5','2'].map(x=>`<option ${x==='1'?'selected':''}>${x}</option>`).join('')}</select></label></div></main>`;
const chaps=d=>d.k==='epub'?`<select id="chap" aria-label="Chương">${[...d.body.matchAll(/<h2>(.*?)<\/h2>/g)].map((m,i)=>`<option value="${i}">${m[1]}</option>`).join('')}</select>`:'';
const T=(a,n,l)=>`<button class="ib" data-w="${a}" title="${l}" aria-label="${l}">${n.length>1?ic(n):`<b style="font:${n==='I'?'italic 600':'800'} 17px Literata">${n}</b>`}</button>`;
const TOOLS=()=>`<div class="w-tools" role="toolbar" aria-label="Định dạng"><select id="ws" aria-label="Kiểu chữ"><option value="p">Đoạn thường</option><option value="h2">Tiêu đề lớn</option><option value="h3">Tiêu đề nhỏ</option></select><hr>${T('b','B','Đậm, Ctrl B')}${T('i','I','Nghiêng, Ctrl I')}<hr>${T('ul','ul','Danh sách')}${T('ol','ol','Danh sách số')}${T('chk','chk','Việc cần làm')}<hr>${T('tbl','tbl','Bảng')}${T('code','code','Khối code')}${T('link','link','Link')}${T('img','img','Chèn ảnh')}<hr>${T('undo','undo','Lùi lại, Ctrl Z')}${T('redo','redo','Làm lại, Ctrl Y')}<input type="file" id="wf" accept="image/*" hidden></div>`;
V.D={home:V.A.home,book:V.A.book,
 read:()=>{const d=DOCS[S.d],l=d.b.docs,i=l.indexOf(d),lay=S.lay.has(d.id),app=OFF[d.k],flow=FLOW.test(d.k);
 const e=a=>a.map(x=>`<button ${go('read',x.id)} title="${x.t}" aria-label="${x.t}"></button>`).join('');
 const rib=isBm(d)?'<span class="rib" style="height:74px"></span>':'';
 const main=d.k==='pdf'?`<div class="c-two">${pdfPages(d,2)}${rib}</div>`:d.sl?`<main class="d-paper d-sl"><div class="slide">${d.sl[(PG[d.id]||1)-1]}</div>${rib}</main>`
 :d.sh?(lay?`<main class="d-a4 one" data-scr><h2>${d.t}</h2><table>${d.sh[S.tab[d.id]||0].r.map((r,i)=>`<tr>${r.map(c=>i?`<td class="${/^[\d.]+$/.test(c)?'n':''}">${c}</td>`:`<th>${c}</th>`).join('')}</tr>`).join('')}</table></main>`:grid(d))
 :d.dur?media(d):flow?`<main class="${lay?'d-a4':'d-paper'} two"><div class="c-flow" data-scr id="flow">${text(d)}</div>${rib}</main>`:`<main class="d-paper d-v" data-scr>${text(d)}</main>`;
 return `<div class="d-read"><div class="bar"><button class="back" ${go('book',d.b.id)}>${ic('back')}Mục lục</button><span class="ttl">${d.t}</span><span class="sp"></span>
 ${/docx|xlsx/.test(d.k)?`<span class="sw" role="group" aria-label="Chế độ đọc"><button data-lay="0" aria-pressed="${!lay}">${d.sh?'Dạng bảng':'Dễ đọc'}</button><button data-lay="1" aria-pressed="${lay}">Đúng bố cục</button></span>`:''}${chaps(d)}${pgc(d)}${flow&&!lay?`<button class="ib" data-act="fs-" aria-label="Chữ nhỏ hơn" title="Chữ nhỏ hơn">A−</button><button class="ib" data-act="fs+" aria-label="Chữ to hơn" title="Chữ to hơn">A+</button>`:''}
 ${/md|txt/.test(d.k)?tb('edit','pen','Sửa'):app&&!d.off?tb('office','pen','Sửa bằng '+app):''}${tb('newhere','plus','Viết mới')}${d.sh||/png|jpg/.test(d.k)?'':tool('bm','mark','Bookmark, Ctrl B',isBm(d)?'on':'')}${tool('olds','old','Bản cũ')}${tool('nop','save','Lưu file gốc')}${theme()}</div>
 ${d.off?`<div class="d-ban"><b>Đang sửa bằng ${app}.</b> Lưu trong ${app} thì bản mới tự về đây.<span class="sp"></span><button data-act="nop">Mở lại ${app}</button><button data-act="offx">Bỏ lần sửa</button><button class="try" data-act="offok">Thử: bấm Lưu rồi đóng ${app}</button></div>`:'<i></i>'}
 <div class="d-stage ${d.k}"><button class="d-fl" data-act="fl-" aria-label="Lật về trước" title="Lật về trước, phím ←">${ic('back')}</button><div class="edge">${e(l.slice(0,i))}</div>${main}<div class="edge">${e(l.slice(i+1))}</div><button class="d-fl r" data-act="fl+" aria-label="Lật tới" title="Lật tới, phím →">${ic('next')}</button></div></div>`},
 write:()=>{const w=S.w;return `<div class="d-write"><div class="bar"><span class="ttl" style="padding-left:8px">${w.d?'Đang sửa':'Viết mới'} trong ${w.b.t}, ${w.sec.t}</span><span class="sp"></span><span id="sv" role="status">${w.msg}</span><button class="tb" data-act="drop"><span>Bỏ thay đổi</span></button>${theme()}<button class="big sm" data-act="done">Xong</button></div>
 <main class="w-scr" data-scr><div class="w-sheet">${w.txt?'<div class="w-tools plain">File .txt chỉ có chữ thường, không có định dạng.</div>':TOOLS()}<div class="w-in doc"><h1 id="wt" contenteditable="plaintext-only" role="textbox" aria-label="Tên bài" data-ph="Tên bài">${w.t}</h1><div id="wb" class="${w.txt?'txt':''}" contenteditable="${w.txt?'plaintext-only':'true'}" role="textbox" aria-multiline="true" aria-label="Nội dung" data-ph="Viết ở đây. Kéo ảnh vào, hoặc dán bằng Ctrl + V.">${w.body}</div></div></div></main></div>`}};

// ---- viết và sửa
const attr=s=>esc(s).replace(/"/g,'&quot;');
const words=h=>{const t=document.createElement('template');t.innerHTML=h.replace(/<\/(p|h2|h3|li|pre|td|th|div)>|<br>/g,'$&\n');return t.content.textContent.trim()};
const tidy=h=>{const t=document.createElement('template');t.innerHTML=h;const c=t.content;
 c.querySelectorAll('p,div').forEach(p=>{if(p.querySelector('ul,ol,table,pre,p'))p.replaceWith(...p.childNodes)});
 c.querySelectorAll('p,div,h2,h3').forEach(p=>{if(!p.textContent.trim()&&!p.querySelector('img'))p.remove()});return t.innerHTML};
const beginEdit=d=>{const txt=d.k==='txt',body=txt?esc(words(d.body||'')):d.body||'<p>Nội dung mẫu.</p>';S.w={d,b:d.b,sec:d.b.sec.find(s=>s.t===d.sec),t:d.t,body,t0:d.t,body0:body,txt,msg:''};S.b=d.b;S.s='write';render()};
const beginNew=(b,sec,after)=>{S.w={d:null,b,sec,after,t:'',body:'<p><br></p>',t0:'',body0:'<p><br></p>',txt:false,msg:''};S.b=b;S.s='write';render()};
const saveW=()=>{const w=S.w,t=$('wt'),b=$('wb');if(!w||!b)return;if(!t.textContent)t.innerHTML='';w.t=attr(t.textContent.trim()).slice(0,200);w.body=w.txt?esc(b.innerText):b.innerHTML;blank();
 $('sv').textContent='Đang lưu…';clearTimeout(w.tm);w.tm=setTimeout(()=>{w.msg='Đã lưu lúc '+clock();if($('sv'))$('sv').textContent=w.msg},900)};
const blank=()=>{const b=$('wb');b.classList.toggle('mt',!b.textContent.trim()&&!b.querySelector('img,table,li,pre'))};
const finish=()=>{const w=S.w;if(!w)return null;S.w=null;clearTimeout(w.tm);const tx=words(w.body),has=tx||/<(img|table)/.test(w.body);
 const body=w.txt?w.body.split('\n').filter(x=>x.trim()).map(x=>`<p>${x}</p>`).join(''):tidy(w.body),t=w.t||attr(tx.split('\n')[0].slice(0,60))||'Chưa đặt tên';
 if(w.d){if(w.t===w.t0&&w.body===w.body0){toast('Không có gì thay đổi');return w.d}
  w.d.old.unshift({at:clock(),why:'Sửa trong app',t:w.d.t,body:w.d.body});w.d.t=t;w.d.body=body;toast('Đã lưu. Bản trước nằm trong Bản cũ, giữ 30 ngày');return w.d}
 if(!w.t&&!has){toast('Chưa viết gì nên không tạo Bài viết');return null}
 const d={id:DOCS.length,b:w.b,sec:w.sec.t,t,k:'md',st:'done',body,own:true,old:[]},l=w.sec.l;DOCS.push(d);
 l.splice(w.after?l.indexOf(w.after)+1:l.length,0,d);w.b.docs=w.b.sec.flatMap(s=>s.l);w.b.done=w.b.docs.filter(x=>x.st==='done').length;toast(`Đã thêm "${words(t)}" vào Mục ${w.sec.t}`);return d};
let rng;const inB=()=>{const s=getSelection();return s.rangeCount&&$('wb')?.contains(s.anchorNode)};
const at=q=>{const n=getSelection().anchorNode;return n&&(n.nodeType===1?n:n.parentElement)?.closest(`#wb ${q}`)};
const back=()=>{const b=$('wb');if(!inB()){b.focus();const s=getSelection();if(rng&&b.contains(rng.startContainer)){s.removeAllRanges();s.addRange(rng)}else{s.selectAllChildren(b);s.collapseToEnd()}}};
const X1=(c,v)=>{back();document.execCommand(c,false,v);const b=$('wb');if(/^(TABLE|PRE|UL|OL)$/.test(b.lastElementChild?.tagName))b.insertAdjacentHTML('beforeend','<p><br></p>');saveW();marks()};
// bảng và ảnh luôn vào một dòng riêng, không nằm lọt trong danh sách hay đoạn chữ
const block=h=>{back();const b=$('wb');let n=getSelection().anchorNode;while(n&&n!==b&&n.parentNode!==b)n=n.parentNode;
 if(!n||n===b||n.nodeName!=='P'||n.textContent.trim()||n.querySelector('img,ul,ol')){const p=document.createElement('p');p.innerHTML='<br>';n&&n!==b?n.after(p):b.append(p);n=p}
 getSelection().collapse(n,0);X1('insertHTML',h)};
const marks=()=>{if(!$('ws'))return;const q={b:document.queryCommandState('bold'),i:document.queryCommandState('italic'),ul:!!at('ul:not(.chk)'),ol:!!at('ol'),chk:!!at('ul.chk'),code:!!at('pre')};
 for(const k in q)document.querySelector(`[data-w="${k}"]`).setAttribute('aria-pressed',q[k]);$('ws').value=at('h2')?'h2':at('h3')?'h3':'p'};
const putImg=f=>{if(!f||!/^image\//.test(f.type))return;const r=new FileReader();r.onload=()=>block(`<p><img src="${r.result}" alt=""></p><p><br></p>`);r.readAsDataURL(f)};
const W={b:()=>X1('bold'),i:()=>X1('italic'),ol:()=>X1('insertOrderedList'),undo:()=>X1('undo'),redo:()=>X1('redo'),
 ul(){back();const u=at('ul.chk');u?(u.classList.remove('chk'),saveW(),marks()):X1('insertUnorderedList')},
 chk(){back();const u=at('ul');if(u?.classList.contains('chk'))X1('insertUnorderedList');else if(u)u.classList.add('chk');else{X1('insertUnorderedList');at('ul')?.classList.add('chk')}saveW();marks()},
 tbl(){block('<table><tbody><tr><th>Cột 1</th><th>Cột 2</th><th>Cột 3</th></tr><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>')},
 code(){back();X1('formatBlock',at('pre')?'p':'pre')},img(){$('wf').click()},
 link(){back();const r=getSelection().getRangeAt(0).cloneRange(),v=prompt('Địa chỉ link, bắt đầu bằng https://','https://');rng=r;if(v&&/^https?:\/\/\S+\.\S+/i.test(v)){back();r.collapsed?X1('insertHTML',`<a href="${attr(v)}">${esc(v)}</a>`):X1('createLink',v)}else if(v)toast('Link cần bắt đầu bằng http:// hoặc https://')}};
// dán: giữ cấu trúc, bỏ màu, font, script và ảnh từ mạng
const OKT=/^(H2|H3|P|UL|OL|LI|B|STRONG|I|EM|TABLE|TBODY|THEAD|TR|TH|TD|PRE|CODE|A|BR|IMG)$/;
const clean=h=>{const b=new DOMParser().parseFromString(h,'text/html').body;for(const x of [...b.querySelectorAll('*')].reverse()){
 if(/^(SCRIPT|STYLE|META|LINK|TITLE|IFRAME|OBJECT|SVG)$/i.test(x.tagName)||x.tagName==='IMG'&&!/^data:image\//.test(x.getAttribute('src')||''))x.remove();
 else if(x.tagName==='H1'){const n=document.createElement('h2');n.append(...x.childNodes);x.replaceWith(n)}
 else if(!OKT.test(x.tagName))x.replaceWith(...x.childNodes);
 else for(const a of [...x.attributes])if(!(a.name==='href'&&/^https?:/i.test(a.value)||a.name==='src'))x.removeAttribute(a.name)}
 return b.innerHTML};
document.addEventListener('input',e=>{if(e.target.id==='wt'||e.target.id==='wb')saveW()});
document.addEventListener('selectionchange',()=>{if(inB()){rng=getSelection().getRangeAt(0).cloneRange();marks()}});
document.addEventListener('mousedown',e=>{if(e.target.closest('[data-w]'))e.preventDefault()});
document.addEventListener('paste',e=>{if(!e.target.closest?.('#wb')||S.w.txt)return;const c=e.clipboardData,h=c.getData('text/html'),f=[...c.files].find(f=>/^image\//.test(f.type));
 if(f&&!h){e.preventDefault();putImg(f)}else if(h){e.preventDefault();X1('insertHTML',clean(h))}});
document.addEventListener('dragover',e=>{if(e.target.closest?.('#wb'))e.preventDefault()});
document.addEventListener('drop',e=>{if(e.target.closest?.('#wb')&&e.dataTransfer.files.length){e.preventDefault();putImg(e.dataTransfer.files[0])}});
document.addEventListener('keydown',e=>{if(S.s!=='write')return;const k=e.key;
 if((e.ctrlKey||e.metaKey)&&k.toLowerCase()==='s'){e.preventDefault();S.w.msg='Đã lưu lúc '+clock();$('sv').textContent=S.w.msg;return}
 if(e.target.id==='wt'&&k==='Enter'){e.preventDefault();$('wb').focus();return}
 if(e.target.id!=='wb')return;
 if(k==='Enter'&&!e.shiftKey&&at('pre')){e.preventDefault();document.execCommand('insertText',false,'\n')}
 if(k==='Tab'&&at('td,th')){e.preventDefault();const c=[...at('table').querySelectorAll('td,th')],i=c.indexOf(at('td,th'))+(e.shiftKey?-1:1);
  if(i===c.length){const r=at('tr').cloneNode(true);r.querySelectorAll('td,th').forEach(x=>x.innerHTML='<br>');at('tr').after(r);saveW();getSelection().collapse(r.cells[0],0)}else if(i>=0)getSelection().collapse(c[i],0)}});
document.addEventListener('click',e=>{const t=e.target,w=t.closest('[data-w]');if(w)W[w.dataset.w]();
 if(t.matches('#wb ul.chk>li')&&e.offsetX<0){t.classList.toggle('on');saveW()}
 const n=t.closest('[data-new]');if(n)beginNew(S.b,S.b.sec[n.dataset.new]);
 const y=t.closest('[data-lay]');if(y){S.lay[y.dataset.lay==='1'?'add':'delete'](S.d);render()}
 const b=t.closest('[data-tab]');if(b){S.tab[S.d]=+b.dataset.tab;render()}
 const o=t.closest('[data-use]');if(o){const d=DOCS[S.d],x=d.old.splice(+o.dataset.use,1)[0];d.old.unshift({at:clock(),why:'Dùng lại Bản cũ',t:d.t,body:d.body});d.t=x.t;d.body=x.body;$('olds').close();render();toast('Đã dùng lại bản này. Bản vừa rồi thành Bản cũ')}
 if(t===$('olds')||t.closest('[data-x]'))$('olds').close()});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='ws')X1('formatBlock',t.value);if(t.id==='wf'){putImg(t.files[0]);t.value=''}
 if(t.id==='chap'){const f=$('flow'),h=f.querySelectorAll('h2')[t.value];const g=f.clientWidth+gap(f);f.scrollTo({left:Math.floor((h.getBoundingClientRect().left-f.getBoundingClientRect().left+f.scrollLeft)/g)*g,behavior:'smooth'})}});
// nghe, xem (bản nháp chỉ chạy đồng hồ, không có tiếng)
let ply;const seek=s=>{const d=DOCS[S.d];d.at=Math.min(d.dur,Math.max(0,s));$('sk').value=d.at;$('ti').textContent=`${mmss(d.at)} / ${mmss(d.dur)}`;if(d.at>=d.dur)stop()};
const stop=()=>{clearInterval(ply);ply=0;const b=document.querySelector('.play');if(b)b.innerHTML=ic('play')};
document.addEventListener('input',e=>{if(e.target.id==='sk')seek(+e.target.value)});
const gap=f=>parseFloat(getComputedStyle(f.firstElementChild).columnGap)||0;
// số cột lẻ thì thêm một trang trắng, để lật cuối không bị lệch nửa quyển
const even=()=>{const f=$('flow');if(!f||S.v!=='D'||!two())return;const g=gap(f),n=Math.round((f.scrollWidth+g)/((f.clientWidth+g)/2));if(n%2&&n>1)f.firstElementChild.insertAdjacentHTML('beforeend','<div style="break-before:column;height:1px"></div>')};

let last='';
const render=()=>{
 if(S.v==='D'&&S.s==='write'&&!S.w){const d=DOCS[S.d];return /md|txt/.test(d.k)?beginEdit(d):beginNew(d.b,d.b.sec.find(s=>s.t===d.sec),d)}
 if(ply)stop();
 const key=[S.v,S.s,S.d,S.b.id].join(),old=app.querySelector('[data-scr]'),keep=key===last&&old?[old.scrollTop,old.scrollLeft]:[0,0];last=key;
 document.body.dataset.v=S.v==='D'?'A':S.v;document.body.dataset.th=S.th;document.body.style.setProperty('--fs',FS[S.fs]+'px');document.documentElement.style.colorScheme=S.th;
 app.innerHTML=V[S.v][S.s]();
 const n=app.querySelector('[data-scr]');if(n)[n.scrollTop,n.scrollLeft]=keep;
 app.querySelector('.c-mini .on')?.scrollIntoView({inline:'center',block:'nearest'});
 app.querySelector('aside .on')?.scrollIntoView({block:'nearest'});
 even();
 if(S.s==='write'){document.execCommand('defaultParagraphSeparator',false,'p');blank();(S.w.t?$('wb'):$('wt')).focus({preventScroll:true})}
 $('proto').innerHTML=`<button data-pv="-1" aria-label="Hướng trước">←</button><b>${S.v}. ${VN[S.v]}</b><button data-pv="1" aria-label="Hướng sau">→</button><hr class="opt">${Object.entries(SC).map(([k,n])=>`<button class="opt ${S.s===k?'on':''}" data-ps="${k}">${n}</button>`).join('')}<hr class="opt"><button class="opt" data-pt>${S.th==='dark'?'Xem bản sáng':'Xem bản tối'}</button>`;
 try{history.replaceState(null,'',`?variant=${S.v}&screen=${S.s}&doc=${S.d}&theme=${S.th}`)}catch(e){}
};
let tm;const toast=t=>{$('toast').textContent=t;$('toast').classList.add('on');clearTimeout(tm);tm=setTimeout(()=>$('toast').classList.remove('on'),1800)};
const nav=(s,id)=>{if(S.w)finish();S.s=s;if(s==='book'){S.b=BOOKS.find(b=>b.id===id);S.open.has(id)&&S.v==='B'&&last.includes('book')&&last.endsWith(id)?S.open.delete(id):S.open.add(id)}if(s==='read'){S.d=+id;S.b=DOCS[S.d].b;S.open.add(S.b.id);if(DOCS[S.d].st==='new')DOCS[S.d].st='now'}render()};
const step=k=>{const n=nb(DOCS[S.d],k);n?nav('read',n.id):k>0?(nav('book',S.b.id),toast('Hết Sách')):toast('Đây là Tài liệu đầu tiên')};
const setPg=n=>{const d=DOCS[S.d];PG[d.id]=Math.min(d.pg,Math.max(1,n||PG[d.id]||1));render()};
const flip=k=>{const d=DOCS[S.d],f=$('flow');if(d.pg){const c=PG[d.id]||1,n=d.sl?1:S.v==='D'&&!two()?1:2;if(k>0?c+n>d.pg:c<=1)return step(k);return setPg(c+n*k)}
 if(!f)return step(k);
 const w=f.clientWidth+gap(f),max=f.scrollWidth-f.clientWidth-4;if(k>0?f.scrollLeft>=max:f.scrollLeft<=0)return step(k);f.scrollTo({left:Math.round(f.scrollLeft/w+k)*w,behavior:'smooth'})};
const act={edit(){beginEdit(DOCS[S.d])},newhere(){const d=DOCS[S.d];beginNew(d.b,d.b.sec.find(s=>s.t===d.sec),d)},
 done(){const b=S.b,d=finish();d?nav('read',d.id):nav('book',b.id)},drop(){const w=S.w;if((w.t!==w.t0||w.body!==w.body0)&&!confirm('Bỏ mọi thay đổi trong lần sửa này?'))return;S.w=null;w.d?nav('read',w.d.id):nav('book',w.b.id)},
 office(){DOCS[S.d].off=true;render();toast(`Trong app thật, ${OFF[DOCS[S.d].k]} sẽ mở file này`)},offx(){DOCS[S.d].off=false;render();toast('Đã bỏ lần sửa')},
 offok(){const d=DOCS[S.d];d.off=false;d.old.unshift({at:clock(),why:`Sửa bằng ${OFF[d.k]}`,t:d.t,body:d.body});render();toast('Đã lấy bản mới về. Bản trước thành Bản cũ')},
 olds(){const d=DOCS[S.d];$('olds').innerHTML=`<header><h2>Bản cũ của ${d.t}</h2><button class="ib" data-x aria-label="Đóng">✕</button></header>${d.old.map((o,i)=>`<details><summary><b>${o.at} hôm nay</b><span>${o.why}, còn 30 ngày</span><button data-use="${i}">Dùng lại bản này</button></summary><div class="doc"><h1>${o.t}</h1>${o.body||'<p>Nội dung mẫu.</p>'}</div></details>`).join('')||'<p>Chưa có bản nào. Khi bạn sửa hoặc Thay file, bản trước được giữ ở đây 30 ngày.</p>'}`;$('olds').showModal()},
 play(){if(ply)return stop();document.querySelector('.play').innerHTML=ic('pause');toast('Bản nháp không có tiếng');ply=setInterval(()=>seek(DOCS[S.d].at+parseFloat($('rate').value.replace(',','.'))),1000)},rw(){seek(DOCS[S.d].at-10)},fw(){seek(DOCS[S.d].at+10)},theme(){S.th=S.th==='dark'?'light':'dark';render()},find(){$('dlg').showModal();$('q').select();find()},nop(){toast('Bản nháp, nút này chưa chạy')},
 'fs+'(){S.fs=Math.min(4,S.fs+1);render()},'fs-'(){S.fs=Math.max(0,S.fs-1);render()},next(){step(1)},prev(){step(-1)},'fl+'(){flip(1)},'fl-'(){flip(-1)},
 bm(){const d=DOCS[S.d],pg=d.pg?PG[d.id]||1:0,l=BM[d.id]||=[],i=l.findIndex(b=>b.pg===pg);i<0?l.push({pg,n:''}):l.splice(i,1);l.sort((a,b)=>a.pg-b.pg);render();toast(i<0?'Đã đánh dấu':'Đã bỏ Bookmark')}};
document.addEventListener('click',e=>{const t=e.target.closest('[data-go],[data-act],[data-tag],[data-pg],[data-pv],[data-ps],[data-pt]');if(!t)return;const x=t.dataset;
 if(x.go){const [s,id]=x.go.split(':');$('dlg').close();nav(s,id)}else if(x.act)act[x.act]();else if('tag' in x){S.tag=x.tag;render()}else if(x.pg)setPg(+x.pg);
 else if(x.pv)vary(+x.pv);else if(x.ps){if(S.w&&x.ps!=='write')finish();if(x.ps==='write')S.v='D';S.s=x.ps;render()}else if('pt' in x)act.theme()});
const vary=k=>{const K=Object.keys(VN);if(S.s==='write'){finish();S.s='read'}S.v=K[(K.indexOf(S.v)+k+4)%4];render()};
document.addEventListener('change',e=>{if(e.target.id==='pg')setPg(parseInt(e.target.value))});
document.addEventListener('keydown',e=>{const c=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
 if(c&&k==='k'){e.preventDefault();act.find()}else if(c&&k==='b'&&S.s==='read'){e.preventDefault();act.bm()}
 else if(c&&S.s==='read'&&k==='arrowright')step(1);else if(c&&S.s==='read'&&k==='arrowleft')step(-1);
 else if(!c&&!$('dlg').open&&!$('olds').open&&S.s!=='write'&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)){if(S.v==='D'){if(S.s!=='read')return;if(k==='arrowright')flip(1);if(k==='arrowleft')flip(-1);if(k===' '&&DOCS[S.d].dur&&e.target.tagName!=='BUTTON'){e.preventDefault();act.play()}return}
  if(k==='arrowright')vary(1);if(k==='arrowleft')vary(-1)}});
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
render();document.fonts?.ready.then(()=>{if(!S.w?.body&&!S.w?.t||S.w.t===S.w.t0&&S.w.body===S.w.body0)render()});
let big=two();addEventListener('resize',()=>{if(two()!==big&&S.s==='read'){big=two();render()}});
}
