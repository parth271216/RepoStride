// Compact only contiguous runs. Keep unmatched characters and terminal newlines intact.
const plain = s => s.replace(/\x1b\[[0-9;]*m/g,'').replace(/\r?\n$/, '');
const risky = /\b(?:fail(?:ed|ures?|ing)?|errors?|exceptions?|warn(?:ings?)?|panic|fatal|skip(?:ped)?|todo|timeout|denied|traceback|assertion|deprecated)\b/i;

function passing(line) {
  const s = plain(line);
  // The Node spec reporter marks a passing test explicitly. Test titles can
  // legitimately describe failure handling. Preserve all non-pass lines.
  if(/^✔ [^\r\n]+ \([\d.]+ms\)$/.test(s))return 'tests';
  if (risky.test(s)) return '';
  if (/^\s*ok \d+ - .+/.test(s) && !s.includes('#')) return 'TAP';
  if (/^\S+\.py::.+ PASSED(?:\s+\[\s*\d+%\])?\s*$/.test(s)) return 'pytest';
  if (/^\s*(?:PASS\s+.*\.(?:js|ts|jsx|tsx|mjs|cjs|mts)|[✓✔]\s+.+\s+\(?[\d.]+\s*ms\)?)\s*$/.test(s)) return 'tests';
  return '';
}

export function compactCommand(text,cmd,rawSaved=false){
  if(!text||text.includes('\0')||Buffer.byteLength(text)>8*1024*1024)return text;
  const diff=/^git diff(?: |$)/.test(cmd);
  const paths=/^(?:git ls-files|rg|find|grep)(?: |$)/.test(cmd);
  const build=/^(?:npm|pnpm|yarn|bun) (?:run build|install|ci)(?: |$)/.test(cmd);
  if(!paths&&!diff&&!build)return compact(text).text;
  if(diff&&(!rawSaved||!text.startsWith('diff --git ')))return text;
  const lines=text.match(/[^\n]*\n|[^\n]+$/g)||[];
  const nl=text.includes('\r\n')?'\r\n':'\n',out=[];
  function group(line){
    if(risky.test(line)||line.includes('\x1b'))return '';
    if(paths)return /^(?:[\w.-]+\/)+/.exec(line)?.[0]||'';
    if(diff)return line.startsWith(' ')?'context':'';
    return /^Progress: resolved \d+, reused \d+, downloaded \d+, added \d+$/.test(plain(line))?'progress':'';
  }
  for(let i=0;i<lines.length;){
    const prefix=group(lines[i]);
    let j=i+1;
    while(prefix&&j<lines.length&&group(lines[j])===prefix)j++;
    if(j-i>=5){
      const batch=lines.slice(i,j);
      const shorter=paths?'[RepoStride · prefix for next '+batch.length+' lines: '+prefix+']'+nl+
        batch.map(x=>x.slice(prefix.length)).join(''):
        batch[0]+'[RepoStride folded '+(batch.length-2)+' '+prefix+' lines]'+nl+batch.at(-1);
      if(Buffer.byteLength(shorter)<Buffer.byteLength(batch.join(''))){out.push(shorter);i=j;continue}
    }
    while(i<j)out.push(lines[i++]);
  }
  return out.join('');
}
export function compact(text) {
  const result = {text, passes:0, repeats:0, before:Buffer.byteLength(text), after:Buffer.byteLength(text)};
  if (!text || text.includes('\0') || result.before > 8*1024*1024) return result;
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];
  const out=[];
  for(let i=0;i<lines.length;){
    // Node TAP includes a small diagnostic block after each test.
    // Fold only complete, contiguous passes with known timing fields.
    if(lines[i].startsWith('# Subtest: ')){
      const first=i;
      let next=i,last=i,count=0,second;
      while(lines[next]?.startsWith('# Subtest: ')){
        const name=plain(lines[next]).slice(11);
        if(risky.test(name)||name.includes('#')||
          plain(lines[next+1]||'').replace(/^ok \d+ - /,'')!==name||
          !/^ok \d+ - /.test(lines[next+1]||'')||
          plain(lines[next+2]||'')!=='  ---'||
          !/^  duration_ms: [\d.]+$/.test(plain(lines[next+3]||'')))break;
        let end=next+4;
        if(plain(lines[end]||'')==="  type: 'test'")end++;
        if(plain(lines[end]||'')!=='  ...')break;
        last=next;next=end+1;count++;
        if(count===1)second=next;
      }
      if(count>=4){
        out.push(...lines.slice(first,second),'[RepoStride folded '+(count-2)+' passing TAP tests]'+nl,...lines.slice(last,next));
        result.passes+=count-2;i=next;continue;
      }
    }
    const style=passing(lines[i]);
    let j=i+1;
    if(style) {
      while(j<lines.length && passing(lines[j])===style) j++;
    } else if(!risky.test(lines[i]) && lines[i].trim()) {
      while(j<lines.length && lines[j]===lines[i]) j++;
    }
    const count=j-i;
    if(count>=4) {
      const marker='[RepoStride folded '+(count-2)+(style?' passing '+style+' lines':' identical lines')+']'+nl;
      if(Buffer.byteLength(marker)<Buffer.byteLength(lines.slice(i+1,j-1).join(''))){
        out.push(lines[i],marker,lines[j-1]);
        if(style)result.passes+=count-2;
        else result.repeats+=count-2;
        i=j;
        continue;
      }
    }
    for(;i<j;i++)out.push(lines[i]);
  }
  result.text=out.join('');
  result.after=Buffer.byteLength(result.text);
  return result;
}
