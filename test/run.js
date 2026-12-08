const fs=require('fs');
const html=fs.readFileSync(process.argv[2],'utf8');
const createGame=new Function(html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1]+'; return createGame;')();
const plain=l=>l.map(s=>s[0]).join('');
const P=n=>{ const a=[]; while(n&&n.parent){a.unshift(n.name);n=n.parent;} return '/'+a.join('/'); };

function bot(seed,verbose,opts){
  opts=opts||{};
  const g=createGame(seed,opts.game), G=g._G; let steps=0;
  const alt=opts.style==='alt', LIMIT=opts.limit||4000, waited={};   // alt: seedcheck 用の、戦い方の違う bot
  if(alt) g.intro();
  const ex=c=>{ const hp0=G.hp, c0=!!G.C, r=g.exec(c); if(opts.onExec) opts.onExec(G,c,hp0,c0); if(verbose){ console.log('$ '+c); r.lines.forEach(l=>console.log('  '+plain(l))); } steps++; return r; };
  const findNode=pred=>{ let res=null; const rec=n=>{ if(res) return; if(pred(n)){res=n;return;} if(n.children) n.children.forEach(rec); }; rec(G.host.root); return res; };
  const CARD={kill:1,pkill:0,killall:2,xargs:1,nice:1,ulimit:2,renice:1,strace:1,top:0,watch:2,sudo:1,'!!':1,iptables:1,gdb:1,tee:1,nohup:2};
  const cost=c=>c.cmd==='sudo'&&c.up?0:CARD[c.cmd];
  const lab=c=>c.cmd+(c.up?({kill:' -9',pkill:' -9',killall:' -9',xargs:' -P4',nice:' -n19',ulimit:' -u',renice:' -n19',strace:' -f',top:' -b',watch:' -n1',sudo:' -n',iptables:' -I',gdb:' -p',tee:' -a'})[c.cmd]||'':'');
  // 型（arch）: 集めるカードと戦い方を寄せた bot。nonew を付けると iptables・gdb・tee・nohup を取らない
  const NEW=['iptables','gdb','tee','nohup'];
  const A=opts.arch?JSON.parse(JSON.stringify(ARCH[opts.arch])):null;
  if(A&&opts.nonew){ A.want=A.want.filter(x=>!NEW.includes(x)); A.upg=A.upg.filter(x=>!NEW.includes(x)); }
  const cnt=k=>G.deck.filter(c=>c.cmd===k).length;
  const wantOf=list=>A.want.find(x=>list.includes(x)&&cnt(x)<(A.max[x]||3));
  const upgOf=()=>A.upg.find(x=>G.deck.some(c=>c.cmd===x&&!c.up));
  let stuck=0, lastSig='';
  while(!G.over&&steps<LIMIT){
    if(opts.until&&G.floor>=opts.until) return {res:'UNTIL',floor:G.floor,turns:G.turns,deck:G.deck.length,seed};
    const sig=G.turns+'|'+G.hp+'|'+(G.C?G.C.cpu+'/'+G.C.hand.length+'/'+G.C.turn:'x')+'|'+G.host.procs.reduce((s,p)=>s+p.hp,0)+'|'+P(G.cwd)+'|'+G.floor+'|'+G.deck.length+'|'+G.maint;
    if(sig===lastSig){ if(++stuck>6) return {res:'LOOP',floor:G.floor,seed,at:G.C?'combat':'explore'}; } else { stuck=0; lastSig=sig; }
    if(G.C){
      const C=G.C, all=G.host.procs.filter(p=>p.dir===G.cwd), vs=all.filter(p=>!p.hidden);
      if(G.hp<=G.maxhp*0.4){
        const pot=G.home.children.find(c=>c.kind==='script'&&(c.effect==='potion'||c.effect==='elixir')&&!c.infected);
        if(pot){ ex('sh ~/'+pot.name); continue; }
      }
      if(!vs.length){ // hidden boss: find pid via /proc
        const b=all[0]; const k=C.hand.find(c=>c.cmd==='kill'&&cost(c)<=C.cpu)||C.hand.find(c=>c.cmd==='strace'&&cost(c)<=C.cpu)||C.hand.find(c=>c.cmd==='pkill');
        if(k){ ex(lab(k)+' '+b.pid); continue; }
        ex('end'); continue;
      }
      const incoming=all.reduce((s,p)=>{ const mv=p.def.moves[p.mi%p.def.moves.length]; if(p.stun>0||mv.t!=='a') return s; let v=Math.max(0,mv.n+p.bonus+p.buff+(p.aura||0)-(p.weakT>0?p.weakN:0)); if(p.half) v=Math.ceil(v/2); return s+v*(mv.x||1); },0);
      const can=C.hand.filter(c=>c.cmd!=='core'&&c.cmd!=='sudo'&&c.cmd!=='!!'&&cost(c)<=C.cpu);
      const has=(p,k)=>!!(p.affix&&p.affix.includes(k));
      const t=vs.find(p=>has(p,'s'))||vs.slice().sort((a,b)=>a.hp-b.hp)[0];   // セッションリーダーを先に、ほかは HP の低い順
      if(alt){   // ブロックを先に、HP の高い敵から。top と watch は使わない
        const bA=can.find(c=>c.cmd==='nice'||c.cmd==='ulimit'), aA=can.find(c=>['kill','pkill','killall','xargs'].includes(c.cmd)), tA=vs.slice().sort((a,b)=>b.hp-a.hp)[0];
        if(bA&&C.block===0&&incoming>0) ex(lab(bA)); else if(aA) ex(lab(aA)+(aA.cmd==='killall'?'':' '+tA.pid)); else ex('end');
        continue;
      }
      if(A){   // 型ごとの手。決まらなければ下の既定の手へ
        const inH=k=>can.find(c=>c.cmd===k), on=(c,p)=>{ ex(lab(c)+' '+(p||t).pid); };
        if(opts.arch==='xargs'){
          const tp=inH('top'), xa=inH('xargs');
          if(tp){ ex(lab(tp)); continue; }
          if(xa&&C.hand.length>=3){ on(xa); continue; }
        }
        if(opts.arch==='block'){
          const nh=inH('nohup'), ip=inH('iptables'), bk=can.filter(c=>c.cmd==='nice'||c.cmd==='ulimit').sort((a,b)=>cost(b)-cost(a));
          const tp=inH('top'); if(tp){ ex(lab(tp)); continue; }
          if(nh&&!C.keep){ ex(lab(nh)); continue; }
          if(ip){ const b=bk.find(c=>C.cpu-cost(c)>=1); if(b){ ex(lab(b)); continue; } if(C.block>=4){ on(ip); continue; } }
          else if(bk.length&&(incoming>C.block||(C.keep&&!can.some(c=>['kill','pkill','killall','xargs'].includes(c.cmd))))){ ex(lab(bk[0])); continue; }
        }
        if(opts.arch==='debuff'){
          const gd=inH('gdb'), st=inH('strace'), rn=inH('renice'), te=inH('tee');
          if(te&&vs.length>=2&&(t.vulnT>0||t.weakT>0)&&vs.some(p=>p!==t&&!(p.vulnT>0))){ on(te); continue; }
          if(gd){
            if(st&&t.vulnT<=0&&C.cpu>=cost(gd)+1){ on(st); continue; }
            if(rn&&t.weakT<=0&&t.hp>15&&C.cpu>=cost(gd)+1){ on(rn); continue; }
            on(gd); continue;
          }
          if(st&&t.vulnT<=0&&t.hp>8){ on(st); continue; }
        }
      }
      if(has(t,'l')){   // マルチスレッドは hard のカードでとどめを刺せるなら、それを使う（分裂させない）
        const dmg=c=>c.cmd==='xargs'?(C.hand.length-1)*(c.up?3:2)+G.str:c.up?({kill:10,pkill:5,killall:8})[c.cmd]+G.str:0;
        const fin=can.filter(c=>['kill','pkill','killall','xargs'].includes(c.cmd)&&Math.floor(dmg(c)*(t.vulnT>0?1.5:1))-(t.block||0)>=t.hp).sort((a,b)=>cost(a)-cost(b))[0];
        if(fin){ ex(lab(fin)+(fin.cmd==='killall'?'':' '+t.pid)); continue; }
      }
      const need=incoming-C.block;
      const lethal=can.filter(c=>['kill','pkill'].includes(c.cmd));
      let pick=null;
      const blk=can.filter(c=>c.cmd==='nice'||c.cmd==='ulimit').sort((a,b)=>cost(b)-cost(a))[0];
      const drawc=can.find(c=>c.cmd==='top'); const pw=can.find(c=>c.cmd==='watch');
      if(drawc) pick=drawc;
      else if(pw&&C.turn<=2) pick=pw;
      else if(need>3&&blk&&!opts.noblock) pick=blk;
      else {
        const atks=can.filter(c=>['kill','pkill','killall','xargs'].includes(c.cmd));
        if(vs.length>=2&&atks.find(c=>c.cmd==='killall')) pick=atks.find(c=>c.cmd==='killall');
        else if(can.find(c=>c.cmd==='strace')&&t.vulnT<=0&&t.hp>12) pick=can.find(c=>c.cmd==='strace');
        else if(atks.length) pick=atks.sort((a,b)=>(b.up?1:0)-(a.up?1:0)||cost(a)-cost(b))[0];
        else if(blk&&need>0) pick=blk;
        else if(can.find(c=>c.cmd==='renice')&&incoming>0) pick=can.find(c=>c.cmd==='renice');
      }
      if(!pick){ ex('end'); continue; }
      const tgt=['kill','pkill','xargs','renice','strace'].includes(pick.cmd)?' '+t.pid:'';
      const sd=C.hand.find(c=>c.cmd==='sudo');
      if(sd&&['kill','killall'].includes(pick.cmd)&&cost(pick)+cost(sd)<=C.cpu){ ex((sd.up?'sudo -n ':'sudo ')+lab(pick)+tgt); continue; }
      ex(lab(pick)+tgt); continue;
    }
    // exploration
    if(G.reward){ const pref=['watch','sudo','killall','ulimit','strace','xargs','top','kill','nice','pkill','renice','!!']; const good=['watch','sudo','killall','ulimit','top','xargs'].find(x=>G.reward.includes(x))||(G.deck.filter(x=>x.cmd==='strace').length<2&&G.reward.includes('strace')?'strace':null); const ag=A&&wantOf(G.reward); if(A){ if(ag&&G.deck.length<18){ ex('apt install '+ag); continue; } G.reward=null; } else if(good&&G.deck.length<15&&!opts.noinstall&&!alt){ ex('apt install '+good); continue; } else G.reward=null; }
    if(G.maint){ if(G.hp<G.maxhp*0.6) ex('sleep'); else if(A&&upgOf()) ex('apt upgrade '+upgOf()); else if(G.deck.some(c=>c.cmd==='kill'&&!c.up)) ex('apt upgrade kill'); else if(G.deck.some(c=>c.cmd==='nice'&&!c.up)) ex('apt upgrade nice'); else ex('sleep'); continue; }
    if(G.hp<=G.maxhp*0.5){
      const pot=G.cwd.children.concat(G.home.children).find(c=>c.kind==='script'&&(c.effect==='potion'||c.effect==='elixir')&&!c.infected);
      if(pot){ ex('sh '+P(pot)); continue; }
    }
    if(alt&&!waited[G.floor]){   // 奇数階は 6 ターン、偶数階は oom_killer が湧いて 4 ターン経つまで待つ
      const H=G.host; if(G.floor%2?H.turns<6:(!H.oom||H.turns<H.oomAt+4)){ ex('sl'); continue; }
      waited[G.floor]=true;
    }
    const cf=G.cwd.children.find(c=>c.kind==='cron'); if(cf&&!G.C){ ex('rm '+cf.name); continue; }   // いる部屋の cron ファイルは消す（探しには行かない）
    const mn=G.cwd.children.find(c=>c.kind==='man'&&G.deck.some(x=>x.cmd===c.cmd&&!x.up)); if(mn){ ex('cat '+mn.name); continue; }
    const it=G.cwd!==G.home&&G.cwd.children.find(c=>c.kind==='script'&&!c.infected);
    if(it){ if(it.effect==='patch'){ ex('sh '+it.name); continue; } if(G.home.children.length<6){ ex('mv '+it.name+' ~'); continue; } }
    const ar=G.cwd.children.find(c=>c.kind==='archive'); if(ar&&G.cwd!==G.home){ ex('tar -xf '+ar.name); continue; }
    // shop
    if(G.cwd.shop&&!opts.noshop&&!alt){
      const st=G.cwd.shop;
      if(A){
        const w=wantOf(st.cards.filter(c=>!c.sold&&c.price<=G.cr).map(c=>c.cmd));
        if(w&&G.deck.length<18){ ex('apt install '+w); continue; }
        if(G.cr>=50&&upgOf()){ ex('apt upgrade '+upgOf()); continue; }
      }
      const want=['watch','sudo','killall','ulimit','top','xargs'].map(x=>st.cards.find(c=>!c.sold&&c.cmd===x&&c.price<=G.cr)).find(Boolean);
      if(want&&G.deck.length<16){ ex('apt install '+want.cmd); continue; }
      if(G.cr>=50&&G.deck.some(c=>c.cmd==='kill'&&!c.up)){ ex('apt upgrade kill'); continue; }
      if(G.cr>=50&&G.deck.some(c=>c.cmd==='nice'&&!c.up)){ ex('apt upgrade nice'); continue; }
      const pot=st.items.find(i=>!i.sold&&i.effect==='potion'&&i.price<=G.cr); if(pot&&G.home.children.length<6){ ex('apt install potion.sh'); ex('mv potion.sh ~'); continue; }
    }
    const wl=G.cwd.children.find(c=>c.kind==='coin'); if(wl){ ex('cat '+wl.name); continue; }
    // explore every room first (fight for rewards) if healthy
    const un=G.host.rooms.find(r=>!r.visited)&&(alt||!opts.rush&&G.hp>G.maxhp*0.55&&!G.host.oom)?G.host.rooms.find(r=>!r.visited):null;
    if(un){ ex('cd '+P(un)); continue; }
    if(!opts.noshop&&!alt&&G.host.shop&&!G.host.shop.visited&&G.cr>=50&&G.hp>G.maxhp*0.3){ ex('cd '+P(G.host.shop)); continue; }
    if(G.host.next){
      const key=findNode(n=>n.kind==='key'&&n.host===G.host.next);
      if(key){ if(key.parent===G.cwd||key.parent===G.home){ ex('ssh '+G.host.next); continue; } ex('cd '+P(key.parent)); continue; }
      const arc=findNode(n=>n.kind==='archive'&&n.contains.some(c=>c.t==='key'));
      if(arc){ ex('cd '+P(arc.parent)); continue; }
      const keeper=G.host.procs.find(x=>x.drop);
      if(keeper){ ex('cd '+P(keeper.dir)); continue; }
      return {res:'STUCK',floor:G.floor,seed};
    } else {
      const boss=G.host.procs.find(x=>x.def.boss);
      if(boss){ ex('cd /root'); continue; }
      ex('cat /root/flag.txt'); continue;
    }
  }
  return {res:G.won?'WIN':G.over?'DEAD:'+G.cause:'TIMEOUT',floor:G.floor,turns:G.turns,deck:G.deck.length,seed};
}
const ARCH={
  xargs: {want:['xargs','top','watch','sudo','killall'],            upg:['xargs','top','kill'],               max:{watch:1,sudo:1}},
  block: {want:['nohup','iptables','ulimit','top','nice'],           upg:['iptables','ulimit','nice'],         max:{nohup:1,nice:6,top:2}},
  debuff:{want:['gdb','strace','tee','renice','killall','top'],      upg:['gdb','strace','kill'],              max:{tee:1,renice:2,top:2}}
};
const mode=process.argv[3]||'bot', NARG=process.argv[4]?Number(process.argv[4]):0;
const POLICIES=[['全部屋で戦う+ショップ',{}],['全部屋で戦う・ショップなし',{noshop:true}],['鍵へ直行',{rush:true,noshop:true}]];
function runPolicy(opts,N,quiet){   // シードは s × 7919
  const tally={}, floors={}, causes={}, reach={}, died={};
  for(let s=1;s<=N;s++){ let r; try{ r=bot(s*7919,false,opts); }catch(e){ console.log('CRASH seed',s*7919,e.stack.split('\n').slice(0,4).join('\n')); process.exit(1); }
    const k=r.res.split(':')[0]; tally[k]=(tally[k]||0)+1; floors[r.floor]=(floors[r.floor]||0)+1;
    for(let f=1;f<=r.floor;f++) reach[f]=(reach[f]||0)+1;
    if(k==='DEAD'){ const c=r.floor+'F '+r.res.split(':')[1]; causes[c]=(causes[c]||0)+1; died[r.floor]=(died[r.floor]||0)+1; }
    if(['STUCK','TIMEOUT','LOOP'].includes(k)&&tally[k]<4&&!quiet) console.log(r); }
  return {tally,floors,causes,reach,died,N};
}
function summary(x){   // 勝率と 95% 信頼区間、その階に着いたうちそこで倒れた割合
  const w=x.tally.WIN||0, p=w/x.N, ci=1.96*Math.sqrt(p*(1-p)/x.N), pc=v=>(v*100).toFixed(1);
  return '  勝率 '+pc(p)+'%（'+w+' / '+x.N+'、95% 信頼区間 '+pc(p-ci)+'〜'+pc(p+ci)+'%）  倒れた割合 '+[1,2,3,4,5].map(f=>f+'F '+(x.reach[f]?pc((x.died[f]||0)/x.reach[f]):'-')+'%').join(' / ')+'  異常 '+['STUCK','TIMEOUT','LOOP'].reduce((a,k)=>a+(x.tally[k]||0),0);
}
if(mode==='one'){ console.log(bot(Number(process.argv[4]),true)); process.exit(0); }
// arch: 型ごとの勝率。「追加なし」は iptables・gdb・tee・nohup を取らない同じ型
if(mode==='arch'){
  const N=NARG||1000;
  console.log('既定の bot'); console.log(summary(runPolicy({},N,true)));
  for(const k of Object.keys(ARCH)) for(const nonew of [false,true]){
    if(nonew&&!ARCH[k].want.some(x=>['iptables','gdb','tee','nohup'].includes(x))) continue;
    console.log(k+(nonew?'（追加なし）':'')); console.log(summary(runPolicy({arch:k,nonew},N,true)));
  }
  process.exit(0);
}
if(mode==='bot'){
  const N=NARG||300;
  for(const [name,opts] of POLICIES){
    const x=runPolicy(opts,N);
    console.log(name,x.tally,x.floors,x.causes);
    if(NARG) console.log(summary(x));
  }
}

