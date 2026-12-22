import fs from 'node:fs';
export const version=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
if(!/^\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(version))throw Error('Invalid RepoStride version');
