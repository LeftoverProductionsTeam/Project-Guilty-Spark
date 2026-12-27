import {continuation46Requirements,continuation46Overrides} from './continuation46-evidence.mjs';
import {continuation45Requirements,continuation45Overrides} from './continuation45-evidence.mjs';
import {continuation44Requirements,continuation44Overrides} from './continuation44-evidence.mjs';
import {continuation43Requirements,continuation43Overrides} from './continuation43-evidence.mjs';
import {testBuildRequirements,testBuildOverrides} from './test-build-evidence.mjs';
import {nativeLoopOverrides} from './native-loop-evidence.mjs';
import {bitmapRestorationRequirements,bitmapRestorationOverrides} from './bitmap-restoration-evidence.mjs';
import {textureRecoveryRequirements,textureRecoveryOverrides} from './texture-recovery-evidence.mjs';
import {nativeAssetsRequirements,nativeAssetsOverrides} from './native-assets-evidence.mjs';
import {bspWorkshopRequirements,bspWorkshopOverrides} from './bsp-workshop-evidence.mjs';
import {continuation41Requirements,continuation41Overrides} from './continuation41-evidence.mjs';
import {continuation40Requirements,continuation40Overrides} from './continuation40-evidence.mjs';
import {continuation39Requirements,continuation39Overrides} from './continuation39-evidence.mjs';
import {continuation38Requirements,continuation38Overrides} from './continuation38-evidence.mjs';
// Reconcile historical requirement sources without equating their different IDs.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {API} from 'typescript/unstable/sync';
import {SyntaxKind} from 'typescript/unstable/ast';
import {visitEachChild} from 'typescript/unstable/ast/visitor';
import {workflowTraces,workflowTopicAliases} from './feature-ledger-evidence.mjs';
import { evidenceTopics, evidenceTopic, continuedRequirements, allRuntimeRequirements, runtimeContinuationRequirements, rowEvidenceOverrides } from './feature-ledger-evidence.mjs';
import {continuation35Requirements,continuation35Overrides} from './continuation35-evidence.mjs';
import {continuation36Requirements,continuation36Overrides} from './continuation36-evidence.mjs';
import {continuation37Requirements,continuation37Overrides} from './continuation37-evidence.mjs';
function parseCsv(text){let rows=[],row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(cell);cell='';}else if(c==='\n'&&!quoted){row.push(cell.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);row=[];cell='';}else cell+=c;}if(cell||row.length){row.push(cell);rows.push(row);}if(quoted)throw new Error('Unclosed CSV cell');return rows;}

