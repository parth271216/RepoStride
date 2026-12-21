// Keep typed identifiers intact. Ordinary nouns in prose aren't explicit symbols.
const action='fix|repair|update|debug|investigate|refactor|implement|change|improve|correct|restore|revise|resolve|diagnose|troubleshoot|address';
const direct=new RegExp('^(?:please\\s+)?(?:'+action+')\\s+(?:the\\s+)?(?:function\\s+|method\\s+)?([\\w$-]+)(?:\\(\\))?(?:\\s+(?:function|method|regression|bug))?[.!?]?$','i');
export function symbolOf(prompt){
  const first=prompt.trim().split(/(?:[.!?]\s|\n)/)[0];
  const plain=first.match(direct)?.[1];
  const marked=[...prompt.matchAll(/(?:\x60([\w$-]+)\x60|\b([\w$]+)\(\)|\b(?:function|method|class)\s+([\w$]+)|\b([a-z]+\w*[A-Z][A-Za-z0-9]*|[a-z]+_\w+)\b)/g)]
    .map(m=>m[1]||m[2]||m[3]||m[4]).filter(s=>s!=='apply_patch');
  const names=new Set([plain,...marked].filter(Boolean));
  return names.size===1?[...names][0]:undefined;
}
// Extract the task sentence for embeddings. The original prompt still drives
// intent checks, literal path matching and instructions to the coding agent.
export function focus(text){
  const flat=text.slice(0,4096).trim();
  if(flat.length<=120)return flat;
  const parts=flat.split(/\n+|(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean);
  const relevant=parts.find(s=>/\b(fix|repair|debug|resolve|investigate|fails?|broken|cannot|crashes|update|restore)\b/i.test(s));
  const sentence=relevant||parts[0]||'';
  const offset=sentence.search(/\b(fix|repair|debug|resolve|investigate|update|restore)\b/i);
  return sentence.slice(Math.max(offset,0)).replace(/\s+/g,' ').slice(0,120);
}
const filler=new Set(('are was were has have can cannot unable keeps users user when from with sign into after before them their about here there still please fix repair update address resolve investigate debug change troubleshoot correct restore revise implement refactor behavior expected documented examples regression function method implementation problem issue failing error standalone matching relevant reply briefly run command use apply patch failing test correctly need working showing getting something').split(' '));
export function weakOverlap(words,matched,documented=false){
  const meaningful=words.filter(t=>!filler.has(t)&&t!=='only');
  const extra=meaningful.filter(t=>!matched.includes(t));
  return matched.length===1&&extra.length>0&&(extra.length>=2||documented||
    /^(?:rotate|resize|merge|archive|retry|export|import|restore|format|open|close|move|split|create|delete|sort|map|filter|copy|push|pull|checkout|reset|load|save|rebuild|refresh|sync|convert|publish|render|clear|print|search|send)$/.test(matched[0]));
}
// A small normalization layer for documentation and requests. Distinctive
// terms must agree before the ranking code awards any documentation credit.
const patterns=[
  'list lists array arrays sequence sequences',
  'text string strings',
  'remove removed removing removes delete deletes deleting',
  'convert converts converting converted conversion',
  'split splits splitting',
  'fetch fetches retrieve retrieves retrieving',
  'save saves saving store stores storing',
  'format formats formatting',
  'email emails mail',
  'login authentication signin authenticate',
  'logout signout logoff',
  'refund refunds reimburse reimbursement',
  'expire expires expiration expiry expired expiring',
  'signing signature signatures',
  'retry retries retrying',
  'catalog catalogue products product',
  'paginate pagination paging',
  'redact redaction redacting',
  'contact contacts',
  'cache cached caching',
  'price prices cost costs',
  'send sending sends',
  'message messages',
  'plural plurals',
  'token tokens',
  'file files',
  'path paths',
  'user users',
  'request requests',
  'response responses',
  'object objects',
  'group groups batches',
  'size length',
  'character characters',
  'search searches searching',
  'filter filters filtering',
  'calculate computes calculates calculating compute',
  'lowercase lower',
  'uppercase upper',
  'property properties',
  'nested nesting deep deeply',
  'last final',
  'publish publishes publishing published publication',
  'column columns',
  'document documents',
  'reserve reserves reserving reservation reservations',
  'project projects',
  'thumbnail thumbnails preview previews',
  'fund funds money',
  'authorize authorization authorized',
  'schedule scheduled scheduling',
  'access permission permissions',
  'mean average averaging',
  'addition adding adds add sum',
  'multiply multiplication multiplies multiplying',
  'division quotient divide divides dividing',
  'reverse reverses reversing flip flipping invert inverting',
  'flatten flattens flattening unpacking',
  'recursively recursive',
  'duplicate duplicates repeated deduplication deduplicating deduplicate',
  'equal identical equality equivalent',
  'check checking checks detect detecting',
  'falsy false',
  'end ends trailing ending suffix',
  'start starts beginning leading prefix',
  'decimal decimals numeric number numbers',
  'case casing',
  'whitespace spaces space',
  'transform transforms transforming transformed',
  'generate generating generates create creates creation creating created',
  'move moving moves moved migration migrate',
  'restore restores restoring recovery recover recovering',
  'compare compares comparison comparisons comparing',
  'limit limits limiting limited',
  'attempt attempts',
  'timeout timeouts',
  'ticket tickets',
  'record records',
  'page pages',
  'event events',
  'customer customers',
  'transfer transfers transferred',
  'rate rates',
  'client clients',
  'order orders ordering purchase purchases buy buys buying bought',
  'field fields',
  'log logs logging',
  'entry entries item items element elements',
  'account accounts',
  'payment payments billing checkout',
  'invoice invoices receipt receipts',
  'time times',
  'version versions',
  'duration durations',
  'calendar calendars',
  'day days',
  'hour hours',
  'minute minutes',
  'second seconds',
  'millisecond milliseconds',
  'microsecond microseconds',
  'week weeks',
  'combine combined combining combines merge merges merging',
  'rotating rotate rotates rotation',
  'snapshot snapshots',
  'backup backups',
  'secret secrets',
  'mask masked masking',
  'resize resizing resized',
  'avatar avatars picture pictures image images photo photos',
  'shipping shipment delivery deliveries postage',
  'database databases',
  'archive archiving archived',
  'key keys',
  'identifier identifiers',
  'hyphenated hyphens hyphen dash dashes kebab',
  'underscore underscores snake'
];
const concepts=new Map(patterns.flatMap(line=>line.split(' ').map(w=>[w,line.split(' ')[0]])));
const stop=new Set('the this from into when with and for all that given provided each these which will returns return gets get any using value values used based than default specified such then are being there where getting returning very handling only both several result results performs determine between they specific uploaded target two pair also other different'.split(' '));
export function conceptsFor(text){
  return [...new Set((text.replace(/\[([^\]]+)\]\(https?:[^)]+\)/g,'$1')
    .replace(/\b(?:begins? with)\b/gi,'starts with')
    .replace(/\b(?:de-?duplicat(?:e|ing|ion)|duplicate[- ]free)\b/gi,'unique duplicate')
    .replace(/\b(?:by zero|negative (?:integers?|decimals?|numbers?))\b/gi,'number')
    .replace(/\b(?:hyphenated|underscores?|dashes)\b/gi,word=>word+' case')
    .replace(/\ball but (?:the )?(first|last)\b/gi,'excluding$1')
    .replace(/\b(?:every|all) levels?\b/gi,'recursively')
    .replace(/\bboth (?:sides|ends)\b/gi,'leading trailing')
    .replace(/\b(?:very )?end (?:item|element)\b/gi,'last item')
    .replace(/\b(?:sign|log)[ -](?:in|on)\b/gi,'login')
    .replace(/\b(?:sign|log)[ -]out\b/gi,'logout')
    .replace(/\b(?:timed?|times|timing)[ -]out\b/gi,'timeout')
    .replace(/\broll(?:ing)? over\b/gi,'rotate')
    .replace(/\b(?:personal|private) (?:information|details|data)\b/gi,'personal information')
    .replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/\bv(?=\d+\.\d+)/g,'').match(/\b\d+(?:\.\d+)+\b|[a-z]{3,}|\b\d{2,}\b/g)||[])
    .filter(w=>!stop.has(w)&&!filler.has(w)).map(w=>concepts.get(w)||w))].slice(0,24);
}
// Two-character identifiers only count as complete names. Never add them to
// free-text similarity or infer them from a substring of a longer word.
const commonShort=new Set('am an as at be by do go he hi if in is it me my no of on or so to up us we'.split(' '));
export function shortName(text){
  const name=text.trim().toLowerCase();
  return /^[a-z]{2}$/.test(name)&&!commonShort.has(name)?name:undefined;
}
export function docSummary(text){
  const blocks=[...text.slice(0,16384).matchAll(/\/\*\*([\s\S]{1,1500}?)\*\//g)];
  const comment=(blocks.find(b=>/@(?:param|returns?)\b/.test(b[1]))||blocks[0])?.[1]||
    text.match(/^\s*(?:"""|''')([\s\S]{1,1500}?)(?:"""|''')/m)?.[1]||'';
  return comment.split(/@|\n\s*\*\s*\n/)[0].replace(/\s*\*\s*/g,' ').trim().slice(0,320);
}