/* ============================================================
   自動生成のテスト: gen / seedcheck / unit / fallback / calib
   ============================================================ */
const GEN=createGame.gen;
const clone=x=>JSON.parse(JSON.stringify(x));
const pct=(a,b)=>b?(a/b*100).toFixed(1)+'%':'-';
const comboKey=m=>m.clue+'/'+m.hide+'/'+m.guard;

// gen: 計画だけを作って検証・集計する
if(mode==='gen'){
  const N=NARG||400; let failed=0; const t0=Date.now();
  const F=[0,1,2,3,4,5].map(()=>({n:0,rooms:0,foes:0,sp:{},ratio:0,tries:0,trieMax:0,heal:0,heal0:0,affix:{},affixN:0,normal:0,cron:0,retry:0,coin:0,coinN:0,man:0,mdepth:{},shop:{},loot:{},amb:0,ambRatio:0,ambSp:{},out:0}));
  const combos={}, roles={}, retryWhy={}; let fb=0, adoptedV=0, fbV=0, invalid=0, maxAttempt=1, roleV=0;
  for(let s=1;s<=N;s++) for(let n=1;n<=5;n++){
    const seed=s*7919, r=createGame.plan(seed,n), P=r.plan, f=F[n];
    if(r.fallback){ fb++; if(fb<4) console.log('退避 seed',seed,n+'F'); }
    maxAttempt=Math.max(maxAttempt,r.attempts); if(r.attempts>1) f.retry++;
    r.retryViolations.forEach(v=>v.forEach(x=>{ const k=x.split(':')[0]; retryWhy[k]=(retryWhy[k]||0)+1; }));
    const v=GEN.validatePlan(P); if(v.length){ adoptedV++; if(adoptedV<4) console.log('採用した計画の違反 seed',seed,n+'F',v); }
    const fv=GEN.validatePlan(GEN.fallbackPlan(seed,n)); if(fv.length){ fbV++; if(fbV<4) console.log('fallbackPlan の違反 seed',seed,n+'F',fv); }
    f.n++; f.rooms+=P.dirs.filter(GEN.isRoom).length;
    const foes=P.procs.filter(x=>x.species!=='rootkit'); f.foes+=foes.length;
    foes.forEach(x=>{ f.sp[x.species]=(f.sp[x.species]||0)+1; if(!x.guard){ f.normal++; if(x.affix.length){ f.affixN++; f.affix[x.affix[0]]=(f.affix[x.affix[0]]||0)+1; } } });
    if(n>1){ const q=P.budget.used/P.budget.target; f.ratio+=q; if(P.budget.used<P.budget.lo-1e-9||P.budget.used>P.budget.hi+1e-9) f.out++; }
    f.tries+=P.budget.tries; f.trieMax=Math.max(f.trieMax,P.budget.tries); f.heal+=P.budget.heal; if(!P.budget.heal) f.heal0++;
    const cf=P.files.find(x=>x.kind==='cron'); if(cf) f.cron++;
    P.files.forEach(x=>{ if(x.kind==='coin'){ f.coin+=x.amount; f.coinN++; } if(x.kind==='man') f.man++; });
    P.loot.forEach(k=>{ f.loot[k]=(f.loot[k]||0)+1; });
    const md=P.dirs[P.mirror.dir].path.split('/').length-2; f.mdepth[md]=(f.mdepth[md]||0)+1;
    P.mirror.cards.forEach(c=>{ f.shop[c.cmd]=(f.shop[c.cmd]||0)+1; });
    const role=P.host.role, R=roles[role]=roles[role]||{n:0,rooms:0,sp:{},loot:{},cron:0,cronN:0,arch:0,key:0};
    R.n++; R.rooms+=P.dirs.filter(GEN.isRoom).length; foes.filter(x=>!x.guard).forEach(x=>{ R.sp[x.species]=(R.sp[x.species]||0)+1; }); P.loot.forEach(k=>{ R.loot[k]=(R.loot[k]||0)+1; });
    if(n>=3&&n<=4){ R.cronN++; if(cf) R.cron++; }
    // 役割の規則: 役割のログがあり雑音が 8〜12 行（鍵の行を除く）、役割の候補ディレクトリが 2 つある
    const rd=GEN.ROLES[role], logD=P.dirs.find(d=>d.path==='/var/log');
    if(rd.log){ const lf=P.files.find(x=>x.dir===logD.id&&x.name===rd.log), nn=lf?lf.lines.filter(l=>!/key for /.test(l)).length:0; if(!lf||nn<8||nn>12||rd.dirs.filter(p=>P.dirs.some(d=>d.path===p)).length<2){ roleV++; if(roleV<4) console.log('役割の規則違反 seed',seed,n+'F',role,nn); } }
    else if(role!=='core'||n!==5){ roleV++; }
    if(P.mission){
      const m=P.mission, k=comboKey(m);
      if(!GEN.COMBOS.some(c=>comboKey(c)===k&&c.points===m.points)||!GEN.KEY_POINTS[n-1].includes(m.points)) invalid++;
      combos[k]=combos[k]||[0,0,0,0,0,0]; combos[k][n]++; R.key++; if(m.hide==='archive') R.arch++;
      if(m.guard==='ambush'){ const am=P.procs.filter(x=>x.guard==='ambush'); f.amb++; f.ambRatio+=GEN.roomThreat(am.map(x=>({species:x.species,affix:[]})),n)/P.budget.target; am.forEach(x=>{ f.ambSp[x.species]=(f.ambSp[x.species]||0)+1; }); }
    }
  }
  const obj=(o,d)=>Object.keys(o).sort().map(k=>k+' '+(o[k]/d).toFixed(2)).join('  ');
  console.log('== gen: '+N+' シード × 5 階（'+(Date.now()-t0)+' ms）  GEN_VERSION '+GEN.GEN_VERSION+'  BUDGET_K '+GEN.BUDGET_K+'  帯 '+GEN.B_LO+'〜'+GEN.B_HI);
  for(let n=1;n<=5;n++){ const f=F[n];
    console.log(n+'F  部屋 '+(f.rooms/f.n).toFixed(1)+'  敵 '+(f.foes/f.n).toFixed(2)+'（'+obj(f.sp,f.n)+'）  脅威/予算 '+(n>1?(f.ratio/f.n).toFixed(3)+'（B='+GEN.B(n)+'、帯の外 '+f.out+'）':'-')+'  引き直し 平均 '+(f.tries/f.n).toFixed(2)+' 最大 '+f.trieMax+'  作り直した階 '+f.retry);
    console.log('    回復 平均 '+(f.heal/f.n).toFixed(1)+'（0 の階 '+pct(f.heal0,f.n)+'）  修飾 '+pct(f.affixN,f.normal)+'（AFFIX_P '+(GEN.AFFIX_P(n)*100).toFixed(0)+'%。'+obj(f.affix,f.n)+'）  cron '+pct(f.cron,f.n)+'  wallet 平均 '+(f.coinN?(f.coin/f.coinN).toFixed(1):'-')+' cr × '+(f.coinN/f.n).toFixed(2)+'  man '+(f.man/f.n).toFixed(2)+'  ミラーの親の深さ '+obj(f.mdepth,f.n)+(f.amb?'  ambush '+pct(f.amb,f.n)+'（脅威/予算 '+(f.ambRatio/f.amb).toFixed(2)+'。'+obj(f.ambSp,f.amb)+'）':''));
    if(n>1&&Math.abs(f.affixN/f.normal-GEN.AFFIX_P(n))>0.03&&N>=1000){ console.log('    !! 修飾の付与率が AFFIX_P ± 3 ポイントの外'); failed++; }
  }
  console.log('鍵パズルの組（階ごとの件数 / 期待値）:');
  GEN.COMBOS.forEach(c=>{ const k=comboKey(c), got=combos[k]||[0,0,0,0,0,0];
    const exp=[1,2,3,4].map(n=>{ if(!GEN.KEY_POINTS[n-1].includes(c.points)) return 0; const cand=GEN.COMBOS.filter(x=>GEN.KEY_POINTS[n-1].includes(x.points)); return N/cand.length; });   // backup 役割の重みを除いた概算
    console.log('  '+k.padEnd(26)+c.points+' 点  '+[1,2,3,4].map(n=>(got[n]+'/'+exp[n-1].toFixed(0)).padStart(9)).join(' '));
    if(!got.slice(1).some(x=>x>0)){ console.log('    !! 出現なし'); if(N>=400) failed++; } });
  console.log('役割（出現 / 部屋数 / 通常の敵の種の比 / 道具の比 / cron（3・4 階） / archive の組の割合）:');
  Object.keys(roles).sort().forEach(k=>{ const R=roles[k], st=Object.values(R.sp).reduce((a,b)=>a+b,0), lt=Object.values(R.loot).reduce((a,b)=>a+b,0);
    console.log('  '+k.padEnd(7)+String(R.n).padStart(5)+'  '+(R.rooms/R.n).toFixed(1)+'  '+obj(R.sp,st)+'  |  '+obj(R.loot,lt)+'  |  cron '+pct(R.cron,R.cronN)+'  archive '+pct(R.arch,R.key)); });
  console.log('作り直しの理由',retryWhy,' 最大試行',maxAttempt);
  console.log('退避 '+fb+'、採用した計画の違反 '+adoptedV+'、fallbackPlan 単体の違反 '+fbV+'、無効な鍵パズルの組 '+invalid+'、役割の規則違反 '+roleV+'、鍵パズルの組 '+Object.keys(combos).length+'/14 通り出現');
  if(fb||adoptedV||fbV||invalid||roleV||failed){ console.log('gen: FAIL'); process.exit(1); }
  console.log('gen: OK');
}

