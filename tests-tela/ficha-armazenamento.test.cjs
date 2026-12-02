const {JSDOM,VirtualConsole}=require('jsdom');const fs=require('fs');
const html=fs.readFileSync(require('path').join(__dirname,'../public/index.html'),'utf8').replace(/<link[^>]*>/g,'');
const vc=new VirtualConsole();const errs=[];vc.on('jsdomError',e=>errs.push(e.message));
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://x/',virtualConsole:vc,beforeParse(w){w.matchMedia=()=>({matches:false,addEventListener(){}});w.scrollTo=()=>{};w.claude={use:async()=>({json:async()=>({})})};}});
setTimeout(()=>{const w=dom.window;
 w.eval('state.minhas=[{id:10001,nome:"Minha",ing:["1 ovo"],itens:["ovo"],passos:["Asse no forno por 20 minutos"],ref:["Jantar"],nivel:"Simples"}]');
 w.eval('biblioteca().forEach(r=>fichaDe(r))');
 const s=w.eval('JSON.stringify(state.minhas)');
 console.log(/_f/.test(s)?'FALHA ficha (_f) é gravada junto com a receita do usuário no armazenamento':'PASSA ficha não vaza para o armazenamento',s.slice(0,200));
 const lib=w.eval('JSON.stringify(biblioteca().filter(r=>!r.minha).slice(0,1))');
 // editar receita depois da ficha: ficha antiga persiste?
 w.eval('state.minhas[0].passos=["Misture e sirva cru"];state.minhas[0].equip=[]');
 console.log('ficha após editar o modo de preparo:',w.eval('JSON.stringify(fichaDe(state.minhas[0]))'));
 process.exit(0)},400);
