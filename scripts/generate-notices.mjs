// Inventory resolved package license metadata and retain available notice texts.
// No package implementation, binaries, absolute paths or tool credentials are exported.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
// Verified license files omitted from published package archives. The inventory
// retains their source pins, so regeneration is offline and version exact.
const inventory='docs/DEPENDENCY_LICENSES.json';
const prior=JSON.parse(await fs.readFile(inventory,'utf8'));
const sources=prior.upstreamNotices??[];
const lockPaths=['Cargo.lock','pnpm-lock.yaml'];
async function dependencyPins(){
  const hashes={};
  for(const path of lockPaths){
    const content=(await fs.readFile(path,'utf8')).replace(/\r\n/g,'\n');
    hashes[path]=crypto.createHash('sha256').update(content).digest('hex');
  }
  return hashes;
}
const lockDigests=await dependencyPins();
function checkInventory(packages){
  const seen=new Set();
  for(const p of packages){
    const id=p.ecosystem+'/'+p.name+'@'+p.version;
    if(seen.has(id))throw Error('Duplicate license entry: '+id);
    seen.add(id);
    if(!p.license||p.license==='UNKNOWN')throw Error('Review missing license: '+id);
  }
  if(!seen.size)throw Error('Missing dependency licenses');
}
async function addReviewedNotices(packages){
  const matched=new Set();
  const npmLock=(await fs.readFile('pnpm-lock.yaml','utf8')).split(/\r?\n/);
  for(const {packages:ids,source,notice,additional=[],integrity} of sources){
    // Some npm archives publish embedded copyright headers without a Git
    // revision. Only admit their exact release when its locked hash agrees.
    const archive=source.startsWith('https://registry.npmjs.org/');
    if(archive){
      const key=ids[0],split=key.lastIndexOf('@'),name=key.slice(0,split),version=key.slice(split+1);
      const row=npmLock.findIndex(line=>line.trim().replaceAll("'","")===key+':');
      if(ids.length!==1||!/^(@[\w.-]+\/)?[\w.-]+$/.test(name)||!/^\d+\.\d+\.\d+$/.test(version)||
         source!=='https://registry.npmjs.org/'+name+'/-/'+name.split('/').at(-1)+'-'+version+'.tgz'||
         !/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity)||row<0||
         npmLock[row+1]?.trim()!=='resolution: {integrity: '+integrity+'}')
        throw Error('Invalid package archive pin for '+key);
    }else if(!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/blob\/[a-f0-9]{40}\/(?:[\w-][\w.-]*\/)*[\w.-]+$/.test(source)||
             /\/{1,2}\.{1,2}(?:\/|$)/.test(source))throw Error('Invalid source pin for '+source);
    if(!/^docs\/licenses\/[a-f0-9]{64}\.txt$/.test(notice))throw Error('Invalid notice for '+source);
    for(const id of ids){
      const targets=packages.filter(p=>p.name+'@'+p.version===id);
      if(targets.length!==1||matched.has(id))throw Error('Review the version and attribution for '+id);
      matched.add(id);
      const [p]=targets;
      if(archive&&p.ecosystem!=='npm')throw Error('Unrecognized archive ecosystem: '+id);
      if(additional.some(file=>file!==prior.standardTexts?.[p.license]))
        throw Error('Mismatched standard license for '+id);
      for(const file of [notice,...additional])if(!p.notices.includes(file))p.notices.push(file);
    }
  }
  const paths=new Set([...packages.flatMap(p=>p.notices),...Object.values(prior.standardTexts??{})]);
  for(const file of paths){
    if(!/^docs\/licenses\/[a-f0-9]{64}\.txt$/.test(file))throw Error('Invalid notice path '+file);
    const bytes=await fs.readFile(file);
    if(crypto.createHash('sha256').update(bytes).digest('hex')!==path.basename(file,'.txt'))
      throw Error('License text changed. Review '+file);
  }
}
if(process.argv.includes('--verify')){
  for(const path of lockPaths){
    if(prior.lockDigests?.[path]!==lockDigests[path])
      throw Error(path+' changed. Reconcile dependency licenses and upstream pins, then regenerate the inventory.');
  }
  checkInventory(prior.packages);
  const snapshot=JSON.stringify(prior.packages);
  await addReviewedNotices(prior.packages);
  if(snapshot!==JSON.stringify(prior.packages))throw Error('The inventory is missing a reviewed notice');
  console.log(JSON.stringify({packages:prior.packages.length,upstreamPins:sources.length,
    withoutText:prior.packages.filter(p=>!p.notices.length).map(p=>p.name+'@'+p.version)}));
  process.exit(0);
}
const metadataFile=process.env.GS_CARGO_METADATA;
let metadata;
if(metadataFile)metadata=JSON.parse(await fs.readFile(metadataFile,'utf8'));
else {const p=spawnSync(process.execPath,['scripts/cargo.mjs','metadata','--locked','--format-version','1'],{encoding:'utf8',maxBuffer:32*1024*1024});if(p.status!==0)throw new Error('Cargo metadata failed');// The guarded Cargo wrapper appends a separate workspace cleanup receipt.
  const rows=p.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line));
  const manifests=rows.filter(row=>Array.isArray(row.packages)&&Array.isArray(row.workspace_members));
  if(manifests.length!==1)throw Error('Expected one Cargo workspace manifest');
  metadata=manifests[0];}