// 構築直後のホストの中身を文字列にする（打ち方で変わるホームと /proc を除く）
function snap(G){
  const H=G.host;
  const ser=n=>n.type==='dir'?{d:n.name,shop:n.shop?{cards:n.shop.cards.map(c=>[c.cmd,c.price]),items:n.shop.items.map(c=>[c.effect,c.price])}:null,c:n.children.filter(c=>!(n===H.root&&(c.name==='home'||c.name==='proc'))).map(ser)}
    :{f:n.name,kind:n.kind,size:n.size,exec:n.exec,infected:n.infected,effect:n.effect,amount:n.amount,cmd:n.cmd,host:n.host,contains:n.contains,lines:n.lines,species:n.species,every:n.every};
  return JSON.stringify({name:H.name,role:H.role,next:H.next,oomAt:H.oomAt,pid:G.pid,motd:H.motd,rooms:H.rooms.map(P),
    key:H.key&&{clue:H.key.clue,hide:H.key.hide,guard:H.key.guard,log:H.key.log,dir:P(H.key.dir),proc:H.key.proc&&H.key.proc.pid,node:H.key.node&&H.key.node.name},
    tree:ser(H.root),procs:H.procs.map(p=>({name:p.name,pid:p.pid,hp:p.hp,maxhp:p.maxhp,bonus:p.bonus,affix:p.affix,moves:p.def.moves,drop:p.drop,hidden:p.hidden,guard:p.guard,dir:P(p.dir)})),
    cron:H.cron&&{file:P(H.cron.file),target:P(H.cron.target),species:H.cron.species,every:H.cron.every}});
}
// seedcheck: 同じシードを、倒れない設定にした戦い方の違う 2 種類の bot で 5 階まで進め、構築直後の中身と、使われた計画を比べる
if(mode==='seedcheck'){
  const N=NARG||100; let mism=0, planMism=0, incomplete=0, floorsCmp=0, bad=0;
  for(let s=1;s<=N;s++){
    const seed=s*7919, runs=[{noblock:true},{style:'alt'}].map(o=>{ /* 倒れない設定なので、守り続けて戦闘が終わらなくなる手は使わせない */ const snaps={}, plans={};
      const r=bot(seed,false,Object.assign({limit:20000,game:{immortal:true,onFloor:G=>{ snaps[G.floor]=snap(G); plans[G.floor]=JSON.stringify(G.host.plan); }}},o));
      return {r,snaps,plans}; });
    runs.forEach(x=>{ if(x.r.res!=='WIN'){ incomplete++; if(incomplete<4) console.log('5 階をクリアできなかった',x.r); } if(['STUCK','LOOP','TIMEOUT'].includes(x.r.res)) bad++; });
    for(let n=1;n<=5;n++){
      const a=runs[0].snaps[n], b=runs[1].snaps[n]; if(!a||!b) continue; floorsCmp++;
      if(a!==b){ mism++; if(mism<4) console.log('不一致 seed',seed,n+'F'); }
      const want=JSON.stringify(createGame.plan(seed,n).plan);
      if(runs[0].plans[n]!==want||runs[1].plans[n]!==want){ planMism++; if(planMism<4) console.log('計画の不一致 seed',seed,n+'F'); }
    }
  }
  console.log('seedcheck: '+N+' シード、比べた階 '+floorsCmp+'、不一致 '+mism+'、計画の不一致 '+planMism+'、クリアできなかった bot '+incomplete);
  if(mism||planMism||incomplete||floorsCmp!==N*5){ console.log('seedcheck: FAIL'); process.exit(1); }
  console.log('seedcheck: OK');
}

