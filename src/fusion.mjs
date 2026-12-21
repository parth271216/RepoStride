// Weighted reciprocal rank fusion. A tie shares one rank. Never use recency
// or the order of records on disk as evidence that a close match is safe.
export function fuse(rows){
  for(const row of rows){row.score=0;row.ranks={}}
  const vote=(name,weight,measure)=>{
    const list=rows.filter(row=>measure(row)>0).sort((a,b)=>measure(b)-measure(a));
    let rank;
    list.forEach((row,i)=>{
      if(!i||measure(row)!==measure(list[i-1]))rank=i+1;
      row.ranks[name]=rank;
      row.score+=weight/(60+rank);
    });
  };
  vote('exact',3,r=>r.exact);
  vote('lexical',1,r=>r.lexical);
  vote('semantic',1,r=>r.similarity>=.75&&!r.inputOnly&&!r.misses?r.similarity:0);
  return rows.sort((a,b)=>b.score-a.score||b.lexical-a.lexical||b.confidence-a.confidence||a.id.localeCompare(b.id));
}

export function choose(rows){
  const [first]=rows;
  if(!first)return {reason:'No verified match'};
  const reject=reason=>({reason,reviewOnly:true});
  const exact=rows.filter(r=>r.ranks.exact===1);
  if(exact.length===1)return {best:exact[0]};
  const lexical=rows.filter(r=>r.lexical>0).sort((a,b)=>b.lexical-a.lexical);
  const [top,next]=lexical;
  const sem=rows.filter(r=>r.similarity!==undefined).sort((a,b)=>b.similarity-a.similarity);
  const [nearest,other]=sem;
  const clear=nearest?.ranks.semantic===1&&(!other||nearest.similarity-other.similarity>=.08);
  const ambiguous=()=>reject('Ambiguous or vector-only match. Review manually.');
  if(first.inputOnly)return reject('Only a workflow input matched. Review manually.');
  if(exact.length>1&&(!exact.includes(first)||!clear||nearest!==first))return ambiguous();
  if(!top){
    if(first.match==='vector')return ambiguous();
    if(!clear||nearest!==first)return reject('No clear semantic match');
    return {best:first};
  }
  if(top.inputOnly)return reject('Only a workflow input matched. Review manually.');
  const tied=next&&top.lexical-next.lexical<1.5;
  if(tied){
    // A clear semantic vote may resolve a lexical tie, never a different topic.
    if(!clear||first!==nearest||!first.lexical||top.lexical-first.lexical>=1.5)return ambiguous();
  }else if(first!==top||clear&&nearest!==top){
    return reject('Keyword and semantic evidence disagree. Review manually.');
  }
  return {best:first};
}