const packages=[];const texts=new Map();
async function notices(folder){
  const result=[];
  for(const name of await fs.readdir(folder).catch(()=>[])) {
    if(!/^(?:licen[sc]e|copying|notice|copyright)(?:[._-].*)?$/i.test(name))continue;
    const file=path.join(folder,name),stat=await fs.stat(file);
    if(!stat.isFile()||stat.size>256*1024)continue;
    const bytes=await fs.readFile(file);if(bytes.includes(0))continue;
    const hash=crypto.createHash('sha256').update(bytes).digest('hex');const output=`docs/licenses/${hash}.txt`;
    texts.set(output,bytes);result.push(output);
  }return result.sort();
}
for(const p of metadata.packages)if(!metadata.workspace_members.includes(p.id))packages.push({ecosystem:'cargo',name:p.name,version:p.version,license:p.license??'UNKNOWN',notices:await notices(path.dirname(p.manifest_path))});
const seen=new Set();
for(const entry of await fs.readdir('node_modules/.pnpm',{withFileTypes:true})) {
  if(!entry.isDirectory()||entry.name==='node_modules')continue;
  const root=path.join('node_modules/.pnpm',entry.name,'node_modules');
  for(const name of await fs.readdir(root).catch(()=>[])) {
    const names=name.startsWith('@')?(await fs.readdir(path.join(root,name))).map(n=>`${name}/${n}`):[name];
    for(const n of names) {
      const folder=path.join(root,n);let p;try{p=JSON.parse(await fs.readFile(path.join(folder,'package.json'),'utf8'));}catch{continue;}
      const key=`${p.name}@${p.version}`;if(seen.has(key))continue;seen.add(key);
      packages.push({ecosystem:'npm',name:p.name,version:p.version,license:typeof p.license==='string'?p.license:JSON.stringify(p.license??'UNKNOWN'),notices:await notices(folder)});
    }
  }
}
packages.sort((a,b)=>`${a.ecosystem}/${a.name}/${a.version}`.localeCompare(`${b.ecosystem}/${b.name}/${b.version}`));
await fs.mkdir('docs/licenses',{recursive:true});for(const [file,bytes] of texts)await fs.writeFile(file,bytes);
await addReviewedNotices(packages);
const report={schemaVersion:1,lockDigests,upstreamNotices:sources,description:'Declared package licenses and available texts from resolved Cargo metadata and installed pnpm packages. Includes build/platform/dev packages; not all are distributed in the Windows app.',packages,standardTexts:prior.standardTexts};
await fs.writeFile('docs/DEPENDENCY_LICENSES.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({packages:packages.length,noticeTexts:texts.size,unknownLicenses:packages.filter(p=>p.license==='UNKNOWN').length,withoutRootNoticeText:packages.filter(p=>!p.notices.length).length}));
