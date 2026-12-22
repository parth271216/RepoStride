import {createHash} from 'node:crypto';
import {compact} from './compact.mjs';
import {reuse} from './reuse.mjs';

export const digest = data => createHash('sha256').update(data).digest('hex');
export const tools=['rg','grep','python','python3','pytest','uv','node','npm','pnpm','yarn','git','apply_patch','bun','cargo','go','make','ruff','jest','vitest'];
export const modules=['asgiref','pytz','numpy','mpmath','sqlparse','django','pytest','matplotlib','pandas','PIL','scipy','docutils','requests','flask','torch','astropy','sklearn','sympy','sphinx'];
export const known = value => tools.includes(value) ? value : 'other';
export const categories=['tool','module','script','other','success'];
const safe = (s,set) => set.includes(s) ? s : 'other';

export function shellCommand(command){
  const c=String(command||'').trim();
  // Recognize a single literal shell payload from a serialized process invocation.
  const p=c.match(/^(?:"(?:[^"\r\n]*[\\/])?(?:powershell|pwsh)\.exe"|(?:powershell|pwsh)(?:\.exe)?)\s+(?:-NoProfile\s+)?-Command\s+'([^'\r\n]+)'$/i);
  return p?p[1]:c;
}
function executable(command) {
  // Recognize simple local calls, not arbitrary shell syntax.
  const c=shellCommand(command).replace(/^(?:cd\s+[^;&|\r\n]+\s*&&\s*)?/,'')
    .replace(/^(?:[A-Za-z_]\w*=\S+\s+)*/,'');
  const name=c.match(/^([a-zA-Z0-9_.-]+)(?=\s|$)/)?.[1]?.toLowerCase() || '';
  return known(name.replace(/\.(?:cmd|exe)$/,''));
}
export function event(command,output,code,turn,history){
  if(!Number.isInteger(code) || typeof output!=='string')return null;
  const name=executable(command);
  const missing=output.match(/(?:^|:\s)([a-zA-Z0-9_.-]+): command not found\s*$/m)
    ||output.match(/^'?([\w.-]+)'? is not recognized as an internal or external command/im)
    ||output.match(/(?:the term |^)(?:['"])?([\w.-]+)(?:['"])? is not recognized as (?:the )?name of a /im)
    ||output.match(/^([\w.-]+): not found\s*$/m);
  const mod=output.match(/^ModuleNotFoundError: No module named ['"]([^'"\r\n]+)['"]\s*$/m);
  let category='other',subject='other';
  if(code===0)category='success';
  else if(missing){category='tool'; subject=known(missing[1].toLowerCase())}
  else if(mod){category='module'; subject=safe(mod[1],modules)}
  else if(/missing script: ["']?test\b/i.test(output))category='script';
  const {before,after,text}=compact(output);
  const ref=history&&reuse(history,text,code===0,output);
  const extra=ref?.hit?after-Buffer.byteLength(ref.text):0;
  return {category,subject,name,turn,before,after,extra};
}

const content = x => typeof x==='string'?x:Array.isArray(x)?x.map(t=>t?.text||'').join('\n'):'';
const number = n=>Number.isSafeInteger(n)&&n>=0?n:0;
export function parseLog(raw) {
  raw=raw.replace(/^\uFEFF/,'').trim();
  if(!raw)throw Error('Empty input');
  let rows;
  try{
    const d=JSON.parse(raw);
    rows=Array.isArray(d)?d:Array.isArray(d?.messages)?d.messages:[d];
  }catch{
    try{rows=raw.split(/\r?\n/).filter(x=>x.trim()).map(s=>JSON.parse(s))}
    catch{throw Error('Invalid JSON or JSONL. Check for incomplete lines.')}
  }
  const actions=new Map(), seen=new Set(), events=[];
  let turn=0,input=0,output=0,cached=0,usage=0,ignored=0;
  const history=[];
  const add=(...args)=>{const e=event(...args,history); if(e)events.push(e);else ignored++};
  for(const row of rows){
    if(!row || typeof row!=='object')continue;
    if(row.type==='thread.started')history.length=0;
    // Public mini-SWE-agent trajectory formats.
    if(Array.isArray(row.extra?.actions)){
      turn++;
      for(const a of row.extra.actions)if(a?.tool_call_id)actions.set(a.tool_call_id,[a.command,turn]);
      continue;
    }
    if(Number.isInteger(row.extra?.returncode)){
      const pair=actions.get(row.call_id??row.tool_call_id);
      if(pair)add(pair[0],row.extra.raw_output,row.extra.returncode,pair[1]);else ignored++;
      continue;
    }
    // Codex exec --json (completed commands only).
    if(row.type==='item.completed' && row.item?.type==='command_execution'){
      const i=row.item; add(i.command,i.aggregated_output,i.exit_code,++turn);continue;
    }
    if(row.type==='turn.completed' && row.usage){
      const u=row.usage;
      if(![u.input_tokens,u.output_tokens,u.cached_input_tokens??0].every(n=>Number.isSafeInteger(n)&&n>=0)||
        u.cached_input_tokens>u.input_tokens)throw Error('Invalid token usage in completed turn.');
      usage++;input+=number(row.usage.input_tokens);output+=number(row.usage.output_tokens);
      cached+=number(row.usage.cached_input_tokens);continue;
    }
    // Claude Code transcript. Link Bash tool uses to their results.
    if(row.type==='assistant' && Array.isArray(row.message?.content)){
      turn++;
      for(const x of row.message.content)if(x?.type==='tool_use'&&x.name==='Bash'&&x.id)
        actions.set(x.id,[x.input?.command,turn]);
      continue;
    }
    if(row.type==='user' && Array.isArray(row.message?.content)){
      for(const x of row.message.content){
        if(x?.type!=='tool_result'||!actions.has(x.tool_use_id)||seen.has(x.tool_use_id))continue;
        seen.add(x.tool_use_id);
        const [cmd,t]=actions.get(x.tool_use_id);
        add(cmd,content(x.content),x.is_error?1:0,t);
      }
      continue;
    }
    // Minimal interchange format for integrations and examples.
    if(row.type==='repostride.command')add(row.command,row.output,row.exitCode,++turn);
  }
  if(!events.length&&!usage)throw Error('No supported command results or usage records');
  const source=rows.some(x=>x?.extra?.actions)?'mini-SWE':rows.some(x=>x?.type==='item.completed'||x?.type==='turn.completed')?'Codex':rows.some(x=>x?.type==='assistant')?'Claude':'Local';
  return {id:digest(raw),source,events,usage,input,cached,output,ignored};
}

export function hookEvent(row) {
  const r=row.tool_response;
  const output=typeof r==='string'?r:row.error??r?.aggregated_output??r?.output??[r?.stdout,r?.stderr].filter(Boolean).join('\n');
  // Unified exec can prepend timing metadata. Never accept status text buried in stdout.
  const header=typeof r==='string'?r.match(/^(?:Chunk ID: [a-f0-9]+\r?\n)?Wall time: [0-9]+(?:\.[0-9]+)? seconds?\r?\nProcess exited with code (-?\d+)\r?\n(?:Original token count: \d+\r?\n)?Output:\r?\n/i):null;
  const code=row.hook_event_name==='PostToolUseFailure'||row.error||r?.is_error||r?.interrupted===true?1:
    r?.exit_code??r?.exitCode??r?.returncode??header?.[1]??(typeof r==='string'?r.match(/^(?:Process exited with code|Exit code:)[ \t]*(-?\d+)[ \t]*(?:\r?\n|$)/i)?.[1]:undefined);
  // Don't infer success from an absent exit status for Codex.
  const fallback=r && typeof r==='object' && typeof r.stdout==='string' && r.interrupted===false ? 0 : undefined;
  const status=code??fallback;
  if(!Number.isInteger(status)&&!(typeof status==='string'&&/^-?\d+$/.test(status)))return null;
  return event(row.tool_input?.command,output,Number(status),0);
}
