const fs=require('fs');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
const createGame=new Function(html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1]+'; return createGame;')();
const plain=l=>l.map(s=>(String(s[1]).startsWith('tip')?'['+s[0]+'] ':s[0])).join('');
const P=n=>{ const a=[]; while(n&&n.parent){a.unshift(n.name);n=n.parent;} return '/'+a.join('/'); };
const g=createGame(777), G=g._G;
const ex=c=>{ const r=g.exec(c); console.log('$ '+c); r.lines.forEach(l=>console.log('   '+plain(l))); return r; };
ex('kill 1'); ex('deck'); ex('sleep'); ex('apt upgrade kill'); ex('man kill'); ex('help');
// give test cards
const add=(cmd,up)=>G.deck.push({id:++G.cardId,cmd,up:!!up});
add('sudo'); add('!!'); add('xargs'); add('top'); add('watch'); add('killall',true); add('core'); add('pkill');
// man page in cwd
const root=G.host.root; root.children.push({type:'file',name:'kill.1',parent:root,kind:'man',cmd:'kill',size:999});
ex('ls -l'); ex('file kill.1'); ex('cat kill.1'); ex('deck');
// go to a room with enemies
const e=G.host.procs.find(p=>!p.def.boss); 
G.hp=G.maxhp=500;
ex('cd '+P(e.dir));
// force hand
const C=G.C; const all=C.hand.concat(C.draw); const want=['kill','kill','sudo','!!','xargs','top','watch','core','killall','pkill','nice'];
C.hand=[]; C.draw=[]; want.forEach(w=>{ const i=all.findIndex(c=>c.cmd===w); if(i>=0) C.hand.push(all.splice(i,1)[0]); }); C.draw=all; C.cpu=9; e.hp=e.maxhp=300;
ex('hand'); ex('ps'); ex('status');
console.log('TAB:',['k','kill ','su','apt '].map(x=>JSON.stringify(g.complete(x))).join(' '));
ex('grep x /var/log/syslog'); ex('ssh foo'); ex('kill -9 '+e.pid); ex('kill 9999'); ex('cat /proc/'+e.pid+'/status');
ex('nice | kill '+e.pid); ex('nice | kill'); ex('sudo kill'); ex('!!'); ex('xargs'); ex('top'); ex('watch'); ex('rm core'); ex('killall -9'); ex('pkill | pkill'); ex('sh ~/potion.sh');
ex('hint'); ex('hint'); ex('end'); ex('end');
G.C.cpu=0; ex('cd /'); G.C.cpu=3; ex('cd /'); ex('status');
