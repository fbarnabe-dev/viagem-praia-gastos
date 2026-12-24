
(function(){
const $=id=>document.getElementById(id);
const fmt=c=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(c/100);
const CATS={mercado:['🛒','Mercado'],bebida:['🍺','Bebidas'],carro:['🚗','Carro/Aluguel'],comida:['🍽️','Restaurante/Bar'],transporte:['⛽','Combustível/Pedágio'],hospedagem:['🏠','Hospedagem'],passeio:['🏄','Passeio/Lazer'],outros:['📦','Outros']};
function el(tag,props,...kids){const e=document.createElement(tag);for(const[k,v]of Object.entries(props||{})){if(k==='class')e.className=v;else if(k==='style')e.style.cssText=v;else if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(v===true)e.setAttribute(k,'');else if(v!==false&&v!=null)e.setAttribute(k,v)}for(const k of kids.flat())if(k!=null&&k!==false)e.append(k);return e}
function today(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function parseMoney(s){s=String(s||'').replace(/[^\d,.\-]/g,'');if(!s)return 0;if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');const n=Number(s);return isFinite(n)?Math.round(n*100):0}
function lsGet(k){try{return localStorage.getItem(k)}catch(e){return null}}
function lsSet(k,v){try{localStorage.setItem(k,v)}catch(e){}}

const S={members:[],expenses:[],payments:[],me:lsGet('praia.me.'+window.__GROUP),tab:'gastos',canWrite:true,db:null,excluded:new Set(),loaded:{m:false,e:false,p:false},armed:null,closed:false,editing:null,armedClose:false,renaming:null,isOwner:false,log:[],dupOk:false,editOrig:null,rcImg:null,rcRemove:false,rcCache:{},uid:null,trash:[],payT:null};
const canEdit=()=>S.canWrite&&!S.closed;
const name=id=>(S.members.find(m=>m.id===id)||{}).name||'(removido)';

function showErr(msg){const e=$('err');e.textContent=msg;e.style.display='block';clearTimeout(showErr.t);showErr.t=setTimeout(()=>e.style.display='none',6000)}
async function write(fn){if(!S.db)return showErr('Sem conexão com o banco de dados.');try{await fn()}catch(e){const c=e&&e.code;showErr(c==='invalid_argument'||c==='not_granted'?'Não foi possível salvar: você pode estar sem permissão (peça convite como Colaborador) ou o item foi apagado por outra pessoa.':'Não foi possível salvar ('+(c||'erro')+'). Tente de novo.')}}

/* ---------- cálculo ---------- */
function shares(e){const ids=new Set(S.members.map(m=>m.id));const part=(e.split||[]).filter(i=>ids.has(i)).sort();const amt=e.amount|0,out={};if(!part.length)return out;const base=Math.floor(amt/part.length);let rem=amt-base*part.length;for(const i of part)out[i]=base+(rem-->0?1:0);return out}
function compute(){
  const bal={},paid={},owe={};S.members.forEach(m=>{bal[m.id]=0;paid[m.id]=0;owe[m.id]=0});
  let total=0;
  for(const e of S.expenses){
    const amt=e.amount|0;total+=amt;
    if(e.paidBy in paid)paid[e.paidBy]+=amt;
    const sh=shares(e);for(const i in sh)owe[i]+=sh[i];
  }
  for(const m of S.members)bal[m.id]=paid[m.id]-owe[m.id];
  for(const p of S.payments){if(p.from in bal)bal[p.from]+=p.amount|0;if(p.to in bal)bal[p.to]-=p.amount|0}
  const cr=[],db=[];
  for(const m of S.members){if(bal[m.id]>0)cr.push([m.id,bal[m.id]]);else if(bal[m.id]<0)db.push([m.id,-bal[m.id]])}
  cr.sort((a,b)=>b[1]-a[1]);db.sort((a,b)=>b[1]-a[1]);
  const transfers=[];let i=0,j=0;
  while(i<db.length&&j<cr.length){const x=Math.min(db[i][1],cr[j][1]);if(x>0)transfers.push({from:db[i][0],to:cr[j][0],amount:x});db[i][1]-=x;cr[j][1]-=x;if(db[i][1]===0)i++;if(cr[j][1]===0)j++}
  return{bal,paid,owe,total,transfers};
}

/* ---------- render ---------- */
function render(){
  enforceMe();
  const c=compute();
  $('total').textContent=fmt(c.total);
  const ready=S.loaded.m&&S.loaded.e&&S.loaded.p;
  $('subtotal').textContent=ready?(S.expenses.length+' lançamentos · '+S.members.length+' pessoas'+(S.members.length?' · média '+fmt(Math.round(c.total/S.members.length))+' por pessoa':'')):'Carregando…';
  renderPeopleSelects();renderList(c);renderAcerto(c);renderExtrato(c);renderTrash();renderPeople();renderBanner();renderLog();applyLock();renderPaidBy();
}
function renderBanner(){
  const b=$('banner');
  if(S.loaded.m&&!S.members.length){b.hidden=false;b.textContent='Comece pela aba Pessoas: adicione todo mundo da viagem. Depois é só lançar os gastos.';return}
  if(S.closed){b.hidden=false;b.textContent='🔒 Viagem encerrada: lançamentos e acertos estão travados. Para corrigir algo, reabra na aba Acerto.';return}
  if(!S.canWrite){b.hidden=false;b.textContent='Você está em modo leitura. Para lançar gastos, o dono precisa te convidar como Colaborador.';return}
  b.hidden=true;
}
function renderPeopleSelects(){
  const sig=S.members.map(m=>m.id+m.name).join('|');
  if(renderPeopleSelects.sig===sig&&renderPeopleSelects.me===S.me)return;
  renderPeopleSelects.sig=sig;renderPeopleSelects.me=S.me;
  const meSel=$('me'),pay=$('paidby'),keepPay=pay.value;
  meSel.replaceChildren(el('option',{value:''},'— escolha —'),...S.members.map(m=>el('option',{value:m.id},m.name)));
  meSel.value=S.members.some(m=>m.id===S.me)?S.me:'';
  pay.replaceChildren(...S.members.map(m=>el('option',{value:m.id},m.name)));
  pay.value=S.members.some(m=>m.id===keepPay)?keepPay:(S.members.some(m=>m.id===S.me)?S.me:(S.members[0]||{}).id||'');
  renderPaidBy.sig=null;
  const pw=$('pixWho'),kp=pw.value;pw.replaceChildren(...S.members.map(m=>el('option',{value:m.id},m.name)));
  pw.value=S.members.some(m=>m.id===kp)?kp:(S.members.some(m=>m.id===S.me)?S.me:(S.members[0]||{}).id||'');
  const ew=$('exWho'),ke=ew.value;ew.replaceChildren(...S.members.map(m=>el('option',{value:m.id},m.name)));
  ew.value=S.members.some(m=>m.id===ke)?ke:(S.members.some(m=>m.id===S.me)?S.me:(S.members[0]||{}).id||'');
  fillPix();
  drawChips();
}
function fillPix(){$('pixKey').value=(S.members.find(m=>m.id===$('pixWho').value)||{}).pix||''}
function drawChips(){
  $('chips').replaceChildren(...S.members.map(m=>{
    const on=!S.excluded.has(m.id);
    const cb=el('input',{type:'checkbox',checked:on,onchange:ev=>{ev.target.checked?S.excluded.delete(m.id):S.excluded.add(m.id);ev.target.parentNode.classList.toggle('on',ev.target.checked)}});
    cb.checked=on;
    return el('label',{class:on?'on':''},cb,m.name)}));
}
function renderList(c){
  const box=$('list');
  if(!S.expenses.length){box.replaceChildren(el('div',{class:'empty'},S.loaded.e?'Nenhum gasto lançado ainda.':'Carregando…'));return}
  const rows=[...S.expenses].sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.createdAt||0)-(a.createdAt||0));
  box.replaceChildren(...rows.map(e=>{
    const cat=CATS[e.cat]||CATS.outros;
    const part=(e.split||[]);
    const who=part.length===S.members.length?'todos':part.map(name).join(', ');
    const d=e.date?e.date.split('-').reverse().slice(0,2).join('/'):'';
    const edit=el('button',{class:'lnk',onclick:()=>startEdit(e)},'editar');
    const canLeave=canEdit()&&!canMod(e)&&!!S.me&&part.includes(S.me)&&part.length>1;
    const leave=el('button',{class:'lnk',onclick:ev=>{const b=ev.currentTarget;
      if(S.armed==='l'+e.id){S.armed=null;write(async()=>{await S.db.doc('expenses/'+e.id).update({split:part.filter(x=>x!==S.me),editedBy:S.me,editedAt:Date.now()});await logEvent('edit','"'+(e.desc||'')+'": '+name(S.me)+' saiu da divisão')})}
      else{S.armed='l'+e.id;b.textContent='Sair da divisão?';setTimeout(()=>{if(S.armed==='l'+e.id){S.armed=null;b.textContent='não participo'}},3500)}}},'não participo');
    const del=el('button',{class:'lnk',onclick:ev=>{const b=ev.currentTarget;if(S.armed===e.id){S.armed=null;write(async()=>{await S.db.doc('expenses/'+e.id).update({deleted:true,deletedAt:Date.now(),deletedBy:S.me||null});await logEvent('delete','"'+(e.desc||'')+'" · '+fmt(e.amount|0)+' · pago por '+name(e.paidBy));showUndo(e)})}else{S.armed=e.id;b.textContent='Apagar mesmo?';setTimeout(()=>{if(S.armed===e.id){S.armed=null;b.textContent='apagar'}},3500)}}},'apagar');
    return el('div',{class:'item'},
      el('div',{class:'ic'},cat[0]),
      el('div',{class:'body'},el('div',{class:'t'},e.desc||'(sem descrição)'),
        el('div',{class:'m'},d+' · pago por '+name(e.paidBy)+(e.by&&e.by!==e.paidBy?' · lançado por '+name(e.by):'')+' · dividido: '+who+(e.editedAt?' · editado':'')),
        rcBtn(e),(canEdit()&&canMod(e))?[edit,del]:null,canLeave?leave:null),
      el('div',{class:'v'},fmt(e.amount|0)))}));
}
function renderAcerto(c){
  const bal=$('balances');
  if(!S.members.length){bal.replaceChildren(el('div',{class:'empty'},'Adicione as pessoas primeiro.'))}
  else{
    bal.replaceChildren(el('table',{},
      el('tr',{},el('th',{},'Pessoa'),el('th',{},'Pagou'),el('th',{},'Consumiu'),el('th',{},'Saldo')),
      ...S.members.map(m=>{const s=c.bal[m.id];return el('tr',{},el('td',{},m.name),el('td',{},fmt(c.paid[m.id])),el('td',{},fmt(c.owe[m.id])),el('td',{class:s>0?'pos':s<0?'neg':''},(s>0?'+':'')+fmt(s)))})),
      el('div',{class:'m',style:'margin-top:8px;font-size:12px;color:var(--mut)'},'Saldo positivo = tem a receber · negativo = deve.'));
  }
  const tr=$('transfers');
  tr.replaceChildren(...(c.transfers.length?c.transfers.map(t=>el('div',{class:'item'},
    el('div',{class:'body'},el('div',{class:'t'},name(t.from)+' → '+name(t.to)),el('div',{class:'m'},pixOf(t.to)?'Pix de '+name(t.to)+': '+pixOf(t.to):'faz um Pix/transferência de'),pixOf(t.to)?el('button',{class:'lnk',onclick:ev=>copyText(pixOf(t.to),ev.currentTarget,'copiar chave')},'copiar chave'):null),
    el('div',{class:'v'},fmt(t.amount)),
    (canEdit()&&canPay(t))?el('button',{class:'sec',onclick:()=>openPay(t)},'Já paguei'):null)):[el('div',{class:'empty'},S.expenses.length?'Tudo acertado! 🎉':'Sem pendências.')]));
  const pays=$('payments');
  const ps=[...S.payments].sort((a,b)=>(b.at||0)-(a.at||0));
  pays.replaceChildren(...(ps.length?ps.map(p=>el('div',{class:'item'},
    el('div',{class:'body'},el('div',{class:'t'},name(p.from)+' pagou '+name(p.to)),el('div',{class:'m'},new Date(p.at||0).toLocaleDateString('pt-BR'))),
    el('div',{class:'v'},fmt(p.amount|0)),
    (canEdit()&&canPay(p))?el('button',{class:'lnk',onclick:()=>write(async()=>{await S.db.doc('payments/'+p.id).delete();await logEvent('unpay',name(p.from)+' → '+name(p.to)+' · '+fmt(p.amount|0))})},'desfazer'):null)):[el('div',{class:'empty'},'Nenhum acerto registrado.')]));
  const lines=['🏖️ Gastos da viagem — total '+fmt(c.total)];
  if(S.members.length)lines.push('Média por pessoa: '+fmt(Math.round(c.total/S.members.length)),'');
  c.transfers.forEach(t=>lines.push('• '+name(t.from)+' paga '+fmt(t.amount)+' para '+name(t.to)+(pixOf(t.to)?' (Pix: '+pixOf(t.to)+')':'')));
  if(!c.transfers.length)lines.push('Tudo acertado!');
  $('summary').textContent=lines.join('\n');
  const byCat={};S.expenses.forEach(e=>{const k=CATS[e.cat]?e.cat:'outros';byCat[k]=(byCat[k]||0)+(e.amount|0)});
  const rows=Object.entries(byCat).sort((a,b)=>b[1]-a[1]);
  $('cats').replaceChildren(...(rows.length?rows.map(([k,v])=>el('div',{style:'margin:10px 0'},
    el('div',{style:'display:flex;justify-content:space-between;gap:8px;font-size:14px'},el('span',{},CATS[k][0]+' '+CATS[k][1]),el('b',{},fmt(v)+' · '+Math.round(v*100/c.total)+'%')),
    el('div',{class:'bar'},el('i',{style:'width:'+(v*100/c.total).toFixed(1)+'%'})))):[el('div',{class:'empty'},'Sem gastos.')]));
  $('closeInfo').textContent=!S.isOwner?'Só o administrador do grupo pode encerrar ou reabrir a viagem.':S.closed?'Viagem encerrada. Lançamentos e acertos estão travados.':'Quando todos tiverem acertado, encerre para travar os valores.';
  if(!S.armedClose)$('closeBtn').textContent=S.closed?'Reabrir viagem':'Encerrar viagem';
  $('closeBtn').hidden=!S.isOwner;$('admLink').hidden=S.isOwner;
}
const LOGV={add:['➕','lançou'],edit:['✏️','editou'],delete:['🗑️','apagou'],pay:['💸','registrou acerto'],unpay:['↩️','desfez acerto'],close:['🔒','encerrou a viagem'],reopen:['🔓','reabriu a viagem'],'person+':['👤','adicionou pessoa'],'person-':['👤','removeu pessoa'],rename:['👤','renomeou pessoa'],restore:['♻️','restaurou gasto'],pin:['🔒','criou o PIN de'],pinreset:['🔓','zerou o PIN de'],purge:['🗑️','apagou de vez']};
let logQ=Promise.resolve();
function logEvent(action,detail){
  return logQ=logQ.then(async()=>{
    if(!S.uid||!S.db)return;
    try{
      const ref=S.db.doc('hist/'+S.uid),snap=await ref.get();
      const entries=[...(snap.exists&&Array.isArray(snap.data().entries)?snap.data().entries:[]),{at:Date.now(),by:S.me||null,who:S.me?name(S.me):'Alguém',action,detail:(detail||'').slice(0,400)}];
      while(entries.length>1&&JSON.stringify(entries).length>200000)entries.shift();
      await ref.set({entries});
    }catch(e){}
  });
}
function renderLog(){
  const box=$('logList');
  if(!S.log.length){box.replaceChildren(el('div',{class:'empty'},'Nenhuma alteração registrada ainda.'));return}
  box.replaceChildren(...S.log.map(l=>{const v=LOGV[l.action]||['•',l.action];const d=new Date(l.at||0);
    return el('div',{class:'item'},el('div',{class:'ic'},v[0]),
      el('div',{class:'body'},el('div',{class:'t'},(l.who||'Alguém')+' '+v[1]),l.detail?el('div',{class:'m'},l.detail):null),
      el('div',{class:'m',style:'white-space:nowrap;text-align:right'},d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'}),el('br'),d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})))}));
}
function diffExp(o,n){const ch=[];if((o.desc||'')!==n.desc)ch.push('descrição "'+(o.desc||'')+'" → "'+n.desc+'"');if((o.amount|0)!==n.amount)ch.push('valor '+fmt(o.amount|0)+' → '+fmt(n.amount));if(o.paidBy!==n.paidBy)ch.push('pago por '+name(o.paidBy)+' → '+name(n.paidBy));if((o.date||'')!==n.date)ch.push('data '+(o.date||'?')+' → '+n.date);if((o.cat||'outros')!==n.cat)ch.push('categoria');if([...(o.split||[])].sort().join()!==[...n.split].sort().join())ch.push('divisão');return ch}
function findDupes(amount,date){const d0=Date.parse(date);return S.expenses.filter(e=>(e.amount|0)===amount&&Math.abs(Date.parse(e.date||date)-d0)<=2*864e5)}
function hideDup(){S.dupOk=false;$('dupBox').hidden=true}
function showDup(e){
  const d=e.date?e.date.split('-').reverse().slice(0,2).join('/'):'';
  $('dupBox').replaceChildren(
    el('div',{},'⚠️ Parece duplicado: "'+(e.desc||'')+'" de '+fmt(e.amount|0)+' em '+d+', pago por '+name(e.paidBy)+(e.by?' (lançado por '+name(e.by)+')':'')+'. Lançar mesmo assim?'),
    el('div',{style:'display:flex;gap:8px;margin-top:8px'},
      el('button',{type:'button',class:'sec',onclick:()=>{S.dupOk=true;$('dupBox').hidden=true;$('form').requestSubmit()}},'Lançar mesmo assim'),
      el('button',{type:'button',class:'sec',onclick:hideDup},'Cancelar')));
  $('dupBox').hidden=false;
}
function showUndo(e){
  const b=$('undoBar');
  b.replaceChildren(el('span',{},'Gasto apagado.'),el('button',{class:'sec',style:'background:var(--card);margin-left:8px',onclick:()=>{b.style.display='none';restoreExp(e)}},'Desfazer'));
  b.style.display='flex';clearTimeout(showUndo.t);showUndo.t=setTimeout(()=>b.style.display='none',8000);
}
function restoreExp(e){return write(async()=>{await S.db.doc('expenses/'+e.id).update({deleted:false,deletedAt:null,deletedBy:null});await logEvent('restore','"'+(e.desc||'')+'" · '+fmt(e.amount|0))})}
function purgeExp(e){return write(async()=>{await S.db.doc('expenses/'+e.id).delete();if(e.hasReceipt){try{await S.db.doc('receipts/'+e.id).delete()}catch(x){}delete S.rcCache[e.id]}await logEvent('purge','"'+(e.desc||'')+'" · '+fmt(e.amount|0))})}
function renderTrash(){
  const t=S.trash;$('trashCard').hidden=!t.length;if(!t.length)return;
  $('trashTitle').textContent='🗑️ Lixeira ('+t.length+')';
  $('trashList').replaceChildren(...t.map(e=>{
    const d=new Date(e.deletedAt||0).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'});
    const purge=el('button',{class:'lnk',onclick:ev=>{const b=ev.currentTarget;if(S.armed==='p'+e.id){S.armed=null;purgeExp(e)}else{S.armed='p'+e.id;b.textContent='Apagar de vez?';setTimeout(()=>{if(S.armed==='p'+e.id){S.armed=null;b.textContent='apagar de vez'}},3500)}}},'apagar de vez');
    return el('div',{class:'item'},el('div',{class:'ic'},(CATS[e.cat]||CATS.outros)[0]),
      el('div',{class:'body'},el('div',{class:'t'},e.desc||'(sem descrição)'),el('div',{class:'m'},'apagado'+(e.deletedBy?' por '+name(e.deletedBy):'')+' em '+d+' · pago por '+name(e.paidBy)),rcBtn(e),
        (canEdit()&&canMod(e))?[el('button',{class:'lnk',onclick:()=>restoreExp(e)},'restaurar'),purge]:null),
      el('div',{class:'v'},fmt(e.amount|0)))}));
}
function openPay(t){
  S.payT=t;$('payTitle').textContent=name(t.from)+' → '+name(t.to);
  $('payHint').textContent='Valor sugerido: '+fmt(t.amount)+'. Se pagou outro valor (parcial ou arredondado), ajuste abaixo.';
  $('payAmt').value=(t.amount/100).toFixed(2).replace('.',',');$('payModal').hidden=false;$('payAmt').focus();
}
function rcBtn(e){return e.hasReceipt?el('button',{class:'lnk',onclick:()=>viewReceipt(e.id)},'📎 comprovante'):null}
async function viewReceipt(id){
  let d=S.rcCache[id];
  if(!d){try{const snap=await S.db.doc('receipts/'+id).get();d=snap.exists&&snap.data().img;if(d)S.rcCache[id]=d}catch(e){}}
  if(!d)return showErr('Não encontrei o comprovante.');
  $('modalImg').src=d;$('modal').hidden=false;
}
async function compress(file){
  const url=URL.createObjectURL(file);
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('img'));i.src=url});
    for(const [mx,q] of [[1100,.7],[900,.6],[800,.5],[650,.45],[500,.4]]){
      const sc=Math.min(1,mx/Math.max(img.width,img.height));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*sc));c.height=Math.max(1,Math.round(img.height*sc));
      const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
      const d=c.toDataURL('image/jpeg',q);if(d.length<170000)return d;
    }
    throw new Error('big');
  }finally{URL.revokeObjectURL(url)}
}
function renderRcPrev(){
  const b=$('rcPrev');
  if(S.rcImg){b.replaceChildren(el('img',{src:S.rcImg,alt:'Prévia',style:'max-height:120px;max-width:100%;border-radius:8px;display:block'}),el('span',{class:'m',style:'font-size:12px;color:var(--mut)'},'~'+Math.round(S.rcImg.length*0.75/1024)+' KB · '),el('button',{type:'button',class:'lnk',onclick:()=>{S.rcImg=null;$('receipt').value='';renderRcPrev()}},'tirar'));return}
  if(S.editing&&S.editOrig&&S.editOrig.hasReceipt){
    b.replaceChildren(S.rcRemove?el('span',{style:'font-size:13px'},'O comprovante será removido ao salvar. '):el('span',{style:'font-size:13px'},'📎 Este gasto já tem comprovante (escolha outro arquivo para substituir). '),
      el('button',{type:'button',class:'lnk',onclick:()=>{S.rcRemove=!S.rcRemove;renderRcPrev()}},S.rcRemove?'desfazer':'remover comprovante'));return}
  b.replaceChildren();
}
function resetReceipt(){S.rcImg=null;S.rcRemove=false;$('receipt').value='';renderRcPrev()}
function renderExtrato(c){
  const who=$('exWho').value,box=$('extrato');
  if(!who){box.replaceChildren(el('div',{class:'empty'},'Adicione as pessoas primeiro.'));return}
  const rows=[];
  for(const e of S.expenses){const mine=shares(e)[who]||0,paid=e.paidBy===who?(e.amount|0):0;if(!paid&&!mine)continue;rows.push({e,paid,mine,net:paid-mine})}
  rows.sort((a,b)=>(b.e.date||'').localeCompare(a.e.date||'')||(b.e.createdAt||0)-(a.e.createdAt||0));
  const pays=S.payments.filter(p=>p.from===who||p.to===who).sort((a,b)=>(b.at||0)-(a.at||0));
  const pend=c.transfers.filter(t=>t.from===who||t.to===who);
  let acertos=0;pays.forEach(p=>{acertos+=p.from===who?(p.amount|0):-(p.amount|0)});
  const s=c.bal[who]||0;
  const money=v=>el('td',{class:v>0?'pos':v<0?'neg':''},(v>0?'+':'')+fmt(v));
  box.replaceChildren(
    el('table',{},el('tr',{},el('th',{},'Pagou'),el('th',{},'Consumiu'),el('th',{},'Acertos'),el('th',{},'Saldo')),
      el('tr',{},el('td',{},fmt(c.paid[who]||0)),el('td',{},fmt(c.owe[who]||0)),money(acertos),money(s))),
    el('div',{class:'sub3'},'Pendências'),
    ...(pend.length?pend.map(t=>el('div',{class:'item'},el('div',{class:'body'},el('div',{class:'t'},name(t.from)+' paga '+name(t.to)),pixOf(t.to)?el('div',{class:'m'},'Pix de '+name(t.to)+': '+pixOf(t.to)):null),el('div',{class:'v'},fmt(t.amount)))):[el('div',{class:'empty'},'Nada pendente.')]),
    el('div',{class:'sub3'},'Gastos em que participa ('+rows.length+')'),
    ...(rows.length?rows.map(r=>{const e=r.e,d=e.date?e.date.split('-').reverse().slice(0,2).join('/'):'';return el('div',{class:'item'},
      el('div',{class:'ic'},(CATS[e.cat]||CATS.outros)[0]),
      el('div',{class:'body'},el('div',{class:'t'},e.desc||'(sem descrição)'),el('div',{class:'m'},d+' · total '+fmt(e.amount|0)+(r.paid?' · pagou '+fmt(r.paid):'')+(r.mine?' · parte '+fmt(r.mine):'')),rcBtn(e)),
      el('div',{class:'v '+(r.net>0?'pos':r.net<0?'neg':'')},(r.net>0?'+':'')+fmt(r.net)))}):[el('div',{class:'empty'},'Nenhum gasto.')]),
    el('div',{class:'sub3'},'Acertos feitos ('+pays.length+')'),
    ...(pays.length?pays.map(p=>el('div',{class:'item'},el('div',{class:'body'},el('div',{class:'t'},name(p.from)+' pagou '+name(p.to)),el('div',{class:'m'},new Date(p.at||0).toLocaleDateString('pt-BR'))),el('div',{class:'v'},fmt(p.amount|0)))):[el('div',{class:'empty'},'Nenhum.')]));
}
function pixOf(id){return (S.members.find(m=>m.id===id)||{}).pix||''}
async function copyText(t,btn,label){try{await navigator.clipboard.writeText(t);btn.textContent='copiado ✓'}catch(e){btn.textContent='selecione e copie: '+t}setTimeout(()=>{btn.textContent=label},2500)}
function applyLock(){const w=canEdit();for(const id of['desc','amount','date','paidby','cat','addBtn','allBtn','noneBtn','pname','paddBtn','pcancel','receipt','bulk','bulkBtn'])$(id).disabled=!w;for(const id of['pixWho','pixKey','pixBtn'])$(id).disabled=!S.canWrite}
function startEdit(e){
  S.editing=e.id;S.editOrig=e;S.rcImg=null;S.rcRemove=false;$('receipt').value='';renderRcPrev();$('desc').value=e.desc||'';$('amount').value=((e.amount|0)/100).toFixed(2).replace('.',',');$('date').value=e.date||today();$('cat').value=CATS[e.cat]?e.cat:'outros';renderPaidBy();$('paidby').value=e.paidBy;
  S.excluded=new Set(S.members.filter(m=>!(e.split||[]).includes(m.id)).map(m=>m.id));drawChips();
  $('formTitle').textContent='✏️ Editando gasto';$('addBtn').textContent='Salvar alterações';$('cancelBtn').hidden=false;$('form').scrollIntoView({behavior:'smooth'});
}
function endEdit(){S.editing=null;S.editOrig=null;renderPaidBy();resetReceipt();$('desc').value='';$('amount').value='';S.excluded.clear();drawChips();$('formTitle').textContent='➕ Novo gasto';$('addBtn').textContent='Lançar gasto';$('cancelBtn').hidden=true}
function startRename(m){S.renaming=m.id;$('pname').value=m.name;$('pTitle').textContent='Renomear participante';$('paddBtn').textContent='Salvar nome';$('pcancel').hidden=false;$('pname').focus();$('pform').scrollIntoView({behavior:'smooth'})}
function endRename(){S.renaming=null;$('pname').value='';$('pTitle').textContent='Adicionar participante';$('paddBtn').textContent='Adicionar';$('pcancel').hidden=true}
function renderPeople(){
  const box=$('people');
  if(!S.members.length){box.replaceChildren(el('div',{class:'empty'},S.loaded.m?'Ninguém ainda.':'Carregando…'));return}
  box.replaceChildren(...S.members.map(m=>el('div',{class:'item'},
    el('div',{class:'body'},el('div',{class:'t'},m.name+(m.id===S.me?' (você)':'')),el('div',{class:'m'},(m.pix?'Pix: '+m.pix:'sem chave Pix')+' · '+(m.pinHash?'🔒 PIN ativo':'sem PIN'))),
    (m.id===S.me&&!m.pinHash&&S.canWrite)?el('button',{class:'lnk',onclick:()=>openPin(m,'set')},'criar PIN'):null,
    (S.isOwner&&S.canWrite&&m.pinHash)?el('button',{class:'lnk',onclick:ev=>{const b=ev.currentTarget;if(S.armed==='z'+m.id){S.armed=null;write(async()=>{await S.db.doc('members/'+m.id).update({pinHash:null,pinSalt:null});await logEvent('pinreset',m.name)})}else{S.armed='z'+m.id;b.textContent='Zerar mesmo?';setTimeout(()=>{if(S.armed==='z'+m.id){S.armed=null;b.textContent='zerar PIN'}},3500)}}},'zerar PIN'):null,
    canEdit()?el('button',{class:'lnk',onclick:()=>startRename(m)},'renomear'):null,
    canEdit()?el('button',{class:'lnk',onclick:()=>{
      const used=S.expenses.concat(S.trash).some(e=>e.paidBy===m.id||(e.split||[]).includes(m.id))||S.payments.some(p=>p.from===m.id||p.to===m.id);
      if(used)return showErr(m.name+' já tem gastos lançados e não pode ser removido(a).');
      write(async()=>{await S.db.doc('members/'+m.id).delete();await logEvent('person-',m.name)})}},'remover'):null)));
}

/* ---------- ações ---------- */
document.querySelectorAll('nav button').forEach(b=>b.addEventListener('click',()=>{
  S.tab=b.dataset.tab;
  document.querySelectorAll('nav button').forEach(x=>x.setAttribute('aria-selected',String(x===b)));
  for(const t of['gastos','acerto','pessoas','historico'])$('p-'+t).hidden=t!==S.tab;
}));
const canMod=e=>S.isOwner||(!!S.me&&(e.by===S.me||e.paidBy===S.me));
const canPay=t=>S.isOwner||(!!S.me&&(t.from===S.me||t.to===S.me));
function renderPaidBy(){
  const pay=$('paidby');
  let opts;
  if(S.isOwner)opts=S.members;
  else if(S.editing&&S.editOrig)opts=S.members.filter(m=>m.id===S.editOrig.paidBy);
  else opts=S.members.filter(m=>m.id===S.me);
  const sig=opts.map(m=>m.id+m.name).join('|')+'#'+opts.length;
  if(renderPaidBy.sig!==sig){
    const keep=pay.value;
    pay.replaceChildren(...(opts.length?opts.map(m=>el('option',{value:m.id},m.name)):[el('option',{value:''},'— escolha "Eu sou" —')]));
    pay.value=opts.some(m=>m.id===keep)?keep:((opts.find(m=>m.id===S.me)||opts[0]||{}).id||'');
    renderPaidBy.sig=sig;
  }
  pay.disabled=!canEdit()||!S.isOwner;
}
function applyMe(id){
  S.me=id||null;lsSet('praia.me.'+window.__GROUP,S.me||'');lsSet('praia.pinok.'+window.__GROUP,S.me||'');
  if(S.me){$('paidby').value=S.me;$('pixWho').value=S.me;fillPix()}
  $('me').value=S.me||'';render();
}
function enforceMe(){
  if(!S.loaded.m||!S.me)return;
  const m=S.members.find(x=>x.id===S.me);
  if(!m||(m.pinHash&&lsGet('praia.pinok.'+window.__GROUP)!==S.me)){S.me=null;lsSet('praia.me.'+window.__GROUP,'')}
}
$('me').addEventListener('change',e=>{
  const id=e.target.value||null;
  if(!id){applyMe(null);return}
  const m=S.members.find(x=>x.id===id);if(!m)return;
  if(lsGet('praia.pinok.'+window.__GROUP)===id){applyMe(id);return}
  openPin(m,m.pinHash?'verify':'set');
});
function openPin(m,mode){
  S.pin={id:m.id,mode};
  $('pinTitle').textContent=mode==='set'?'Crie um PIN para '+m.name:'PIN de '+m.name;
  $('pinHint').textContent=mode==='set'?'Quatro números. Você vai usá-lo para entrar com este nome em outros aparelhos. Se esquecer, o administrador pode zerar.':'Digite o PIN para entrar com este nome.';
  $('pin2wrap').hidden=mode!=='set';$('pin1').value='';$('pin2').value='';$('pinModal').hidden=false;$('pin1').focus();
}
function closePin(){$('pinModal').hidden=true;S.pin=null;$('me').value=S.me||''}
$('pinCancel').addEventListener('click',closePin);
$('pinOk').addEventListener('click',async()=>{
  const p=S.pin;if(!p)return;const m=S.members.find(x=>x.id===p.id);if(!m)return closePin();
  const pin=$('pin1').value;
  if(!/^\d{4}$/.test(pin))return showErr('O PIN tem 4 números.');
  const H=(salt)=>window.__praia.sha([salt,window.__GROUP,m.id,pin].join('|'));
  if(p.mode==='set'){
    if(pin!==$('pin2').value)return showErr('Os dois PINs não são iguais.');
    const salt=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>x.toString(16).padStart(2,'0')).join('');
    const hash=await H(salt);
    await write(async()=>{await S.db.doc('members/'+m.id).update({pinSalt:salt,pinHash:hash})});
    S.pin=null;$('pinModal').hidden=true;applyMe(m.id);logEvent('pin',m.name);
  }else{
    if((await H(m.pinSalt))!==m.pinHash){$('pin1').value='';$('pin1').focus();return showErr('PIN incorreto.')}
    S.pin=null;$('pinModal').hidden=true;applyMe(m.id);
  }
});
$('pixWho').addEventListener('change',fillPix);
$('cancelBtn').addEventListener('click',endEdit);
function openAdm(){$('admPw').value='';$('admModal').hidden=false;$('admPw').focus()}
$('admLink').addEventListener('click',openAdm);
$('admCancel').addEventListener('click',()=>{$('admModal').hidden=true});
$('admOk').addEventListener('click',async()=>{
  const ok=await window.__praia.unlockAdmin($('admPw').value);
  if(!ok){$('admPw').value='';$('admPw').focus();return showErr('Senha incorreta.')}
  S.isOwner=true;$('admModal').hidden=true;render();
});
$('grpLink').textContent=location.origin+location.pathname+'#'+window.__GROUP;
$('copyLink').addEventListener('click',ev=>copyText($('grpLink').textContent,ev.currentTarget,'Copiar link'));
$('bulkform').addEventListener('submit',async ev=>{
  ev.preventDefault();if(!canEdit())return;
  const names=$('bulk').value.split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean);
  const have=new Set(S.members.map(m=>m.name.toLowerCase()));const add=[];
  for(const n of names){if(!have.has(n.toLowerCase())){have.add(n.toLowerCase());add.push(n.slice(0,30))}}
  if(!add.length)return showErr('Nenhum nome novo para adicionar.');
  await write(async()=>{let t=Date.now();for(const n of add){await S.db.collection('members').add({name:n,createdAt:t++});await logEvent('person+',n)}$('bulk').value=''});
});
window.addEventListener('praia-error',ev=>{const c=ev.detail&&ev.detail.code;showErr('Não foi possível salvar ('+(c||'erro')+'). Confira a conexão e tente de novo.')});
function netUpd(){$('offBar').style.display=navigator.onLine?'none':'block'}
window.addEventListener('online',netUpd);window.addEventListener('offline',netUpd);netUpd();
$('payCancel').addEventListener('click',()=>{$('payModal').hidden=true;S.payT=null});
$('payModal').addEventListener('click',e=>{if(e.target.id==='payModal')$('payCancel').click()});
$('payOk').addEventListener('click',async()=>{
  const t=S.payT;if(!t||!canEdit())return;
  const amt=parseMoney($('payAmt').value);
  if(amt<=0)return showErr('Informe um valor maior que zero.');
  const btn=$('payOk');btn.disabled=true;
  await write(async()=>{
    await S.db.collection('payments').add({from:t.from,to:t.to,amount:amt,at:Date.now()});
    await logEvent('pay',name(t.from)+' → '+name(t.to)+' · '+fmt(amt)+(amt!==t.amount?' (sugerido '+fmt(t.amount)+')':''));
    $('payModal').hidden=true;S.payT=null;
  });
  btn.disabled=false;
});
$('pcancel').addEventListener('click',endRename);
$('exWho').addEventListener('change',render);
$('modalClose').addEventListener('click',()=>{$('modal').hidden=true;$('modalImg').removeAttribute('src')});
$('modal').addEventListener('click',e=>{if(e.target.id==='modal')$('modalClose').click()});
$('receipt').addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0];if(!f)return;
  try{S.rcImg=await compress(f);S.rcRemove=false}catch(x){S.rcImg=null;$('receipt').value='';showErr('Não consegui ler essa imagem. Tente um print ou uma foto em JPEG/PNG.')}
  renderRcPrev();
});
for(const id of['desc','amount','date','paidby'])$(id).addEventListener('input',hideDup);
$('pixform').addEventListener('submit',async ev=>{ev.preventDefault();const id=$('pixWho').value;if(!id)return;await write(()=>S.db.doc('members/'+id).update({pix:$('pixKey').value.trim()}))});
$('closeBtn').addEventListener('click',()=>{
  if(!S.isOwner){openAdm();return}
  const b=$('closeBtn');
  if(!S.armedClose){S.armedClose=true;b.textContent='Toque de novo para confirmar';setTimeout(()=>{S.armedClose=false;render()},3500);return}
  S.armedClose=false;write(async()=>{const was=S.closed;await window.__praia.setTrip(!was,S.me||null);await logEvent(was?'reopen':'close','')});
});
$('allBtn').addEventListener('click',()=>{S.excluded.clear();drawChips()});
$('noneBtn').addEventListener('click',()=>{S.members.forEach(m=>S.excluded.add(m.id));drawChips()});
$('form').addEventListener('submit',async ev=>{
  ev.preventDefault();
  if(!canEdit())return;
  const desc=$('desc').value.trim(),amount=parseMoney($('amount').value),paidBy=$('paidby').value;
  const split=S.members.filter(m=>!S.excluded.has(m.id)).map(m=>m.id);
  if(!S.members.length)return showErr('Adicione os participantes na aba Pessoas.');
  if(!desc)return showErr('Descreva o gasto.');
  if(amount<=0)return showErr('Informe um valor maior que zero.');
  if(!S.isOwner){
    if(!S.me)return showErr('Escolha o seu nome em "Eu sou", no topo, antes de lançar.');
    if(S.editing?paidBy!==(S.editOrig||{}).paidBy:paidBy!==S.me)return showErr('Você só pode lançar gastos que você mesmo pagou. Para lançar por outra pessoa, peça ao administrador.');
  }
  if(!paidBy)return showErr('Diga quem pagou.');
  if(!split.length)return showErr('Escolha pelo menos uma pessoa para dividir.');
  const dateV=$('date').value||today();
  if(!S.editing&&!S.dupOk){const dup=findDupes(amount,dateV);if(dup.length){showDup(dup[0]);return}}
  const btn=$('addBtn');btn.disabled=true;
  await write(async()=>{
    const cat=$('cat').value,date=$('date').value||today();
    if(S.editing){
      const orig=S.editOrig,id=S.editing,img=S.rcImg,rm=S.rcRemove;
      const upd={desc,amount,paidBy,split,cat,date,editedBy:S.me||null,editedAt:Date.now()};
      if(img){await S.db.doc('receipts/'+id).set({img,at:Date.now(),by:S.me||null});S.rcCache[id]=img;upd.hasReceipt=true}
      else if(rm&&orig&&orig.hasReceipt){await S.db.doc('receipts/'+id).delete();delete S.rcCache[id];upd.hasReceipt=false}
      await S.db.doc('expenses/'+id).update(upd);
      const ch=orig?diffExp(orig,{desc,amount,paidBy,split,cat,date}):[];
      if(img)ch.push('comprovante '+(orig&&orig.hasReceipt?'trocado':'adicionado'));else if(upd.hasReceipt===false)ch.push('comprovante removido');
      endEdit();if(ch.length)await logEvent('edit','"'+desc+'": '+ch.join('; '));return}
    const ref=S.db.collection('expenses').doc(),img=S.rcImg;
    if(img){await S.db.doc('receipts/'+ref.id).set({img,at:Date.now(),by:S.me||null});S.rcCache[ref.id]=img}
    await ref.set({desc,amount,paidBy,split,cat,date,createdAt:Date.now(),by:S.me||null,hasReceipt:!!img});
    S.dupOk=false;await logEvent('add','"'+desc+'" · '+fmt(amount)+' · pago por '+name(paidBy)+(img?' · com comprovante':''));
    $('desc').value='';$('amount').value='';S.excluded.clear();drawChips();resetReceipt();$('desc').focus();
  });
  btn.disabled=false;
});
$('pform').addEventListener('submit',async ev=>{
  ev.preventDefault();
  const n=$('pname').value.trim();if(!n)return;
  if(S.renaming){
    const id=S.renaming,old=name(id);
    if(S.members.some(m=>m.id!==id&&m.name.toLowerCase()===n.toLowerCase()))return showErr('Esse nome já existe.');
    if(n===old){endRename();return}
    await write(async()=>{await S.db.doc('members/'+id).update({name:n});endRename();await logEvent('rename',old+' → '+n)});
    return;
  }
  if(S.members.some(m=>m.name.toLowerCase()===n.toLowerCase()))return showErr('Esse nome já existe.');
  await write(async()=>{const r=await S.db.collection('members').add({name:n,createdAt:Date.now()});await logEvent('person+',n);$('pname').value='';if(!S.me){S.me=r.id;lsSet('praia.me.'+window.__GROUP,r.id);renderPeopleSelects.sig=null;render()}});
});
$('copyBtn').addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText($('summary').textContent);$('copyBtn').textContent='Copiado ✓'}catch(e){$('copyBtn').textContent='Selecione o texto acima e copie'}
  setTimeout(()=>$('copyBtn').textContent='Copiar resumo',2500);
});

