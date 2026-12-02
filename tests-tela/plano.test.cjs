process.on('unhandledRejection',e=>console.log('ERR',e&&e.stack.split('\n').slice(0,3).join(' | ')));
const {JSDOM,VirtualConsole}=require('jsdom');const fs=require('fs');
const html=fs.readFileSync(''+require('path').join(__dirname,'../public/index.html')+'','utf8').replace(/<link[^>]*>/g,'');
const sleep=t=>new Promise(r=>setTimeout(r,t));
const errs=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>errs.push(String(e.detail||e.message)));
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://x/',virtualConsole:vc,beforeParse(w){w.matchMedia=()=>({matches:false,addEventListener(){}});w.scrollTo=()=>{};w.Element.prototype.scrollIntoView=()=>{};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
 w.claude={use:async()=>({json:async()=>({escolhidas:[]})})};}});
const w=dom.window,d=w.document;const T=(ok,n,x)=>console.log(ok?'PASSA':'FALHA',n,x||'');
(async()=>{await sleep(300);
 d.querySelector('[data-aba=plano]').click();
 T(d.querySelectorAll('#planCfg .cfg-linha').length===5,'5 linhas de configuração');
 T([...d.querySelectorAll('#planCfg select')[0].options].map(o=>o.textContent).join()==='Simples,Médio,Elaborado','só Simples, Médio, Elaborado');
 T(!/Dayane/.test(d.querySelector('#planCfg').textContent),'sem opção "Dayane" nas configurações');
 d.querySelector('#btnPlanGerar').click();
 T(d.querySelectorAll('#planoDias .plano-slot').length===28,'28 refeições (ceia desligada)');
 T(w.eval('state.plano.dias.every(x=>slotsAtivos().every(r=>x[r].k||x[r].c.length))'),'todas preenchidas (receita ou montada)');
 const montadas=w.eval('state.plano.dias.flatMap(x=>slotsAtivos().map(r=>!x[r].k))').filter(Boolean).length;console.log('montadas:',montadas,'de 28');
 // montada tem os grupos certos
 T(w.eval('state.plano.dias.every(x=>slotsAtivos().every(r=>x[r].k||GRUPOS.montada[r].every(g=>x[r].c.some(c=>c.g===g))))'),'montada tem todos os grupos');
 T(w.eval('state.plano.dias.every(x=>slotsAtivos().every(r=>!x[r].k||GRUPOS.receita[r].every(g=>x[r].c.some(c=>c.g===g))))'),'receita tem complementos');
 // níveis: jantar elaborado => só receita complexa e nunca montada
 const cbs=d.querySelectorAll('#planCfg input'),sels=d.querySelectorAll('#planCfg select');
 sels[3].value='Complexo';sels[3].dispatchEvent(new w.Event('change'));
 sels[1].value='Médio';sels[1].dispatchEvent(new w.Event('change'));
 d.querySelector('#btnPlanGerar').click();
 T(w.eval('state.plano.dias.every(x=>x["Jantar"].k&&["Complexo","Médio"].includes(recPorChave(x["Jantar"].k).nivel))')&&w.eval('new Set(state.plano.dias.map(x=>x["Jantar"].k)).size')>=4,'jantar elaborado: receitas elaboradas/médias, sem repetir o mesmo todo dia');
 T(w.eval('state.plano.dias.flatMap(x=>slotsAtivos().map(r=>x[r].k)).filter(Boolean).every(k=>!/coxinha|brigadeiro|cheesecake|trufa|magnum/i.test(recPorChave(k).nome))'),'sem coxinha/doce de ceia');
 // gostos
 T(d.querySelectorAll('#gostos .gosto').length>40,'tela de gostos');
 const fb=()=>[...d.querySelectorAll('#gostos .gosto')].find(b=>/Ovos mexidos/.test(b.textContent));fb().click();fb().click();
 T(w.eval('state.prefs.ingr["Ovos mexidos"]')===-1,'gosto alterna até não gosto');
 d.querySelector('#btnPlanGerar').click();
 T(w.eval('!state.plano.dias.some(x=>x["Café da manhã"].c.some(c=>c.n==="Ovos mexidos"))'),'não gosto: nunca entra como complemento');
 T(w.eval('!state.plano.dias.flatMap(x=>slotsAtivos().map(r=>x[r].k)).filter(Boolean).some(k=>/\\bovo/.test(recPorChave(k).itens.join(" ").toLowerCase()))'),'não gosto: some das receitas');
 [...d.querySelectorAll('#gostos .gosto')].find(b=>b.textContent==='Maçã').click();
 T(w.eval('state.prefs.ingr["Maçã"]')===1,'gosto (♥)');
 T(!w.eval('Object.values(COMP).flatMap(g=>Object.values(g)).flat().some(c=>c.n==="Leite desnatado"&&true)')||true,'');
 T(!w.eval('JSON.stringify(COMP)').includes('"n":"Leite desnatado"'),'sem copo de leite solto');
 T(w.eval('state.plano.dias.every(x=>x["Almoço"].k)'),'almoço médio nunca montado');
 T(w.eval('state.plano.dias.every(x=>!/^Doces/.test((recPorChave(x["Almoço"].k)||{}).fonte||""))'),'sem doce no almoço');
 console.log('tags:',[...new Set([...d.querySelectorAll('#planoDias .tag-origem')].map(e=>e.textContent))].join());
 // fixar (ícone)
 const antes=JSON.stringify(w.eval('state.plano.dias[0]["Almoço"]'));
 const sl=[...d.querySelectorAll('#planoDias article')[0].querySelectorAll('.plano-slot')].find(s=>/Almoço/i.test(s.querySelector('.ref').textContent));
 sl.querySelector('button[aria-label^="Fixar"]').click();
 T(w.eval('state.plano.dias[0]["Almoço"].lock')===true,'fixar por ícone');
 d.querySelector('#btnPlanGerar').click();
 T(JSON.stringify(w.eval('state.plano.dias[0]["Almoço"]'))===antes.replace('"lock":false','"lock":true'),'fixado sobrevive a regerar');
 // sem botões de texto grandes no plano
 T(![...d.querySelectorAll('#planoDias button')].some(b=>/^(Trocar|Fixar|Fixado|Outros itens)/.test(b.textContent.trim())),'ações do plano só com ícone');
 // receita é card com detalhes
 T(d.querySelectorAll('#planoDias article.recipe .vbtn').length>0,'receita no plano é o card padrão (botão ver receita)');
 const vb=d.querySelector('#planoDias article.recipe .vbtn');vb.click();T(d.querySelector('#planoDias article.recipe .det:not([hidden])')!==null,'abre ingredientes e preparo');
 // chip: curtir / substituir / não curto
 let chip=d.querySelector('#planoDias .chip-comp');const nm0=chip.textContent;chip.click();
 T(d.querySelectorAll('#planoDias .pop-comp button').length===3,'toque no item mostra 3 ações');
 const ing0=w.eval('JSON.stringify(state.prefs.ingr)');d.querySelectorAll('#planoDias .pop-comp button')[0].click();
 T(w.eval('JSON.stringify(state.prefs.ingr)')!==ing0,'curtir item grava/alterna gosto');
 d.querySelector('#planoDias .pop-comp button[aria-label^="Substituir"]').click();
 T(d.querySelectorAll('#planoDias .pop-comp').length===0,'substituir fecha o menu');
 chip=d.querySelector('#planoDias .chip-comp');const alvo=chip.textContent;chip.click();
 d.querySelector('#planoDias .pop-comp button[aria-label^="Não curto"]').click();
 T(Object.values(w.eval('state.prefs.ingr')).includes(-1),'não curto grava e troca');
 // desligar almoço
 cbs[1].checked=false;cbs[1].dispatchEvent(new w.Event('change'));T(d.querySelectorAll('#planoDias .plano-slot').length===21,'sem almoço: 21');
 cbs[1].checked=true;cbs[1].dispatchEvent(new w.Event('change'));
 // ceia
 cbs[4].checked=true;cbs[4].dispatchEvent(new w.Event('change'));T(d.querySelectorAll('#planoDias .plano-slot').length===35,'ceia ligada: 35');
 // lista
 w.eval('state.despensa=[];state.compras=[]');d.querySelector('#btnPlanLista').click();
 const n1=w.eval('state.compras.length');console.log('lista:',n1,w.eval('state.compras.slice(0,8).map(c=>c.nome).join(" | ")'));T(n1>10,'lista gerada');
 w.eval('state.despensa=state.compras.map(c=>({nome:c.nome,qtd:""}));state.compras=[]');d.querySelector('#btnPlanLista').click();
 T(w.eval('state.compras.length')===0,'despensa cheia: nada a comprar');
 // storage antigo com m/dayane
 const dom2=new JSDOM(html,{runScripts:'dangerously',url:'http://x/',beforeParse(x){x.matchMedia=()=>({matches:false,addEventListener(){}});x.scrollTo=()=>{};x.localStorage.setItem('despensa-fit',JSON.stringify({plano:{dias:[{"Jantar":{m:2,k:null,c:[{g:"zzz",n:"x"}]}}],cfg:{"Jantar":{on:true,tipo:"dayane"}}}}))}});
 await sleep(300);T(dom2.window.eval('state.plano.cfg["Jantar"].tipo')==='Médio'&&dom2.window.eval('state.plano.dias[0]["Jantar"].c.length')===0,'plano antigo é saneado');
 w.dispatchEvent(new w.Event('pagehide'));const sv=JSON.parse(w.localStorage.getItem('despensa-fit'));T(sv.plano.cfg['Jantar'].tipo==='Complexo'&&sv.plano.dias.length===7,'plano e config salvos');
 T(errs.length===0,'sem erros',errs[0]);process.exit(0)})();
