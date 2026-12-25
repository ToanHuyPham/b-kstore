// BẢN NHÁP: bìa Sách vẽ bằng ký tự ASCII. Tự tạo từ tên và Nhãn, chọn hình có sẵn, hoặc tự vẽ.
(()=>{
const {esc}=window.APP;
// hình có sẵn, mỗi hình khoảng 18 cột x 8 dòng
const PRE={
docker:`     [==]
   [==][==]
 [==][==][==]
~~~~~~~~~~~~~~~~
 \\____________/
  ~~   ~~   ~~`,
ghichu:` ____________
|  ~~~~~~~~  |
|  ~~~~~~    |
|  ~~~~~~~~  |
|  ~~~~   /  |
|________/___|`,
nha:`      /\\
     /  \\
    /    \\
   /______\\
   |  __  |
   | |  | |
___|_|__|_|___`,
nau:`    ) ) )
   ( ( (
 ____________
 \\          /
  \\________/
   '------'`,
ielts:`    _
   / \\   __ _
  / _ \\ / _\` |
 / ___ \\ (_| |
/_/   \\_\\__,_|`,
hagiang:`             o
      /\\
 /\\  /  \\
/  \\/    \\  /\\
    \\     \\/  \\
~~~~~~~~~~~~~~~~`,
hopdong:` ____________
|  ========  |
|  ======    |
|  ========  |
|        \\/  |
|____________|`,
lab:`+------------+
| o  ======  |
+------------+
| o  ======  |
+------------+
| o  ======  |
+------------+`};
// tên hình để chọn trong Tạo Sách
const NAME={auto:'Chữ Epic',hinh:'Đoán hình',docker:'Khối',ghichu:'Ghi chú',nha:'Nhà',nau:'Bát',ielts:'Chữ',hagiang:'Núi',hopdong:'Giấy tờ',lab:'Máy chủ',draw:'Tự vẽ'};
// chữ lớn 3x5, mỗi ô in hai ký tự cho vuông
const F5={A:'.#.|#.#|###|#.#|#.#',B:'##.|#.#|##.|#.#|##.',C:'.##|#..|#..|#..|.##',D:'##.|#.#|#.#|#.#|##.',E:'###|#..|##.|#..|###',F:'###|#..|##.|#..|#..',G:'.##|#..|#.#|#.#|.##',
 H:'#.#|#.#|###|#.#|#.#',I:'###|.#.|.#.|.#.|###',J:'..#|..#|..#|#.#|.#.',K:'#.#|#.#|##.|#.#|#.#',L:'#..|#..|#..|#..|###',M:'#.#|###|###|#.#|#.#',N:'##.|#.#|#.#|#.#|#.#',
 O:'.#.|#.#|#.#|#.#|.#.',P:'##.|#.#|##.|#..|#..',Q:'.#.|#.#|#.#|##.|.##',R:'##.|#.#|##.|#.#|#.#',S:'.##|#..|.#.|..#|##.',T:'###|.#.|.#.|.#.|.#.',U:'#.#|#.#|#.#|#.#|###',
 V:'#.#|#.#|#.#|#.#|.#.',W:'#.#|#.#|###|###|#.#',X:'#.#|#.#|.#.|#.#|#.#',Y:'#.#|#.#|.#.|.#.|.#.',Z:'###|..#|.#.|#..|###',
 0:'###|#.#|#.#|#.#|###',1:'.#.|##.|.#.|.#.|###',2:'##.|..#|.#.|#..|###',3:'##.|..#|.#.|..#|##.',4:'#.#|#.#|###|..#|..#',5:'###|#..|##.|..#|##.',6:'.##|#..|###|#.#|###',7:'###|..#|.#.|.#.|.#.',8:'###|#.#|###|#.#|###',9:'###|#.#|###|..#|##.'};
const flat=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D');
const big=w=>{const g=[...w].map(c=>F5[c]).filter(Boolean);if(!g.length)return '';
 return [0,1,2,3,4].map(r=>g.map(x=>x.split('|')[r].replace(/#/g,'##').replace(/\./g,'  ')).join('  ')).join('\n')};
// họa tiết theo tên, cùng tên luôn ra cùng hình
const hash=s=>[...s].reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,7);
const ROW=['~ ~ ~ ~ ~ ~ ~ ~ ~','/\\/\\/\\/\\/\\/\\/\\/\\/','. : . : . : . : .','=-=-=-=-=-=-=-=-=','+ + + + + + + + +','o . o . o . o . o'];
const auto=b=>{const t=flat(String(b.t||'').replace(/<[^>]+>/g,'')).toLowerCase(),n=flat((b.n||[]).join(' ')).toLowerCase();
 const K=[[/docker|container|kubernetes|k8s/,'docker'],[/he thong|lab|server|mang|proxmox|homelab|sysadmin/,'lab'],[/ghi chu|note|cong viec/,'ghichu'],[/hop dong|giay to|hoa don|thue|bao hiem/,'hopdong'],
  [/nha|can ho/,'nha'],[/nau|mon|bep|an uong/,'nau'],[/ielts|tieng|english|toeic|ngoai ngu/,'ielts'],[/ha giang|du lich|di choi|chuyen di|nui|bien/,'hagiang']];
 for(const [r,k] of K)if(r.test(t))return PRE[k];for(const [r,k] of K)if(r.test(n))return PRE[k];
 const w=flat(String(b.t||'').replace(/<[^>]+>/g,'')).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean),ini=(w.length>1?w[0][0]+w[1][0]:(w[0]||'?').slice(0,2)).replace('?','');
 const row=ROW[hash(t)%ROW.length];return `${row}\n\n${big(ini)||'  ?'}\n\n${row}`};
// chữ figlet "Epic" ghép sát nhau (kiểu figlet -k); mỗi từ một dòng, dòng ngắn thì gộp từ
const word=w=>{const E=window.EPIC;let o=null;for(const ch of w){const g0=E[ch]||E['?'],gw=Math.max(...g0.map(r=>r.length)),g=g0.map(r=>r.padEnd(gw));
  if(!o){o=g;continue}const ow=Math.max(...o.map(r=>r.length));o=o.map(r=>r.padEnd(ow));
  let k=gw;for(let r=0;r<g.length;r++){const ta=o[r].length-o[r].replace(/ +$/,'').length,lb=g[r].length-g[r].replace(/^ +/,'').length;k=Math.min(k,ta+lb)}
  o=o.map((a,r)=>{const b=g[r],cut=a.length-k;let m='';for(let i=0;i<k;i++){const x=a[cut+i]||' ',y=b[i]||' ';m+=x!==' '?x:y}return a.slice(0,cut)+m+b.slice(k)})}
 return (o||[]).map(r=>r.replace(/\$/g,' ').replace(/\s+$/,''))};
const fig=t=>{if(!window.EPIC)return '';const W=flat(String(t||'').replace(/<[^>]+>/g,'').replace(/&[a-z]+;/g,' ')).replace(/[^\x20-\x7e]/g,'').split(/\s+/).filter(Boolean);if(!W.length)return '';
 const B=W.map(word),wid=b=>Math.max(0,...b.map(r=>r.length)),MAX=Math.max(34,...B.map(wid)),lines=[];
 for(const b of B){const l=lines[lines.length-1];if(l&&wid(l)+2+wid(b)<=MAX){const lw=wid(l);lines[lines.length-1]=l.map((r,i)=>r.padEnd(lw+2)+b[i])}else lines.push(b)}
 return lines.map(l=>{while(l.length&&!l[l.length-1].trim())l=l.slice(0,-1);return l.join('\n')}).join('\n\n')};
const isFig=b=>!b.art&&(!b.ak||b.ak==='auto');
const art=b=>b.art||(b.ak&&b.ak!=='auto'&&b.ak!=='hinh'&&PRE[b.ak])||(b.ak==='hinh'?auto(b):fig(b.t)||auto(b));
// vẽ bằng SVG để bìa to hay nhỏ đều co theo
const svg=(a,f)=>{const L=a.replace(/\s+$/,'').split('\n'),W=Math.max(8,...L.map(l=>l.length)),H=L.length;
 return `<svg class="asc" viewBox="0 0 ${W*6} ${H*12}" preserveAspectRatio="${f?'xMinYMin':'xMidYMid'} meet" aria-hidden="true">${L.map((l,i)=>`<text x="0" y="${i*12+9.5}" xml:space="preserve">${esc(l)}</text>`).join('')}</svg>`};
window.COVER=b=>{const f=isFig(b)&&!!fig(b.t);return `<span class="cover ascv${f?' fig':''}" ${f?`role="img" aria-label="${String(b.t).replace(/"/g,'&quot;')}"`:''}>${svg(art(b),f)}<b>${b.t}</b></span>`};
window.BIA={PRE,NAME,art,svg,fig};
window.APP.render();
})();
