// Deterministic development fixtures. Byte counts do not measure agent tokens.
import assert from 'node:assert/strict';
import {compactCommand} from '../src/compact.mjs';
import {compact} from '../src/compact.mjs';
const lines=fn=>Array.from({length:40},(_,i)=>fn(i)+'\n').join('');
const cases=[
 ['git ls-files',lines(i=>'packages/shop/src/checkout/components/item'+i+'.ts')],
 ['rg term',lines(i=>'packages/shop/src/checkout/components/item'+i+'.ts:5:term '+i)],
 ['pnpm install',lines(i=>'Progress: resolved '+i+', reused 0, downloaded 0, added 0')+'WARN deprecated package\n'],
 ['git diff','diff --git a/index.js b/index.js\n@@ -1,41 +1,41 @@\n'+lines(i=>' const value'+i+' = '+i+';')+'-old\n+new\n'],
 ['node --test',lines(i=>'✔ example '+i+' (3.0ms)')+'✖ failure in checkout\n'],
 ['unknown',lines(i=>'arbitrary unique text '+i)]
];
const results=cases.map(([command,raw])=>{
  const out=compactCommand(raw,command,true);
  if(command==='unknown')assert.equal(out,raw);
  if(command==='git diff')assert.equal(compactCommand(raw,command),raw);
  for(const line of raw.split('\n').filter(s=>/^(?:WARN|✖|\+|-|@@)/.test(s)))assert.ok(out.includes(line));
  if(command==='git ls-files'||command==='rg term'){
    for(const s of raw.trimEnd().split('\n'))assert.ok(out.includes(s.slice(s.lastIndexOf('/')+1)+'\n'));
  }
  assert.ok(Buffer.byteLength(out)<=Buffer.byteLength(raw));
  return {command,rawBytes:Buffer.byteLength(raw),genericBytes:compact(raw).after,outputBytes:Buffer.byteLength(out)};
});
console.log(JSON.stringify(results,null,2));
