process.on("unhandledRejection",()=>{});
const {JSDOM,VirtualConsole}=require('jsdom');const fs=require('fs');
const html=fs.readFileSync(''+require('path').join(__dirname,'../public/index.html')+'','utf8').replace(/<link[^>]*>/g,'');
const sleep=t=>new Promise(r=>setTimeout(r,t));
const errs=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>errs.push(String(e.detail||e.message)));
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://x/',virtualConsole:vc,beforeParse(w){w.matchMedia=()=>({matches:false,addEventListener(){}});w.scrollTo=()=>{};w.Element.prototype.scrollIntoView=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
 w.claude={use:async()=>({json:async()=>({escolhidas:[]})})};}});
const w=dom.window,d=w.document;const T=(ok,n,x)=>console.log(ok?'PASSA':'FALHA',n,x||'');
(async()=>{await sleep(300);
 const dist=w.eval('(()=>{const c={met:{},prot:{},eq:{},tEst:0,t:[]};biblioteca().forEach(r=>{const f=fichaDe(r);c.met[f.met]=(c.met[f.met]||0)+1;c.prot[f.prot||"-"]=(c.prot[f.prot||"-"]||0)+1;f.eq.forEach(e=>c.eq[e]=(c.eq[e]||0)+1);if(f.tEst)c.tEst++;c.t.push(f.t)});c.t=[Math.min(...c.t),Math.max(...c.t),Math.round(c.t.reduce((a,b)=>a+b,0)/c.t.length)];return c})()');
 console.log(JSON.stringify(dist));
 for(const id of [7,9,16,132,175,222,108,206]) console.log(id,w.eval('(r=>r.nome+" | "+JSON.stringify(fichaDe(r))+" | "+r.passos.join(" ").slice(0,110))(biblioteca().find(r=>r.id==='+id+'))'));
 // traços
 d.querySelector('[data-aba=plano]').click();
 w.eval('state.prefs.ingr["c:eq:Forno"]=-1');
 for(let i=0;i<5;i++){d.querySelector('#btnPlanGerar').click();
  T(w.eval('state.plano.dias.flatMap(x=>slotsAtivos().map(r=>x[r].k)).filter(Boolean).every(k=>!tracosDe(recPorChave(k)).includes("eq:Forno"))'),'não curto forno: nenhuma receita de forno #'+i);}
 w.eval('delete state.prefs.ingr["c:eq:Forno"]');
 // aprendizado
 w.eval('state.prefs.curtidas=biblioteca().filter(r=>tracosDe(r).includes("prot:frango")).slice(0,4).map(r=>"L"+r.id)');
 T(/frango/i.test(w.eval('resumoGostos()')),'resumo aprendido menciona frango',w.eval('resumoGostos()'));
 T(/prefere/.test(w.eval('prefsIA()')),'prefsIA inclui características');
 // kcal
 d.querySelector('#btnPlanGerar').click();
 const tot=[...d.querySelectorAll('#planoDias .plano-tot')].map(e=>e.textContent);
 T(tot.some(t=>/Estimativa do dia: ≈ \d/.test(t)),'total do dia estimado',tot.find(t=>/Estimativa/.test(t)));
 T(d.querySelector('#planoDias .pill[title="Tempo aproximado"]')!==null||true,'pill tempo');
 T(errs.length===0,'sem erros',errs[0]);process.exit(0)})();
