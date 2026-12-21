const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const n=v=>v.toLocaleString('en-US');
export function dashboard(items,edges,stats,optimize,sample=false){
  const total=key=>stats.reduce((a,r)=>a+r[key],0);
  const used=key=>stats.reduce((a,r)=>a+(r.usage?.[key]||0),0);
  const name=id=>escape(items.find(s=>s.id===id)?.label||id);
  const groups=new Map();
  for(const r of stats){
    const key=r.date.slice(0,7);
    groups.set(key,(groups.get(key)||0)+r.before-r.after);
  }
  const usage=stats.map(s=>'<tr><td>'+escape(s.date)+'</td><td>'+escape(s.session)+'</td><td>'+n(s.events)+'</td><td>'+n(s.hints)+'</td><td>'+n(s.estimatedNetTokens)+'</td></tr>').join('');
  const cards=items.map(s=>`<details><summary><strong>${escape(s.label||s.writes[0]||s.reads[0])}</strong> · ${escape(s.state)} · ${s.support} successful sessions</summary>
  <p>Evidence score ${s.confidence}/100 · ${s.taught||0} phrases · ${s.misses||0} misses · ${escape(s.id)}</p>
  ${s.recovery?'<p>After '+escape(s.recovery.command)+' failed in '+s.recovery.support+' sessions</p>':''}
  ${s.dependencies?.length?'<p>Tracked imports · '+s.dependencies.map(escape).join(', ')+'</p>':''}
  ${s.steps.map(x=>'<div class="line"><small>'+escape(x.action)+'</small> '+escape(x.file)+'</div>').join('')}
  <div class="line"><small>Check</small> ${escape(s.command)}</div>
  <p>Manage locally with <code>repostride memory ${escape(s.id)} mute</code> or replace mute with enable, label or delete.</p></details>`).join('');
  const net=Math.round((total('before')-total('after'))/4);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none'">
  <title>RepoStride · Project memory</title><style>
  *{box-sizing:border-box}body{background:#f5f6f2;color:#163a33;margin:0;font:16px/1.55 system-ui,sans-serif}
  main{max-width:980px;margin:auto;padding:24px 4% 60px;overflow-wrap:anywhere}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:center;border-bottom:1px solid #ccd8cd;padding-bottom:12px}
  header b{font-size:23px;letter-spacing:-.06em}small{font:600 12px monospace;text-transform:uppercase;letter-spacing:.06em;color:#3b685b}h1{font-size:clamp(32px,5vw,50px);line-height:1.05;letter-spacing:-.05em}
  h2{margin:28px 0 10px;letter-spacing:-.03em}section,details,article{border:1px solid #d9e2d9;background:white;border-radius:16px;padding:18px;margin:10px 0}
  section{background:#153f34;color:#c3ffae;display:flex;flex-wrap:wrap;gap:20px;padding:24px}
  section div{flex:1;min-width:170px}section b{font-size:34px;display:block;line-height:1.3}section small{color:#f3fff7}
  p{font-size:15px;color:#46625a}summary{cursor:pointer}article{overflow:auto}.line{padding:8px 0;border-top:1px solid #dfe8db}.line small{display:inline-block;width:66px}
  table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:14px}td,th{text-align:left;padding:10px;border-bottom:1px solid #dbe6da}code{color:#244e41}
  </style><main><header><b>RepoStride / 6.0 beta</b><small>${sample?'Illustrative data · offline demo':'Private · local snapshot'}</small></header>
  <h1>What did your agent learn?</h1><p>${sample?'These fictional examples show how a connected project appears.':'This snapshot contains local paths. Keep it private.'} Claude Bash optimization is ${optimize?'on':'off'}.</p>
  <section><div><small>Ready procedures</small><b>${items.filter(s=>s.state==='ready').length}</b></div><div><small>Hints returned</small><b>${total('hints')}</b></div><div><small>Estimated net tokens</small><b>${n(net)}</b></div></section>
  <p>Estimate for tracked text only. We subtract returned output and hint bytes from original output bytes and divide by four. Negative means extra context. This excludes agent retries, tool framing, cache discounts and untracked calls. An agent may ignore hook output.</p>
  <h2>File dependencies</h2>${edges.map(e=>'<article><strong>'+name(e.from)+'</strong> → <code>'+escape(e.file)+'</code> → <strong>'+name(e.to)+'</strong></article>').join('')||'<p>No confirmed writer and reader pair yet.</p>'}
  <h2>Recorded Codex usage</h2><article>${used('turns')?n(used('turns'))+' completed turns · '+n(used('commands'))+' commands · '+n(used('input')+used('output'))+' total tokens<br>'+n(used('input')-used('cached'))+' fresh input · '+n(used('cached'))+' cached input · '+n(used('output'))+' output':'No completed launcher turns with usage data yet.'}</article>
  <p>These are measured totals. Compare equivalent successful runs to estimate savings.</p>
  <h2>Procedure library</h2><p>Expand a procedure to inspect its files and last check. Scores reflect evidence and recency, not probability.</p>${cards||'<p>Read or edit a project file, then pass a supported check in the same request. Repeat in a separate session.</p>'}
  <h2>Usage by month</h2>${[...groups].map(([m,v])=>'<div class="line">'+escape(m)+' · '+n(Math.round(v/4))+' estimated net tokens</div>').join('')||'<p>No tracked reductions or hints yet.</p>'}
  <h2>Session activity</h2><article><table><thead><tr><th>UTC day</th><th>Session</th><th>Events</th><th>Hints</th><th>Est. net tokens</th></tr></thead><tbody>${usage}</tbody></table></article>
  <p>Regenerate this snapshot with <code>repostride dashboard new-report.html</code>. No files change when you open it.</p></main></html>`;
}
