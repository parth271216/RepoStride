// Only reference previously visible, successful output inside one session.
import {createHash} from 'node:crypto';
const fingerprint=raw=>createHash('sha256').update(raw).digest('hex');
export function reuse(history,text,ok,raw=text,dense=false){
  const eligible=ok && Buffer.byteLength(text)>=(dense?200:400)&&
    !/\b(?:warn(?:ing)?s?|errors?|traceback|panic|fatal|exception|denied|deprecated|failed|failures?)\b/i.test(raw);
  const minimum=dense?4:8;
  const key=eligible?fingerprint(raw):null;
  const last=key?history.findLastIndex(s=>s?.key===key):-1;
  const parts=eligible && text===raw && text.length<=150000 ? text.match(/[^\n]*\n|[^\n]+$/g):null;
  const hashes=parts && parts.length>=minimum && parts.length<=1600 ? parts.map(fingerprint):[];
  const saved=[];
  let result=text,blocks=0;
  if(last>=0){
    const n=history.length-last;
    result='[RepoStride: identical stdout to '+n+' wrapped call'+(n===1?'':'s')+' ago. Omit --session to see it again.]\n';
  }else if(hashes.length){
    const index=new Map();
    for(let j=history.length-1;j>=0;j--){
      const prior=history[j]?.lines||[];
      prior.forEach((h,i)=>{
        if(!h||i+minimum>prior.length)return;
        if(!index.has(h))index.set(h,[]);
        const list=index.get(h);
        if(list.length<6)list.push({prior,i,ago:history.length-j});
      });
    }
    const out=[];
    for(let pos=0;pos<hashes.length;){
      let best=0,match;
      for(const candidate of index.get(hashes[pos])||[]){
        let k=0;
        while(pos+k<hashes.length && hashes[pos+k]===candidate.prior[candidate.i+k])k++;
        if(k>best){best=k;match=candidate}
      }
      if(best>=minimum && parts.slice(pos,pos+best).join('').length>=(dense?220:420)){
        out.push('[RepoStride: unchanged lines '+(match.i+1)+'–'+(match.i+best)+' from '+match.ago+' wrapped call(s) ago]\n');
        // The reader sees a single marker line in place of this block.
        // Reserve its position, but never use that marker as a reference source.
        saved.push(null);
        pos+=best;blocks++;
      }else {
        saved.push(hashes[pos]);
        out.push(parts[pos++]);
      }
    }
    result=out.join('');
  }
  history.push(key&&last<0?{key:blocks?null:key,lines:saved}:null);
  if(history.length>12)history.shift();
  return {text:result,hit:result!==text,blocks};
}
