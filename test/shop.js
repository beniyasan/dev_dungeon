const fs=require('fs');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
const createGame=new Function(html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1]+'; return createGame;')();
const plain=l=>l.map(s=>(String(s[1]).startsWith('tip')?'['+s[0]+'] ':s[0])).join('');
const P=n=>{ const a=[]; while(n&&n.parent){a.unshift(n.name);n=n.parent;} return '/'+a.join('/'); };
const g=createGame(4242), G=g._G;
const ex=c=>{ const r=g.exec(c); console.log('$ '+c); r.lines.forEach(l=>console.log('   '+plain(l))); return r; };
// clear enemies on the way so the shop visit is quiet
G.host.procs.length=0;
ex('grep mirror /var/log/syslog'); ex('apt list'); ex('apt upgrade kill');
const sh=G.host.shop; ex('cd '+P(sh.parent)); ex('ls'); ex('cd mirror'); ex('tree');
const st=sh.shop; const cheap=st.cards.slice().sort((a,b)=>a.price-b.price)[0], dear=st.cards.slice().sort((a,b)=>b.price-a.price)[0];
ex('apt install '+dear.cmd); ex('apt install '+cheap.cmd); ex('apt install '+cheap.cmd); ex('apt install nothing');
G.cr=400; ex('apt install '+st.items[0].effect+'.sh'); ex('ls'); ex('apt upgrade kill'); ex('apt remove nice'); ex('apt remove nice'); ex('apt upgrade zzz');
console.log('TAB:',JSON.stringify(g.complete('apt install ')));
G.maint=true; ex('apt list'); ex('apt upgrade kill'); ex('status');
G.cwd.children.push({type:'file',name:'wallet.dat',parent:G.cwd,kind:'coin',amount:22,size:300}); ex('ls -l'); ex('file wallet.dat'); ex('cat wallet.dat'); ex('ls');
ex('cd /'); ex('apt install kill'); ex('apt remove kill');
