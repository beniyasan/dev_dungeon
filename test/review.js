// プルリクエスト #1 のレビュー指摘 3 件の回帰テスト
const fs=require('fs');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
const createGame=new Function(html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1]+'; return createGame;')();
const P=n=>{ const a=[]; while(n&&n.parent){a.unshift(n.name);n=n.parent;} return '/'+a.join('/'); };
const plain=l=>l.map(s=>s[0]).join('');
let fail=0; const ok=(name,cond,info)=>{ console.log((cond?'PASS ':'FAIL ')+name+(info?'  '+info:'')); if(!cond) fail++; };
function setup(seed,hand){
  const g=createGame(seed), G=g._G; G.hp=G.maxhp=500;
  const e=G.host.procs.find(p=>!p.def.boss);
  // 同じ部屋に 2 体そろえる
  const other=G.host.procs.find(p=>p!==e&&!p.def.boss); other.dir=e.dir;
  hand.forEach(c=>G.deck.push({id:++G.cardId,cmd:c,up:false}));
  g.exec('cd '+P(e.dir));
  const C=G.C, all=C.hand.concat(C.draw); C.hand=[]; C.draw=[];
  hand.forEach(w=>{ const i=all.findIndex(c=>c.cmd===w); C.hand.push(all.splice(i,1)[0]); }); C.draw=all; C.cpu=9;
  return {g,G,e,other,C};
}
// 1) 連続攻撃からの逃走は回数ぶん受ける
{ const {g,G,e,other}=setup(11,['kill']);
  e.def=Object.assign({},e.def,{moves:[{t:'a',n:9,x:2}]}); e.mi=0;
  G.host.procs.filter(p=>p.dir===e.dir&&p!==e).forEach(p=>{ p.def=Object.assign({},p.def,{moves:[{t:'idle'}]}); p.mi=0; });   // 同じ部屋のほかの敵は攻撃させない
  const before=G.hp; const r=g.exec('cd /');
  ok('逃走時の連続攻撃',before-G.hp===18,'受けたダメージ '+(before-G.hp)+'（期待 18）'); }
// 2) sudo kill のあとの !! は 2 倍のまま
{ const {g,G,e}=setup(12,['sudo','kill','!!']); e.hp=e.maxhp=300;
  let h=e.hp; g.exec('sudo kill '+e.pid); const d1=h-e.hp; h=e.hp; const r=g.exec('!!'); const d2=h-e.hp;
  ok('sudo のあとの !!',d1===12&&d2===12,'1 発目 '+d1+' / !! '+d2+'（期待 12 / 12）  '+plain(r.lines[0])); }
// 3) PID を指定した 2 発目は、別の敵に付け替えない
{ const {g,G,e,other}=setup(13,['kill','pkill']); e.hp=3; const oh=other.hp;
  const r=g.exec('kill '+e.pid+' | pkill '+e.pid);
  ok('PID 指定の付け替えなし',other.hp===oh&&!G.host.procs.includes(e),'もう 1 体の HP '+other.hp+'/'+oh+'  '+r.lines.map(plain).filter(x=>/空振り/.test(x)).join('')); }
// 敵が 1 体で PID を省いた場合は従来どおり当たる
{ const {g,G,e,other}=setup(14,['kill']); G.host.procs.filter(p=>p!==e).forEach(p=>{ p.dir=G.host.root; }); e.hp=e.maxhp=300; const h=e.hp; g.exec('kill');
  ok('PID 省略（敵 1 体）',h-e.hp===6,'ダメージ '+(h-e.hp)); }
process.exit(fail?1:0);
