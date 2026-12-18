import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';
import { closeDb, getSqlite, initDb } from '../src/storage/database/db';
import { GET, POST } from '../src/app/api/teacher/questions/import/route';

test('OOXML import validates ownership, bounded input, invalid rows, confirmation and replay', async t => {
  const dir=mkdtempSync(join(tmpdir(),'tl-import-'));
  const prior={...process.env};
  const secret=randomBytes(32).toString('hex');
  t.after(()=>{closeDb();process.env=prior;rmSync(dir,{recursive:true,force:true});});
  Object.assign(process.env,{DATABASE_PATH:join(dir,'test.db'),TRACINGLIGHT_SQLITE_DRIVER:'sqljs',JWT_SECRET:secret});
  await initDb();
  const db=getSqlite();
  db.run(`INSERT INTO user(id,username,real_name,role) VALUES
    (1,'first','First','teacher'),(2,'second','Second','teacher'),(3,'student','Student','student');
    INSERT INTO course(id,name,teacher_id) VALUES(1,'A',1),(2,'B',2);
    INSERT INTO knowledge_point(id,course_id,name) VALUES(1,1,'A1'),(2,2,'B1');`);
  const count=()=>db.exec('SELECT count(*) FROM question')[0].values[0][0];
  const url='http://localhost/api/teacher/questions/import?course_id=1&format=';
  const req=(format:string,user=1,file?:Uint8Array,digest?:string,point=1)=>new NextRequest(url+format+'&point_id='+point,{
    method:file?'POST':'GET',body:file?new Uint8Array(file):undefined,
    headers:{...(user?{Authorization:'Bearer '+jwt.sign({userId:user,role:user===3?'student':'teacher'},secret)}:{}),
      ...(digest?{'X-Import-Preview':digest}:{})},
  });
  assert.equal((await GET(req('xlsx',0))).status,401);
  assert.equal((await GET(req('xlsx',3))).status,403);
  const files:Record<string,Uint8Array>={};
  let digest='';
  for (const type of ['xlsx','docx']) {
    const template=await GET(req(type));
    assert.equal(template.status,200);
    const file=new Uint8Array(await template.arrayBuffer());
    files[type]=file;
    const preview=await (await POST(req(type,1,file))).json();
    assert.equal(preview.invalid,0);
    assert.equal(preview.rows[0].line,2);
    digest=preview.digest;
    assert.equal(count(),0);
  }
  const file=files.docx;
  assert.equal((await POST(req('docx',2,file))).status,403);
  assert.equal((await POST(req('docx',1,file,undefined,2))).status,403);
  assert.equal((await POST(req('docx',1,new Uint8Array(2097153)))).status,413);
  assert.equal((await POST(req('docx',1,new Uint8Array(300)))).status,400);

  const samples=execFileSync('python',['-B','-c',`
import sys,io,json,base64,zipfile
sys.path.insert(0,'services/documents')
import question_import as q
def altered(mode):
    out=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(q.template('xlsx'))) as original, zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as updated:
        for name in original.namelist():
            payload=original.read(name)
            if name.endswith('sheet1.xml'):
                if mode=='formula': payload=payload.replace(b'<is>',b'<f>1</f><is>')
                if mode=='doctype': payload=b'<!DOCTYPE data>'+payload
                if mode=='bad': payload=payload.replace(b'<t>B</t>',b'<t>Z</t>')
                if mode=='mixed':
                    row=payload[payload.index(b'<row r="2"'):payload.index(b'</sheetData>')]
                    payload=payload.replace(b'</sheetData>',row.replace(b'2"',b'3"')+b'</sheetData>')
            if name=='_rels/.rels' and mode=='external':
                payload=payload.replace(b'Target=',b'TargetMode="External" Target=')
            updated.writestr(name,payload)
        if mode=='large': updated.writestr('big.xml',b'x'*8388608)
    return base64.b64encode(out.getvalue()).decode()
print(json.dumps([altered(m) for m in ['formula','doctype','external','large','mixed','bad']]))
`],{windowsHide:true,encoding:'utf8'});
  const altered=JSON.parse(samples).map((data:string)=>Buffer.from(data,'base64'));
  for (const data of altered.slice(0,4)) assert.equal((await POST(req('xlsx',1,data))).status,400);
  for (const data of altered.slice(4)) {
    const preview=await (await POST(req('xlsx',1,data))).json();
    assert.equal(preview.invalid,1);
    assert.ok(preview.rows.at(-1).issue);
    assert.equal((await POST(req('xlsx',1,data,preview.digest))).status,409);
  }
  assert.equal(count(),0);
  assert.equal((await POST(req('docx',1,file,'a'.repeat(64)))).status,409);
  const results=await Promise.all([POST(req('docx',1,file,digest)),POST(req('docx',1,file,digest))]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(count(),1);
  const preview=await (await POST(req('xlsx',1,files.xlsx))).json();
  assert.equal(preview.invalid,1);
  assert.equal(db.exec("SELECT count(*) FROM audit_log WHERE action='question_import'")[0].values[0][0],1);
});
