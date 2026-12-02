const fs=require('fs');
const html=fs.readFileSync(process.argv[2],'utf8');
const code=html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1];
const createGame=new Function(code+'; return createGame;')();
const plain=l=>l.map(s=>s[0]).join('');
function show(g,c){ const r=g.exec(c); console.log('$ '+c); r.lines.forEach(l=>console.log('  '+plain(l))); return r; }

// 1) scripted smoke test
if(process.argv[3]==='smoke'){
  const g=createGame(12345);
  g.intro().forEach(l=>console.log(plain(l)));
  ['ls','ls -la','cat README | head -n 3','pwd','tree','ls ~','ls -l ~','ps','ps aux','grep key /var/log/syslog','cat /var/log/syslog | grep -c sshd','find / -name "*.pem"','tree','ls /proc','cd /proc','sudo cd /var','kill 1','foo','rm -rf /','chmod -x ~/potion.sh','~/potion.sh','sh ~/potion.sh','status','free','df','man kill','help','echo a && echo b; echo c','ls > x','cd /var/log && ls -l','cd -','cd','file /var/log/syslog','wc -l /var/log/syslog','tail -n 2 /var/log/syslog','history | tail -n 3','ssh nowhere','exit'].forEach(c=>show(g,c));
  console.log(JSON.stringify(g.status()));
  console.log('complete:', ['c','cat RE','cd /v','cd /var/','ls ~/','kill ','ssh ','sudo k','cat /var/log/sys'].map(x=>JSON.stringify(g.complete(x))).join('\n'));
  process.exit(0);
}

// 2) bot
function bot(seed,verbose){
  const g=createGame(seed), G=g._G; let steps=0;
  const ex=c=>{ const r=g.exec(c); if(verbose){ console.log('$ '+c); r.lines.forEach(l=>console.log('  '+plain(l))); } steps++; return r; };
  const P=n=>{ const a=[]; while(n&&n.parent){a.unshift(n.name);n=n.parent;} return '/'+a.join('/'); };
  const findNode=(pred)=>{ let res=null; const rec=n=>{ if(res) return; if(pred(n)){res=n;return;} if(n.children) n.children.forEach(rec); }; rec(G.host.root); return res; };
  while(!G.over&&steps<1500){
    const here=G.host.procs.filter(x=>x.dir===G.cwd);
    // heal
    if(G.hp<=G.maxhp*0.45){
      const pot=G.cwd.children.concat(G.home.children).find(c=>c.kind==='script'&&(c.effect==='potion'||c.effect==='elixir')&&!c.infected);
      if(pot){ ex('sh '+P(pot)); continue; }
    }
    if(here.length){
      const t=here.slice().sort((a,b)=>a.hp-b.hp)[0];
      if(G.sudo>0&&(t.name==='daemon'||t.name==='oom_killer'||t.def.boss)) ex('sudo kill '+t.pid);
      else if(t.name==='zombie'||t.def.boss) ex('kill -9 '+t.pid);
      else ex('kill '+t.pid);
      continue;
    }
    // grab useful stuff here
    const tk=G.cwd.children.find(c=>c.kind==='ticket'); if(tk){ ex('cat '+tk.name); continue; }
    const it=G.cwd!==G.home&&G.cwd.children.find(c=>c.kind==='script'&&!c.infected);
    if(it){ if(it.effect==='patch'){ ex('sh '+it.name); continue; } if(G.home.children.length<6){ ex('mv '+it.name+' ~'); continue; } }
    const ar=G.cwd.children.find(c=>c.kind==='archive'); if(ar&&G.cwd!==G.home){ ex('tar -xf '+ar.name); continue; }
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
      // explore rooms for items first once
      const un=G.host.rooms.find(r=>!r.visited&&!r.locked&&G.hp>G.maxhp*0.5&&!G.host.oom);
      if(un&&boss){ ex('cd '+P(un)); continue; }
      if(boss){ const fw=G.home.children.find(c=>c.effect==='firewall'&&!c.infected); if(fw&&G.shield===0){ ex('sh ~/'+fw.name); } ex('cd /root'); if(G.cwd===boss.dir&&!G.over){ } continue; }
      ex('cat /root/flag.txt'); continue;
    }
  }
  return {res:G.won?'WIN':G.over?'DEAD:'+G.cause:'TIMEOUT',floor:G.floor,turns:G.turns,lv:G.lv,seed};
}
if(process.argv[3]==='one'){ console.log(bot(Number(process.argv[4]),true)); process.exit(0); }
const tally={}, floors={}, causes={};
for(let s=1;s<=400;s++){ let r; try{ r=bot(s*7919,false); }catch(e){ console.log('CRASH seed',s*7919,e.stack); process.exit(1); } const k=r.res.split(':')[0]; if(k==='DEAD'){ const c=r.floor+'F '+r.res.split(':')[1]; causes[c]=(causes[c]||0)+1; } tally[k]=(tally[k]||0)+1; floors[r.floor]=(floors[r.floor]||0)+1; if((k==='STUCK'||k==='TIMEOUT')&&(tally[k]<4)) console.log(r); }
console.log(tally, floors, causes);
