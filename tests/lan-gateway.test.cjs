// All listeners are loopback-only on OS-assigned ports. No requests reach the running app.
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const request=http.request;
const bind='192.168.2.1';
const mobile='172.16.22.12';
const host=bind+':5000';
const args=['--bind',bind,'--allow',mobile,'--cert','cert.pem','--key','key.pem'];
let configuration,gatewayHandler;
before(async()=>{
  ({configuration,gatewayHandler}=await import('../services/lan/gateway.mjs'));
});

async function listen(t,fn){
  const server=http.createServer(fn);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  return server;
}

async function fixture(t,flags=[],app=(_req,res)=>res.end('ok')){
  const calls=[];
  const upstream=await listen(t,app);
  const targetPort=upstream.address().port;
  t.mock.method(http,'request',(options,callback)=>{
    // Check the actual destination before substituting the isolated upstream.
    assert.equal(options.hostname,'127.0.0.1');
    assert.equal(options.port,5000);
    calls.push(options);
    return request({...options,agent:false,port:targetPort},callback);
  });
  const handler=gatewayHandler(configuration([...args,...flags]));
  let peer=mobile;
  const gateway=await listen(t,(req,res)=>{
    Object.defineProperty(req.socket,'remoteAddress',{value:peer,configurable:true});
    handler(req,res);
  });
  async function open(path='/',headers={},body){
    const req=request({hostname:'127.0.0.1',port:gateway.address().port,agent:false,
      path,method:body===undefined?'GET':'POST',headers:{host,...headers}});
    const response=once(req,'response');
    req.end(body);
    return (await response)[0];
  }
  async function send(...params){
    const res=await open(...params);
    const chunks=[];
    for await (const chunk of res) chunks.push(chunk);
    return {status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)};
  }
  return {send,open,calls,upstream,remote:address=>{peer=address;}};
}

test('only a single private interface and individually named RFC 1918 addresses are accepted',()=>{
  const config=configuration([...args,'--allow','10.2.3.4','--allow','172.31.255.2']);
  assert.deepEqual([...config.allow],[bind,mobile,'10.2.3.4','172.31.255.2']);
  for(const ip of ['0.0.0.0','::','127.0.0.1','172.32.1.1','172.15.1.1','192.169.1.1','10.0.0.0/8','10.1.2.300']){
    assert.throws(()=>configuration(['--bind',ip,...args.slice(2)]));
    assert.throws(()=>configuration([...args,'--allow',ip]));
  }
  assert.throws(()=>configuration([...args,'--bind',bind]));
  assert.throws(()=>configuration([...args,'--device-hash','abc']));
  assert.throws(()=>configuration([...args,'--port','8080']));
});

test('IP, authority, origin and the local-only login directory are checked before forwarding',async t=>{
  const {send,remote,calls}=await fixture(t);
  remote('192.168.2.3');
  assert.equal((await send('/',{'x-forwarded-for':mobile})).status,403);
  remote(mobile);
  assert.equal((await send('/',{host:'localhost:5000'})).status,403);
  for(const origin of ['null','http://'+host,'https://'+host+'.invalid']){
    assert.equal((await send('/',{origin})).status,403);
  }
  for(const url of ['/api/auth/login','/api/auth/login/?v=1','/api/auth/%6Cogin','/api//auth/login']){
    const result=await send(url);
    assert.equal(result.status,200);
    assert.match(result.headers['cache-control'],/no-store/);
    assert.deepEqual(JSON.parse(result.body),{users:[]});
  }
  for(const path of ['//invalid/','/a/../api/auth/login','/api/auth/%256Cogin']){
    assert.equal((await send(path)).status,400);
  }
  assert.equal(calls.length,0);
  remote(bind);
  assert.equal((await send('/')).status,200);
});

test('demo mode uses the local catalog without caching or a device prompt',async t=>{
  const {send,calls,remote}=await fixture(t,['--demo-catalog'],(_req,res)=>res.end('synthetic demo catalog'));
  const res=await send('/api/auth/login');
  assert.equal(res.status,200);
  assert.equal(res.body.toString(),'synthetic demo catalog');
  assert.equal(res.headers['cache-control'],'private, no-store');
  remote('192.168.2.99');
  assert.equal((await send('/api/auth/login')).status,403);
  assert.equal(calls.length,1);
});

test('an allowed mobile connection reaches the login page without pairing or a prior cookie',async t=>{
  const {send,calls}=await fixture(t,[]);
  assert.equal((await send('/')).status,200);
  assert.equal(calls.length,1);
  assert.equal(calls[0].headers.cookie,undefined);
});

test('login POST, binary uploads, trusted headers, secure cookies and upstream errors survive the hop',async t=>{
  const {send,calls,upstream}=await fixture(t,[],async (req,res)=>{
    res.writeHead(422,{
      'Set-Cookie':['sid=synthetic; HttpOnly; Path=/','alt=demo; secure'],
      'Location':'http://127.0.0.1:5000/student',
      'Content-Type':'application/octet-stream',
    });
    req.pipe(res);
  });
  const payload=randomBytes(200000);
  const result=await send('/api/auth/login?x=1',{
    origin:'https://'+host,'x-forwarded-for':'untrusted','x-real-ip':'untrusted',
    forwarded:'untrusted','x-middleware-rewrite':'untrusted','content-type':'application/octet-stream',
  },payload);
  assert.equal(result.status,422);
  assert.ok(result.body.equals(payload));
  assert.deepEqual(result.headers['set-cookie'],['sid=synthetic; HttpOnly; Path=/; Secure','alt=demo; secure']);
  assert.equal(result.headers.location,'https://'+host+'/student');
  const {headers,path}=calls[0];
  assert.equal(path,'/api/auth/login?x=1');
  assert.equal(headers['x-forwarded-host'],host);
  assert.equal(headers['x-forwarded-proto'],'https');
  assert.equal(headers['x-forwarded-for'],mobile);
  assert.equal(headers['x-real-ip'],mobile);
  assert.equal(headers.forwarded,undefined);
  assert.equal(headers['x-middleware-rewrite'],undefined);
  await new Promise(resolve=>upstream.close(resolve));
  assert.equal((await send('/uploads/avatar/test.jpg')).status,502);
});

test('SSE delivers the first frame before completion and disconnect closes the upstream', {timeout:5000},async t=>{
  const closed=Promise.withResolvers();
  const {open}=await fixture(t,[],(_req,res)=>{
    res.on('close',closed.resolve);
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.write('data: synthetic\n\n');
  });
  const res=await open('/api/teacher/grading-jobs?stream=1');
  assert.equal(res.headers['content-type'],'text/event-stream');
  assert.equal(String((await once(res,'data'))[0]),'data: synthetic\n\n');
  res.destroy();
  await closed.promise;
});
