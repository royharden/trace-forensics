import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { store } from './store.mjs'
import { normalize, summary, support } from './tracing.mjs'

export function consoleServer(port) {
  const db = store()
  const busy = new Set()
  const host = '127.0.0.1:'+port
  const server = createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
    function send(code,data) {
      res.writeHead(code,{'Content-Type':'application/json'})
      res.end(JSON.stringify(data))
    }
    try {
      if(req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://'+host)) throw 403
      const path = req.url
      if(req.method==='GET' && ['/','/ui.js'].includes(path)){
        res.setHeader('Content-Type', path==='/'?'text/html; charset=utf-8':'text/javascript')
        return res.end(readFileSync(new URL(path==='/'?'console.html':'ui.js',import.meta.url)))
      }
      const key = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization)?.[1]
      const owner = db.authorize(key)
      if(req.method==='GET' && path==='/runs') {
        const runs = owner.list()
        return send(200,{runs,...summary(runs)})
      }
      const match = /^\/runs\/([\w.-]+)(\/ack)?$/.exec(path)
      if(match && req.method==='GET' && !match[2]) return send(200,owner.find(match[1]))
      if(match?.[2] && req.method==='POST'){
        owner.acknowledge(match[1])
        return send(200,{ok:true})
      }
      if(req.method!=='POST' || !['/runs','/demo'].includes(path)) throw 404
      if(busy.has(key)) throw 429
      busy.add(key)
      try {
        const chunks = []
        let size = 0
        for await(const chunk of req){
          size += chunk.length
          if(size>65536) throw 413
          chunks.push(chunk)
        }
        const run = normalize(path==='/demo'?await support():Buffer.concat(chunks).toString())
        owner.save(run)
        send(201,run)
      } finally {busy.delete(key)}
    } catch(error) {send(typeof error==='number'?error:400,{error:'Request declined'})}
  })
  server.requestTimeout = 10000
  return {server,issue:db.issue}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const port = Number(process.env.PORT || 22000)
  const {server,issue} = consoleServer(port)
  server.listen(port,'127.0.0.1',()=>{
    const file = join(mkdtempSync(join(tmpdir(),'trace-')),'session.txt')
    writeFileSync(file,issue(),{mode:0o600})
    console.log('Open http://127.0.0.1:'+port+' and paste the local session key from '+file)
  })
}
