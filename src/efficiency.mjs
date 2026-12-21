import {digest} from './events.mjs';

// Compare like-for-like metered launcher turns for one exact task and
// workflow. Never ask an agent to do extra work to create a control run.
const week=7*86400000;
const keyOf=text=>digest('usage/'+text.trim());
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function recent(rows,now){
  return (Array.isArray(rows)?rows:[]).slice(-16).filter(r=>r&&hash(r.key)&&hash(r.session)&&
    Number.isSafeInteger(r.time)&&now>=r.time&&now-r.time<week&&typeof r.hint==='boolean'&&
    [r.total,r.fresh,r.commands].every(n=>Number.isSafeInteger(n)&&n>0)&&r.fresh<=r.total);
}
export function addSample(rows,session,text,hint,u,now=Date.now()){
  if(!session||!text.trim()||text.length>4096||!u||![u.input,u.output,u.cached,u.commands]
    .every(n=>Number.isSafeInteger(n)&&n>=0)||u.cached>u.input)return recent(rows,now);
  const row={key:keyOf(text),session:digest(session),hint,time:now,
    total:u.input+u.output,fresh:u.input-u.cached,commands:u.commands};
  return recent([...recent(rows,now).filter(r=>r.session!==row.session),row],now);
}
export function costSignal(rows,text,now=Date.now()){
  const key=keyOf(text);
  const same=recent(rows,now).filter(r=>r.key===key);
  const a=same.filter(r=>!r.hint).slice(-2),b=same.filter(r=>r.hint).slice(-2);
  if(a.length!==2||b.length!==2||new Set([...a,...b].map(r=>r.session)).size!==4)return;
  // A single cache miss, an output spike, or a tradeoff between uncached
  // input and total tokens is too weak to suppress anything.
  const dominates=(x,y)=>x.every(r=>y.every(s=>r.fresh>=s.fresh*1.2&&r.fresh-s.fresh>=512&&
    r.total>=s.total*1.1&&r.commands>=s.commands));
  if(dominates(b,a))return 'higher';
  if(dominates(a,b))return 'lower';
  // Require both reminders to lose to both controls, even on command count.
  if(b.every(x=>a.every(y=>x.commands>=y.commands&&x.total>=y.total&&
      x.fresh>=y.fresh&&
      (x.commands>y.commands||x.fresh-y.fresh>=128))))return 'higher';
  return 'mixed';
}
