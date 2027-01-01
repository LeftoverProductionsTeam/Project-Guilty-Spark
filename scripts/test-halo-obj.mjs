import assert from 'node:assert/strict';
import { auditQuickForgeMesh } from '../src/haloMeshIntegrity.ts';
import { fillCollisionImpacts, linkedCollisionSource, mccCollisionSource, mccCollisionMesh, exportMeshObj, mccRigidMesh, mccTexturedObj } from '../src/haloObj.ts';
const mesh={positions:[0,0,0,1,0,0,0,1,0],normals:[0,0,1,0,0,1,0,0,1],uvs:[0,0,1,0,0,1],indices:[0,1,2],label:'x',source:'halo-render-untextured',materialRanges:[{indexStart:0,indexCount:3,shaderTagId:0x1234,bspIndex:0,lightmapIndex:1}]};
let obj=exportMeshObj(mesh,'bloodgulch BSP');
assert.equal(obj.triangles,1);assert.equal(obj.vertices,3);assert.equal(obj.groups,1);
assert.match(obj.text,/^g shader_1234_bsp0_lm1$/m);
assert.match(obj.text,/^usemtl shader_1234_bsp0_lm1$/m);
assert.match(obj.text,/^f 1\/1\/1 2\/2\/2 3\/3\/3$/m);
assert.equal(exportMeshObj({...mesh,uvs:[]}).includesUvs,false);
assert.match(exportMeshObj({...mesh,materialRanges:[]}).text,/^g geometry$/m);
assert.match(exportMeshObj({...mesh,materialRanges:[],parts:[{name:'metal wall',indexStart:0,indexCount:3}]}).text,/^g part_metal_wall$/m);
assert.throws(()=>exportMeshObj({...mesh,positions:[NaN,...mesh.positions.slice(1)]}),/Invalid or extreme/);
assert.throws(()=>exportMeshObj({...mesh,uvs:[1]}),/Incomplete or corrupt/);
assert.throws(()=>exportMeshObj({...mesh,normals:[1]}),/Incomplete or corrupt/);
assert.throws(()=>exportMeshObj({...mesh,indices:[0,0,2]}),/Degenerate OBJ/);
assert.throws(()=>exportMeshObj({...mesh,indices:[0,1,100]}),/Invalid mesh vertex/);
assert.throws(()=>exportMeshObj({...mesh,materialRanges:[{...mesh.materialRanges[0],indexCount:4}]}),/surface group range/g);
assert.throws(()=>exportMeshObj({...mesh,materialRanges:[...mesh.materialRanges,...mesh.materialRanges]}),/surface group range/g);
console.log('PASS: real indexed OBJ positions/UVs/normals/material spans and malformed geometry guards');