// fallback: 全階を最小構成にして bot を走らせる
if(mode==='fallback'){
  const N=NARG||100; let notFb=0;
  const tally={}, imm={};
  for(let s=1;s<=N;s++){
    const seed=s*7919, onFloor=G=>{ if(G.host.plan.attempt!=='fallback') notFb++; };
    const r=bot(seed,false,{game:{fallback:true,onFloor}}); const k=r.res.split(':')[0]; tally[k]=(tally[k]||0)+1; if(['STUCK','LOOP','TIMEOUT'].includes(k)) console.log(r);
    const r2=bot(seed,false,{limit:20000,game:{fallback:true,immortal:true}}); const k2=r2.res.split(':')[0]; imm[k2]=(imm[k2]||0)+1; if(k2!=='WIN') console.log('immortal',r2);
  }
  console.log('fallback: '+N+' シード',tally,' 倒れない設定',imm,' 最小構成でない階 '+notFb);
  if(tally.STUCK||tally.LOOP||tally.TIMEOUT||imm.WIN!==N||notFb){ console.log('fallback: FAIL'); process.exit(1); }
  console.log('fallback: OK');
}

// calib: 既定の方針の bot を走らせ、1〜2 体で始まった戦闘の被ダメージを、部屋の構成ごとに roomThreat と並べる
if(mode==='calib'){
  const N=NARG||4000, fights=new Map();
  for(let s=1;s<=N;s++){
    let cur=null;
    bot(s*7919,false,{onExec:(G,c,hp0,c0)=>{
      if(!c0&&G.C){ const fs=G.host.procs.filter(p=>p.dir===G.cwd); cur=fs.length<=2&&!fs.some(p=>p.def.boss||p.name==='oom_killer'||p.born)?{n:G.floor,foes:fs.map(p=>({species:p.name,affix:p.affix.slice()})),lost:0}:null; }
      if(cur) cur.lost+=Math.max(0,hp0-G.hp);
      if(cur&&!G.C){ if(!G.over){ const k=cur.n+'F '+cur.foes.map(f=>f.species+(f.affix.length?'('+f.affix.join('')+')':'')).sort().join('+'); const e=fights.get(k)||{n:cur.n,foes:cur.foes,c:0,sum:0}; e.c++; e.sum+=cur.lost; fights.set(k,e); } cur=null; }
    }});
  }
  const rows=[...fights.entries()].map(([k,e])=>({k,n:e.n,foes:e.foes,c:e.c,real:e.sum/e.c})).filter(x=>x.c>=30);
  const rmse=P=>{ let w=0, se=0; rows.forEach(x=>{ const d=GEN.roomThreat(x.foes,x.n,P)-x.real; se+=x.c*d*d; w+=x.c; }); return Math.sqrt(se/w); };
  const tot=rows.reduce((a,x)=>a+x.c,0), e0=rmse();
  console.log('== calib: '+N+' シード、'+rows.length+' 組・'+tot+' 戦（30 戦以上の組）  重み付き RMSE '+e0.toFixed(2)+' HP');
  rows.sort((a,b)=>b.c-a.c).slice(0,40).forEach(x=>console.log('  '+x.k.padEnd(30)+String(x.c).padStart(6)+' 戦  実測 '+x.real.toFixed(2).padStart(6)+'  模擬 '+GEN.roomThreat(x.foes,x.n).toFixed(2).padStart(6)));
  console.log('誤差への寄与が大きい組:');
  rows.slice().sort((a,b)=>{ const e=x=>x.c*(GEN.roomThreat(x.foes,x.n)-x.real)**2; return e(b)-e(a); }).slice(0,25).forEach(x=>console.log('  '+x.k.padEnd(30)+String(x.c).padStart(6)+' 戦  実測 '+x.real.toFixed(2).padStart(6)+'  模擬 '+GEN.roomThreat(x.foes,x.n).toFixed(2).padStart(6)));
  // 参考: 階ごとの DMG・BLK と、LEAK・RES を格子で当てはめ直す
  const P={DMG:GEN.DMG.slice(),BLK:GEN.BLK.slice(),LEAK:GEN.LEAK,RES:GEN.RES}; let best=rmse(P);
  for(let pass=0;pass<2;pass++){
    for(let i=0;i<5;i++) for(const key of ['DMG','BLK']){ const base=P[key][i]; let bv=base; for(let d=-3;d<=3;d+=0.5){ P[key][i]=base+d; const e=rmse(P); if(e<best-1e-9){ best=e; bv=base+d; } } P[key][i]=bv; }
    for(const [key,vals] of [['LEAK',[0.1,0.15,0.2,0.25,0.3,0.35,0.4]],['RES',[0.5,0.6,0.7,0.8,0.9,1]]]){ const base=P[key]; let bv=base; for(const x of vals){ P[key]=x; const e=rmse(P); if(e<best-1e-9){ best=e; bv=x; } } P[key]=bv; }
  }
  console.log('参考（格子で当てはめ直した値）: RMSE '+best.toFixed(2)+'  DMG '+JSON.stringify(P.DMG)+'  BLK '+JSON.stringify(P.BLK)+'  LEAK '+P.LEAK+'  RES '+P.RES);
  if(e0>2.5){ console.log('calib: FAIL（誤差が 2.5 HP を超える）'); process.exit(1); }
  console.log('calib: OK');
}

