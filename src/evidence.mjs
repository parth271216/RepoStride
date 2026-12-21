import path from 'node:path';
import {digest} from './events.mjs';
import {conceptsFor} from './query.mjs';

// Preserve exact hashes as the authority. Recognize only changes to the final
// newline in ordinary source files. Strings, directives and internal spaces matter.
export function presentation(name,bytes){
  if(!/\.(?:[cm]?[jt]sx?|py)$/.test(name)||bytes.length>262144||bytes.includes(0))return;
  const s=bytes.toString('utf8');
  if(!Buffer.from(s).equals(bytes)||/\\[ \t]*[\r\n]*$/.test(s))return;
  return digest('eol/'+s.replace(/(?:\r?\n)+$/,''));
}

export function testStem(command){
  const file=command.split(' ').find(x=>/\.(?:[mc]?js|py)(?:::|$)/.test(x));
  return file?path.parse(file.split('::')[0]).name.replace(/^(?:test|spec)[._-]|[._-](?:test|spec)$/gi,''):'';
}

const duration=/\b(?:milli|micro|nano)?seconds?\b|\b(?:minutes?|hours?|days?|weeks?|years?)\b/i;
const timing=/\b(?:duration|time|timer|conversion|convert(?:ing)?|elapsed|rollover|fractional|truncate[ds]?|parsing|formatting)\b/i;
const common=/^(?:index|main|app|test|all|default|common|base|utils?|helpers?|shared|other)$/i;

// A test name is only supporting evidence. Look for a second signal in the
// request and the current module. Don't turn an arbitrary shared noun into a hint.
export function supportingTest(prompt,command,targets,terms){
  const stem=testStem(command);
  if(!stem||common.test(stem)||targets.length!==1)return false;
  const words=conceptsFor(stem);
  const query=conceptsFor(prompt);
  if(!words.length||!words.every(w=>query.includes(w))){
    if(words.length!==1||words[0].length<4||!query.includes(words[0]+'s')||
       path.parse(targets[0]).name!==stem)return false;
    const extra=query.filter(w=>w!==words[0]+'s'&&terms.has(w)&&w.length>3);
    if(new Set(extra).size<2)return false;
  }
  const remaining=query.filter(w=>!words.includes(w));
  if(!remaining.length)return false;
  if(/\b(?:css|icon|color|colour|font|documentation|readme|navbar|footer|dropdown|stylesheet|button|toolbar)\b/i.test(prompt))return false;
  const support=remaining.filter(w=>terms.has(w)&&!/^(?:text|list|item|file|decimal|size|path|check|object|create|format|order|remove|end|start|last|first)$/.test(w));
  if(support.length>=2)return true;
  if(terms.has('durationunit')&&(duration.test(stem)||terms.has(words[0])&&duration.test(prompt))){
    const units=prompt.match(/\b(?:(?:milli|micro|nano)?seconds?|minutes?|hours?|days?|weeks?|years?)\b/gi)||[];
    return (timing.test(prompt)||/\b(?:fractional|rounded|seconds?|truncated)\b/i.test(prompt)&&terms.has(words[0]))||new Set(units.map(x=>x.toLowerCase().replace(/s$/,''))).size>1;
  }
  return support.length===1&&words.length>=2;
}

export function sourceTerms(text){
  const terms=new Set();
  // Only compare in memory. Do not persist arbitrary code tokens.
  for(const line of text.slice(0,32768).split(/\r?\n/)){
    if(terms.size>=256)break;
    for(const word of conceptsFor(line.slice(0,320)))terms.add(word);
  }
  if(duration.test(text)||/\b(?:ms|milliseconds|duration)\b/i.test(text))terms.add('durationunit');
  return terms;
}

export function outcomeStats(row){
  const history=Array.isArray(row?.responses)?row.responses.filter(x=>['passed','used','unused','failed'].includes(x)).slice(-8):[];
  const failures=history.filter(x=>x==='failed').length;
  const passes=history.filter(x=>x==='passed').length;
  const quiet=history.length>=3&&history.slice(-3).every(x=>x==='unused');
  let unused=0;
  for(let i=history.length-1;i>=0&&history[i]==='unused';i--)unused++;
  const penalty=Math.min(18,failures*7+Math.min(3,unused)*4);
  return {history,passes,failures,quiet,penalty};
}

// Convert evidence into a conservative byte-based ceiling, never a claim of
// measured savings. Repeated unused suggestions get a smaller allowance.
export function allowance(best,limit){
  const baseline=Math.floor((16+Math.min(best.steps.length,5)*18)*best.confidence/100);
  const benefit=Math.max(0,baseline-(best.outcomes?.penalty||0));
  const cap=best.match==='corroborated'||best.outcomes?.quiet||best.misses?25:limit;
  return {benefit,ceiling:Math.max(0,Math.min(limit,cap,benefit-6))};
}