const ledgerPath='docs/MASTER_FEATURE_LEDGER.csv';
const traceHeaders=['Prompt queue links','Workflow entry point','Frontend state / owner','Verified UI command paths','Native/core declaration paths','Native result / boundary','Related requirement IDs','Integration review'];
const slash=value=>value.split(String.fromCharCode(92)).join('/');
const csvQuote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
// Compute acceptance separately from prompt links, command paths and supplemental directives.
function completionCounts(acceptance){
 const totals=new Map();
 for(const status of acceptance.values())totals.set(status,(totals.get(status)??0)+1);
 const verified=totals.get('Verified')??0;
 return {requirements:acceptance.size,verified,incomplete:totals.get('Incomplete')??0,
   blocked:totals.get('Blocked')??0,explicitlyDeferred:totals.get('Explicitly deferred by owner')??0,
   percentVerified:Number((verified*100/acceptance.size).toFixed(2))};
}
const summaryOnly=process.argv.includes('--summary');
if(summaryOnly&&process.argv.length!==3)throw Error('Use --summary alone. It reads final acceptance without running integration checks.');
async function reconcileCurrent(){
 const originalText=await fs.readFile(ledgerPath,'utf8'),table=parseCsv(originalText),headers=table.shift();
 if(table.length!==475||new Set(table.map(row=>row[0])).size!==475)throw Error('Preserve all475 distinct requirement IDs before integration');
 const finalHeader='Final acceptance';
 const retainFinal=headers.at(-1)===finalHeader;
 const reviewEnd=retainFinal?headers.length-1:headers.length;
 if(reviewEnd!==19&&headers.slice(19,reviewEnd).join('|')!==traceHeaders.join('|'))throw Error('Unreviewed CSV columns; refuse to discard them');
 const acceptance=new Map(table.map(row=>[row[0],row.at(-1)]));
 const allowed=new Set(['Verified','Incomplete','Blocked','Explicitly deferred by owner']);
 if(retainFinal&&table.some(row=>row.length!==headers.length||!allowed.has(acceptance.get(row[0]))))throw Error('Missing or invalid final acceptance classification');
 const identity=rows=>crypto.createHash('sha256').update(JSON.stringify(rows.map(row=>row.slice(0,4)))).digest('hex');
 const originalIdentity=identity(table),before=table.map(row=>row.slice(0,19));
 // Compare the preserved identity columns with C63 (056bc69f), independent
 // of the mutable evidence fields. Counting distinct IDs misses substitutions.
 if(originalIdentity!=='a47797f3d35e6632c7889b0c1e084b56c05212653e01df53a2909fe5d3e9797a')
   throw Error('Historical requirement ID, feature, document or topic differs from the 475-row C63 ledger');
 const completion=retainFinal?completionCounts(acceptance):null;
 if(summaryOnly){
   if(!completion)throw Error('Final acceptance is missing. No completion counter is available.');
   console.log(JSON.stringify(completion));
   return;
 }
 const manifest=JSON.parse(await fs.readFile('docs/Master Engineering Prompts/MANIFEST.json','utf8'));
 if(manifest.length!==25||manifest.some((row,index)=>row.index!==index+4))throw Error('Numbered prompt manifest differs');
 const promptIdentity=crypto.createHash('sha256').update(JSON.stringify(manifest.map(item=>[item.index,item.filename,item.sha256]))).digest('hex');
 if(promptIdentity!=='bccab83f509975da0e510bab5f04ef24952efa11ecf7e657002d27e2dac8d39c')
   throw Error('Numbered prompt identities differ from the preserved #04–#28 manifest');
 const letteredTests=new Map();
 for(const item of manifest){
   const bytes=await fs.readFile(path.join('docs/Master Engineering Prompts',item.filename));
   if(bytes.length!==item.bytes||crypto.createHash('sha256').update(bytes).digest('hex')!==item.sha256)
     throw Error('Preserved prompt changed: '+item.filename);
   for(const [,letter,title] of bytes.toString('utf8').matchAll(/^### Test ([A-Z]) — (.+)$/gm)){
     const key=String(item.index).padStart(2,'0')+'-'+letter;
     if(letteredTests.has(key))throw Error('Duplicate archived test '+key);
     letteredTests.set(key,{title:title.trim(),index:item.index});
   }
 }
 const names=execFileSync('rg',['--files','src','src-tauri/src','src-tauri/examples','crates','-g','*.ts','-g','*.tsx','-g','*.rs'],{encoding:'utf8',maxBuffer:1024**2}).trim().split(/\r?\n/).map(slash);
 const sources=new Map();for(const name of names){const stat=await fs.lstat(name);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4*1024**2)throw Error('Unexpected source '+name);sources.set(name,await fs.readFile(name,'utf8'));}
 const declaredKinds=new Map();
 for(const row of table)for(let file of row[6].split(';').map(value=>value.trim().replaceAll('`','')).filter(Boolean)){
  if(file==='src-tauri/examples/qa_opence_ai')file+='.rs';
  const info=await fs.lstat(file).catch(()=>null);if(info?.isSymbolicLink())throw Error('Linked owner '+file);
  if(info?.isFile()){if(info.size>4*1024**2)throw Error('Declared owner too large '+file);declaredKinds.set(file,'file');if(!sources.has(file))sources.set(file,await fs.readFile(file,'utf8'));}
  else if(info?.isDirectory())declaredKinds.set(file,'directory');
 }
 const app=sources.get('src-tauri/src/app.rs'),marker='tauri::generate_handler![',registryText=app.slice(app.indexOf(marker)+marker.length).split(']')[0];
 if(!registryText.includes('bootstrap'))throw Error('Tauri registration source not recognized');
 const registered=new Map([...registryText.matchAll(/\b(?:\w+::)*\w+\b/g)].map(match=>[match[0].split('::').at(-1),match[0]]));
 const ipc=new Map(),api=new API();
 try{const snapshot=api.updateSnapshot({openProjects:[path.resolve('tsconfig.json')]});
  for(const [file,text] of sources){if(!file.startsWith('src/')||! /\.tsx?$/.test(file))continue;
   const source=snapshot.getProjects().map(project=>project.program.getSourceFile(path.resolve(file))).find(Boolean);if(!source)continue;
   const calls=[];let owner='module';const line=pos=>text.slice(0,pos).split('\n').length;
   function scan(node){const previous=owner;if([SyntaxKind.FunctionDeclaration,SyntaxKind.ArrowFunction,SyntaxKind.FunctionExpression,SyntaxKind.MethodDeclaration].includes(node.kind))owner=node.name?.text??node.parent?.name?.text??'callback';
    if(node.kind===SyntaxKind.CallExpression&&node.expression?.text==='call'&&node.arguments?.[0]?.kind===SyntaxKind.StringLiteral){calls.push({command:node.arguments[0].text,file,line:line(node.pos),owner});}
    visitEachChild(node,child=>{scan(child);return child;});owner=previous;
   }scan(source);ipc.set(file,calls);
  }snapshot.dispose();
 }finally{api.close();}
 // The separately archived November directives are grouped in the decision
 // ledger. Normalize checkout line endings only for these supplemental files.
 const archive='docs/Master Engineering Prompts';
 const ledger=await fs.readFile('docs/MASTER_FEATURE_LEDGER.md','utf8');
 // Link the user-facing catalog to the historical rows independently of
 // implementation traces. A guide or route alone never promotes a feature.
 const {SPARK_FEATURES,taskLabel}=await import('../src/featureCatalog.ts');
 const guideTable=ledger.split('## Learning center guide index')[1]?.split(/\r?\n## /)[0]??'';
 const dataRows=text=>text.split(/\r?\n/).filter(line=>line.startsWith('|')).slice(2)
   .map(line=>line.split('|').slice(1,-1).map(cell=>cell.trim()));
 // Family-level links alone missed all twelve integration tests in prompt 24.
 const testsTable=ledger.split('## Lettered acceptance tests')[1]?.split(/\r?\n## /)[0]??'';
 const testLinks=new Map();
 const cases=dataRows(testsTable);
 for(const [key,title,links] of cases){
   const test=letteredTests.get(key);
   if(!test||test.title!==title)throw Error('Unknown, repeated or renamed prompt test '+key);
   for(const id of links.split(', ')){
     if(!acceptance.has(id))throw Error('Unknown requirement '+id+' for test '+key);
     if(!testLinks.has(id))testLinks.set(id,new Set());
     testLinks.get(id).add(test.index);
   }
   letteredTests.delete(key);
 }
 if(letteredTests.size)throw Error('Unlinked prompt tests: '+[...letteredTests.keys()].join(', '));
 const indexed=new Map();
 for(const [title,key,links,status] of dataRows(guideTable)){
   const id=key.replaceAll('`','');
   if(indexed.has(id))throw Error('Duplicate guide entry: '+id);
   for(const ref of links.split(', ')){
     if(!acceptance.has(ref))throw Error('Unknown requirement '+ref+' for guide '+id);
   }
   indexed.set(id,{title,status});
 }
 for(const feature of SPARK_FEATURES){
   const recorded=indexed.get(feature.id);
   if(recorded?.title!==taskLabel(feature)||recorded.status!==feature.status)
     throw Error('Missing or changed Learning center guide: '+feature.id);
   indexed.delete(feature.id);
 }
 if(indexed.size)throw Error('Guide IDs missing from Spark: '+[...indexed].join(', '));
 const directives=dataRows(await fs.readFile('docs/DIRECTIVE_LEDGER.md','utf8'));
 if(crypto.createHash('sha256').update(JSON.stringify(directives.slice(0,34).map(row=>row[0]))).digest('hex')!=='9771ea6611b44a69706589fb63e2338f4a90ada11b62550d65711fb5fa827f01')
   throw Error('Check original directive identities against 345e080f');
 if(new Set(directives.map(row=>row[0])).size!==directives.length ||
    directives.some(row=>row.length!==7||!allowed.has(row.at(-1))))
   throw Error('Duplicate directive or missing final acceptance in docs/DIRECTIVE_LEDGER.md');
 const supplements=(await fs.readdir(archive)).filter(file=>file.startsWith('GS_')).sort();
 const supplementText=[];
 for(const file of supplements){
   if(!ledger.includes('](Master%20Engineering%20Prompts/'+file+')'))throw Error('Unlinked supplemental directive: '+file);
   const filePath=path.join(archive,file), info=await fs.lstat(filePath);
   if(!info.isFile()||info.size>4*1024**2)throw Error('Unexpected supplemental prompt '+file);
   supplementText.push([file,(await fs.readFile(filePath,'utf8')).replaceAll('\r\n','\n')]);
 }
 if(crypto.createHash('sha256').update(JSON.stringify(supplementText)).digest('hex')!=='b5e2456bdc35776415b20a87295f96b0148affd1e1ac806d657b66b3e7b2bd0b')
   throw Error('Archived supplemental directive set changed since e52c8a75. Review its workflow links and content.');
 const line=(text,pos)=>text.slice(0,pos).split('\n').length;
 const handler=command=>{const registeredName=registered.get(command);if(!registeredName)return null;const parts=registeredName.split('::'),file=parts.length>1?`src-tauri/src/${parts.at(-2)}.rs`:'src-tauri/src/app.rs',text=sources.get(file);if(!text)return null;const match=new RegExp(String.raw`\bfn\s+`+command+String.raw`\b`).exec(text);return match?`${file}:${line(text,match.index)}::${command}`:null;};
 const expand=(file,depth=0,visited=new Set())=>{if(visited.has(file)||!sources.has(file))return visited;visited.add(file);if(depth>=2)return visited;for(const match of sources.get(file).matchAll(/from\s+['"](\.[^'"]+)['"]/g)){const base=slash(path.posix.normalize(path.posix.join(path.posix.dirname(file),match[1])));for(const name of [base,base+'.tsx',base+'.ts'])if(sources.has(name)){expand(name,depth+1,visited);break;}}return visited;};
 // Only the UI traversal is common. Keep declarations, missing files,
 // acceptance and evidence owned by each individual requirement.
 const families=new Map(),covered=new Set();
 function workflowPaths(family,workflow){
  if(families.has(family))return families.get(family);
  const roots=workflow.ui.map(name=>`src/components/${name}.tsx`);for(const file of roots)if(!sources.has(file))throw Error('Missing UI owner '+file);
  const files=new Set(roots.flatMap(file=>[...expand(file)]));
  const commands=[...files].flatMap(file=>ipc.get(file)??[]).filter(value=>handler(value.command));
  const uniqueCommands=[...new Map(commands.map(value=>[value.command,value])).values()].sort((a,b)=>a.command.localeCompare(b.command));
  const trace=(family==='research'?[]:uniqueCommands.slice(0,12)).map(value=>`${value.file}:${value.line}::${value.owner} -> ${value.command} -> ${handler(value.command)}`);
  const paths={roots,uniqueCommands,trace};
  families.set(family,paths);
  return paths;
 }
 const reviews=[],out=table.map((row,index)=>{
  const topic=row[3],family=workflowTopicAliases[topic]??topic,workflow=workflowTraces[family];if(!workflow)throw Error('Unmapped workflow '+row[0]+'/'+topic);
  const {roots,uniqueCommands,trace}=workflowPaths(family,workflow);
  for(const number of workflow.prompts)covered.add(number);
  const declared=row[6].split(';').map(value=>value.trim().replaceAll('`','')).filter(Boolean),core=[];const missing=[];
  for(let file of declared){if(file==='src-tauri/examples/qa_opence_ai')file+='.rs';if(sources.has(file)||file.startsWith('crates/')){let text=sources.get(file);if(!text){try{text=execFileSync('git',['show','HEAD:'+file],{encoding:'utf8',maxBuffer:4*1024**2});}catch{missing.push(file);continue;}}const functions=[...text.matchAll(/\bpub(?:\([^)]*\))?\s+(?:async\s+)?fn\s+([A-Za-z_]\w*)/g)].slice(0,12);core.push(functions.length?functions.map(match=>`${file}:${line(text,match.index)}::${match[1]}`).join('; '):file);}
   else if(declaredKinds.get(file)==='directory')core.push(file+' (existing source directory)');else if(!declaredKinds.has(file))missing.push(file);
  }
  // A subsystem path proves wiring only. The original row's native/game gates
  // are retained and must be demonstrated before its status can be promoted.
  const review=(family==='research'?'Research capability has no completed native workflow. ':'Shared subsystem source path inspected; requirement-specific behavioral acceptance remains as recorded. ')+(missing.length?'Historical owner reference needs repair: '+missing.join('; ')+'. ':'')+(trace.length?`Registered native IPC found (${uniqueCommands.length} owner-slice commands; first12 shown).`:'Local UI/state or script workflow; no direct registered native IPC found in the two-hop owner slice.');
  reviews.push({id:row[0],family,commands:trace.length,missing});
  const prompts=[...new Set([...workflow.prompts,...(testLinks.get(row[0])??[])])].map(number=>'docs/Master Engineering Prompts/'+manifest.find(item=>item.index===number).filename).join('; ');
  const related=table.filter(other=>other[0]!==row[0]&&(workflowTopicAliases[other[3]]??other[3])===family).map(other=>other[0]).join('; ');
  return [...before[index],prompts,workflow.screens?.[row[0]]??workflow.screen,workflow.state+'; '+roots.join('; '),trace.join('\n')||'No direct native command in this UI slice',core.join('; ')||'See preserved Implementation files; native implementation is not established by this row',workflow.result,related||'No overlapping family row',review];
 });
 if(identity(out)!==originalIdentity||out.some((row,index)=>JSON.stringify(row.slice(0,19))!==JSON.stringify(before[index])))throw Error('Integration changed an original requirement or evidence field');
 const unlinked=manifest.filter(item=>!covered.has(item.index));
 if(unlinked.length)throw Error('Unlinked master prompts: '+unlinked.map(item=>item.filename).join(', '));
 const result={requirements:out.length,completion,linkedPrompts:covered.size,letteredTests:cases.length,linkedSupplements:supplements.length,guideLinks:SPARK_FEATURES.length,directives:directives.length,workflowFamilies:families.size,numberedPrompts:manifest.length,identitySha256:originalIdentity,withNativeCommandPaths:reviews.filter(row=>row.commands>0).length,researchRows:reviews.filter(row=>row.family==='research').map(row=>row.id),unresolvedHistoricalOwners:reviews.filter(row=>row.missing.length),nativeGameplayNewlyAccepted:false};
 const serialized=[...headers.slice(0,19),...traceHeaders,...(retainFinal?[finalHeader]:[])];
 const reviewed=retainFinal?out.map(row=>[...row,acceptance.get(row[0])]):out;
 const csv=[serialized,...reviewed].map(row=>row.map(csvQuote).join(',')).join('\n')+'\n';
 if(process.argv.includes('--check')&&result.unresolvedHistoricalOwners.length)
   throw Error('Missing implementation paths for '+result.unresolvedHistoricalOwners.map(row=>row.id).join(', '));
 if(process.argv.includes('--check')){if(originalText!==csv)throw Error('Feature workflow cross-reference is stale. Reconcile the current ledger before accepting this check.');}
 else if(originalText!==csv)await fs.writeFile(ledgerPath,csv);
 const htmlArgument=process.argv.find(argument=>argument.startsWith('--html='));
 if(htmlArgument){const output=path.resolve(htmlArgument.slice(7)),relative=path.relative(path.resolve('.'),output);if(!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative))throw Error('Choose an external derived review HTML; no runtime catalog is created');const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');await fs.writeFile(output,`<!doctype html><meta charset="utf-8"><title>Spark requirement workflow cross-reference</title><style>body{font:14px system-ui;background:#111b24;color:#ddebf2;margin:24px}input{width:90%;padding:10px}details{padding:10px;border-bottom:1px solid #456}dt{font-weight:bold;margin-top:12px}dd{white-space:pre-wrap;margin:4px 0;color:#bcd}summary{cursor:pointer}</style><h1>Requirement workflow cross-reference</h1>${completion?`<p><strong>${completion.verified} of ${completion.requirements} verified (${completion.percentVerified}%)</strong> · ${completion.incomplete} incomplete · ${completion.blocked} blocked · ${completion.explicitlyDeferred} explicitly deferred</p>`:"<p>Final acceptance unavailable</p>"}<p>Derived from MASTER_FEATURE_LEDGER.csv. Wiring evidence does not establish native/game/peer/release acceptance. ${escape(result.identitySha256)}</p><input aria-label="Filter requirements" placeholder="Requirement ID, feature, file, command, prompt or gate"><main>${reviewed.map(row=>`<details><summary>${escape(row[0])} - ${escape(row[1])}${retainFinal?" · "+escape(row.at(-1)):""}</summary><dl>${serialized.map((header,index)=>`<dt>${escape(header)}</dt><dd>${escape(row[index])}</dd>`).join('')}</dl></details>`).join('')}</main><script>document.querySelector('input').oninput=event=>{const query=event.target.value.toLowerCase();document.querySelectorAll('details').forEach(row=>{row.hidden=!row.textContent.toLowerCase().includes(query);});};</script>`);}
 console.log(JSON.stringify({...result,unresolvedHistoricalOwners:result.unresolvedHistoricalOwners.map(row=>({id:row.id,missing:row.missing}))}));
}
if(!process.argv.includes('--rebuild-history')){await reconcileCurrent();process.exit(0);}
if(parseCsv(await fs.readFile(ledgerPath,'utf8'))[0].length!==19)throw Error('Historical rebuild cannot overwrite integrated current evidence. Use the default current-ledger reconciliation.');

const rows=[];
const historic=await fs.readFile('docs/ORIGINAL_92_REQUIREMENTS_RECONSTRUCTION.md','utf8');
for(const line of historic.split(/\r?\n/)){
  if(!/^\|\s*(?:P\d{2}|NEW)-\d{3}\s*\|/.test(line))continue;
  const c=line.split('|').slice(1,-1).map(s=>s.trim());rows.push({source:'docs/ORIGINAL_92_REQUIREMENTS_RECONSTRUCTION.md',id:c[0],feature:c[1],previous:c[3],acceptance:c[4],code:c[2]});
}
const crosswalk=parseCsv(await fs.readFile('docs/PHASE3_10_FEATURE_TRACEABILITY.csv','utf8'));
for(const c of crosswalk.slice(1))rows.push({source:'docs/PHASE3_10_FEATURE_TRACEABILITY.csv',id:c[1],feature:c[2],previous:c[3],acceptance:c[4],code:''});
const master=[['native','Native Windows build, startup, protocol and clean-build verification'],['first-map','First playable original Halo CE arena with five game modes'],['bsp','Editable BSP extensions, terrain, tunnels, collision and portals'],['tag-roundtrip','Actual typed tag import/edit/dependency/export/reimport round-trip'],['world','Faithful actual BSP/models/textures/lightmaps world rendering'],['gametypes','Slayer, CTF, King, Oddball, Race, teleporters and scenario authoring'],['firefight','Compiled Firefight and actual Zombie Apocalypse restoration'],['campaign','First Contact campaign mission and cinematics'],['multiplayer','LAN/private hosting, co-op and real multiplayer AI acceptance'],['theme','Theme Forge and approved local Halo media'],['academy','Interactive Academy, original lore, creator credits and research'],['companions','Opt-in verified legacy companion tools'],['catalog','Community map review/download/verification/import workflow'],['legacy','Explicit cross-engine and legacy PowerPC game-content targets'],['safety','Source preservation, reversible edits, bounds, transactional exports'],['release','Cumulative source archive, checksums, executable and honest evidence ledger']];
for(const[id,feature]of master)rows.push({source:'docs/CONTINUATION_32_ENGINEERING.md (current master directive)',id:`C32-${id}`,feature,previous:'Current directive',acceptance:'Satisfy the explicit native/compiler/game/network acceptance for this requirement; source tests alone do not certify gameplay.',code:''});
const c33=[['textures','Real resource discovery, source-bound bitmap validation, RGB565/lightmaps and measured texture diagnostics'],['setup','Connect Your Halo Games; independent game/kit discovery and beginner folder checks'],['targets','Independent per-project MCC/CE targets, compatible builders and explicit CE tagset review'],['controls','Native MMB pan, RMB flight and reproduced label-lifecycle repair'],['snapshots','Periodic, manual and pre-build snapshots; retention and confirmed source-bound restore'],['community','Community statement, historical credits, licensing and contributor/support onboarding'],['github','Dedicated branch, reviewable summary/description and founder-controlled GitHub push'],['verification','Native screenshots, regression evidence, cumulative source and verified Windows artifacts'],['axis','Rotated asset selection and world-axis translation in Forge mode'],['lighting','Working native lighting and fog controls with saved overrides'],['frame','Curved transparent native window with themed minimize maximize restore and close controls'],['appearance','Source-authored map sky material detail lightmap atmosphere and player-start viewing'],['sounds','Map sounds from embedded and exact shared samples; PCM Xbox ADPCM and Vorbis playback']];
c33.push(['models','Actual owned weapon/item models and source Spartan spawn previews'],['undo','Configurable 100-entry default history and numeric-edit Ctrl+Z/redo'],['collision','Generated room collision and contained-tunnel compiler probe; general CSG gate retained'],['recursive','Recursive tag extract/export and compatible staged import with real 255-file acceptance'],['machinima','Independent source actor and camera rehearsal with bounded take recording'],['live','Guarded MCC live adapter with position readback and current-map inspection'],['scale','MCC live uniform scale with shared vehicle physics and suspension coupling'],['shared','Two-editor private QuickForge source sessions and per-editor undo'],['glass','Persistent whole-window transparency slider and color tint'],['onboarding','Remembered Halo and tools setup with searchable how-to/glossary']);
for(const[id,feature]of c33)rows.push({source:'docs/CONTINUATION_33_ENGINEERING.md (founder continuation)',id:'C33-'+id,feature,previous:'C33 implementation; actual editor acceptance is recorded separately from compiler/game/network tests.',acceptance:'Use C33 native tests and artifact verification; retain blocked/not-run engine gates.',code:'C33 code and documentation; see CONTINUATION_33_ENGINEERING.md'});
const workspaces=[['unified-live','Unified World Edit / QuickForge / Live tabs with source-matched game poses and live gizmos'],['mcc-visuals','MCC v13 BSP models textures lightmaps sky lighting and fog'],['map-documents','Independent open map tabs undo histories and native window handoff'],['asset-transfer','Source-linked Halo model placements and verified cross-map OBJ copies'],['director','Dedicated Machinima camera timeline lens guides and PNG/WebM capture'],['dark-glow','Dark Glow palette with editable accents and white text']];
for(const[id,feature]of workspaces)rows.push({source:'docs/LIVE_EDITOR_WORKSPACES.md',id:'C33W-'+id,feature,previous:'Workspace extension; native source/runtime evidence is separate from engine spawning, BSP replacement and peer replication.',acceptance:'See workspaces-extension-verification.json; retain unsupported runtime operations as explicit gates.',code:'See LIVE_EDITOR_WORKSPACES.md for the supported operation and implementation scope.'});
rows.push(...continuedRequirements, ...allRuntimeRequirements, ...runtimeContinuationRequirements,...continuation35Requirements,...continuation36Requirements,...continuation37Requirements,...continuation38Requirements,...continuation39Requirements,...continuation40Requirements,...continuation41Requirements,...bspWorkshopRequirements,...nativeAssetsRequirements,...textureRecoveryRequirements,...bitmapRestorationRequirements,...testBuildRequirements,...continuation43Requirements,...continuation44Requirements,...continuation45Requirements,...continuation46Requirements);
const headers=['Requirement ID','Feature or capability','Source document','Related topic','Priority','Current state','Implementation files','Actual supported operation','Missing functionality','Current evidence','Required acceptance test','Dependencies and blockers','Next implementation action','Historical assessment','Exact target / build','Evidence level','Evidence location / command','Risk','Gate'];
const out=[headers];
const seen=new Set();
for(const row of rows){
  const key=`${row.source}:${row.id}`;
  if(seen.has(key))throw new Error(`Duplicate requirement ${key}`);
  seen.add(key);
  const group=evidenceTopic(row);
  if(!evidenceTopics[group])throw new Error(`Unknown current evidence domain: ${row.id}/${group}`);
  const override=continuation46Overrides[row.id]??continuation45Overrides[row.id]??continuation44Overrides[row.id]??continuation43Overrides[row.id]??nativeLoopOverrides[row.id]??continuation41Overrides[row.id]??testBuildOverrides[row.id]??bitmapRestorationOverrides[row.id]??textureRecoveryOverrides[row.id]??nativeAssetsOverrides[row.id]??bspWorkshopOverrides[row.id]??continuation40Overrides[row.id]??continuation39Overrides[row.id]??continuation38Overrides[row.id]??continuation37Overrides[row.id]??continuation36Overrides[row.id]??continuation35Overrides[row.id]??rowEvidenceOverrides[row.id]??{};
  const data={...evidenceTopics[group],...override};
  // A row-specific missing capability is also its current gate unless an
  // independently worded gate was explicitly supplied. Do not retain a
  // broader domain's stale gate after correcting the row's actual gap.
  if(override.gap!==undefined&&override.gate===undefined)data.gate=override.gap;
  if(!data.operation)throw new Error(`Missing current evidence domain: ${row.id}/${group}`);
  // The historical status and code string stay visible, but never determine a
  // present implementation verdict or masquerade as a supported operation.
  const previous=[row.previous,row.code?`Historical code/evidence: ${row.code}`:null].filter(Boolean).join('; ');
  const acceptance=[row.acceptance,data.acceptance].filter(Boolean).join(' / Current gate: ');
  out.push([row.id,row.feature,row.source,group,data.priority,data.state,data.files,data.operation,data.gap,data.evidence,acceptance,data.gate,data.next,previous,data.target,data.level,data.evidence,data.risk,data.gate]);
}
// Later continuations keep their audited append-only records in the ledger.
// Regenerating older historical tables must not silently delete that evidence.
const appended=parseCsv(await fs.readFile('docs/MASTER_FEATURE_LEDGER.csv','utf8')).slice(1).filter(row=>{
  const continuation=/^C(\d+)-/.exec(row[0]??'');return continuation&&Number(continuation[1])>=47;
});
const currentIds=new Set(out.slice(1).map(row=>row[0]));
for(const row of appended){
  if(row.length!==headers.length||!row.every(Boolean)||!evidenceTopics[row[3]]||currentIds.has(row[0]))throw new Error(`Invalid or duplicate appended continuation record: ${row[0]}`);
  currentIds.add(row[0]);out.push(row);
}
const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
await fs.writeFile('docs/MASTER_FEATURE_LEDGER.csv',out.map(row=>row.map(quote).join(',')).join('\n')+'\n');
const counts={historical92:rows.filter(r=>r.source.includes('ORIGINAL_92')).length,historicalCrosswalk:crosswalk.length-1,currentMasterFamilies:master.length,continuation33Families:c33.length,workspaceFamilies:workspaces.length,continuedRequests:continuedRequirements.length,allRuntimeRequirements:allRuntimeRequirements.length,runtimeContinuation:runtimeContinuationRequirements.length,appendedContinuations:appended.length,totalRows:out.length-1};
await fs.writeFile('docs/MASTER_FEATURE_LEDGER.md',`# Living feature ledger — Integrated workbench\n\nC48 appends five records for shared BSP source, recoverable pending edits, scoped Radmin networking, bounded endurance and local history integrity. All prior 421 rows remain byte-identical; the ledger now has 426 rows. Three-process compiler/UI acceptance remains separate from cross-computer, Steam and gameplay gates. See [C48 evidence and limits](CONTINUATION_48_ENGINEERING.md).\n\nC47 retains its three native readback and failed-lifecycle evidence records. See [C47 evidence](CONTINUATION_47_ENGINEERING.md).\n\nC46 adds five records for complete native sound chains, compiler false-success refusal, corrected JMA hierarchy, measured complete export and precise AI coverage. Native compiler/readback acceptance remains separate from game listening and replication; final native runtime faults remain. See [C46 evidence and gates](CONTINUATION_46_ENGINEERING.md).\n\nC45 adds five source-only native recovery, fault reporting, semantic comparison and measured diagnostic records. CE/MCC compilation is verified; the final zombie runtime trial is refused for an extreme actor position and native tag faults remain. The verified desktop packages remain C44. See [C45 evidence and open gates](CONTINUATION_45_ENGINEERING.md).\n\nC43 adds durable acknowledged local-window history, explicit writer handoff and observed views, an original BSP Atlas and a native CE two-region assembly. The private server loaded with a player; the new two-way traversal and four-region expansion remain unaccepted. Three paired inventory runs retain identical metadata with a faster initial scan. See [C43 evidence and gates](CONTINUATION_43_ENGINEERING.md).\n\nC42 adds direct tool downloads/selected-app launching, independent Halo preview defaults, a bounded shared external-tool handoff, native-equivalent serialization review, cross-map focused-save correction and working-directory-independent runtime discovery. Three independent processes and actual native compilation are verified on one computer; universal tools, direct-map writers, multi-computer LAN/VPN and game-peer replication remain open. See [C42 evidence and limits](C42_SHARED_EXTERNAL_EDITING.md).\n\nC41 adds seven Smart Edit/direct/source/visual/live/workflow/asset records while preserving all prior IDs and gates. The later [native-loop follow-through](NATIVE_LOOPING_EMITTERS.md) updates the existing sound-event requirement with exact MCC bank/source/compiler evidence and keeps game acceptance open. See [C41 routing and native evidence](CONTINUATION_41_ENGINEERING.md).\n\nThe [test-build readiness audit](TEST_BUILD_READINESS.md) adds checked Custom Edition setup and scoped private engine observations, preserves failed client joins, and keeps all roadmap gates explicit.\n\nThe [original bitmap restoration](ORIGINAL_BITMAP_RESTORATION.md) adds three bounded native reader/inspection records: packed-color pixels, exact same-source image-array witnesses and compact tag previews. Two unproven images, non-flat layouts and direct-map/gameplay gates remain explicit.\n\nThe [texture resource recovery acceptance](TEXTURE_RESOURCE_RECOVERY.md) adds exact-pin location recovery, explicit per-image coverage and complete preview resource identities. These are bounded editor/resource results; missing images and game/direct-map gates remain open.\n\nThe [native asset and animated showcase acceptance](NATIVE_ASSETS_AND_SHOWCASE.md) adds eight bounded current records while preserving all earlier IDs, source safeguards and open game/direct-map gates.\n\nThe [connected source integration](WORKBENCH_INTEGRATION.md) retains native static OBJ/object authoring and C39 three-process evidence. The [reviewed CE recovery and workflow follow-through](CE_SOURCE_RECOVERY.md) adds explicit corrected-source CE compilation, object stacking and Back/Forward navigation. Existing ledger IDs and historical requirements remain preserved; animated assets, direct compiled-map editing, arbitrary collaborative imports and runtime/game-peer goals keep independent open gates.\n\n[Complete cumulative ledger](MASTER_FEATURE_LEDGER.csv) retains all ${counts.historical92} original reconstructed requirements, ${counts.historicalCrosswalk} historical crosswalk rows, ${master.length} C32 directive families, ${c33.length} C33 families and ${workspaces.length} workspace families. It adds ${continuedRequirements.length} distinct later founder requests and ${allRuntimeRequirements.length} all-runtime directive entries and ${runtimeContinuationRequirements.length} newer runtime, lobby and setup requirements, plus ${continuation35Requirements.length} C35 workspace/director/catalog requirements and ${continuation36Requirements.length} C36 native preservation/interoperability requirements, plus ${nativeAssetsRequirements.length} native asset/showcase follow-through entries, plus ${textureRecoveryRequirements.length} texture recovery entries, plus ${bitmapRestorationRequirements.length} original bitmap restoration entries, plus 6 C43 window/Atlas/native-world/performance/launch records and 4 C44 renderer/native-AI/conversion/direct-map-boundary records and 5 C45 native-recovery/health/performance/AI/equivalence records, for ${rows.length} evidence records. Source IDs are retained independently; overlapping rows are not unique-feature counts or completion totals.\n\nEach row separates the actual bounded operation from its historical assessment and records the exact target/build, evidence level/location/procedure, unresolved functionality, acceptance, risk, gate and next action. Explicit ID mappings replace stale keyword guesses: rooms are geometry, build identity is preservation, sound mixing is audio, and community provenance is distinct from network support. The generator refuses an unmapped requirement rather than silently assigning a misleading category. Historical source tables remain unchanged. C37 adds six source-aware workbench records, C38 adds six native-tool records C39 adds ten SparkLink phase records and C40 adds eight native-integrity/companion/consolidation records without dropping prior IDs. The Native BSP Workshop adds five source/editor/native-build/gameplay/interoperability records. See [Workshop acceptance and remaining gates](BSP_WORKSHOP.md). See [C40 native integrity, companion boundaries and verified consolidation](CONTINUATION_40_ENGINEERING.md). See [C39 SparkLink evidence](CONTINUATION_39_ENGINEERING.md), [architecture](SPARKLINK_ARCHITECTURE.md) and the explicitly open native-tag/import/runtime phases. See [C38 engineering](CONTINUATION_38_ENGINEERING.md) for the shared catalog, managed native operations, source revisions and remaining ecosystem gates.\n\nSee [C37 native tools, live byte checks and recovery](CONTINUATION_37_ENGINEERING.md) for current handoff and integrity scope. Filesystem events do not prove a writer process; valid CRCs do not prove semantic correctness.\n\nEvidence levels distinguish unknown, unsupported, upstream-declared, implemented, locally tested and multiplayer-tested claims. Native compiler/GUI evidence is identified as such; it does not establish game loading, collision traversal, peer agreement, complete rendering/audio parity or player scale. Historical C33 evidence is labeled and linked, not presented as a fresh C36 gameplay test. The 128-player goal retains real 2/8/16/32/64/128-client gates and remains unaccepted.\n\nCurrent implementation details and test results are in [the master consolidation report](MASTER_CONSOLIDATION.md), [the C37 engineering report](CONTINUATION_37_ENGINEERING.md), [the C36 engineering report](CONTINUATION_36_ENGINEERING.md), [native portability policy](NATIVE_PORTABILITY.md), [the C35 engineering report](CONTINUATION_35_ENGINEERING.md), [C35 thread release](C35_THREAD_RELEASE.md), [C35 authored looping audio](C35_LOOPING_AUDIO.md), [C35 Director audio export](C35_DIRECTOR_AUDIO.md), [C35 live-session recovery](C35_LIVE_SESSION_RECOVERY.md), [the C34 engineering report](CONTINUATION_34_ENGINEERING.md), [exact compatibility matrix](COMPATIBILITY_MATRIX.md), [native gameplay/audio record](NATIVE_GAMEPLAY_AND_AUDIO.md), [four-map challenge](FOUR_MAP_CHALLENGE.md) and [Reclamation record](RECLAMATION_AND_WORKFLOW_POLISH.md). In particular, native dual wield/player sword/lunge, arbitrary live object creation, live BSP replacement, game-peer AI/live-edit replication, full render/audio parity and third-person aim correction remain open. Bounded verified-source scenery additions now compile; arbitrary compiled-cache structural edits and unadmitted placement classes retain separate build gates.\n\nThe current record includes implemented in-app map download/import with native HTTP/storage tests, actual authored-portal compiler/PVS readback, external-save revision/conflict tests, strict native invitation handoffs, dependency setup and private host-control transport tests. Each keeps its native UI, actual game/server connection and gameplay gate separate. An official URI or different-client handoff is not an MCC game-protocol bridge, and a configured capacity is not measured scale.\n\nAll-runtime scope remains intact: classic PC/CE/demo/trial/dedicated/extensions, Mac Intel/PowerPC/HaloMD, Xbox-derived content, MCC edition/distribution/platform profiles, community runtimes and future Halo engine families. A descriptor is not an implemented executable/converter/network adapter. Owning MCC, inspecting a cache, exporting source, starting another runtime and joining its protocol remain separate gates.\n\nThe intentionally trimmed \`latestspark.zip\` is an uploaded review snapshot, not a broken release. Earlier documents still describe incomplete literal recovery of some Phase 3–7 conversations; this ledger does not claim every original message was recovered word for word. It retains every accessible requirement without treating older status text as current truth.\n\nRegenerate with \`node scripts/update-feature-ledger.mjs\`. Audited evidence is maintained in \`scripts/feature-ledger-evidence.mjs\`, \`scripts/continuation35-evidence.mjs\` and \`scripts/continuation36-evidence.mjs\`; every new row must have an explicit domain or ID mapping. No merge/push is implied by regeneration.\n`);
console.log(JSON.stringify(counts));