/* ---------- dados ---------- */
$('date').value=today();
function setWritable(w){S.canWrite=w;applyLock()}
(async()=>{
  const timer=setTimeout(()=>{if(!(S.loaded.m&&S.loaded.e&&S.loaded.p))$('subtotal').textContent='Não consegui carregar os dados ainda. Verifique a conexão.'},10000);
  let db=null;try{db=await claude.use('db')}catch(e){}
  if(!db){clearTimeout(timer);$('subtotal').textContent='Entre na sua conta Claude para abrir e lançar gastos.';setWritable(false);return}
  S.db=db;
  try{const u=await claude.use('user');const can=await u?.can('data.write');if(can===false)setWritable(false);S.isOwner=!!(await u?.isOwner());S.uid=(await u?.id())||null}catch(e){}
  const sub=(col,key,flag)=>db.collection(col).onSnapshot(snap=>{
    S[key]=snap.docs.map(d=>({id:d.id,...d.data()}));
    if(key==='expenses'){S.trash=S.expenses.filter(e=>e.deleted).sort((a,b)=>(b.deletedAt||0)-(a.deletedAt||0));S.expenses=S.expenses.filter(e=>!e.deleted)}
    if(key==='members')S.members.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
    if(!snap.metadata.fromCache)clearTimeout(timer);
    S.loaded[flag]=true;render();
  },e=>{showErr('Erro ao ler '+col+' ('+(e&&e.code)+')')});
  db.doc('meta/trip').onSnapshot(snap=>{S.closed=!!(snap.exists&&snap.data().closed);render()},e=>{});
  db.collection('hist').onSnapshot(snap=>{
    const all=[];
    snap.docs.forEach(d=>{const x=d.data()||{};(Array.isArray(x.entries)?x.entries:[]).forEach((en,i)=>all.push({...en,id:d.id+'-'+i}))});
    all.sort((a,b)=>(b.at||0)-(a.at||0));S.log=all.slice(0,300);render();
  },e=>{});
  sub('members','members','m');sub('expenses','expenses','e');sub('payments','payments','p');
})();
render();
})();
