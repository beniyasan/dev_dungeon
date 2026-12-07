const fs=require('fs');
const html=fs.readFileSync(process.argv[2],'utf8');
const createGame=new Function(html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1]+'; return createGame;')();
const plain=l=>l.map(s=>s[0]).join('');
const P=n=>{ const a=[]; while(n&&n.parent){a.unshift(n.name);n=n.parent;} return '/'+a.join('/'); };

function bot(seed,verbose,opts){
  opts=opts||{};
  const g=createGame(seed), G=g._G; let steps=0;
  const ex=c=>{ const r=g.exec(c); if(verbose){ console.log('$ '+c); r.lines.forEach(l=>console.log('  '+plain(l))); } steps++; return r; };
  const findNode=pred=>{ let res=null; const rec=n=>{ if(res) return; if(pred(n)){res=n;return;} if(n.children) n.children.forEach(rec); }; rec(G.host.root); return res; };
  const CARD={kill:1,pkill:0,killall:2,xargs:1,nice:1,ulimit:2,renice:1,strace:1,top:0,watch:2,sudo:1,'!!':1};
  const cost=c=>c.cmd==='sudo'&&c.up?0:CARD[c.cmd];
  const lab=c=>c.cmd+(c.up?({kill:' -9',pkill:' -9',killall:' -9',xargs:' -P4',nice:' -n19',ulimit:' -u',renice:' -n19',strace:' -f',top:' -b',watch:' -n1',sudo:' -n'})[c.cmd]||'':'');
  let stuck=0, lastSig='';
  while(!G.over&&steps<4000){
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
      const incoming=all.reduce((s,p)=>{ const mv=p.def.moves[p.mi%p.def.moves.length]; return s+(mv.t==='a'?Math.max(0,mv.n+p.bonus+p.buff-(p.weakT>0?p.weakN:0))*(mv.x||1):0); },0);
      const can=C.hand.filter(c=>c.cmd!=='core'&&c.cmd!=='sudo'&&c.cmd!=='!!'&&cost(c)<=C.cpu);
      const t=vs.slice().sort((a,b)=>a.hp-b.hp)[0];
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
    if(G.reward){ const pref=['watch','sudo','killall','ulimit','strace','xargs','top','kill','nice','pkill','renice','!!']; const good=['watch','sudo','killall','ulimit','top','xargs'].find(x=>G.reward.includes(x))||(G.deck.filter(x=>x.cmd==='strace').length<2&&G.reward.includes('strace')?'strace':null); if(good&&G.deck.length<15&&!opts.noinstall){ ex('apt install '+good); continue; } else G.reward=null; }
    if(G.maint){ if(G.hp<G.maxhp*0.6) ex('sleep'); else if(G.deck.some(c=>c.cmd==='kill'&&!c.up)) ex('apt upgrade kill'); else if(G.deck.some(c=>c.cmd==='nice'&&!c.up)) ex('apt upgrade nice'); else ex('sleep'); continue; }
    if(G.hp<=G.maxhp*0.5){
      const pot=G.cwd.children.concat(G.home.children).find(c=>c.kind==='script'&&(c.effect==='potion'||c.effect==='elixir')&&!c.infected);
      if(pot){ ex('sh '+P(pot)); continue; }
    }
    const mn=G.cwd.children.find(c=>c.kind==='man'&&G.deck.some(x=>x.cmd===c.cmd&&!x.up)); if(mn){ ex('cat '+mn.name); continue; }
    const it=G.cwd!==G.home&&G.cwd.children.find(c=>c.kind==='script'&&!c.infected);
    if(it){ if(it.effect==='patch'){ ex('sh '+it.name); continue; } if(G.home.children.length<6){ ex('mv '+it.name+' ~'); continue; } }
    const ar=G.cwd.children.find(c=>c.kind==='archive'); if(ar&&G.cwd!==G.home){ ex('tar -xf '+ar.name); continue; }
    // shop
    if(G.cwd.shop&&!opts.noshop){
      const st=G.cwd.shop;
      const want=['watch','sudo','killall','ulimit','top','xargs'].map(x=>st.cards.find(c=>!c.sold&&c.cmd===x&&c.price<=G.cr)).find(Boolean);
      if(want&&G.deck.length<16){ ex('apt install '+want.cmd); continue; }
      if(G.cr>=50&&G.deck.some(c=>c.cmd==='kill'&&!c.up)){ ex('apt upgrade kill'); continue; }
      if(G.cr>=50&&G.deck.some(c=>c.cmd==='nice'&&!c.up)){ ex('apt upgrade nice'); continue; }
      const pot=st.items.find(i=>!i.sold&&i.effect==='potion'&&i.price<=G.cr); if(pot&&G.home.children.length<6){ ex('apt install potion.sh'); ex('mv potion.sh ~'); continue; }
    }
    const wl=G.cwd.children.find(c=>c.kind==='coin'); if(wl){ ex('cat '+wl.name); continue; }
    // explore every room first (fight for rewards) if healthy
    const un=G.host.rooms.find(r=>!r.visited)&&!opts.rush&&G.hp>G.maxhp*0.55&&!G.host.oom?G.host.rooms.find(r=>!r.visited):null;
    if(un){ ex('cd '+P(un)); continue; }
    if(!opts.noshop&&G.host.shop&&!G.host.shop.visited&&G.cr>=50&&G.hp>G.maxhp*0.3){ ex('cd '+P(G.host.shop)); continue; }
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
const mode=process.argv[3]||'bot';
if(mode==='one'){ console.log(bot(Number(process.argv[4]),true)); process.exit(0); }
if(mode==='bot'){
  for(const [name,opts] of [['全部屋で戦う+ショップ',{}],['全部屋で戦う・ショップなし',{noshop:true}],['鍵へ直行',{rush:true,noshop:true}]]){
    const tally={}, floors={}, causes={};
    for(let s=1;s<=300;s++){ let r; try{ r=bot(s*7919,false,opts); }catch(e){ console.log('CRASH seed',s*7919,e.stack.split('\n').slice(0,4).join('\n')); process.exit(1); }
      const k=r.res.split(':')[0]; tally[k]=(tally[k]||0)+1; floors[r.floor]=(floors[r.floor]||0)+1;
      if(k==='DEAD'){ const c=r.floor+'F '+r.res.split(':')[1]; causes[c]=(causes[c]||0)+1; }
      if(['STUCK','TIMEOUT','LOOP'].includes(k)&&tally[k]<4) console.log(r); }
    console.log(name,tally,floors,causes);
  }
}
