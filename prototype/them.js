// BẢN NHÁP: các màn hình còn lại của hướng B (Bắt đầu, Thùng rác, Cài đặt, Sắp xếp Mục lục) và các hộp thoại. Không lưu gì.
(()=>{
const {P,TY,S,$,app,ic,esc,attr,more,go,V,theme,toast,nav,render,act,clock,FS,ty,TAGS,BM,PG}=window.APP;
Object.assign(P,{alert:'M12 4l9 16H3zM12 10v4M12 17h.01',ok:'M5 12l4 4 10-10',folder:'M3 6h6l2 2h10v11H3z',grip:'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
 x:'M6 6l12 12M18 6L6 18',restore:'M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4',file:'M6 3h8l4 4v14H6zM14 3v4h4',dup:'M8 8h12v12H8zM4 16V4h12'});
const LP='C:\\Users\\Minh\\BookStore',OP='C:\\Users\\Minh\\OneDrive\\BookStore';

// đọc trạng thái từ địa chỉ, để trang tổng hợp mở thẳng được từng màn hình
const u=new URLSearchParams(window.Q0||location.search),sc=u.get('screen');
if(['start','trash','settings'].includes(sc))S.s=sc;
S.st=u.get('st')||'pick';S.empty=u.get('empty')==='1';S.warn=u.get('warn')==='1';S.arr=u.get('arr')==='1';
if(S.st==='onedrive'){S.st='create';S.xp=OP}
S.skin=u.get('skin')==='nau'?'nau':'';if(S.skin)S.th='dark';
// nút đổi giao diện: sáng, tối, nâu tối
act.theme=()=>{if(S.skin){S.skin='';S.th='light'}else if(S.th==='dark')S.skin='nau';else S.th='dark';S.auto=false;render()};
if(u.get('thumb')==='1')document.body.dataset.thumb='';
let first=u.get('m');
for(const v of ['A','C','D'])for(const s of ['start','trash','settings'])V[v][s]=()=>{S.v='B';document.body.dataset.v='B';return V.B[s]()};
const flat=b=>{b.docs=b.sec.flatMap(s=>s.l);b.done=b.docs.filter(x=>x.st==='done').length};
const page=(crumb,body,right='')=>`<div class="b">${V.B.side()}<main class="b-main"><div class="b-top"><div class="crumb">${crumb}</div><span class="b-gap"></span>${right}${theme()}</div><div class="b-scr" data-scr><div class="b-wrap">${body}</div></div></main></div>`;
const pathF=(v,id='xp')=>`<label class="x-f"><span>Thư mục</span><div class="x-path"><input id="${id}" value="${attr(v)}" spellcheck="false"><button class="b-btn" data-act="nop">${ic('folder')}Chọn…</button></div></label>`;

// ---- Bắt đầu: lần đầu mở app, mở Thư viện có sẵn, khôi phục từ backup
const OD=`<div class="x-warn" id="xw">${ic('alert')}<div><b>Thư mục này nằm trong OneDrive.</b> OneDrive có thể khóa hoặc đồng bộ dở file đang ghi, làm hỏng Thư viện. Nên chọn chỗ khác.<br><button class="x-link" data-xp="${LP}">Dùng ${LP}</button></div></div>`;
const opt=(st,i,t,d,rec)=>`<button class="x-opt${rec?' rec':''}" data-st="${st}"><span class="x-oi">${ic(i)}</span><span class="x-ot"><b>${t}${rec?'<em>Đề xuất</em>':''}</b><small>${d}</small></span>${ic('next')}</button>`;
const acts=(back,nx)=>`<div class="x-acts"><button class="b-btn" data-st="${back}">Quay lại</button><span class="b-gap"></span>${nx}</div>`;
const step=n=>`<p class="x-step">Khôi phục từ backup · Bước ${n}/3</p>`;
const RB=[['09/02/2027, 08:02','2 Sách, 17 Tài liệu','412 MB'],['08/02/2027, 07:51','2 Sách, 17 Tài liệu','410 MB'],['07/02/2027, 21:10','2 Sách, 16 Tài liệu','398 MB'],['06/02/2027, 08:15','2 Sách, 16 Tài liệu','398 MB'],['05/02/2027, 07:58','2 Sách, 15 Tài liệu','371 MB'],['04/02/2027, 08:03','2 Sách, 15 Tài liệu','371 MB'],['03/02/2027, 08:20','2 Sách, 14 Tài liệu','352 MB']];
const R={n:0,tm:null,f:['Docker Handbook.pdf','Network.docx','Cheatsheet.md','Image và container.docx','Sơ đồ tổng quan.png','library.db']};
const START={
 pick:()=>`<h1>Chào bạn</h1><p class="x-lead">BookStore cần một thư mục để làm Thư viện. Mọi Sách và file của bạn nằm trong đó, ngay trên máy này.</p><div class="x-opts">${opt('create','plus','Tạo Thư viện mới','Lần đầu dùng BookStore.',1)}${opt('open','folder','Mở Thư viện có sẵn','Đã có thư mục Thư viện, ví dụ sau khi cài lại app.')}${opt('r1','restore','Khôi phục từ backup','Máy mới hoặc ổ cứng hỏng. Dựng lại từ bản backup.')}</div>`,
 create:()=>`<h1>Thư viện đặt ở đâu?</h1><p class="x-lead">Chọn một thư mục trống, nằm ngoài OneDrive. Thử gõ một đường dẫn có OneDrive để xem cảnh báo.</p>${pathF(S.xp||LP)}${/onedrive/i.test(S.xp||'')?OD:'<div id="xw"></div>'}${acts('pick','<button class="big" data-st="made">Tạo Thư viện</button>')}`,
 open:()=>`<h1>Mở Thư viện có sẵn</h1><p class="x-lead">Chọn thư mục có file <code>library.db</code>.</p>${pathF('D:\\BookStore')}${acts('pick','<button class="big" data-st="fail">Mở</button>')}`,
 fail:()=>`<div class="x-err">${ic('alert')}<div><b>Không mở được Thư viện ở D:\\BookStore</b><p>Không thấy thư mục này. Có thể ổ D đang rút ra hoặc thư mục đã đổi tên. Không có gì bị xóa.</p></div></div><div class="x-opts">${opt('retry','restore','Thử lại','Cắm lại ổ D rồi bấm.')}${opt('open','folder','Chọn thư mục khác','Thư viện đã chuyển sang chỗ khác.')}${opt('r1','old','Khôi phục từ backup','Dựng lại Thư viện từ bản backup gần nhất.')}</div>`,
 r1:()=>`${step(1)}<h1>Bản backup nằm ở đâu?</h1><p class="x-lead">Chọn thư mục backup, ví dụ trên USB hoặc ổ ngoài.</p>${pathF('E:\\Backup')}${acts('pick','<button class="big" data-st="r2">Tiếp</button>')}`,
 r2:()=>`${step(2)}<h1>Chọn bản backup</h1><p class="x-lead">Tìm thấy 7 bản trong E:\\Backup.</p><div class="x-list">${RB.map((r,i)=>`<label class="x-rb"><input type="radio" name="rb"${i?'':' checked'}><span><b>${r[0]}${i?'':'<em>Mới nhất</em>'}</b><small>${r[1]} · ${r[2]}</small></span></label>`).join('')}</div>${acts('r1','<button class="big" data-st="r3">Tiếp</button>')}`,
 r3:()=>`${step(3)}<h1>Khôi phục vào đâu?</h1><p class="x-lead">Chọn một thư mục trống. Bản backup trên E: giữ nguyên.</p>${pathF(LP)}${acts('r2','<button class="big" data-st="r4">Khôi phục</button>')}`,
 r4:()=>{const ok=R.n>=17;return `<h1>${ok?'Đã khôi phục xong':'Đang khôi phục'}</h1><p class="x-lead">${ok?'2 Sách, 17 Tài liệu, Bookmark và Chỗ đang đọc của ngày 09/02/2027.':'Chép từng file rồi kiểm lại xem có đúng từng byte không.'}</p><div class="x-bar"><i style="width:${R.n/17*100}%"></i></div><p class="x-cnt">${R.n}/17 file${ok?', không có lỗi':`: <code>${R.f[R.n%R.f.length]}</code>`}</p>${ok?'<div class="x-acts"><span class="b-gap"></span><button class="big" data-st="done">Mở Thư viện</button></div>':''}`}};
V.B.start=()=>`<div class="x-start"><div class="x-card"><div class="x-brand"><span class="b-logo">${ic('book')}</span>BookStore</div>${(START[S.st]||START.pick)()}</div></div>`;

// ---- Thùng rác
const TR=[{k:'book',t:'Học Kubernetes',m:'Sách, 3 Mục, 21 Tài liệu',at:'22/01, 17:30',left:28},{k:'docx',t:'Network',m:'Bản cũ, trước lần Sửa bằng Word',at:'Hôm qua, 21:12',left:29},
 {k:'pdf',t:'Docker Handbook',m:'Bản cũ, trước lần Thay file. PDF, 60 Trang',at:'18/01, 10:05',left:24},{k:'md',t:'Ghi chú buổi 2',m:'Bài viết trong Học Docker › Cơ bản',at:'12/01, 09:40',left:18},
 {k:'jpg',t:'Điện tháng 10',m:'Ảnh trong Giấy tờ nhà › Hóa đơn',at:'29/12, 20:15',left:3}];
V.B.trash=()=>page('<b>Thùng rác</b>',`<div class="x-head"><div><h1 class="b-h1">Thùng rác</h1><p class="x-lead">Thứ đã xóa hoặc đã bị thay nằm đây 30 ngày, rồi tự xóa hẳn.</p></div>${TR.length?'<button class="b-btn x-danger" data-tr="all">Dọn sạch</button>':''}</div>
 ${TR.length?`<div class="x-rows">${TR.map((r,i)=>`<div class="x-row"><span class="x-kind">${r.k==='book'?ic('book'):r.k.toUpperCase()}</span><span class="x-main"><b>${r.t}</b><small>${r.m}</small></span><span class="x-when"><small>Xóa lúc ${r.at}</small><span class="${r.left<=3?'x-soon':''}">Còn ${r.left} ngày</span></span><button class="b-btn" data-tr="res:${i}">${ic('restore')}Khôi phục</button>${more(`<button class="line danger" data-tr="del:${i}">${ic('trash')}Xóa hẳn</button>`)}</div>`).join('')}</div>`
 :`<div class="x-empty">${ic('trash')}<b>Thùng rác trống</b><small>Xóa gì thì nó nằm đây 30 ngày, khôi phục được trong thời gian đó.</small></div>`}`);

// ---- Cài đặt
const row=(t,d,c)=>`<div class="x-set"><div><b>${t}</b>${d?`<small>${d}</small>`:''}</div><div class="x-ctl">${c}</div></div>`;
const seg=(n,o,cur)=>`<span class="x-seg" role="group">${o.map(([v,l])=>`<button data-seg="${n}:${v}" aria-pressed="${v===cur}">${l}</button>`).join('')}</span>`;
V.B.settings=()=>page('<b>Cài đặt</b>',`<h1 class="b-h1">Cài đặt</h1>
<section class="x-sec"><h2>Giao diện</h2>
${row('Màu','Theo Windows thì đổi theo chế độ sáng, tối của máy.',seg('th',[['light','Sáng'],['dark','Tối'],['nau','Nâu tối'],['auto','Theo Windows']],S.skin?'nau':S.auto?'auto':S.th))}
${row('Cỡ chữ khi đọc','Dùng cho Word, Markdown, Bài viết và EPUB.',`<button class="ib" data-act="fs-" aria-label="Chữ nhỏ hơn">A−</button><span class="x-num">${FS[S.fs]} px</span><button class="ib" data-act="fs+" aria-label="Chữ to hơn">A+</button>`)}
<p class="x-sample" style="font-size:${FS[S.fs]}px">Docker đóng gói một ứng dụng cùng mọi thứ nó cần để chạy.</p>
${row('PDF mở với cỡ','','<select class="x-sel"><option>Vừa chiều ngang</option><option>Vừa một Trang</option><option>100%</option></select>')}
${row('Xếp Sách ở màn hình chính','','<select class="x-sel"><option>Mới đọc gần đây</option><option>Theo tên</option><option>Mới tạo trước</option></select>')}</section>
<section class="x-sec"><h2>Backup</h2>
${S.warn?`<div class="x-stat warn">${ic('alert')}<div><b>Chưa backup được 8 ngày</b><small>Không thấy E:\\Backup. Có thể USB đang rút ra.</small></div></div>`:`<div class="x-stat ok">${ic('ok')}<div><b>Backup lần cuối hôm nay, ${S.bk||'08:02'}</b><small>7 Sách, 51 Tài liệu, 412 MB. Đang giữ 7 bản.</small></div></div>`}
${row('Thư mục backup','Nên là USB hoặc ổ ngoài, không cùng ổ với Thư viện.',`<code class="x-code">E:\\Backup</code><button class="b-btn" data-act="nop">Đổi</button>`)}
${row('Khi nào backup','Mỗi ngày, lần đầu mở app. Giữ 7 bản gần nhất.',`<button class="b-btn" data-x="bk">${ic('save')}Backup ngay</button>`)}
${row('Khôi phục từ backup','Dựng lại cả Thư viện từ một bản backup.',`<button class="b-btn" data-x="restore">${ic('restore')}Khôi phục…</button>`)}</section>
<section class="x-sec"><h2>Thư viện</h2>
${row('Đang mở','1,2 GB · 7 Sách · 51 Tài liệu',`<code class="x-code">${LP}</code><button class="b-btn" data-act="nop">Mở trong Explorer</button>`)}
${row('Kiểm Thư viện','So từng file với lúc thêm vào, báo file hỏng hoặc thiếu.','<button class="b-btn" data-x="check">Kiểm ngay</button>')}
${row('Mở Thư viện khác','','<button class="b-btn" data-x="other">Chọn…</button>')}</section>
<section class="x-sec"><h2>App</h2>
${row('BookStore 1.0.0','App không tự kết nối mạng nên không tự cập nhật. Có bản mới thì tải file cài và chạy, Thư viện giữ nguyên.','')}
${row('Nền cửa sổ','Mica trên Windows 11. Tắt Hiệu ứng trong suốt của Windows thì dùng nền đặc.','')}</section>`);

// ---- màn hình chính: Thư viện trống, cảnh báo backup
const WARN=`<div class="x-banner">${ic('alert')}<div><b>Chưa backup được 8 ngày.</b> Không thấy E:\\Backup, có thể USB đang rút ra. Cắm lại rồi bấm Backup ngay.</div><button class="b-btn" data-x="bk">Backup ngay</button><button class="b-btn" ${go('settings',0)}>Cài đặt</button></div>`;
const _home=V.B.home,_book=V.B.book;
V.B.home=()=>{if(S.empty)return `<div class="b">${V.B.side().replace(/<div class="b-lb">Sách<\/div>[\s\S]*?<\/nav>/,'</nav>')}<main class="b-main"><div class="b-top"><div class="crumb"><b>Tất cả Sách</b></div><span class="b-gap"></span>${theme()}</div><div class="b-scr" data-scr><div class="b-wrap"><h1 class="b-h1">Thư viện</h1>
 <div class="x-empty x-hero"><div class="x-books"><i></i><i></i><i></i></div><b>Thư viện chưa có Sách nào</b><small>Một Sách gom nhiều file cùng chủ đề: PDF, Word, ghi chú, ảnh, ghi âm. Tạo một Sách rồi kéo file vào.</small><button class="big" data-m="book-new">${ic('plus')}Tạo Sách đầu tiên</button></div></div></div></main></div>`;
 const h=_home();return S.warn?h.replace('<div class="b-wrap">',`<div class="b-wrap">${WARN}`):h};

// ---- Sách: Sách chưa có gì, Sắp xếp Mục lục
const DROP=`<div class="x-drop">${ic('plus')}<b>Kéo file vào đây</b><small>PDF, Word, Excel, PowerPoint, Markdown, HTML, EPUB, ảnh, MP3, MP4</small><button class="b-btn" data-m="import">Chọn file…</button></div>`;
V.B.book=()=>{const b=S.b;if(S.arr)return arrange(b);if(b.docs.length)return _book();
 return page(`<button ${go('home',0)}>Tất cả Sách</button>${ic('next')}<b>${b.t}</b>`,`<header class="b-bh">${cover(b)}<div><h1>${b.t}</h1><p>${b.ds}</p><div class="b-acts"><button class="b-btn" data-m="import">${ic('plus')}Thêm file</button>${more(`<button class="line" data-m="book-edit">${ic('gear')}Sửa Sách</button><button class="line" data-m="arrange">${ic('swap')}Sắp xếp Mục lục</button>`)}</div></div></header>
 ${b.sec.map((s,si)=>`<section class="b-part"><h2>${s.t}<small>Chưa có Tài liệu</small></h2>${DROP}<div class="b-adds"><button class="b-add" data-new="${si}">${ic('pen')}Viết mới</button><button class="b-add" data-sdnew="${si}">${ic('map')}Vẽ sơ đồ</button></div></section>`).join('')}`)};
const arrange=b=>page(`<button ${go('book',b.id)}>${b.t}</button>${ic('next')}<b>Sắp xếp Mục lục</b>`,`<div class="x-head"><div><h1 class="b-h1">Sắp xếp Mục lục</h1><p class="x-lead">Kéo chấm bên trái để đổi thứ tự hoặc đưa sang Mục khác. Sửa tên ngay tại chỗ.</p></div><button class="big" data-x="arrdone">Xong</button></div>
 ${b.sec.map((s,si)=>`<section class="b-part x-arr" data-sec="${si}"><div class="x-sh"><input class="x-in h" value="${attr(s.t)}" data-rn="s:${si}" aria-label="Tên Mục"><small>${s.l.length} Tài liệu</small>${b.sec.length>1&&!s.l.length?`<button class="ib" data-x="delsec:${si}" title="Xóa Mục trống" aria-label="Xóa Mục">${ic('trash')}</button>`:''}</div>
 ${s.l.map((d,di)=>`<div class="x-ad" draggable="true" data-dd="${si}:${di}"><span class="x-g" title="Kéo để chuyển">${ic('grip')}</span><input class="x-in" value="${attr(d.t)}" data-rn="d:${d.id}" aria-label="Tên Tài liệu"><span class="m">${ty(d)}</span><select class="x-mv" data-mv="${d.id}" aria-label="Chuyển tới"><option value="">Chuyển tới…</option>${b.sec.map((x,xi)=>xi===si?'':`<option value="s:${xi}">Mục ${x.t}</option>`).join('')}${BOOKS.filter(x=>x!==b).map(x=>`<option value="b:${x.id}">Sách ${x.t}</option>`).join('')}</select></div>`).join('')||'<p class="x-none">Mục trống. Kéo Tài liệu vào đây.</p>'}</section>`).join('')}
 <button class="b-btn" data-x="addsec" style="margin-top:4px">${ic('plus')}Thêm Mục</button>`);
let dd=null;
document.addEventListener('dragstart',e=>{const r=e.target.closest?.('[data-dd]');if(r){dd=r.dataset.dd.split(':').map(Number);r.classList.add('x-lift');e.dataTransfer.effectAllowed='move'}});
document.addEventListener('dragover',e=>{if(!dd)return;const s=e.target.closest?.('.x-arr');if(!s)return;e.preventDefault();document.querySelectorAll('.x-over').forEach(x=>x.classList.remove('x-over'));(e.target.closest('[data-dd]')||s).classList.add('x-over')});
document.addEventListener('drop',e=>{if(!dd)return;const s=e.target.closest?.('.x-arr');if(!s)return;e.preventDefault();const b=S.b,[si,di]=dd,t=e.target.closest('[data-dd]'),ts=+s.dataset.sec,d=b.sec[si].l.splice(di,1)[0];
 let ti=t?+t.dataset.dd.split(':')[1]:b.sec[ts].l.length;if(ts===si&&t&&di<ti)ti--;b.sec[ts].l.splice(ti,0,d);d.sec=b.sec[ts].t;dd=null;flat(b);render()});
document.addEventListener('dragend',()=>{dd=null;document.querySelectorAll('.x-over,.x-lift').forEach(x=>x.classList.remove('x-over','x-lift'))});

// ---- hộp thoại
document.body.insertAdjacentHTML('beforeend','<dialog id="mdl" class="x-dlg"></dialog>');
const M=$('mdl');
const dlg=(h,body,foot)=>{M.innerHTML=`<header><h2>${h}</h2><button class="ib" data-mx aria-label="Đóng">${ic('x')}</button></header><div class="x-db">${body}</div><footer>${foot}</footer>`;M.showModal()};
const COLS=[['#1F4E79','#fff','#F2B705'],['#B5372E','#fff','#F7D9B0'],['#1F5C4A','#fff','#F2B705'],['#E79AA0','#3A1418','#B5372E'],['#F3F1EA','#2B1B45','#5A2A82'],['#1C1B1A','#fff','#8CC0D6'],['#8CC0D6','#12303D','#B5372E'],['#22303C','#fff','#7FD1AE']];
let F={};const F_MOT={};
const MOT=['docker','ghichu','nha','nau','ielts','hagiang','hopdong','lab'],MO0={...MOTIF};MOT.forEach(k=>MOTIF['_m_'+k]=MO0[k]);
const AK=['auto','hinh','docker','ghichu','nha','nau','ielts','hagiang','hopdong','lab','draw'],DRAW=AK.length-1;
const prev=()=>cover({ak:AK[F.c],art:F.c===DRAW?F.art:null,t:esc(F.t)||'Tên Sách',n:[...F.n]});
const mot=()=>AK.map((m,i)=>`<button class="${m==='draw'?'x-draw':''}" data-col="${i}" aria-pressed="${i===F.c}">${m==='draw'&&!F.art?'<span class="cover"><i>+_+</i></span>':cover({ak:m,art:m==='draw'?F.art:null,t:esc(F.t),n:[...F.n]})}${BIA.NAME[m]}</button>`).join('');
const bookDlg=edit=>{const b=edit?S.b:null;F={id:b?.id,t:b?b.t:'',ds:b?b.ds:'',c:b?(b.art?DRAW:Math.max(0,AK.indexOf(b.ak||'auto'))):0,art:b?.art||'',n:new Set(b?.n||[])};
 dlg(edit?'Sửa Sách':'Tạo Sách',`<div class="x-bk"><div class="x-pv" id="xpv">${prev()}</div><div class="x-fs">
 <label class="x-f"><span>Tên Sách</span><input id="bt" value="${attr(F.t)}" maxlength="200" placeholder="Ví dụ: Học Docker"></label>
 <label class="x-f"><span>Mô tả</span><textarea id="bd" rows="2" placeholder="Một câu cho biết Sách này gom gì">${esc(F.ds)}</textarea></label>
 <div class="x-f"><span>Hình bìa</span><div class="x-mot" id="xmot">${mot()}</div><small class="x-hint">Chữ Epic: gõ tên là bìa tự in tên bằng font figlet Epic. Đoán hình: chọn hình theo tên và Nhãn. Tự vẽ: mở lưới ASCII.</small></div>
 <div class="x-f"><span>Nhãn</span><div class="x-tags">${TAGS.map(t=>`<button data-tg="${t}" aria-pressed="${F.n.has(t)}">${t}</button>`).join('')}<button class="x-add" data-act="nop">+ Nhãn mới</button></div></div>
 ${edit?'':'<p class="x-hint">Sách mới có sẵn một Mục tên "Nội dung". Đổi tên hay thêm Mục trong Sắp xếp Mục lục.</p>'}</div></div>`,
 `${edit?`<button class="x-link danger" data-m="del-book">${ic('trash')}Xóa Sách</button>`:''}<span class="b-gap"></span><button class="b-btn" data-mx>Hủy</button><button class="big" data-x="${edit?'bksave':'bkmake'}">${edit?'Lưu':'Tạo Sách'}</button>`);
 setTimeout(()=>$('bt')?.focus(),30)};
const fname=d=>`${d.t}.${d.k==='sodo'?'svg':d.own?'md':d.k}`,pad=n=>String(n).padStart(2,'0');
const expDlg=()=>{const b=S.b;dlg('Xuất sách',`<p class="x-lead">Chép mọi File gốc của Sách <b>${b.t}</b> ra một thư mục, đánh số theo Mục lục. Bài viết lưu thành .md, Sơ đồ thành .svg.</p>${pathF('D:\\Xuat sach')}
 <div class="x-tree"><div>${ic('folder')}<b>${b.t}</b></div>${b.sec.map((s,si)=>`<div class="l1">${ic('folder')}${pad(si+1)} ${s.t}</div>${s.l.slice(0,4).map((d,di)=>`<div class="l2">${ic('file')}${pad(di+1)} ${fname(d)}</div>`).join('')}${s.l.length>4?`<div class="l2 more">và ${s.l.length-4} file nữa</div>`:''}`).join('')}</div>
 <label class="x-ck"><input type="checkbox">Kèm Bản cũ còn trong Thùng rác</label>`,`<span class="b-gap"></span><button class="b-btn" data-mx>Hủy</button><button class="big" data-x="exp">${ic('out')}Xuất</button>`)};
const swapDlg=()=>{const d=DOCS[S.d],bm=(BM[d.id]||[]).length;dlg('Thay file',`<p class="x-lead">Đưa bản mới vào chỗ File gốc của <b>${d.t}</b>. Bản đang dùng vào Thùng rác 30 ngày.</p>
 <div class="x-swap"><div class="x-fc"><small>Đang dùng</small><b>${fname(d)}</b><span>${ty(d)} · thêm 05/12/2026</span></div>${ic('next')}<div class="x-fc new"><small>Bản mới</small><b>${d.t} (bản 2).${d.k}</b><span>${d.k==='pdf'?'PDF, 40 Trang':TY[d.k]||d.k} · 18/01/2027</span><button class="x-link" data-act="nop">Chọn file khác…</button></div></div>
 ${bm?`<p class="x-note">${ic('mark')}Có ${bm} Bookmark. App dò lại vị trí, chỗ nào không còn đúng sẽ được báo, ghi chú vẫn giữ.</p>`:''}`,`<span class="b-gap"></span><button class="b-btn" data-mx>Hủy</button><button class="big" data-x="swap">${ic('swap')}Thay file</button>`)};
const delDlg=(t,body,x)=>dlg(t,`<p class="x-lead">${body}</p>`,`<span class="b-gap"></span><button class="b-btn" data-mx>Hủy</button><button class="big x-red" data-x="${x}">${ic('trash')}${x==='purge'||x==='purgeall'?'Xóa hẳn':'Xóa'}</button>`);
let PI=-1;
const MD={'book-new':()=>bookDlg(0),'book-edit':()=>bookDlg(1),import:()=>startImport(),export:expDlg,swap:swapDlg,arrange(){M.close();S.arr=true;render()},
 'del-doc':()=>delDlg(`Xóa ${DOCS[S.d].t}?`,'Tài liệu vào Thùng rác, khôi phục được trong 30 ngày. Bookmark và Chỗ đang đọc đi theo.','deldoc'),
 'del-book':()=>delDlg(`Xóa Sách ${S.b.t}?`,`Cả ${S.b.sec.length} Mục, ${S.b.docs.length} Tài liệu vào Thùng rác, khôi phục được trong 30 ngày.`,'delbook'),
 office:()=>act.office(),new:()=>act.newhere(),ink:()=>act.ink(),
 olds(){const d=DOCS[S.d];if(!d.old.length)d.old.push({at:'21:12',why:'Sửa bằng Word',t:d.t,body:(d.body||'').replace(/<h2>.*$/s,'')||'<p>Bản trước lần sửa.</p>'});act.olds()},
 find(){act.find();$('q').value='cau hinh';$('q').dispatchEvent(new Event('input'))}};

// ---- Thêm file: chạy từng file, file lỗi không kéo theo file khác
const IMPF=[['Swarm co ban.pdf','ok','PDF, 24 Trang'],['Kubernetes vs Swarm.docx','ok','Word'],['Cheatsheet.md','dup','Đã có trong Học Docker › Cơ bản'],['Hop dong.pdf','bad','Có password nên không đọc được'],
 ['setup.exe','bad','Loại file .exe không đọc được trong app'],['Ke hoach Q1.pptx','office','PowerPoint tạo bản để đọc'],['Cai dat.md','warn','Thiếu 3 ảnh đi kèm. Gói .md cùng ảnh thành .zip rồi Thay file'],['So do mang.png','ok','Ảnh']];
let IMP=null;
const addDoc=(b,sec,name)=>{const k=name.split('.').pop(),d={id:DOCS.length,b,sec:sec.t,t:name.replace(/\.[^.]+$/,''),k,st:'new',old:[],body:'',...(k==='pdf'?{pg:24}:{})};DOCS.push(d);sec.l.push(d);flat(b)};
const tray=()=>{const I=IMP,N=IMPF.length,done=I.i>=N,nb=I.s.filter(x=>x==='bad').length,ok=I.s.filter(x=>/ok|warn|office|keep/.test(x)).length;
 const sym={wait:'<i class="x-dot"></i>',run:'<i class="x-spin"></i>',ok:ic('ok'),office:ic('ok'),keep:ic('ok'),warn:ic('alert'),bad:ic('alert'),dup:ic('dup'),skip:ic('x')};
 const msg=(f,s)=>s==='wait'?'Chờ':s==='run'?(f[1]==='office'?'PowerPoint đang tạo bản để đọc…':'Đang kiểm và chép…'):s==='keep'?'Đã thêm. Trên đĩa vẫn một File gốc':s==='skip'?'Bỏ qua':s==='ok'||s==='office'?'Đã thêm':f[2];
 return `<div class="x-tray" id="tray" role="status"><header><b>${done?`Đã thêm ${ok} file vào Mục ${I.sec.t}`:`Đang thêm ${I.i+1}/${N} vào Mục ${I.sec.t}`}</b><button class="ib" data-x="trayx" aria-label="Đóng">${ic('x')}</button></header>
 ${done?(nb?`<p class="x-sum">${nb} file không thêm được. Lý do ở bên dưới.</p>`:''):`<div class="x-bar sm"><i style="width:${I.i/N*100}%"></i></div><p class="x-sum">Vẫn đọc và bấm chỗ khác được trong lúc thêm.</p>`}
 <ul>${IMPF.map((f,i)=>`<li class="${I.s[i]}">${sym[I.s[i]]}<span><b>${f[0]}</b><small>${msg(f,I.s[i])}</small>${I.s[i]==='dup'?`<span class="x-dupb"><button data-x="keep:${i}">Vẫn thêm</button><button data-x="skip:${i}">Bỏ qua</button></span>`:''}</span></li>`).join('')}</ul></div>`};
const paint=()=>{const t=$('tray');if(t)t.outerHTML=tray();else app.querySelector('.b-main')?.insertAdjacentHTML('beforeend',tray())};
const startImport=()=>{const b=S.b,sec=b.sec[0];clearInterval(IMP?.tm);IMP={b,sec,i:0,s:IMPF.map(()=>'wait'),show:true};
 const tick=()=>{const I=IMP;if(I.i>=IMPF.length){clearInterval(I.tm);return}if(I.s[I.i]==='wait'){I.s[I.i]='run';return paint()}
  const f=IMPF[I.i];I.s[I.i]=f[1];if(/ok|office|warn/.test(f[1]))addDoc(I.b,I.sec,f[0]);I.i++;if(I.i<IMPF.length)I.s[I.i]='run';
  if(/ok|office|warn/.test(f[1])&&S.s==='book'&&S.b===I.b)render();else paint()};
 IMP.tm=setInterval(tick,450);tick()};

// ---- bấm
document.addEventListener('click',e=>{const t=e.target,b=t.closest('[data-m],[data-st],[data-x],[data-tr],[data-seg],[data-col],[data-tg],[data-xp],[data-mx]');if(t===M){M.close();return}if(!b)return;const x=b.dataset;
 if(x.m){MD[x.m]?.()}
 else if('mx' in x)M.close();
 else if(x.xp){S.xp=x.xp;render()}
 else if(x.st){const v=x.st;
  if(v==='made'){S.s='home';S.empty=true;toast(`Đã tạo Thư viện ở ${$('xp')?.value||LP}`)}else if(v==='done'){S.s='home';S.empty=false;toast('Đã mở Thư viện vừa khôi phục')}
  else if(v==='retry'){toast('Vẫn chưa thấy D:\\BookStore');return}else{S.st=v;if(v==='r4'){R.n=0;clearInterval(R.tm);R.tm=null}}render()}
 else if(x.seg){const [n,v]=x.seg.split(':');if(n==='th'){S.auto=v==='auto';S.skin=v==='nau'?'nau':'';S.th=S.auto?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):v==='nau'?'dark':v;render()}}
 else if(x.col){const up=()=>{$('xmot').innerHTML=mot();$('xpv').innerHTML=prev()};if(+x.col===DRAW)window.CHEN.ascii(null,{title:'Vẽ bìa Sách',ok:'Dùng làm bìa',text:F.art||BIA.art({t:F.t,n:[...F.n]}),done:s=>{F.art=s;F.c=DRAW;up()}});else{F.c=+x.col;up()}}
 else if(x.tg){F.n.has(x.tg)?F.n.delete(x.tg):F.n.add(x.tg);b.setAttribute('aria-pressed',F.n.has(x.tg))}
 else if(x.tr){const [k,i]=x.tr.split(':');
  if(k==='res'){const r=TR.splice(+i,1)[0];render();toast(`Đã khôi phục ${r.t} về chỗ cũ`)}
  else if(k==='del'){PI=+i;delDlg(`Xóa hẳn ${TR[PI].t}?`,'Không lấy lại được nữa, kể cả từ Thùng rác.','purge')}
  else if(k==='all')delDlg('Dọn sạch Thùng rác?',`${TR.length} thứ sẽ bị xóa hẳn, không lấy lại được.`,'purgeall')}
 else if(x.x){const [k,a]=x.x.split(':'),d=DOCS[S.d],bk=S.b;
  if(k==='bk'){S.warn=false;S.bk=clock();render();toast('Đã backup xong lúc '+clock())}
  else if(k==='restore'){S.s='start';S.st='r1';render()}else if(k==='other'){S.s='start';S.st='open';render()}
  else if(k==='check')toast(`Đã kiểm ${DOCS.length} file. Không có lỗi`)
  else if(k==='bkmake'){const id='b'+Date.now();MOTIF[id]=MO0.ghichu;const c=COLS[0],nb={id,ak:AK[F.c],art:F.c===DRAW?F.art:'',t:attr($('bt').value.trim()||'Sách mới'),ds:attr($('bd').value.trim())||'Chưa có mô tả.',n:[...F.n],bg:c[0],fg:c[1],a:c[2],when:'Vừa tạo',sec:[{t:'Nội dung',l:[]}],docs:[],done:0};
   BOOKS.push(nb);S.empty=false;M.close();nav('book',id);toast(`Đã tạo Sách ${nb.t}`)}
  else if(k==='bksave'){const c=COLS[0];Object.assign(bk,{ak:AK[F.c],art:F.c===DRAW?F.art:'',t:attr($('bt').value.trim()||bk.t),ds:attr($('bd').value.trim()),n:[...F.n],bg:c[0],fg:c[1],a:c[2]});M.close();render();toast('Đã lưu')}
  else if(k==='exp'){M.close();toast(`Đã xuất ${bk.docs.length} file vào D:\\Xuat sach\\${bk.t}`)}
  else if(k==='swap'){d.old.unshift({at:clock(),why:'Thay file',t:d.t,body:d.body});TR.unshift({k:d.k,t:d.t,m:`Bản cũ, trước lần Thay file. ${ty(d)}`,at:'Vừa xong',left:30});
   let n=0;if(d.k==='pdf'){d.pg=40;PG[d.id]=Math.min(PG[d.id]||1,40);for(const m of BM[d.id]||[])if(m.pg>40){m.stale=true;n++}}M.close();render();toast(n?`Đã thay file. ${n} Bookmark không còn đúng vị trí`:'Đã thay file. Bản cũ vào Thùng rác')}
  else if(k==='deldoc'){const sec=d.b.sec.find(s=>s.t===d.sec);sec.l.splice(sec.l.indexOf(d),1);flat(d.b);TR.unshift({k:d.k,t:d.t,m:`${ty(d)} trong ${d.b.t} › ${d.sec}`,at:'Vừa xong',left:30});M.close();nav('book',d.b.id);toast(`Đã chuyển ${d.t} vào Thùng rác`)}
  else if(k==='delbook'){BOOKS.splice(BOOKS.indexOf(bk),1);TR.unshift({k:'book',t:bk.t,m:`Sách, ${bk.sec.length} Mục, ${bk.docs.length} Tài liệu`,at:'Vừa xong',left:30});M.close();S.s='home';render();toast(`Đã chuyển Sách ${bk.t} vào Thùng rác`)}
  else if(k==='purge'){TR.splice(PI,1);M.close();render();toast('Đã xóa hẳn')}else if(k==='purgeall'){TR.length=0;M.close();render();toast('Đã dọn sạch Thùng rác')}
  else if(k==='arrdone'){S.arr=false;render();toast('Đã lưu Mục lục')}
  else if(k==='addsec'){bk.sec.push({t:'Mục mới',l:[]});render();const l=[...document.querySelectorAll('.x-in.h')].at(-1);l?.focus();l?.select()}
  else if(k==='delsec'){bk.sec.splice(+a,1);render()}
  else if(k==='trayx'){IMP.show=false;$('tray')?.remove()}
  else if(k==='keep'){IMP.s[+a]='keep';addDoc(IMP.b,IMP.sec,IMPF[+a][0]);S.s==='book'?render():paint()}else if(k==='skip'){IMP.s[+a]='skip';paint()}}});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='xp'&&S.s==='start'){S.xp=t.value;$('xw').outerHTML=/onedrive/i.test(t.value)?OD:'<div id="xw"></div>'}else if(t.id==='bt'){F.t=t.value;$('xpv').innerHTML=prev();if(F.c<2)$('xmot').innerHTML=mot()}});
