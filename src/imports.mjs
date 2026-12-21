import path from 'node:path';
// Literal module references only. A match is a navigation clue, never proof of coverage.
export function importsFor(file,text,files){
  const found=new Set();
  const resolve=(base,exts)=>{
    for(const suffix of exts){
      const target=base+suffix;
      if(files.has(target)){if(target!==file)found.add(target);break}
    }
  };
  if(file.endsWith('.py')){
    for(const m of text.matchAll(/^\s*(?:from|import)\s+([a-zA-Z_]\w*(?:\.\w+)*)/gm)){
      const name=m[1].replaceAll('.','/');
      resolve(name,['.py','/__init__.py']);resolve('src/'+name,['.py','/__init__.py']);
    }
  }else{
    for(const m of text.matchAll(/\b(?:require\s*\(\s*|from\s+|import\s+(?:\(\s*)?|import\(\s*)['"](\.\.?\/[\w./-]+)['"]/g)){
      const base=path.posix.join(path.posix.dirname(file),m[1]);
      resolve(base,['','.js','.ts','.mjs','.cjs','.tsx','.jsx','/index.js','/index.ts']);
    }
  }
  return [...found].slice(0,64);
}