// unit: 計画を手で組んで差し込み、個々の規則を確かめる
if(mode==='unit'){
  let fails=0, count=0;
  const ok=(name,cond,info)=>{ count++; if(!cond) fails++; console.log((cond?'ok   ':'FAIL ')+name+(cond||info===undefined?'':'  → '+info)); };
  const text=r=>r.lines.map(plain).join('\n');
  const findPlan=(n,pred)=>{ for(let s=1;s<20000;s++){ const p=createGame.plan(s,n).plan; if(!pred||pred(p)) return {seed:s,plan:clone(p)}; } throw new Error('条件に合う計画がない'); };
  const start=(seed,P,game)=>{ const g=createGame(seed,Object.assign({plan:k=>k===1?P:null},game)), G=g._G; G.hp=G.maxhp=500; return {g,G,P,ex:c=>g.exec(c)}; };
  const quiet=p=>!p.mission||p.mission.guard==='none';
  // arena: n 階の計画の敵を foes に差し替えて、その階から始める。room 0 が闘技場、1 は別の部屋。PID は 1001 から
  function arena(n,foes,game){
    const {seed,plan:P}=findPlan(n,p=>quiet(p)&&!p.files.some(f=>f.kind==='cron'));
    const rooms=P.dirs.filter(d=>GEN.isRoom(d)&&!d.tags.includes('log')&&(!P.mission||d.id!==P.mission.dir));
    P.procs=[];
    foes.forEach((f,i)=>P.procs.push({species:f.species,affix:f.affix||[],dir:rooms[f.room||0].id,hp:GEN.hpOf(f.species,n),bonus:GEN.bonusOf(f.species,n),pid:1001+i,drop:null}));
    const a=start(seed,P,game);
    return Object.assign(a,{room:rooms[0].path,other:rooms[1].path,pr:i=>a.G.host.procs.find(x=>x.pid===1001+i),here:()=>a.G.host.procs.filter(x=>x.dir===a.G.cwd)});
  }
  const hand=(G,cards)=>{ G.C.hand=cards.map(c=>({id:++G.cardId,cmd:c.split(' ')[0],up:c.includes(' ')})); G.C.cpu=9; };
  const hint2=g=>{ g.exec('hint'); return text(g.exec('hint')); };
  const intentOf=(g,pid)=>(g.battle().foes.find(f=>f.pid===pid)||{}).intent;

  // --- 修飾 N
  { const a=arena(2,[{species:'bug',affix:['N']}]);
    ok('N: 攻撃の直後に様子見が入る',a.pr(0).def.moves.map(m=>m.t).join(',')==='a,idle,a,idle',a.pr(0).def.moves.map(m=>m.t).join(','));
    a.ex('cd '+a.room); a.ex('end');
    ok('N: 予告に様子見が出る',intentOf(a.g,1001)==='様子見',intentOf(a.g,1001)); }
  // --- 修飾 <
  { const a=arena(2,[{species:'bug',affix:['<']}]); const h=a.G.hp, r=a.ex('cd '+a.room);
    ok('<: 戦闘開始時に先に 1 回動く',h-a.G.hp===5&&a.pr(0).mi===1&&a.G.C.turn===1&&/先に動いた/.test(text(r)),'受けた '+(h-a.G.hp)+' mi '+a.pr(0).mi);
    const h2=a.G.hp; a.ex('cd /'); const h3=a.G.hp; a.ex('cd '+a.room);
    ok('<: 逃げて入り直すと、また先制する',a.pr(0).mi===2&&h3-a.G.hp===7,'mi '+a.pr(0).mi+' 受けた '+(h3-a.G.hp)); }
  { const a=arena(2,[{species:'bug',affix:['<']}]); a.G.preblock=10; const h=a.G.hp; a.ex('cd '+a.room);
    ok('<: firewall の仕込みで受け、残りは 1 ターン目のブロックになる',a.G.hp===h&&a.G.C.block===5,'HP 差 '+(h-a.G.hp)+' ブロック '+a.G.C.block); }
  { const a=arena(2,[{species:'bug'},{species:'worm',affix:['<'],room:1}]); a.ex('cd '+a.room); a.pr(1).dir=a.G.cwd; a.ex('end');
    ok('<: 戦闘の途中で入ってきたときは先制しない',a.pr(1).mi===1,'mi '+a.pr(1).mi); }
  // --- 修飾 l
  { const a=arena(3,[{species:'bug',affix:['l']}]); a.ex('cd '+a.room); const p=a.pr(0), mi=p.mi; p.hp=3; hand(a.G,['kill']); const cr0=a.G.cr; const r=a.ex('kill');
    const th=a.here();
    ok('l: soft のとどめで 2 つのスレッドに分かれる',th.length===2&&th.every(x=>x.born&&x.half&&x.hp===Math.ceil(p.maxhp/3)&&x.mi===mi)&&/分かれた/.test(text(r)),th.map(x=>x.hp+'/'+x.born).join(' '));
    const mv=th[0].def.moves[th[0].mi%th[0].def.moves.length];
    ok('l: スレッドの攻撃値は半分（切り上げ）',intentOf(a.g,th[0].pid)==='攻撃 '+Math.ceil((mv.n+th[0].bonus)/2),intentOf(a.g,th[0].pid));
    ok('l: 親は cr を落とす',a.G.cr>cr0);
    const cr1=a.G.cr; th.forEach(x=>{ x.hp=1; }); hand(a.G,['kill','kill']); a.ex('kill '+th[0].pid); a.ex('kill '+th[1].pid);
    ok('l: スレッドは cr を落とさない。戦利品は親の分だけ出る',a.G.cr===cr1&&!a.G.C&&!!a.G.reward,'cr '+cr1+'→'+a.G.cr+' reward '+a.G.reward); }
  { const a=arena(3,[{species:'bug',affix:['l']}]); a.ex('cd '+a.room); a.pr(0).hp=3; hand(a.G,['kill -9']); a.ex('kill -9');
    ok('l: -9 のとどめでは分かれない',!a.G.C&&a.here().length===0); }
  { const a=arena(3,[{species:'bug',affix:['l']}]); a.ex('cd '+a.room); a.pr(0).hp=2; hand(a.G,['xargs','kill']); a.ex('xargs');
    ok('l: xargs のとどめでは分かれない',!a.G.C&&a.here().length===0); }
  { const a=arena(3,[{species:'bug',affix:['l']}]); a.G.home.children.push({type:'file',name:'bomb.sh',parent:a.G.home,kind:'script',effect:'bomb',exec:true,infected:false,size:256});
    a.ex('cd '+a.room); a.pr(0).hp=3; a.ex('sh ~/bomb.sh');
    ok('l: bomb.sh では分かれない',!a.G.C&&a.here().length===0); }
  // --- 修飾 s
  { const a=arena(4,[{species:'worm'},{species:'daemon',affix:['s']}]); a.ex('cd '+a.room);
    ok('s: 同室のほかの敵の攻撃 +2（予告）',intentOf(a.g,1001)==='攻撃 9'&&intentOf(a.g,1002)==='攻撃 11',intentOf(a.g,1001)+' / '+intentOf(a.g,1002));
    ok('s: ps の NEXT にも反映する',/1001 R .*攻撃 9/.test(text(a.ex('ps'))));
    ok('s: bot が読む pr.aura',a.pr(0).aura===2&&a.pr(1).aura===0);
    a.pr(1).hp=1; hand(a.G,['kill']); const r=a.ex('kill 1002');
    ok('s: 倒すと残りが停止する',a.pr(0).stun===1&&/停止/.test(intentOf(a.g,1001))&&/動きを止める/.test(text(r)),intentOf(a.g,1001));
    const h=a.G.hp; a.ex('end');
    ok('s: 停止中は次の 1 回を飛ばし、mi を進めない',a.G.hp===h&&a.pr(0).mi===0&&a.pr(0).stun===0&&intentOf(a.g,1001)==='攻撃 7','HP 差 '+(h-a.G.hp)+' mi '+a.pr(0).mi+' '+intentOf(a.g,1001)); }
  // --- 表示
  { const a=arena(4,[{species:'zombie'},{species:'worm',affix:['<']},{species:'worm',affix:['l'],room:1},{species:'daemon',affix:['s']}]); a.ex('cd '+a.room);
    const ps=text(a.ex('ps aux'));
    ok('ps の STAT: Z / R< / Sl / Rs',/ 1001 Z /.test(ps)&&/ 1002 R< /.test(ps)&&/ 1003 Sl /.test(ps)&&/ 1004 Rs /.test(ps),ps);
    const st=text(a.ex('cat /proc/1002/status'));
    ok('/proc の Flags と修飾の説明',/Flags:\t< \(高優先度\)/.test(st)&&/# <: /.test(st)&&/Flags:\t-/.test(text(a.ex('cat /proc/1001/status'))),st);
    const b=a.g.battle().foes;
    ok('battle() の affix と stat',b.find(f=>f.pid===1002).affix.join('')==='<'&&b.find(f=>f.pid===1002).stat==='R<'&&b.find(f=>f.pid===1001).stat==='Z'&&b.find(f=>f.pid===1004).affixName[0]==='セッションリーダー'); }
  // --- プレイ中に生まれる敵
  { const a=arena(2,[{species:'forkbomb'}]); a.ex('cd '+a.room); a.ex('end'); const c=a.here().find(x=>x.pid!==1001);
    ok('fork の複製は born ではない（cr と戦利品あり）',!!c&&!c.born&&c.pid>=300&&c.pid<=9899&&c.affix.length===0); }
  { const a=arena(2,[{species:'bug'}],{immortal:true}); a.G.hp=1; a.ex('cd '+a.room); a.ex('end'); a.ex('end');
    ok('immortal: HP は 1 で止まる',a.G.hp===1&&!a.G.over); }
  // --- cron
  { const cronPlan=()=>{ const x=findPlan(3,p=>quiet(p)&&p.files.some(f=>f.kind==='cron')); x.plan.procs=[]; return x; };
    const setup=()=>{ const {seed,plan:P}=cronPlan(), a=start(seed,P), f=P.files.find(x=>x.kind==='cron'), tgt=P.dirs[f.target].path;
      return Object.assign(a,{f,e:f.every,tgt,file:'/etc/cron.d/'+f.name,inT:()=>a.G.host.procs.filter(x=>P.dirs[f.target].path===('/'+(function pp(n){ const s=[]; while(n&&n.parent){ s.unshift(n.name); n=n.parent; } return s.join('/'); })(x.dir))),wait:k=>{ for(let i=0;i<k;i++) a.g.exec('sl'); }}); };
    { const a=setup(), P=a.P, sys=P.files.find(x=>x.name==='syslog').lines.filter(l=>l.includes('/usr/sbin/'));
      ok('cron: syslog の 3 行に --cwd がなく、ファイルは鍵の部屋を指す',sys.length===3&&!sys.some(l=>l.includes('--cwd'))&&a.f.lines[0].endsWith('--cwd '+a.tgt)&&a.f.target===P.mission.dir,sys.join('|'));
      a.wait(a.e-1); const c0=a.inT().length; a.wait(1);
      ok('cron: every ターンごとに鍵の部屋に 1 体湧く',c0===0&&a.inT().length===1&&a.inT()[0].born&&a.inT()[0].name===a.f.species&&!a.inT()[0].aware,c0+'→'+a.inT().length);
      a.wait(a.e*3);
      ok('cron: 湧き先に 2 体いる間は湧かない',a.inT().length===2,a.inT().length);
      const cr0=a.G.cr; a.ex('cd '+a.tgt); a.inT().forEach(x=>{ x.hp=1; }); const ids=a.inT().map(x=>x.pid); hand(a.G,['kill','kill']); a.ex('kill '+ids[0]); a.ex('kill '+ids[1]);
      ok('cron: 湧いた敵は cr も戦利品も出さない',a.G.cr===cr0&&!a.G.C&&!a.G.reward,'cr '+cr0+'→'+a.G.cr+' reward '+a.G.reward);
      a.wait(a.e+1);
      ok('cron: プレイヤーが湧き先にいる間は湧かない',a.inT().length===0,a.inT().length);
      a.ex('cd /'); const r=a.ex('rm '+a.file); a.wait(a.e*2);
      ok('cron: rm で止まる',a.inT().length===0&&/止めた/.test(text(r)),text(r)); }
    { const a=setup(); const r=a.ex('mv '+a.file+' /'); a.wait(a.e*2);
      ok('cron: /etc/cron.d の外へ mv すると止まる',a.inT().length===0&&/止めた/.test(text(r)));
      const r2=a.ex('mv /'+a.f.name+' /etc/cron.d/'); a.wait(a.e);
      ok('cron: 戻すとまた湧く',a.inT().length===1&&/再び有効/.test(text(r2)),a.inT().length+' '+text(r2)); }
    { const a=setup(); const r=a.ex('mv '+a.file+' /etc/cron.d/renamed'); a.wait(a.e);
      ok('cron: /etc/cron.d の中での改名では止まらない',a.inT().length===1&&!/止めた/.test(text(r))); }
    { const a=setup(); a.ex('rm '+a.file); const d=a.G.host.cron.dir; d.children.push({type:'file',name:a.f.name,parent:d,kind:'cron',species:a.f.species,every:a.e,size:50,lines:a.f.lines}); a.wait(a.e*2);
      ok('cron: そのホストの記録にないファイル（持ち越しなど）は湧かない',a.inT().length===0); }
    { const a=setup(); a.ex('grep -r key /var/log'); a.wait(a.e); const h=hint2(a.g);
      ok('ヒント: cron から湧いた敵が鍵の部屋にいるとき、rm を案内する',h.includes('rm '+a.file)&&h.includes('cat '+a.file),h); }
  }
  // --- 経済
  { const {seed,plan:P}=findPlan(2,p=>quiet(p)&&p.files.some(f=>f.kind==='coin')&&p.files.some(f=>f.kind==='man')); P.procs=[]; const a=start(seed,P), sh=a.G.host.shop.shop;
    ok('apt ミラーの品ぞろえと値段が計画どおり',JSON.stringify(sh.cards.map(c=>[c.cmd,c.price]))===JSON.stringify(P.mirror.cards.map(c=>[c.cmd,c.price]))&&JSON.stringify(sh.items.map(c=>[c.effect,c.price]))===JSON.stringify(P.mirror.items.map(c=>[c.effect,c.price])));
    const coin=P.files.find(f=>f.kind==='coin'), man=P.files.find(f=>f.kind==='man'), dp=id=>P.dirs[id].path;
    const cr0=a.G.cr; a.ex('cat '+dp(coin.dir)+'/'+coin.name);
    ok('wallet.dat の額が計画どおり',a.G.cr-cr0===coin.amount,(a.G.cr-cr0)+' / '+coin.amount);
    ok('man ページのコマンドが計画どおり',text(a.ex('cat '+dp(man.dir)+'/'+man.name)).includes(man.cmd.toUpperCase()+'(1)'));
    a.G.cr=400; a.ex('cd '+dp(P.mirror.dir)); a.ex('apt install '+P.mirror.items[0].effect+'.sh'); const f=a.G.cwd.children.find(c=>c.kind==='script');
    ok('購入したスクリプトはサイズ 256 で実行可能・clean',!!f&&f.size===256&&f.exec&&!f.infected,f&&f.size); }
  // --- 鍵パズル
  { const {seed,plan:P}=findPlan(3,p=>p.mission.clue==='otherlog'&&p.mission.guard==='none'&&p.mission.hide==='hidden'); P.procs=[]; const a=start(seed,P), log=GEN.ROLES[P.host.role].log;
    a.ex('ls'); const h0=hint2(a.g);
    ok('ヒント: 鍵の行を見る前は syslog を案内する',h0.includes('grep key /var/log/syslog'),h0);
    const r=a.ex('grep key /var/log/syslog');
    ok('otherlog: 誘導行では know が立たず、route が立つ',!a.G.tut.know&&a.G.tut.route&&/routed to \/var\/log\//.test(text(r)),text(r));
    const h1=hint2(a.g);
    ok('ヒント: 誘導行を見たあとは役割のログを案内する',h1.includes('grep key /var/log/'+log)&&h1.includes('grep -r key /var/log'),h1);
    a.ex('grep key /var/log/'+log);
    ok('otherlog: 役割のログの鍵の行で know が立つ',a.G.tut.know);
    ok('grep -r key /var/log は鍵の行と誘導行の 2 行だけ',a.ex('grep -r key /var/log').lines.length===2); }
  { const {seed,plan:P}=findPlan(3,p=>p.mission.guard==='ambush'&&p.mission.clue==='syslog'); const a=start(seed,P), kp=P.dirs[P.mission.dir].path;
    a.ex('grep key /var/log/syslog'); const h=hint2(a.g);
    ok('ヒント: 待ち伏せの部屋に乗り込む前に ps aux を案内する',a.G.tut.know&&h.includes('ps aux')&&h.includes('cd '+kp),h);
    ok('ambush: 鍵の部屋に待ち伏せの 2 体',a.G.host.procs.filter(x=>x.dir===a.G.host.key.dir&&x.guard==='ambush').length===2); }
  { const {seed,plan:P}=findPlan(3,p=>p.mission.guard==='keeper'); const a=start(seed,P), K=a.G.host.key, kp=P.dirs[P.mission.dir].path;
    a.G.host.procs.filter(x=>x!==K.proc).forEach(x=>{ x.dir=a.G.host.root; }); a.G.host.procs.length=0; a.G.host.procs.push(K.proc);
    a.ex('cd '+kp); K.proc.hp=1; hand(a.G,['kill']); a.ex('kill');
    ok('keeper: 倒すと鍵を落とす',K.proc.name==='daemon'&&a.G.cwd.children.some(c=>c.kind==='key'&&c.host===a.G.host.next)); }
  // --- 戦闘のヒント
  { const a=arena(4,[{species:'worm'},{species:'daemon',affix:['s']}]); a.ex('cd '+a.room); hand(a.G,['kill']); a.G.C.block=99; const h=hint2(a.g);
    ok('ヒント: セッションリーダーを先に狙う',h.includes('kill 1002')&&h.includes('セッションリーダー'),h); }
  { const a=arena(3,[{species:'bug',affix:['l']}]); a.ex('cd '+a.room); a.pr(0).hp=5; hand(a.G,['kill','kill -9']); a.G.C.block=99; const h=hint2(a.g);
    ok('ヒント: l は -9 でとどめを刺す',h.includes('kill -9 1001')&&h.includes('分裂'),h); }
  { const a=arena(3,[{species:'bug'},{species:'bug'}]); a.ex('cd '+a.room); hand(a.G,['kill','killall']); a.G.C.block=99; const h=hint2(a.g);
    ok('ヒント: 同名 2 体以上なら killall',h.includes('killall bug'),h); }
  // --- 追加カード: iptables / gdb / tee / nohup
  { const a=arena(3,[{species:'daemon'}]); a.ex('cd '+a.room); const e=a.pr(0); e.hp=e.maxhp=300; e.def=Object.assign({},e.def,{moves:[{t:'idle'}]});
    hand(a.G,['ulimit','iptables','iptables -I']); a.ex('ulimit'); let h=e.hp; a.ex('iptables'); const d1=h-e.hp; h=e.hp; a.ex('iptables -I 1001'); const d2=h-e.hp;
    ok('iptables: ブロックと同じダメージ、-I は 1.5 倍、ブロックは減らない',d1===12&&d2===18&&a.G.C.block===12,d1+' / '+d2+' / block '+a.G.C.block);
    a.ex('end'); ok('nohup なし: ブロックは次のターンに消える',a.G.C.block===0,a.G.C.block);
    hand(a.G,['nohup','ulimit','nice']); a.ex('nohup'); a.ex('ulimit'); a.ex('end'); const b1=a.G.C.block; hand(a.G,['nice']); a.ex('nice'); a.ex('end');
    ok('nohup: ブロックを持ち越して積み増せる',b1===12&&a.G.C.block===17,b1+' → '+a.G.C.block); }
  { const a=arena(3,[{species:'daemon'}]); a.ex('cd '+a.room); const e=a.pr(0); e.hp=e.maxhp=300; e.def=Object.assign({},e.def,{moves:[{t:'idle'}]});
    hand(a.G,['gdb','strace','gdb','renice','gdb','gdb -p']); const D=c=>{ const h=e.hp; a.ex(c); return h-e.hp; };
    const d0=D('gdb'); a.ex('strace'); const d1=D('gdb'); a.ex('renice'); const d2=D('gdb'), d3=D('gdb -p 1001');
    ok('gdb: 素 5、脆弱で 10×1.5、弱体も付けば 15×1.5、-p は 24×1.5',d0===5&&d1===15&&d2===22&&d3===36,[d0,d1,d2,d3].join(' / ')); }
  { const a=arena(3,[{species:'bug'},{species:'bug'}]); a.ex('cd '+a.room); const e=a.pr(0), o=a.pr(1);
    hand(a.G,['tee','strace','renice','tee','tee -a']); const r=a.ex('tee 1001');
    ok('tee: 何も付いていない相手には写すものがない',/写すものがなかった/.test(text(r))&&!(o.vulnT>0));
    a.ex('strace 1001'); a.ex('renice 1001'); a.ex('tee 1001');
    ok('tee: 脆弱と弱体を 1 ターン延ばしてほかの敵に写す',e.vulnT===3&&e.weakT===3&&o.vulnT===3&&o.weakT===3&&o.weakN===2,[e.vulnT,e.weakT,o.vulnT,o.weakT,o.weakN].join(' '));
    a.ex('tee -a 1001'); ok('tee -a: 2 ターン延ばす',e.vulnT===5&&o.vulnT===5,e.vulnT+' '+o.vulnT); }
  { const a=arena(3,[{species:'bug',affix:['l']}]); a.ex('cd '+a.room); a.pr(0).hp=3; hand(a.G,['gdb']); a.ex('gdb');
    ok('gdb でとどめを刺した l は分裂しない',a.here().length===0,a.here().length); }
  { const g=createGame(1); const m=text(g.exec('man gdb'))+text(g.exec('man nohup'));
    ok('man: gdb と nohup のページが出る',m.includes('GDB(1)')&&m.includes('-p')&&m.includes('NOHUP(1)'),m.slice(0,80)); }
  // --- タイトルの cd ~/deckd/dungeon
  { const g=createGame(7), G=g._G, cwd=G.cwd, t0=G.turns; const r=text(g.exec('cd ~/deckd/dungeon'));
    ok('cd ~/deckd/dungeon: 移動せず、ターンも進めずに README を出す',r.includes('[MISSION]')&&r.includes('# 引いたコマンドを武器に')&&G.cwd===cwd&&G.turns===t0,r.slice(0,60));
    ok('cd ~/deckd/dungeon: 1 階の README と同じ中身',JSON.stringify(G.host.root.children.find(c=>c.name==='README').lines)===JSON.stringify(createGame.gen.readmeLines('core05'))); }
  { const a=arena(3,[{species:'daemon'}]); a.ex('cd '+a.room); hand(a.G,['kill']); const cpu=a.G.C.cpu, hp=a.G.hp; a.ex('cd /home/'+createGame.gen.USER+'/deckd/dungeon/');
    ok('cd ~/deckd/dungeon: 戦闘中でも逃走にならず、CPU も使わない',!!a.G.C&&a.G.C.cpu===cpu&&a.G.hp===hp); }
  // --- 回復保証、PID、版の表示、計画の公開
  { let bad=0, pidBad=0;
    for(let s=1;s<=200;s++) for(let n=1;n<=5;n++){ const P=createGame.plan(s,n).plan; if(n>=2&&(P.budget.heal<GEN.HEAL_MIN||GEN.healOf(P)!==P.budget.heal)) bad++; if(P.procs.some(x=>x.pid<300||x.pid>9899)) pidBad++; }
    ok('回復保証: 2 階以降の計画の回復量が HEAL_MIN 以上',bad===0,bad);
    ok('敵の PID は 300〜9899',pidBad===0,pidBad); }
  { const g=createGame(12345), G=g._G;
    ok('プレイヤーの PID は 100〜299',G.pid>=100&&G.pid<=299,G.pid);
    ok('生成版の表示 (g'+GEN.GEN_VERSION+')',g.status().genVersion===GEN.GEN_VERSION&&text(g.exec('deckd')).includes('seed 12345 (g'+GEN.GEN_VERSION+')'));
    ok('createGame.plan は使われる計画と同じ',JSON.stringify(createGame.plan(12345,1).plan)===JSON.stringify(G.host.plan));
    const a=JSON.stringify(G.host.plan); g.intro(); const g2=createGame(12345); g2.intro(); g2.intro();
    ok('intro() を呼んでも計画は変わらない',JSON.stringify(createGame(12345)._G.host.plan)===a);
    const home=G.home.children[0];
    ok('起動時のホームの potion はサイズ 256',home&&home.effect==='potion'&&home.size===256,home&&home.size); }
  { const P=createGame.plan(777,3).plan, v=GEN.validatePlan(P), Q=clone(P); Q.procs[0].pid=Q.procs[1].pid; const R=clone(P); R.files=R.files.filter(f=>f.name!=='syslog');
    ok('validatePlan: 採用した計画は違反なし、壊した計画は検出する',v.length===0&&GEN.validatePlan(Q).some(x=>x.startsWith('V2'))&&GEN.validatePlan(R).some(x=>x.startsWith('V3'))); }
  // --- エンディング・事後レポート・クリア後コマンド
  { const g=createGame(2026,{immortal:true}), G=g._G;
    // 5 階まで通常どおり bot と同じ手順で進めるのではなく、5 階計画を差し込んでボス戦〜クリアを検証
    const P5=clone(createGame.plan(2026,5).plan);
    const a=start(2026,P5,{immortal:true});
    const b=a.G.host.procs.find(x=>x.def.boss);
    a.ex('cd /root'); b.hp=1; hand(a.G,['kill -9']);
    a.ex('kill -9 '+b.pid);
    ok('rootkit 撃破時は戦利品（apt install）が出ない',!a.G.C&&!a.G.reward,'reward='+a.G.reward);
    const w=a.ex('cat /root/flag.txt'), wt=text(w), rep=a.g.report();
    ok('クリア時: won / winBeats / INCIDENT REPORT が出力される',a.G.won&&a.G.over&&w.won&&Array.isArray(w.winBeats)&&JSON.stringify(w.winBeats.flat())===JSON.stringify(w.lines)&&/FLAG\{/.test(wt)&&/INCIDENT REPORT/.test(wt)&&/STYLE/.test(wt)&&/ROUTE/.test(wt)&&/FINAL ~\/bin/.test(wt),wt.slice(0,120));
    ok('report(): 5 ホスト分の経路があり末尾が core05、turns/kills の合計が一致',!!rep&&rep.floors.length===5&&rep.floors[4].name==='core05'&&rep.floors.reduce((s,f)=>s+f.turns,0)===a.G.turns&&rep.floors.reduce((s,f)=>s+f.kills,0)===a.G.kills);
    const t0=a.G.turns, d0=a.G.deck.length, cr0=a.G.cr;
    const sh=a.ex('share'), rp=a.ex('report'), dk=a.ex('deck'), hs=a.ex('history'), st=a.ex('status');
    ok('クリア後: share / report / deck / history / status が使え、ターンが進まない',!!sh.share&&sh.share.includes(rep.style)&&sh.share.includes('seed 2026')&&/INCIDENT REPORT/.test(text(rp))&&/デッキ/.test(text(dk))&&/cat \/root\/flag\.txt/.test(text(hs))&&/HP/.test(text(st))&&a.G.turns===t0&&a.G.deck.length===d0&&a.G.cr===cr0);
    const bad1=a.ex('apt upgrade kill'), bad2=a.ex('rm /NOTE.txt');
    ok('クリア後: apt upgrade や rm は弾かれる',/セッションは完了している/.test(text(bad1))&&/セッションは完了している/.test(text(bad2)));
    ok('クリア後: Tab 補完で share が補完できる',a.g.complete('sha').line==='share ');
    ok('クリア前: 死亡時（GAME OVER）は deck / share が弾かれる',(()=>{ const dg=createGame(99); dg.exec('rm -rf / --no-preserve-root'); return dg._G.over&&!dg._G.won&&/セッションは終了している/.test(text(dg.exec('deck')))&&/セッションは終了している/.test(text(dg.exec('share'))); })()); }
  { const mkWin=(setupFn)=>{
      const P5=clone(createGame.plan(3030,5).plan);
      const a=start(3030,P5);
      setupFn(a.G);
      a.G.host.procs=a.G.host.procs.filter(x=>!x.def.boss);
      a.ex('cat /root/flag.txt');
      return a.g.report().style;
    };
    const sXargs=mkWin(G=>{ G.stats.dmgTaken=10; G.stats.cmdPlays={xargs:5,top:4}; });
    const sFort=mkWin(G=>{ G.stats.dmgTaken=10; G.deck.push({id:++G.cardId,cmd:'nohup',up:false}); G.stats.cmdPlays={iptables:4,nohup:1}; G.stats.blockGained=120; });
    const sDbg=mkWin(G=>{ G.stats.dmgTaken=10; G.stats.cmdPlays={gdb:4,strace:4,renice:3}; });
    const sZero=mkWin(G=>{ G.stats.dmgTaken=0; G.kills=6; });
    ok('ビルド称号: xargs / nohup+iptables / gdb+strace / ノーダメージが正しく判定される',
       sXargs==='並列ワンライナー魔術師'&&sFort==='不落の要塞ファイアウォール'&&sDbg==='冷徹なるデバッガ解剖医'&&sZero==='無傷の絶対防衛ライン',
       [sXargs,sFort,sDbg,sZero].join(' / ')); }
  console.log('unit: '+(count-fails)+' / '+count+' ok');
  process.exit(fails?1:0);
}
