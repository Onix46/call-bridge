import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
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

