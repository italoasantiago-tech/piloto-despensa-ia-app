process.on("unhandledRejection",e=>console.log("REJEIÇÃO",e&&e.message));
const {JSDOM,VirtualConsole}=require('jsdom');const fs=require('fs');
const html=fs.readFileSync(require('path').join(__dirname,'../public/index.html'),'utf8').replace(/<link[^>]*>/g,'');
const sleep=t=>new Promise(r=>setTimeout(r,t));
const T=(ok,n,x)=>console.log(ok?'PASSA':'FALHA',n,x||'');
async function abrir(salvo){
  const errs=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>errs.push(String(e.detail&&e.detail.message||e.message)));
  const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://x/',virtualConsole:vc,beforeParse(w){w.matchMedia=()=>({matches:false,addEventListener(){}});w.scrollTo=()=>{};w.Element.prototype.scrollIntoView=()=>{};
   w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
   w.claude={use:async()=>({json:async()=>({escolhidas:[]})})};
   if(salvo!==undefined) w.localStorage.setItem('despensa-fit',salvo);}});
  await sleep(300);return {w:dom.window,d:dom.window.document,errs};
}
(async()=>{
 const casos={
  "JSON quebrado":"{{{", "null":"null", "número":"42", "lista":"[1,2]",
  "tipos errados":JSON.stringify({plano:5,prefs:{ingr:{"__proto__":1,"constructor":1,"x":"y","c:eq:Forno":"muito"},curtidas:"abc",rejeitadas:[],favoritos:{}},despensa:"abc",compras:[{nome:{}},null,5,{nome:"<img src=x onerror=alert(1)>"}],perfil:{kcal:"abc",equip:"forno"},minhas:[{id:99999,nome:"<b>x</b>",ing:5,passos:"não é lista"}]}),
  "plano torto":JSON.stringify({plano:{dias:[null,5,{"Jantar":{k:"L99999",c:[{g:"base",n:"Arroz"},null,5]}},{"Almoço":"x"}],cfg:{"Jantar":{on:"talvez",tipo:{}}}}}),
  "arrays enormes":JSON.stringify({despensa:Array.from({length:20000},(_,i)=>({nome:"item"+i})),compras:Array.from({length:20000},(_,i)=>({nome:"c"+i}))})
 };
 for(const [nome,val] of Object.entries(casos)){
  const {w,d,errs}=await abrir(val);
  try{
   d.querySelector('[data-aba=plano]').click();d.querySelector('#btnPlanGerar').click();d.querySelector('#btnPlanLista').click();
   d.querySelectorAll('#planoDias .acao').forEach((b,i)=>{ if(i%5===0) b.click(); });
   w.dispatchEvent(new w.Event('pagehide'));
   const s=w.eval('state'); 
   T(errs.length===0 && Array.isArray(s.despensa)&&Array.isArray(s.compras)&&s.despensa.length<=2000&&s.compras.length<=500&&s.plano.dias.length===7,'estado ruim: '+nome,errs[0]||('desp '+s.despensa.length+' compras '+s.compras.length));
   const xss=[...d.querySelectorAll('img[src="x"]')].length; if(nome==='tipos errados') T(xss===0,'texto com <img onerror> aparece como texto, sem executar');
  }catch(e){T(false,'estado ruim: '+nome,e.message)}
 }
 // uso errado: cliques repetidos, lista antes de montar, tudo rejeitado, tudo "não curto"
 {const {w,d,errs}=await abrir();d.querySelector('[data-aba=plano]').click();
  d.querySelector('#btnPlanLista').click();T(/Monte a semana/.test(d.querySelector('#stPlano').textContent),'lista antes de montar avisa o que fazer');
  const t0=Date.now();for(let i=0;i<30;i++)d.querySelector('#btnPlanGerar').click();T(Date.now()-t0<4000&&errs.length===0,'30 cliques seguidos em Montar a semana',(Date.now()-t0)+'ms');
  w.eval('biblioteca().forEach(r=>state.prefs.rejeitadas["L"+r.id]=Date.now())');d.querySelector('#btnPlanGerar').click();
  T(errs.length===0&&d.querySelectorAll('#planoDias .plano-slot').length>=28,'todas as receitas rejeitadas: semana ainda monta (só com complementos)',errs[0]||'');
  w.eval('state.prefs.rejeitadas={};Object.values(COMP).forEach(g=>Object.values(g).forEach(o=>o.forEach(c=>state.prefs.ingr[c.n]=-1)))');d.querySelector('#btnPlanGerar').click();
  T(errs.length===0&&d.querySelectorAll('#planoDias .plano-slot').length>=28,'"não curto" em TODOS os complementos: não quebra',errs[0]||'');
  const sem=w.eval('state.plano.dias.flatMap(x=>slotsAtivos().map(r=>x[r].c.length)).filter(n=>n===0).length');console.log('   refeições sem nenhum complemento nesse caso:',sem);
  w.eval('state.prefs.ingr={};["Airfryer","Forno","Fogão","Liquidificador","Micro-ondas"].forEach(e=>state.prefs.ingr["c:eq:"+e]=-1)');d.querySelector('#btnPlanGerar').click();
  T(errs.length===0,'"não curto" em todos os equipamentos: não quebra',errs[0]||'');
  const t1=Date.now();w.eval('for(let i=0;i<20;i++)montarSemana()');console.log('   20 montagens de semana:',Date.now()-t1,'ms');
 }
 // consistência do total: complementos sem valor
 {const {w}=await abrir();const falta=w.eval('Object.values(COMP).flatMap(g=>Object.values(g)).flat().filter(c=>!c.k).map(c=>c.n)');T(falta.length===0,'todo complemento tem calorias estimadas',falta.join());
  const dup=w.eval('(()=>{const m={};for(const [ref,g] of Object.entries(COMP)){if(ref==="Jantar")continue;for(const [gr,o] of Object.entries(g))for(const c of o){(m[c.n]=m[c.n]||new Set()).add(c.q)}}return Object.entries(m).filter(([,s])=>s.size>1).map(([n,s])=>n+": "+[...s].join(" / "))})()');
  T(dup.length===0,'mesmo item com porções diferentes entre refeições, mas uma só caloria (inconsistência)',dup.join(' | '));}
 process.exit(0)})();
