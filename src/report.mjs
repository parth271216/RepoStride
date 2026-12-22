import {version} from './version.mjs';
const fmt=n=>n.toLocaleString('en-US');
const bytes=n=>n>1e6?(n/1e6).toFixed(2)+' MB':n>1000?(n/1e3).toFixed(1)+' kB':fmt(n)+' B';
const pct=r=>r.before?((1-r.after/r.before)*100).toFixed(1)+'%':'—';
const notes={
  unchecked:'Local tool availability is unknown. Check this path in the CLI before using it.',
  candidate:'Seen in one log. Waiting for a second example.',
  ready:'The first tool is missing and the alternative is present on this machine.',
  restored:'The first tool is available on this machine. No hint needed.',
  unavailable:'The alternative is missing on this machine. No hint supplied.'
};
export function terminal(r,mode){
  return [
    'REPOSTRIDE  /  '+mode,
    fmt(r.logs)+' logs   '+fmt(r.commands)+' commands   '+fmt(r.failed)+' nonzero exits',
    ...r.findings.slice(0,8).map(f=>f.label+'  ×'+f.count+' in '+f.files+' log(s)'),
    ...r.paths.map(p=>p.from+' → '+p.to+'   '+p.hits+' observed sequences   '+notes[p.state]),
    ...r.hints.map(h=>'Hint   '+h),
    'Output replay   '+bytes(r.before)+' → '+bytes(r.after)+'   '+pct(r)+' fewer bytes',
    'Optional session references   '+r.repeats+' matches   '+bytes(r.extra)+' additional bytes removable',
    ...r.recommendations.map(s=>'Try   '+s),
    ...r.workflows.slice(0,3).map(w=>w.path.join(' → ')+'   '+w.files+' logs'),
    'This replay measures output size only. Token and cost savings are unknown.',
    ...(r.usage?['Codex usage   '+fmt(r.input)+' input incl. '+fmt(r.cached)+' cached   '+fmt(r.output)+' output']:[]),
    ...(r.duplicates||r.ignored?['Excluded   '+r.duplicates+' duplicate logs   '+r.ignored+' unpaired or incomplete results']:[])
  ].join('\n');
}
export function html(r,mode){
  // Every variable interpolated here is a derived number or comes from a fixed vocabulary.
  const biggest=r.findings[0]?.count||1;
  const items=r.findings.map(f=>`<tr data-kind="${f.type}"><td>${f.label}</td><td><div class="track"><i style="width:${100*f.count/biggest}%"></i></div></td><td>${fmt(f.count)}</td><td>${fmt(f.files)}</td></tr>`).join('');
  const paths=r.paths.map(p=>`<details open><summary>${p.from} <span>→</span> ${p.to} <small>${p.state}</small></summary><div class="route"><div>Missing<b>${p.from}</b></div><em>→</em><div>Later success<b>${p.to}</b></div><em>→</em><div>Across<b>${p.files} logs</b></div></div><p>${p.hits} observed sequences. ${notes[p.state]}</p>${p.state==='ready'?'<aside>'+p.hint+'</aside>':''}</details>`).join('');
  const flows=r.workflows.slice(0,12).map((w,i)=>`<details name="patterns" ${i?'':'open'}><summary>${w.path.join(' → ')} · ${w.files} logs</summary><div class="route">${w.path.map(n=>'<div><b>'+n+'</b></div>').join('<em>→</em>')}</div><p>${w.hits} occurrences · ${w.sources.join(' / ')}</p></details>`).join('');
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>RepoStride · ${mode}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f7f3;color:#172825;font:15px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1100px;padding:0 28px 48px;margin:auto}header,section,article,nav,.row,.route{display:flex;align-items:center;gap:16px}header,.row{justify-content:space-between}
header{padding:24px 0;border-bottom:1px solid #d5ded9}strong{display:flex;gap:10px;font-size:22px;align-items:center;letter-spacing:-1px}
svg{width:32px;height:32px}small,footer,label,button,select{font:600 12px/1.4 ui-monospace,Consolas,monospace;letter-spacing:.03em}small,label{text-transform:uppercase;color:#536761}
h1{font-size:clamp(30px,4vw,48px);letter-spacing:-.05em;margin:30px 0 2px;line-height:1.14}h2{font-size:19px;margin:0;letter-spacing:-.03em}p{color:#4e625d;margin:6px 0 14px;font-size:14px}
section{background:#112f2a;color:#fbfff9;border-radius:18px;padding:26px 8px;margin:22px 0;gap:0;display:grid;grid-template-columns:repeat(4,1fr)}
section div{padding:0 24px;border-right:1px solid #43615b}section div:last-child{border:0}section small{color:#c0d9ce;display:block}section b{display:block;font-size:clamp(28px,3vw,40px);letter-spacing:-.05em;font-weight:550}section div:last-child b{color:#c0fa88}section span{font-size:12px;color:#c0d9ce}
article{display:grid;grid-template-columns:1.35fr 1fr;align-items:start}article>div,.lower{background:white;border:1px solid #dfe5df;border-radius:16px;padding:22px;min-width:0}
button,select{background:#f4f6f1;border:1px solid #d8dfd7;border-radius:8px;padding:9px 12px;color:inherit;cursor:pointer}button:hover,select:hover{background:#e7edde}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{padding:12px 4px;text-align:right;border-bottom:1px solid #ecf0eb}td:first-child,th:first-child{text-align:left;overflow-wrap:anywhere}th{font-size:11px;color:#61716c;font-weight:600}td:nth-child(2){width:22%}
.track{background:#edf1ed;border-radius:8px;height:7px}.track i{background:#208576;display:block;height:100%;border-radius:8px}
details{border-top:1px solid #e0e9df;padding:14px 0 4px}summary{cursor:pointer;font:600 15px ui-monospace,monospace}summary small{float:right;background:#ebf4ea;padding:4px 7px;border-radius:6px;font-size:10px}
.route{gap:5px;margin:18px 0 10px;justify-content:space-between}.route div{padding:10px 4px;background:#f1f5f0;border-radius:9px;font-size:11px;flex:1;text-align:center;color:#4c655e}.route b{display:block;font-size:14px;color:#142d28}.route em{font-style:normal;color:#418879}
aside{font-size:13px;border-left:3px solid #267c61;padding:10px;background:#eff9e9}.lower{margin-top:16px}.lower p{margin-bottom:0}footer{margin-top:22px;color:#51665f;font-weight:400}nav{flex-wrap:wrap;gap:8px}
@media(max-width:850px){article{grid-template-columns:1fr}section{grid-template-columns:1fr 1fr;row-gap:20px}section div:nth-child(2){border:none}}
@media(max-width:550px){main{padding:0 12px 26px}header{padding:15px 0}nav small{display:none}section div{padding:0 10px}section small{font-size:10px}.row{flex-wrap:wrap}article>div,.lower{padding:14px}td:nth-child(2){width:12%}th{font-size:10px}td{font-size:12px}section span{font-size:11px}}
@media print{button,select{display:none}body{background:white}section{print-color-adjust:exact}details{break-inside:avoid}}
</style>
<main>
<header><strong><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#143b33"/><path d="M8 23V9h11a5 5 0 0 1 0 10h-4l6 6M8 15h7" stroke="#bcfa88" stroke-width="3.5" fill="none" stroke-linejoin="round"/></svg>RepoStride</strong><nav><small>Local analysis · v${version}</small><button id="print">Print report</button></nav></header>
<h1>${mode}</h1><p>${mode==='Sample workspace'?'Illustrative events. ':''}Repeated setup errors, possible recoveries and a replay of shorter tool output.</p>
<section><div><small>Logs analyzed</small><b>${fmt(r.logs)}</b><span>${r.duplicates} duplicates excluded</span></div><div><small>Commands</small><b>${fmt(r.commands)}</b><span>${fmt(r.ignored)} incomplete or unpaired</span></div><div><small>Nonzero exits</small><b>${fmt(r.failed)}</b><span>May include expected checks</span></div><div><small>Folded bytes saved</small><b>${pct(r)}</b><span>${bytes(r.before)} → ${bytes(r.after)}</span></div></section>
<div class="lower" style="margin:0 0 16px"><h2>Recommended next steps</h2>${r.recommendations.map(s=>"<p>→ "+s+"</p>").join("")}</div><article><div><div class="row"><h2>Setup signals</h2><select id="kind" aria-label="Filter signals"><option value="">All types</option><option value="tool">Commands</option><option value="module">Python modules</option><option value="script">Test scripts</option></select></div>
<table><thead><tr><th>Diagnostic</th><th></th><th>Events</th><th>Logs</th></tr></thead><tbody>${items}</tbody></table><p id="empty" ${items?'hidden':''}>No matching signals.</p>
<p>Only recognized categories appear. Unknown names are grouped to keep private values out of the report.</p></div>
<div><h2>Recovery paths</h2><p>A successful alternative in the next two steps is a clue. It may have served a different purpose.</p>${paths||'<aside>No supported recovery pair found yet.</aside>'}<hr><h2>Workflow explorer</h2><p>Frequent paths across logs. ✓ means exit zero and × means nonzero. Select a path to inspect it.</p>${flows||"<p>No repeated paths yet.</p>"}<p>Only the CLI checks which tools are available locally. The original environment may differ.</p></div></article>
<div class="lower"><h2>What changed in replay?</h2><p>RepoStride folded repeated lines and passing test runs, reducing the recorded output by ${fmt(r.before-r.after)} bytes. It left the original logs untouched. The model may have seen different text. Actual token and cost savings are unknown.</p>
${r.usage?'<p>Recorded Codex usage · '+fmt(r.input)+' input tokens including '+fmt(r.cached)+' cached · '+fmt(r.output)+' output tokens</p>':''}</div>
<div class="lower"><h2>Optional session references</h2><p>${r.repeats} exact whole or partial matches could remove another ${bytes(r.extra)} in this replay. Only use references when earlier output is still in the same conversation. Hook-only records do not model repeats.</p></div>
<footer>Generated offline · No command lines, paths, prompts or source text included · Review aggregates before sharing</footer>
</main>
<script>
document.getElementById('print').onclick=()=>window.print();
document.getElementById('kind').onchange=e=>{
 let visible=0;
 for(const el of document.querySelectorAll('tbody tr')){el.hidden=!!e.target.value&&el.dataset.kind!==e.target.value;if(!el.hidden)visible++}
 document.getElementById('empty').hidden=visible>0;
};
</script></html>`;
}
