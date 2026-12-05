import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localFileStore,safeFileName,MAX_FILE_BYTES} from './chat-files.mjs';

test('attachment names cannot specify paths or control characters',()=>{
 for(const name of ['../file','..',' .. ',' . ','a/b','a\\b','a\u0000b','   '])assert.equal(safeFileName(name),null);
 assert.equal(safeFileName('Документ.xlsx'),'Документ.xlsx');
});
test('attachment access is restricted to participants and installation storage',async()=>{
 const root=await mkdtemp(join(tmpdir(),'cb-files-'));
 try{
  const a=localFileStore(join(root,'installation-a'));
  const b=localFileStore(join(root,'installation-b'));
  const bytes=Buffer.from('local test only');
  const meta=await a.save({from:'one',to:'two',name:'Документ.txt',bytes});
  assert.deepEqual((await a.get(meta.id,'two')).bytes,bytes);
  assert.deepEqual((await a.get(meta.id,'one')).bytes,bytes);
  assert.equal(await a.get(meta.id,'three'),null);
  assert.equal(await b.get(meta.id,'two'),null);
  assert.equal(await a.get('../'+meta.id,'two'),null);
  const reopened=localFileStore(join(root,'installation-a'));
  assert.deepEqual((await reopened.get(meta.id,'two')).bytes,bytes);
  await a.remove(meta.id);
  assert.equal(await a.get(meta.id,'two'),null);
  assert.deepEqual(await readdir(join(root,'installation-a')),[]);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('invalid or oversized uploads do not create files',async()=>{
 const root=await mkdtemp(join(tmpdir(),'cb-files-limit-'));
 try{
  const store=localFileStore(root);
  for(const bytes of [Buffer.alloc(0),Buffer.alloc(MAX_FILE_BYTES+1)])await assert.rejects(store.save({from:'one',to:'two',name:'a.txt',bytes}));
  await assert.rejects(store.save({from:'one',to:'two',name:'../a',bytes:Buffer.from('x')}));
  assert.deepEqual(await readdir(root),[]);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('recovery publishes recorded attachments and removes only interrupted writes',async t=>{
 const root=await mkdtemp(join(tmpdir(),'cb-files-recover-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const store=localFileStore(root);
 const payload={from:'one',to:'two',name:'test.txt',bytes:Buffer.from('local file')};
 const existing=await store.save(payload);
 await writeFile(join(root,existing.id+'.pending'),'stale marker');
 const recorded=await store.save({...payload,pending:true});
 const abandoned=await store.save({...payload,pending:true});
 assert.equal(await store.get(recorded.id,'two'),null);
 assert.equal(await store.get(abandoned.id,'two'),null);

 const reopened=localFileStore(root);
 await assert.rejects(reopened.recover(()=>{throw Error('History unavailable');}));
 assert.equal((await readdir(root)).includes(abandoned.id),true);
 await reopened.recover(()=>new Set([recorded.id]));
 assert.deepEqual((await reopened.get(recorded.id,'two')).bytes,payload.bytes);
 assert.deepEqual((await reopened.get(existing.id,'two')).bytes,payload.bytes);
 assert.equal(await reopened.get(abandoned.id,'two'),null);
 assert.deepEqual((await readdir(root)).sort(),[existing.id,existing.id+'.json',recorded.id,recorded.id+'.json'].sort());
 assert.equal(await reopened.commit(recorded.id),false);
});

