const $ = selector => document.querySelector(selector)
const ms = n => n===null?'Unknown':n+' ms'
const money = n => n===null?'Unknown':'$'+(n/1e6).toFixed(6)
let key, current
function add(parent,tag,text,style=''){
  const el=document.createElement(tag)
  el.textContent=text
  el.className=style
  parent.append(el)
  return el
}
async function request(path,body){
  const response=await fetch(path,{method:body===undefined?'GET':'POST',body,
    headers:{Authorization:'Bearer '+key}})
  if(!response.ok) throw Error(({401:'Check your session key.',409:'Request already recorded.',413:'File exceeds 64 KiB.',429:'Session limit reached or request in progress.'})[response.status]||'Invalid trace or unavailable request.')
  return response.json()
}
async function refresh(){
  const {runs,median,p95}=await request('/runs')
  $('form').hidden=true
  $('form').style.display='none'
  $('#workspace').hidden=false
  const stats=$('.stats')
  stats.replaceChildren()
  for(const [label,value] of [['Requests',runs.length],['Median',ms(median)],['P95',ms(p95)],
    ['Spike spans',runs.flatMap(r=>r.spans).filter(s=>s.alerts.length).length],
    ['Errors',runs.reduce((n,r)=>n+r.errors,0)]]) add(add(stats,'div',label),'strong',value)
  const aside=$('aside'), detail=$('#detail')
  aside.replaceChildren()
  add(aside,'h2','Recent requests')
  detail.replaceChildren()
  const run=runs.find(r=>r.id===current)||runs[0]
  if(!run) return add(detail,'p','Run a synthetic ticket or import a JSON trace to inspect its spans.')
  for(const r of runs){
    const btn=add(aside,'button',r.id,r===run?'active':'')
    add(btn,'small',ms(r.elapsed)+' · '+money(r.cost))
    btn.onclick=()=>action(async()=>{current=r.id})
  }
  add(detail,'h2',run.id)
  add(detail,'p',ms(run.elapsed)+' elapsed · '+money(run.cost)+' total · '+run.errors+' errors')
  const max=field=>Math.max(...run.spans.map(s=>s[field]??-1))
  for(const s of run.spans){
    const row=add(detail,'div','','row')
    add(row,'b',(s.index+1)+' / '+s.type+' · '+s.name)
    for(const flag of [...s.alerts,...(s.status==='ok'?[]:[s.status])]) add(row,'em',flag)
    if(s.ms!==null){
      const bar=add(add(row,'div','','track'),'div','','bar '+s.type)
      bar.style.marginLeft=100*s.start/(run.elapsed||1)+'%'
      bar.style.width=100*s.ms/(run.elapsed||1)+'%'
    }
    add(row,'span',ms(s.ms)+(s.ms===max('ms')?' · longest':'')+'   /   '+money(s.usdMicro)+
      (s.usdMicro>0 && s.usdMicro===max('usdMicro')?' · highest known cost':''))
    add(row,'small','Start '+ms(s.start)+(s.lag!==undefined?' · Alert lag at task end '+ms(s.lag):''))
  }
  if(run.errors || run.spans.some(s=>s.alerts.length)){
    const btn=add(detail,'button',run.acknowledged?'Reviewed':'Mark reviewed')
    btn.disabled=run.acknowledged
    btn.onclick=()=>action(()=>request('/runs/'+run.id+'/ack',''))
  }
}
async function action(fn){
  $('#notice').textContent=''
  try{await fn();await refresh()}catch(e){$('#notice').textContent=e.message}
}
$('form').onsubmit=e=>{
  e.preventDefault()
  key=$('input').value.trim()
  $('input').value=''
  action(async()=>{})
}
$('#demo').onclick=()=>action(async()=>{
  $('#demo').disabled=true
  try{current=(await request('/demo','')).id}finally{$('#demo').disabled=false}
})
$('#refresh').onclick=()=>action(async()=>{})
$('.upload input').onchange=e=>action(async()=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file)return
  if(file.size>65536)throw Error('File exceeds 64 KiB.')
  current=(await request('/runs',await file.text())).id
})
