import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync, mkdirSync, realpathSync, symlinkSync, rmSync} from 'node:fs';
import {listSnapshots, SnapshotIssue} from '../src/services/snapshots';

test('snapshots reject configured public and linked folders including missing descendants',async t=>{
  const folder=mkdtempSync(join(realpathSync(tmpdir()),'tl-private-snapshots-'));
  const previous=process.env.TRACINGLIGHT_BACKUP_DIR;
  t.after(()=>{
    if(previous===undefined)delete process.env.TRACINGLIGHT_BACKUP_DIR;
    else process.env.TRACINGLIGHT_BACKUP_DIR=previous;
    rmSync(folder,{recursive:true,force:true});
  });
  const hidden=join(folder,'private');
  const link=join(folder,'mirror');
  mkdirSync(hidden);
  symlinkSync(hidden,link,process.platform==='win32'?'junction':'dir');
  process.env.TRACINGLIGHT_BACKUP_DIR=hidden;
  assert.deepEqual(await listSnapshots(),[]);
  for(const directory of [join(folder,'PUBLIC','backup'),link,join(link,'new')]){
    process.env.TRACINGLIGHT_BACKUP_DIR=directory;
    await assert.rejects(listSnapshots(),SnapshotIssue);
  }
});
