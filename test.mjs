import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const code=readFileSync(new URL('./index.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0].split('\ninit()')[0]
await vm.runInNewContext(code+'\n(async()=>{'+"let a=plan('one\\none');assert.equal(a.draft,'[1] one')\nassert.throws(()=>decide(a,'changed',true))\nassert.match(decide(a,a.raw,false),/Rejected/)\nassert.throws(()=>decide(a,a.raw,true))\nassert.match(decide(plan('x'),'x',true),/Approved/)" +'})()', {assert,crypto:globalThis.crypto,TextEncoder})
console.log('orion core tests passed')
