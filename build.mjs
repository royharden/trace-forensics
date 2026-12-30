import { copyFileSync, mkdirSync } from 'node:fs'
import { normalize } from './tracing.mjs'
import { readFileSync } from 'node:fs'

const root = new URL('./',import.meta.url)
normalize(readFileSync(new URL('example.json',root),'utf8'))
mkdirSync(new URL('dist/src/lib/',root),{recursive:true})
for(const path of ['server.mjs','store.mjs','tracing.mjs','check.mjs','cases.json',
  'console.html','ui.js','example.json','src/lib/importers.ts','src/lib/types.ts']){
  copyFileSync(new URL(path,root),new URL('dist/'+path,root))
}
console.log('Local Node application assembled in dist')
