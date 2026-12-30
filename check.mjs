import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { consoleServer } from './server.mjs'
import { recorder,normalize } from './tracing.mjs'

const port=Number(process.env.PORT || 22000)
const {server,issue}=consoleServer(port)
const a=issue(), b=issue()
server.listen(port,'127.0.0.1')
await once(server,'listening')
const fixture=name=>readFileSync(new URL(name,import.meta.url),'utf8')
async function api(key,path,status,body) {
  const response=await fetch('http://127.0.0.1:'+port+path,{
    method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+key},body})
  assert.equal(response.status,status,path+' got '+response.status+' expected '+status)
  return response.json()
}
try {
  const upload=fixture('example.json')
  await api('','/runs',401,upload)
  await api(a,'/runs',413,'x'.repeat(65537))
  await api(a,'/runs',400,'{')
  await api(a,'/runs',400,upload.replace('16800','-1'))
  await api(a,'/runs',400,upload.replace('16800','"unknown"'))
  await api(a,'/runs',429,upload.replace('16800','1000001'))
  const ticket=await api(a,'/runs',201,upload)
  assert.deepEqual([ticket.cost,ticket.elapsed,ticket.errors],[16800,1199,1])
  await api(a,'/runs',409,upload)
  for(const path of ['/runs/ticket-041','/runs/ticket-041/ack'])
    await api(b,path,404,path.endsWith('ack')?'':undefined)
  assert.deepEqual((await api(b,'/runs',200)).runs,[])
  assert.equal((await api(a,'/runs/ticket-041',200)).acknowledged,false)
  await api(a,'/runs/ticket-041/ack',200,'')
  assert.equal((await api(a,'/runs/ticket-041',200)).acknowledged,true)
  for(let i=0;i<64;i++)await api(b,'/runs',201,upload.replace('ticket-041','t'+i).replace('16800','0'))
  await api(b,'/runs',429,upload)
  await api(a,'/runs',429,upload.replace('ticket-041','limit').replace('16800','990000'))
  const trace=recorder()
  await assert.rejects(trace.call('tool','retry',2300,async()=>{throw Error('private marker')}))
  assert.equal(normalize(trace.snapshot()).errors,1)
  assert.equal(normalize(trace.snapshot()).cost,2300)
  assert(!trace.snapshot().includes('private marker'))
  for(const raw of ['{"steps":[{"type":"tool_call","tool":"lookup"}]}',
    '{"messages":[{"role":"assistant","content":"private marker"}]}',
    '{"event":"tool_call","data":{"name":"lookup"}}']){
    const legacy=await api(a,'/runs',201,raw)
    assert.equal(legacy.cost,null)
    assert.equal(legacy.elapsed,null)
    assert(!JSON.stringify(legacy).includes('private marker'))
  }
  const turn=normalize(JSON.stringify({messages:[{role:'assistant',content:null,
    tool_calls:[{function:{name:'lookup'}}]}]}))
  assert.deepEqual(turn.spans.map(s=>s.type),['model','tool'])
  const old=normalize(JSON.stringify({started_at:'2026-01-01T00:00:00Z',steps:[
    {type:'message',actor:'assistant',ts:'2026-01-01T00:00:00.100Z'},
    {type:'tool_call',tool:'refund',ts:'2026-01-01T00:00:00.250Z'}]}))
  assert.deepEqual(old.spans.map(s=>s.start),[100,250])
  assert.equal(old.elapsed,null)
  const live=await api(a,'/demo',201,'')
  assert.deepEqual(live.spans.map(s=>s.type),['model','tool'])
  assert(live.spans[1].alerts.includes('slow'))
  console.log('PASS controls, legacy imports, live callbacks',live.spans.map(s=>s.ms),live.elapsed,live.cost)
  const c=issue()
  let hits=0, expected=0, predicted=0, errors=0, count=0
  const delays=[]
  for(const [run_id,m,t,price,fee,failed,truth] of JSON.parse(fixture('cases.json'))){
    const run=await api(c,'/runs',201,JSON.stringify({run_id,steps:[
      {type:'model',name:'triage',start:0,ms:m,usdMicro:price,status:'ok'},
      {type:'tool',name:'lookup',start:m,ms:t,usdMicro:fee,status:failed?'error':'ok'}]}))
    const found=run.spans.filter(s=>s.alerts.length)
    expected+=truth.length
    predicted+=found.length
    hits+=found.filter(s=>truth.includes(s.name)).length
    delays.push(...found.map(s=>s.lag))
    errors+=run.errors
    count+=run.spans.length
    assert.equal(run.cost,price===null?null:price+fee)
    assert.equal(run.elapsed,m+t)
    assert.equal(run.errors,Number(failed))
    assert.deepEqual(found.map(s=>s.name),truth)
    console.log(run_id,run.elapsed,run.cost,found.map(s=>s.name),run.errors)
  }
  const {runs,median,p95}=await api(c,'/runs',200)
  console.log({tasks:runs.length,count,hits,expected,predicted,errors,median,p95,delays})
  assert.deepEqual([runs.length,count,hits,expected,predicted,errors,median,p95],[8,16,6,6,6,2,240,1080])
} finally { server.close() }