// Pipe a section from a locally owned Zanzibar through stdin. No map data is retained.
if(process.argv.includes('--zanzibar-section')){
  const {readFileSync}=await import('node:fs');
  const {createHash}=await import('node:crypto');
  const digest=value=>createHash('sha256').update(value).digest('hex');
  const section=JSON.parse(readFileSync(0,'utf8'));
  assert.equal(digest(Buffer.from(section.buffer)),'d6db5c04d3bce7cb3817e71efe431697bd87952941c9be5d8d3400218197620e');
  const model=mccRigidMesh(section,'no_swimming');
  if(section.collision){
    const {collisionEdges}=await import('../src/haloGeometry.ts');
    const hull=mccCollisionMesh(section.collision);
    const lines=collisionEdges(hull);
    const points=lines.getAttribute('position');
    assert.equal(points.count,48);
    const expected=new Set(hull.indices.map(i=>hull.positions.slice(3*i,3*i+3).join(',')));
    const visible=new Set();
    for(let i=0;i<points.count;i++)visible.add([points.getX(i),points.getY(i),points.getZ(i)].join(','));
    assert.deepEqual(visible,expected);
    lines.dispose();
    console.log('Collision overlay: 24 edges, all 16 vertices in model space');
    const collision=exportMeshObj(hull);
    const block=mccCollisionSource(section.collision);
    const exported=linkedCollisionSource(mccCollisionMesh(section.collision));
    assert.ok(block.endsWith(exported));
    assert.match(exported,/^#\|usemtl collision$/m);
    const overrides={1:'ice'};
    const filled=fillCollisionImpacts(hull,overrides,'stone');
    assert.deepEqual(overrides,{1:'ice'});
    const complete=mccCollisionSource(section.collision,filled);
    assert.match(complete,/^#\|usemtl collision_ice$/m);
    assert.match(complete,/^#\|usemtl collision_stone$/m);
    assert.doesNotMatch(complete,/^#\|usemtl collision$/m);
    assert.deepEqual(fillCollisionImpacts(hull,filled,'wood'),filled);
    const groupedCollision=mccCollisionSource(section.collision,{1:'ice'});
    assert.match(groupedCollision,/^#\|usemtl collision_ice$/m);
    assert.match(groupedCollision,/^#\|usemtl collision$/m);
    assert.throws(()=>mccCollisionSource(section.collision,{99999:'ice'}),/no faces/);
    assert.throws(()=>mccCollisionSource(section.collision,{1:'bad'}),/supported CE/);
    assert.equal(exported.split('# spark-collision-v1').length,2);
    const [metadata,rows]=block.split('# spark-collision-v1\n');
    assert.ok(metadata.includes(String(section.collision.datum)));
    const source=rows.trimEnd().split('\n').map(line=>{
      assert.ok(line.startsWith('#|'));return line.slice(2);
    });
    const positions=source.filter(l=>l.startsWith('v ')).flatMap(l=>l.slice(2).split(' ').map(Number));
    const indices=source.filter(l=>l.startsWith('f ')).flatMap(l=>l.slice(2).split(' ').map(t=>Number(t.split('/')[0])-1));
    const audit=auditQuickForgeMesh({positions,indices});
    assert.equal(auditQuickForgeMesh(model).boundaryEdges,16);
    assert.deepEqual([audit.boundaryEdges,audit.edgeClosedShellCandidates,audit.windingConflicts,audit.nonManifoldEdges],[0,2,0,0]);
    assert.equal(source.filter(l=>l.startsWith('vn ')).length,16);
    assert.equal(source.filter(l=>l.startsWith('vt ')).length,16);
    assert.deepEqual(indices,mccCollisionMesh(section.collision).indices);
    assert.equal(collision.vertices,16);
    assert.equal(collision.triangles,24);
    for(const key of ['planes','edges','surfaces','vertices']){
      const bad=structuredClone(section.collision);
      bad[key].fill(255);
      assert.throws(()=>mccCollisionMesh(bad),/Collision/);
    }
    console.log('Collision passed');
  }
  const result=exportMeshObj(model,'no_swimming');
  const {copiedModelName,sparkObjFile,readModelPackage,setModelCopy,currentModelCopy,subscribeModelCopy,matchingModelCopy,withModelArtwork,workshopModelExport}=await import('../src/modelImport.ts');
  const changes=[];
  const stop=subscribeModelCopy(()=>changes.push(currentModelCopy()?.name));
  setModelCopy({name:'h2_no_swimming_e2de00c8',obj:result.text});
  const placement=structuredClone(currentModelCopy());
  setModelCopy(null);
  stop();
  assert.deepEqual(changes,['h2_no_swimming_e2de00c8',undefined]);
  assert.equal(placement.obj,result.text);
  assert.equal(result.vertices,40);
  assert.equal(result.triangles,24);
  assert(result.includesUvs&&result.includesNormals);
  assert.equal(digest(result.text),'f3402eec9f50b38c607ac585465fdcd81bfcb94e2ea853e8f47daecfdf4fe21c');
  for(let i=0;i<model.indices.length;i+=3){
    const [a,b,c]=model.indices.slice(i,i+3).map(index=>index*3);
    const edge=end=>[0,1,2].map(j=>model.positions[end+j]-model.positions[a+j]);
    const x=edge(b),y=edge(c);
    const cross=[0,1,2].map(j=>x[(j+1)%3]*y[(j+2)%3]-x[(j+2)%3]*y[(j+1)%3]);
    for(const offset of [a,b,c])assert(cross.reduce((sum,v,j)=>sum+v*model.normals[offset+j],0)>0);
  }
  // Reload the actual OBJ with an independent consumer. The upper face must
  // point at the top of the DDS rather than the post at the bottom of the atlas.
  const {OBJLoader}=await import('three/addons/loaders/OBJLoader.js');
  const {Raycaster,Vector3}=await import('three');
  const loaded=new OBJLoader().parse(result.text);
  const sample=(y,z)=>new Raycaster(new Vector3(1,y,z),new Vector3(-1,0,0)).intersectObject(loaded,true)[0].uv;
  assert(sample(0,.545).y>.95);
  assert(sample(0,.315).y<.33);
  assert(sample(.06,.44).x>sample(-.06,.44).x);
  if(section.images){
    const {unzipSync}=await import('three/addons/libs/fflate.module.js');
    const {decodeHaloDds,decodeSceneryMipmaps,copyTexture,currentTexture,subscribeTexture}=await import('../src/haloDds.ts');
    const {loadUserShaderTexture,withLocalImages}=await import('../src/haloTexture.ts');
    const updates=[];
    const unsubscribe=subscribeTexture(()=>updates.push(currentTexture()?.name));
    assert.equal(section.images.length,5);
    for(const [image,encoded] of section.images.entries()){
      const bytes=Uint8Array.from(Buffer.from(encoded,'base64'));
      const source={mapSha:'563bef8cc5f8f8cf28112eff44f4e1377e1f012b69f65e3e2e9a04484c497ca7',
        model:section.datum,shader:section.shader,bitmap:0xe2e000ca,image,payloadSha:digest(bytes.subarray(128))};
      const levels=decodeSceneryMipmaps(bytes.buffer);
      assert.equal(levels.length,7);
      let pixelOffset=128;
      for(const [i,level] of levels.entries()){
        const w=128>>i,h=256>>i;
        assert.deepEqual([level.width,level.height,level.format],[w,h,'DXT1']);
        const size=Math.ceil(w/4)*Math.ceil(h/4)*8;
        const one=bytes.slice(0,128+size);
        one.set(bytes.subarray(pixelOffset,pixelOffset+size),128);
        const dv=new DataView(one.buffer);
        dv.setUint32(12,h,true);dv.setUint32(16,w,true);dv.setUint32(28,1,true);
        assert.deepEqual(level.pixels,decodeHaloDds(one.buffer).pixels);
        pixelOffset+=size;
      }
      assert.equal(pixelOffset,bytes.length);
      assert.throws(()=>decodeSceneryMipmaps(bytes.buffer.slice(0,-1)),/incomplete/);
      const file=new File([bytes],'sign_'+image+'.dds',{type:'image/vnd-ms.dds'});
      const base='# Bitmap '+source.bitmap.toString(16)+' image '+image+' payload SHA-256 '+source.payloadSha+'\n'+result.text;
      const transferOrigin='# Halo 2 MCC map SHA-256 '+source.mapSha+'\n# Render model '+source.model.toString(16)+' shader '+source.shader.toString(16)+'\n# Bitmap '+source.bitmap.toString(16)+' image '+image+' payload SHA-256 '+source.payloadSha+'\n';
      const reexport=exportMeshObj({...mccRigidMesh(section),transferOrigin},'renamed');
      assert(reexport.text.startsWith(transferOrigin));
      assert.throws(()=>exportMeshObj({...mesh,transferOrigin:transferOrigin+'mtllib outside.mtl\n'}),/Invalid transfer source/);
      const combined=withModelArtwork({...placement,obj:base+(section.collision?mccCollisionSource(section.collision):'')},encoded,source.payloadSha);
      assert.equal(combined.name,placement.name+'_dds');
      const lines=combined.obj.split('# end-spark-dds\n')[0].trimEnd().split('\n');
      assert.equal(lines.shift(),'# spark-dds-v1 '+source.payloadSha);
      assert(lines.every(row=>row.startsWith('#:')&&row.length<=1026));
      assert.deepEqual(new Uint8Array(Buffer.from(lines.map(row=>row.slice(2)).join(''),'base64')),bytes);
      const exchanged={name:'gs_asset_01234567',obj:combined.obj.split('# end-spark-dds\n')[1]};
      assert.equal(await workshopModelExport(exchanged,source.payloadSha),exchanged);
      assert(!exchanged.obj.includes('# spark-dds-v1'));
      await assert.rejects(workshopModelExport(exchanged,undefined,async()=>[encoded,null,null]),/verified texture/);
      const restored=await workshopModelExport(exchanged,source.payloadSha,async()=>[encoded,null,null]);
      assert.equal(restored.obj,combined.obj);
      assert.equal(restored.name,'gs_asset_01234567_dds');
      const registered={kind:'obj',name:combined.name+'.obj',sha256:digest(combined.obj)};
      const library={assets:[registered]};
      assert.equal(await matchingModelCopy(library,combined),registered);
      if(section.collision)assert.equal(await matchingModelCopy(library,{...combined,obj:base}),undefined);
      assert.equal(await matchingModelCopy(library,{...combined,obj:combined.obj.replace(' image '+image+' ',' image '+(image+1)+' ')}),undefined);
      setModelCopy(combined,file);
      assert.equal(currentModelCopy(),combined);
      assert.throws(()=>setModelCopy(placement,new File([],'bad.dds')),/DDS/);
      assert.equal(currentModelCopy(),combined);
      setModelCopy(null);
      assert.equal(currentTexture(),file);
      const texture=await loadUserShaderTexture(currentTexture());
      try {
        const original={22:{name:'CE source'},23:{name:'other'}};
        const rendered=withLocalImages(original,{22:{file,texture}});
        assert.equal(rendered[22],texture);
        assert.equal(rendered[23],original[23]);
        assert.equal(original[22].name,'CE source');
        assert.equal(withLocalImages(original,{}),original);
        assert.deepEqual(texture.image.data,decodeHaloDds(bytes.buffer).pixels);
        assert.equal(texture.image.width,128);
        assert.equal(texture.image.height,256);
      } finally { texture.dispose(); }
      assert.deepEqual(new Uint8Array(await currentTexture().arrayBuffer()),bytes);
      assert.throws(()=>copyTexture(new File([],'bad.dds')),/DDS/);
      assert.equal(currentTexture(),file);
      if(image===section.images.length-1){
        copyTexture(null);
        assert.equal(currentTexture(),null);
        unsubscribe();
        copyTexture(null);
        assert.deepEqual(updates,[...section.images.map((_,i)=>'sign_'+i+'.dds'),undefined]);
        console.log('DDS copy, replace, rejection and release passed');
      }
      if(section.collision){
        const decoded=decodeHaloDds(bytes.buffer);
        const ce=unzipSync(mccTexturedObj(model,bytes,source,section.collision,decoded));
        const manifest=JSON.parse(Buffer.from(ce['source.json']).toString());
        assert.deepEqual(ce[manifest.texture],bytes);
        assert.equal(manifest.bitmapSource,'bitmaps/'+manifest.renderMaterials[0]+'.tif');
        assert.equal(manifest.bitmapTag,null);
        assert.equal(manifest.shaderTag,null);
        assert.equal(manifest.renderTriangles,model.indices.length/3);
        assert.equal(manifest.collisionTriangles,mccCollisionMesh(section.collision).indices.length/3);
        assert.ok(manifest.excluded.includes('original shader effects'));
        assert.throws(()=>mccTexturedObj({...model,normals:[]},bytes,source,section.collision,decoded),/UVs and normals/);
        assert.throws(()=>mccTexturedObj({...model,uvs:[0]},bytes,source,section.collision,decoded),/UVs/);
        // Exercise the archive boundary separately from the installed Rust encoder.
        const frame=Buffer.alloc(bytes.length+156);
        frame[47]=64;frame[57]=7;frame.write('blam',60);frame[69]=1;
        frame.writeUInt32BE(bytes.length-128,112);frame[151]=1;frame[163]=1;
        frame.write('bitm',frame.length-48);frame[frame.length-39]=1;
        frame[frame.length-35]=14;frame[frame.length-33]=3;
        frame.write('bitm',36);frame.set(bytes.subarray(128),172);
        frame.writeUInt16BE(decoded.width,frame.length-44);
        frame.writeUInt16BE(decoded.height,frame.length-42);
        frame.writeUInt16BE(levels.length-1,frame.length-28);
        frame.writeUInt32BE((~(await import('node:zlib')).crc32(frame.subarray(64)))>>>0,40);
        const packed=()=>unzipSync(mccTexturedObj(model,bytes,source,section.collision,decoded,frame));
        const included=packed(),infoTag=JSON.parse(Buffer.from(included['source.json']).toString());
        assert.equal(infoTag.bitmapTag,'tags/bitmaps/'+manifest.renderMaterials[0]+'.bitmap');
        assert.deepEqual(Buffer.from(included[infoTag.bitmapTag]),frame);
        assert.equal(infoTag.shaderTag,'tags/shaders/'+manifest.renderMaterials[0]+'.shader_model');
        const shaderTag=Buffer.from(included[infoTag.shaderTag]);
        assert.equal(shaderTag.toString('ascii',504,-1+shaderTag.length),'bitmaps\\'+manifest.renderMaterials[0]);
        assert.equal(shaderTag.readUInt32BE(40),(~(await import('node:zlib')).crc32(shaderTag.subarray(64)))>>>0);
        assert(!infoTag.pending.includes('CE bitmap tag creation'));
        assert.deepEqual(infoTag.physicsTags,[]);
        const withImpact=key=>unzipSync(mccTexturedObj(model,bytes,source,section.collision,decoded,frame,key));
        assert.throws(()=>withImpact('unknown'),/impact material/);
        const metal=withImpact('metal_thin'),meta=JSON.parse(Buffer.from(metal['source.json']).toString());
        assert.equal(meta.impactMaterial,'metal_thin');
        assert.equal(meta.physicsTags.length,2);
        const grouped=slots=>unzipSync(mccTexturedObj(model,bytes,source,section.collision,decoded,frame,'metal_thin',slots));
        const withoutDefault=slots=>unzipSync(mccTexturedObj(model,bytes,source,section.collision,decoded,frame,'',slots));
        assert.throws(()=>withoutDefault({1:'ice'}),/Fill unassigned groups/);
        const explicit=withoutDefault(fillCollisionImpacts(mccCollisionMesh(section.collision),{1:'ice'},'stone'));
        const assigned=JSON.parse(Buffer.from(explicit['source.json']).toString());
        assert.equal(assigned.impactMaterial,null);
        assert.equal(assigned.physicsTags.length,2);
        assert(!assigned.pending.includes('physics material assignment'));
        for(const [i,path] of assigned.physicsTags.entries()){
          const slot=assigned.collisionMaterialNames.indexOf(assigned.physicsMaterials[i]);
          assert.equal(assigned.physicsImpacts[i],slot===1?'ice':'stone');
          assert.equal(Buffer.from(explicit[path]).readUInt16BE(98),slot===1?31:2);
        }
        const mixed=grouped({1:'ice'}),info=JSON.parse(Buffer.from(mixed['source.json']).toString());
        assert.equal(info.collisionImpacts[1],'ice');
        assert.throws(()=>grouped({1:'bad'}),/collision group/);
        assert.throws(()=>grouped({999999:'ice'}),/collision group/);
        for(const [i,path] of info.physicsTags.entries()){
          const group=info.collisionMaterialNames.indexOf(info.physicsMaterials[i]);
          assert(group>=0);
          assert.equal(Buffer.from(mixed[path]).readUInt16BE(98),group===1?31:6);
        }
        assert.notEqual(meta.shaderTag,infoTag.shaderTag);
        for(const [dir,names] of [['physics',meta.physicsMaterials],['models',meta.renderMaterials]]){
          const jms=Buffer.from(metal[dir+'/base superhigh.jms']).toString().split('\n');
          assert.equal(Number(jms[8]),names.length);
          names.forEach((name,i)=>{
            assert.equal(jms[9+i*2],name);
            assert.match(name,/^[a-z0-9_]{1,30}[a-z]$/);
            assert.ok(metal['tags/shaders/'+name+'.shader_model']);
            if(dir==='physics')assert.ok(meta.collisionMaterialNames.includes(name));
          });
        }
        assert.deepEqual(meta.physicsTags,meta.physicsMaterials.map(name=>'tags/shaders/'+name+'.shader_model'));
        for(const path of [...meta.physicsTags,meta.shaderTag])assert.equal(Buffer.from(metal[path]).readUInt16BE(98),6);
        assert(!meta.pending.includes('physics material assignment'));
        frame[frame.length-113]^=1;
        assert.throws(packed,/different image data/);
        frame[frame.length-113]^=1;
        frame[frame.length-35]=16;
        assert.throws(packed,/does not match/);
        frame[frame.length-35]=14;
        frame.writeUInt16BE(0,frame.length-28);
        assert.throws(packed,/does not match/);
        const tiff=Buffer.from(ce[manifest.bitmapSource]);
        assert.equal(tiff.readUInt32LE(0),0x002a4949);
        const fields=new Map();
        for(let n=0;n<tiff.readUInt16LE(8);n++){
          const offset=10+12*n;
          fields.set(tiff.readUInt16LE(offset),tiff.readUInt32LE(offset+8));
        }
        assert.deepEqual([256,257,274,277,338].map(k=>fields.get(k)),[decoded.width,decoded.height,1,4,2]);
        assert.deepEqual(tiff.subarray(fields.get(273)),Buffer.from(decoded.pixels));
        for(const [dir,mesh] of [['models',model],['physics',mccCollisionMesh(section.collision)]]){
          const rows=Buffer.from(ce[dir+'/base superhigh.jms']).toString().trim().split('\n');
          assert.equal(rows[0],'8200');
          let at=12+Number(rows[8])*2;
          assert.equal(Number(rows[at++]),mesh.positions.length/3);
          for(let i=0;i<mesh.positions.length/3;i++,at+=8){
            const xyz=rows[at+1].split('\t').map(Number);
            for(let k=0;k<3;k++)assert.ok(Math.abs(xyz[k]/100-mesh.positions[i*3+k])<1e-7);
            if(mesh.uvs)for(let k=0;k<2;k++)assert.ok(Math.abs(Number(rows[at+5+k])-mesh.uvs[i*2+k])<1e-6);
          }
          assert.equal(Number(rows[at++]),mesh.indices.length/3);
          for(let i=0;i<mesh.indices.length;i+=3,at+=3)
            assert.deepEqual(rows[at+2].split('\t').map(Number),mesh.indices.slice(i,i+3));
          assert.equal(at,rows.length);
        }
        if(image===section.images.length-1)console.log('CE render and collision JMS, UVs, DDS and all TIFF pixels passed');
        const bundle=unzipSync(mccTexturedObj(model,bytes,source,section.collision));
        const objInfo=JSON.parse(Buffer.from(bundle['source.json']).toString());
        assert.equal(objInfo.collision.datum,0xe2e200cc);
        assert.equal(objInfo.collision.linkedInObj,true);
        const main=Object.keys(bundle).find(key=>key.endsWith('.obj')&&key!=='collision.obj');
        const readMain=files=>Buffer.from(files[main]).toString();
        assert(readMain(bundle).endsWith(mccCollisionSource(section.collision)));
        const overrides={1:'ice'};
        const cePlacement={rotation:[-1.36534,0,0],...(image%2?{position:[-13.63075,29.583698,-3.061773]}:{})};
        const packedObj=mccTexturedObj(model,bytes,{...source,cePlacement},section.collision,undefined,undefined,'metal_thin',overrides);
        const mixedObj=unzipSync(packedObj);
        const reopened=await readModelPackage(new Blob([packedObj]));
        const directName=copiedModelName(model.label,source.model);
        const direct=withModelArtwork({name:directName,obj:transferOrigin+'# CE impact metal_thin\n'+
          exportMeshObj(model,directName).text+mccCollisionSource(section.collision,overrides)},encoded,source.payloadSha);
        assert.deepEqual(reopened.placement,cePlacement);
        for(const placement of [undefined,{rotation:[1,2,3]},{rotation:[1,2,3],position:[4,5,6]}]){
          const saved=await sparkObjFile({...direct,placement});
          const restored=await readModelPackage(new File([saved],'renamed.obj'));
          assert.equal(restored.name,direct.name);
          assert.equal(restored.obj,direct.obj);
          assert.deepEqual(restored.placement,placement);
          if(placement?.position){
            const original=await saved.text();
            for(const altered of [original.slice(0,-8),original.replace('collision_ice','collision_mud'),
                original.replace('"position":[4,5,6]','"position":[4,6,5]'),original.replace('#:RERT','#:RERU')]){
              assert.notEqual(altered,original);
              await assert.rejects(readModelPackage(new File([altered],'changed.obj')),/changed or is incomplete/);
            }
            const broken=original.replace('"position":[4,5,6]','"position":[null,5,6]');
            await assert.rejects(readModelPackage(new File([broken],'broken.obj')),/Invalid position/);
          }
        }
        assert.equal(reopened.name,direct.name);
        assert.equal(digest(Buffer.from(reopened.obj)),digest(Buffer.from(direct.obj)));
        assert(reopened.obj.endsWith(mccCollisionSource(section.collision,overrides)));
        assert(reopened.obj.startsWith('# spark-dds-v1 '+source.payloadSha+'\n'));
        assert(!reopened.obj.includes('mtllib '));
        const corrupted=packedObj.slice();
        corrupted[100]^=1;
        await assert.rejects(readModelPackage(new Blob([corrupted])),/ZIP/);
        assert.deepEqual(JSON.parse(Buffer.from(mixedObj['source.json']).toString()).collision.groupOverrides,overrides);
        assert(readMain(mixedObj).endsWith(mccCollisionSource(section.collision,overrides)));
        assert.deepEqual(mixedObj['collision.obj'],bundle['collision.obj']);
        assert.throws(()=>mccTexturedObj(model,bytes,source,undefined,undefined,undefined,'',overrides),/Reset groups/);
        assert.equal(Buffer.from(bundle['collision.obj']).toString(),exportMeshObj(mccCollisionMesh(section.collision),'collision').text);
      }
      const basic=mccTexturedObj(model,bytes,source);
      const plain=await readModelPackage(new Blob([basic]));
      assert.equal(plain.placement,undefined);
      assert(!plain.obj.includes('spark-collision-v1'));
      assert.deepEqual(Buffer.from(plain.obj.split('\n').filter(x=>x.startsWith('#:')).map(x=>x.slice(2)).join(''),'base64'),Buffer.from(bytes));
      const zip=unzipSync(basic);
      const text=name=>Buffer.from(zip[name]).toString('utf8');
      const obj=text(Object.keys(zip).find(key=>key.endsWith('.obj')));
      const mtl=text(obj.match(/^mtllib (.*)$/m)[1]);
      assert.equal(mtl.match(/^newmtl (.*)$/m)[1],obj.match(/^usemtl (.*)$/m)[1]);
      const dds=zip[mtl.match(/^map_Kd (.*)$/m)[1]];
      assert.deepEqual(dds,bytes);
      const info=JSON.parse(text('source.json'));
      assert.equal(info.image,image);
      assert.equal(info.payloadSha,digest(dds.subarray(128)));
      assert.equal(new DataView(bytes.buffer).getUint32(28,true),7);
      assert.equal(decodeHaloDds(bytes.buffer).pixels.length,128*256*4);
      assert.throws(()=>mccTexturedObj(model,bytes,{...source,shader:0}),/matching local bitmap/);
    }
    console.log('PASS: five sign materials, OBJ/MTL references and byte-identical DDS mip chains');
  }
  for(const change of [
    row=>row.buffer.pop(),row=>row.buffer[348]=255,row=>row.buffer[256+208]=0,
    row=>row.buffer[4*16+12]=0,row=>row.triangles++,row=>row.bounds[1]=NaN,
  ]){
    const broken=structuredClone(section);
    change(broken);
    assert.throws(()=>mccRigidMesh(broken,'invalid'),/rigid scenery/);
  }
  console.log('PASS: Zanzibar rigid model OBJ, all face normals, UVs and six invalid section cases');
}
