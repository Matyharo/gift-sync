const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const C=require('../core.js');
const row=(code,amount,currency='CZK',priority=1)=>({code,name:code,amount,currency,vat:true,priority,id:String(priority)});
const base=[row('A',2000),row('A',80,'EUR',2)], sk=[row('A',80,'EUR')];
let r=C.plan([...base,row('NEW',3000,'CZK',3)],base,'CZK','EUR');assert.equal(r.same,false);assert.equal(r.missing[0].code,'NEW');assert.equal(r.missing[0].amount,125);
assert.equal(C.plan(base,sk,'EUR','EUR').same,true);
r=C.plan([...base,row('NEW',3000,'CZK',3)],sk,'CZK','EUR');assert.equal(r.missing[0].code,'NEW');
r=C.plan([...base,row('NEW',3333,'CZK',3)],base,'CZK','EUR');assert.equal(r.same,false);assert.equal(r.unknown.length,1);assert.match(r.ambiguous[0].reason,/3333/);
r=C.plan([...base,{...row('NEW',null,'CZK',3),reason:'Neznámá cena',rawPrice:'???'}],base,'CZK','EUR');assert.equal(r.same,false);assert.equal(r.ambiguous[0].reason,'Neznámá cena');
r=C.plan(base,[...sk,{...row('X',null,null,2),reason:'Neznámá měna'}],'EUR','EUR');assert.equal(r.same,false);assert.equal(r.ambiguous[0].targetSide,true);
r=C.plan([row('A',2000),row('B',3000,'CZK',2)],[row('A',80,'EUR'),row('B',165,'EUR',2)],'CZK','EUR');assert.equal(r.changed.length,1);assert.equal(r.same,false);
const page=fs.readFileSync(require('node:path').join(__dirname,'../page.js'),'utf8');
function parse(price){const cells=['1','','KOD','Produkt','',price,''].map(textContent=>({textContent}));const n={cells,querySelector(q){return {value:q.includes('priority')?'1':'id1'}}};const table={tBodies:[{rows:[n]}],querySelectorAll(){return ['Pořadí','','Kód','','','Cena objednávky',''].map(textContent=>({textContent}))},querySelector(){return {}}};const document={querySelector(q){if(q.startsWith('table'))return table;if(q==='[name="itemsPerPage"]')return {value:'500'};return null},getElementById(){return null}};const ctx={document,location:{hostname:'depilujeme.cz',protocol:'https:',pathname:'/admin/darky-k-objednavce/'}};vm.createContext(ctx);vm.runInContext(page,ctx);const result=ctx.giftPage('read');assert.ok(!result.giftError,result.giftError);return result.rows[0]}
let p=parse('2 000,00 Kč včetně DPH 21 %');assert.equal(p.amount,2000);assert.equal(p.currency,'CZK');assert.equal(p.reason,undefined);
p=parse('125,00 € včetně DPH');assert.equal(p.amount,125);assert.equal(p.currency,'EUR');
p=parse('neznámá cena včetně DPH');assert.ok(p.reason);assert.equal(p.currency,null);
p=parse('2 000 Kč / 80 EUR včetně DPH');assert.ok(p.reason);
p=parse('2 000 Kč');assert.match(p.reason,/DPH/);
// New regression checks for 2.0.2 fixes:
assert.throws(()=>C.validateLevels({'':80}));
const snap=C.validateSnapshot({time:'2026-01-01T00:00:00.000Z',rows:[{code:'X',name:'Prod',currency:null,amount:null,vat:false,priority:1,reason:'Neznámá cena'}]});
assert.equal(snap.imported,true);assert.equal(snap.rows[0].reason,'Neznámá cena');
assert.throws(()=>C.validateSnapshot({time:'2026-01-01T00:00:00.000Z',rows:[{code:'X',name:'Prod',currency:null,amount:null,vat:false,priority:1}]}));
function parseHost(hostname,firstCol,price,emptyTable=false){
 const cells=['1','','KOD','Produkt','',price,''].map(textContent=>({textContent,colSpan:1}));
 const n=emptyTable?{cells:[{textContent:'Žádné záznamy',colSpan:7}],querySelector(){return null}}:{cells,querySelector(q){return {value:q.includes('priority')?'1':'id1'}}};
 const table={tBodies:[{rows:[n]}],querySelectorAll(){return [firstCol,'','Kód','','','Cena objednávky',''].map(textContent=>({textContent}))},querySelector(){return {}}};
 const document={querySelector(q){if(q.startsWith('table'))return table;if(q==='[name="itemsPerPage"]')return {value:'500'};return null},getElementById(){return null}};
 const ctx={document,location:{hostname,protocol:'https:',pathname:'/admin/darky-k-objednavce/'}};
 vm.createContext(ctx);vm.runInContext(page,ctx);
 return ctx.giftPage('read');
}
let skRes=parseHost('kozmetickyobchod.sk','Poradie','EUR 125,00 vrátane DPH');
assert.ok(!skRes.giftError,skRes.giftError);assert.equal(skRes.side,'sk');assert.equal(skRes.rows[0].amount,125);assert.equal(skRes.rows[0].currency,'EUR');assert.equal(skRes.rows[0].vat,true);
let emptyRes=parseHost('depilujeme.cz','Pořadí','',true);
assert.ok(!emptyRes.giftError,emptyRes.giftError);assert.equal(emptyRes.rows.length,0);
console.log('OK: 16 regresních scénářů porovnání, validace a parseru');



