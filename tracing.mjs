import { legacyCalls } from './src/lib/importers.ts'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

const label = value => typeof value === 'string' && /^[a-zA-Z0-9_.-]{1,48}$/.test(value)
const bounded = value => Number.isSafeInteger(value) && value >= 0 && value <= 86_400_000

export function normalize(raw) {
  if (Buffer.byteLength(raw) > 65536) throw 413
  let input
  try { input = JSON.parse(raw) } catch { /* legacy JSONL */ }
  const id = input?.run_id ?? randomUUID()
  const legacy = !input?.steps?.some?.(s => ['model','tool'].includes(s?.type))
  const steps = legacy ? legacyCalls(raw) : input.steps
  if (['.','..'].includes(id) || !label(id) || !Array.isArray(steps) || !steps.length || steps.length > 32) throw 400
  let known = 0
  const spans = steps.map(({type,name,ms,start,usdMicro,status}, index) => {
    if (!label(name) || !['model','tool'].includes(type) ||
        (!legacy && (!bounded(ms) || !bounded(start) || !['ok','error'].includes(status))) ||
        (usdMicro !== null && (!Number.isSafeInteger(usdMicro) || usdMicro < 0))) throw 400
    known += usdMicro ?? 0
    const alerts = []
    if (ms >= 500) alerts.push('slow')
    if (usdMicro >= 10000) alerts.push('cost')
    return {index,type,name,ms,start,usdMicro,status,alerts}
  })
  const elapsed = legacy ? null : Math.max(...spans.map(s => s.start+s.ms))
  for (const span of spans) if (span.alerts.length) span.lag = elapsed-span.start-span.ms
  return {id,spans,elapsed,known,cost:spans.some(s => s.usdMicro === null) ? null : known,
    errors:spans.filter(s => s.status === 'error').length, acknowledged:false}
}

export function summary(runs) {
  const times = runs.map(r=>r.elapsed).filter(t=>t!==null).sort((a,b)=>a-b)
  const n = times.length
  return {median:n ? (times[Math.floor((n-1)/2)]+times[Math.floor(n/2)])/2 : null,
    p95:n ? times[Math.ceil(.95*n)-1] : null}
}

// One recorder per task. Keep callback values and exception text out of telemetry.
export function recorder(run_id=randomUUID()) {
  const origin = performance.now()
  const steps = []
  async function call(type,name,usdMicro,operation) {
    const start = Math.round(performance.now()-origin)
    const step = {type,name,usdMicro,start,status:'ok'}
    steps.push(step)
    try { return await operation() }
    catch (error) { step.status='error'; throw error }
    finally { step.ms=Math.round(performance.now()-origin)-start }
  }
  return {call, snapshot:()=>JSON.stringify({run_id,steps})}
}

export async function support() {
  const trace = recorder('support-'+randomUUID().slice(0,8))
  const queue = await trace.call('model','triage',12000,async()=>{
    await sleep(85)
    return 'billing'
  })
  await trace.call('tool',queue+'.lookup',0,()=>sleep(670))
  return trace.snapshot()
}
