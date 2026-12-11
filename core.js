(function(root){
'use strict';
const levels={2000:80,3000:125,4000:165,5000:210,7000:290,10000:420,15000:625,20000:835};
const key=r=>JSON.stringify([r.code,r.currency,r.amount,r.vat]);
const sorted=r=>r.slice().sort((a,b)=>a.priority-b.priority);
const signature=rows=>JSON.stringify(sorted(rows).map(r=>[r.id??null,r.priority,key(r)]));
function validateLevels(l){if(!l||typeof l!=='object'||Array.isArray(l)||!Object.keys(l).length)throw Error('Zadej alespoň jednu cenovou hladinu.');const out={};const seen=new Set();for(const [a,b] of Object.entries(l)){if(!a.trim()||!Number.isFinite(+a)||+a<0||typeof b!=='number'||!Number.isFinite(b)||b<0||seen.has(b)||Object.hasOwn(out,+a))throw Error('Cenové hladiny musí být nezáporné, číselné a jednoznačné.');out[+a]=b;seen.add(b)}return out}
function plan(source,target,from,to,l=levels){
 const invalid=r=>!!r.reason||!['CZK','EUR'].includes(r.currency)||!Number.isFinite(r.amount)||r.amount<0||typeof r.vat!=='boolean';
 // Unknown currencies can affect either comparison; known currencies only affect their own route.
 const badSource=source.filter(r=>invalid(r)&&(!r.currency||r.currency===from));
 const badTarget=target.filter(r=>invalid(r)&&(!r.currency||r.currency===to));
 const a=sorted(source.filter(r=>!invalid(r)&&r.currency===from)),b=sorted(target.filter(r=>!invalid(r)&&r.currency===to));
 const map=from===to?null:from==='CZK'?validateLevels(l):Object.fromEntries(Object.entries(validateLevels(l)).map(([k,v])=>[v,+k]));
 const converted=a.map(r=>({...r,originalAmount:r.amount,amount:map?(Object.hasOwn(map,r.amount)?map[r.amount]:null):r.amount,currency:to}));
 const unknown=converted.filter(r=>r.amount===null).map(r=>({...r,reason:`Pro ${r.originalAmount} ${from} není nastavena převodní cenová hladina.`}));
 const remain=b.slice(),pairs=[],unmatched=[];
 for(const r of converted.filter(r=>r.amount!==null)){const i=remain.findIndex(t=>key(t)===key(r));if(i<0)unmatched.push(r);else pairs.push({source:r,target:remain.splice(i,1)[0]})}
 const ambiguous=[...unknown,...badSource.map(r=>({...r,reason:r.reason||'Neplatný zdrojový záznam.'})),...badTarget.map(r=>({...r,reason:r.reason||'Neplatný cílový záznam.',targetSide:true}))],missing=[],changed=[];
 for(const r of unmatched){const candidates=remain.filter(t=>t.code===r.code), uncertain=[...unknown,...badSource,...badTarget].some(t=>t.code===r.code);if(candidates.length===1&&unmatched.filter(t=>t.code===r.code).length===1&&!uncertain){const t=candidates[0];changed.push({source:r,target:t});remain.splice(remain.indexOf(t),1)}else if(candidates.length||uncertain)ambiguous.push({...r,reason:'Nelze jednoznačně spárovat více záznamů stejného kódu.'});else missing.push(r)}
 const extra=remain.filter(r=>!ambiguous.some(t=>t.code===r.code));
 const same=!ambiguous.length&&pairs.length===a.length&&pairs.length===b.length;
 const counts=new Map();for(const r of b){const k=key(r);if(!counts.has(k))counts.set(k,[]);counts.get(k).push(r)}
 return {a,b,pairs,missing,changed,extra,ambiguous,unknown,same,orderSame:same&&converted.every((r,i)=>key(r)===key(b[i])),desired:same?pairs.map(p=>p.target):[],duplicates:[...counts.values()].filter(x=>x.length>1)}
}
function validateSnapshot(s){if(!s||!Array.isArray(s.rows)||!Number.isFinite(Date.parse(s.time)))throw Error('Neplatná záloha.');if(s.rows.some(r=>{const hasReason=typeof r.reason==='string'&&r.reason.length>0;const validCur=['CZK','EUR'].includes(r.currency)||(hasReason&&r.currency===null);const validAmt=(typeof r.amount==='number'&&Number.isFinite(r.amount)&&r.amount>=0)||(hasReason&&r.amount===null);return typeof r.code!=='string'||!r.code.trim()||typeof r.name!=='string'||!validCur||!validAmt||typeof r.vat!=='boolean'||!Number.isInteger(r.priority)||r.priority<1}))throw Error('Neplatný záznam zálohy.');return {time:s.time,rows:s.rows.map(({code,name,currency,amount,vat,priority,reason,rawPrice})=>({code,name,currency,amount,vat,priority,...(typeof reason==='string'?{reason}:{}),...(typeof rawPrice==='string'?{rawPrice}:{})})),imported:true}}
root.GiftCore={levels,key,sorted,signature,plan,validateLevels,validateSnapshot};if(typeof module!=='undefined')module.exports=root.GiftCore;
})(globalThis);