document.addEventListener('change',e=>{const t=e.target,b=S.b;
 if(t.dataset.rn){const [k,v]=t.dataset.rn.split(':'),val=attr(t.value.trim());if(!val)return render();if(k==='s'){const s=b.sec[+v];s.l.forEach(d=>d.sec=val);s.t=val}else DOCS[+v].t=val;render()}
 else if(t.dataset.mv&&t.value){const d=DOCS[+t.dataset.mv],[k,v]=t.value.split(':'),from=b.sec.find(s=>s.l.includes(d));from.l.splice(from.l.indexOf(d),1);
  if(k==='s'){b.sec[+v].l.push(d);d.sec=b.sec[+v].t;flat(b);toast(`Đã chuyển sang Mục ${d.sec}`)}else{const o=BOOKS.find(x=>x.id===v);o.sec[0].l.push(d);d.b=o;d.sec=o.sec[0].t;flat(o);flat(b);toast(`Đã chuyển sang Sách ${o.t}, Mục ${d.sec}`)}render()}});

window.xMount=()=>{document.body.dataset.skin=S.skin||'';if(S.skin)try{history.replaceState(null,'',location.search.replace(/&skin=nau/,'')+'&skin=nau')}catch(e){}
 const pt=document.querySelector('[data-pt]');if(pt)pt.textContent=S.skin?'Xem bản sáng':S.th==='dark'?'Xem bản nâu tối':'Xem bản tối';
 if(IMP?.show&&S.v==='B'&&S.s!=='start')paint();
 if(S.s==='start'&&S.st==='r4'&&R.n<17&&!R.tm)R.tm=setInterval(()=>{R.n++;if(R.n>=17){clearInterval(R.tm);R.tm=null}render()},160);
 if(!$('proto').querySelector('.x-all'))$('proto').insertAdjacentHTML('beforeend','<hr class="opt"><a class="opt x-all" href="man-hinh.html">Tất cả màn hình</a>');
 if(first){const f=first;first=null;setTimeout(()=>MD[f]?.(),60)}};
render();
})();
