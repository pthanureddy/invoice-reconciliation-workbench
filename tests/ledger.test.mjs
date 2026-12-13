import test from 'node:test';
import assert from 'node:assert/strict';
import {ledger, Invalid, Conflict} from '../dist/ledger.js';
import {server} from '../dist/server.js';
import {once} from 'node:events';

const invoice = {market:'FR',supplier:'A',number:'101',reference:'PO-12345',
  lines:[{net:1000,rate:2000}],total:1200};
function check(name, run) {
  test(name, t => {
    const book = ledger();
    t.after(() => book.close());
    return run(book,t);
  });
}
check('round half cents on each line', b => {
  const [r] = b.importBatch([{...invoice,lines:Array(2).fill({net:5,rate:1000}),total:12}]);
  assert.deepEqual(r.issues, []);
});
check('market selects buyer reference', b => {
  const rows = b.importBatch([invoice,{...invoice,market:'DE'}]);
  assert.deepEqual(rows.map(r=>r.issues.length),[0,1]);
});
check('mixed rates and exempt lines', b => {
  assert.equal(b.importBatch([{...invoice,lines:[...invoice.lines,{net:25,rate:0}]}])[0].expected,1225);
});
check('reordered JSON keys replay once', b => {
  const rows = b.importBatch([invoice,{number:'101',...invoice}]);
  assert.equal(rows[1].replay,true);
  assert.equal(b.report()[0].invoices,1);
});
check('conflict rolls back earlier insert', b => {
  b.importBatch([invoice]);
  assert.throws(()=>b.importBatch([{...invoice,number:'9'},{...invoice,total:1}]),Conflict);
  assert.equal(b.report()[0].invoices,1);
});
check('opposite errors do not cancel', b => {
  b.importBatch([{...invoice,total:1199},{...invoice,number:'2',total:1201}]);
  const r = b.report()[0];
  assert.equal(r.discrepancy,2);
  assert.equal(r.exceptions,2);
});
for (const [field,value] of Object.entries({lines:[],market:'XX',number:'',total:0.5,supplier:null,reference:42})) {
  check('rollback invalid '+field,b=>{
    assert.throws(()=>b.importBatch([invoice,{...invoice,[field]:value}]),Invalid);
    assert.deepEqual(b.report(),[]);
  });
}
check('HTTP import, report, error responses and static files',async (b,t)=>{
  const app = server(b).listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>app.close());
  const url = 'http://127.0.0.1:'+app.address().port;
  const send = body => fetch(url+'/import',{method:'POST',body,headers:{'Content-Type':'application/json'}});
  for(const path of ['/','/app.js','/style.css']) assert.equal((await fetch(url+path)).status,200);
  assert.equal((await send('{')).status,400);
  assert.equal((await send('[]')).status,422);
  assert.equal((await send(JSON.stringify([invoice]))).status,200);
  assert.equal((await send(JSON.stringify([{...invoice,total:0}]))).status,409);
  assert.equal((await (await fetch(url+'/report')).json())[0].expected,1200);
});
