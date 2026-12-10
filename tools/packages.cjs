'use strict';
const {fs,path,assert,sha,hash,json,serial,relative,bounded,files,distinct,setEqual,sourcePath,indexCheck}=require('./core.cjs');
const {parse}=require('./native.cjs');
const policy=require('./release-policy.json');
const ids={Main:{Lobby:113170636185568,Gameplay:89393109527326},TestLab:{Lobby:134744620864604,Gameplay:120037170388857}};
const key=q=>[q.build,q.environment,q.role].join('/');
const expected=['published','recovery'].flatMap(b=>Object.keys(ids).flatMap(e=>Object.keys(ids[e]).map(r=>[b,e,r].join('/'))));
function nativeRows(bytes,objects=parse(bytes).objects){
  const rows=[...objects.values()].filter(o=>o.Source).map(o=>({path:o.path.join('.'),class:o.class,bytes:o.Source.length,sha256:sha(o.Source)}));
  distinct(rows.map(r=>sourcePath(r.path)),'native script');
  return rows;
}
function verifyNative(bytes,digest,label){
  assert.equal(sha(bytes),digest,label+' native hash');
}
function verifyManifest(file,digest,label){
  assert.equal(hash(file),digest,label+' manifest hash');
}
function compareRows(left,right,label){
  const table=new Map(right.map(r=>[r.path,r]));
  setEqual(left.map(r=>r.path),right.map(r=>r.path),label);
  for(const r of left) assert.deepEqual(r,table.get(r.path),label+' '+r.path);
}
function oldPath(root,value){
  // Master records can retain their acquisition machine's absolute package prefix.
  const portable=value.replaceAll('\\','/');
  const i=portable.indexOf('/runtime/');
  return bounded(root,i===-1?portable:portable.slice(i+1));
}
function verifiedMap(root,map){
  const reg=json(bounded(root,'runtime/MasterPlanner/Current-Build.json'));
  const file=map?bounded(root,relative(map)):oldPath(root,reg.latestAcceptanceVerification);
  assert.equal(hash(file),policy.reviewSha256,'accepted review or explicit input map hash');
  const v=json(file);
  const index=indexCheck(oldPath(root,v.artifactIndex),v.indexSha256,true);
  const places=policy.places.map(pin=>{
    const {build,environment,role}=pin;
    const r=v.roles[build==='published'?'Candidates':'Recovery'][environment][role];
    if(build==='published') assert.equal(reg.publishedEnvironments[environment][role.toLowerCase()],r.publishedVersion,key(pin)+' current registration');
    else assert.equal(v.readers[environment][role.toLowerCase()],r.publishedVersion,key(pin)+' compatible revision');
    assert.equal(r.place,ids[environment][role]);assert.equal(r.publishedVersion,pin.publishedVersion);
    const manifest=oldPath(root,r.manifest);
    verifyManifest(manifest,pin.manifestSha256,key(pin));
    assert.equal(r.manifestSha256,pin.manifestSha256);
    const doc=json(manifest),native=oldPath(root,r.native);
    assert.equal(doc.sha256,pin.sha256);assert.equal(r.nativeSha256,pin.sha256);assert.equal(doc.role,role);
    assert.equal(path.resolve(bounded(path.dirname(manifest),doc.native)),path.resolve(native),'manifest native path');
    return {...pin,manifest,nativeFile:native,src:oldPath(root,r.sourceDirectory),rows:doc.sourceBindings};
  });
  return {places,index,review:file};
}
function snapshotMap(root){
  const release=json(bounded(root,'release.json'));
  assert.equal(release.release,policy.release);assert.equal(release.asOf,policy.asOf);
  setEqual(release.places.map(key),expected,'snapshot roles');
  const places=release.places.map(r=>{
    const pin=policy.places.find(q=>key(q)===key(r));
    const {manifestSha256,bindingDigest,...sanitized}=pin;
    assert.deepEqual(r,sanitized,'registered snapshot '+key(r));
    const folder=key(r),manifest=bounded(root,folder+'/bindings.json');
    return {...r,bindingDigest,nativeFile:bounded(root,folder+'/place.rbxl'),manifest,src:bounded(root,folder+'/src'),rows:json(manifest)};
  });
  return {places,index:'Canonical evidence index is outside this checkout.'};
}
function readPackages(mode,root,map){
  assert(['canonical','snapshot'].includes(mode),'mode must be canonical or snapshot');
  const data=mode==='canonical'?verifiedMap(root,map):snapshotMap(root);
  setEqual(data.places.map(key),expected,'roles');
  for(const q of data.places){
    assert.equal(q.placeId,ids[q.environment][q.role]);
    assert.equal(q.rows.length,q.scripts,key(q)+' count');
    assert.equal(sha(Buffer.from(serial(q.rows))),q.bindingDigest,key(q)+' binding manifest digest');
    q.nativeBytes=fs.readFileSync(q.nativeFile);verifyNative(q.nativeBytes,q.sha256,key(q));
    const {objects}=parse(q.nativeBytes);
    compareRows(nativeRows(q.nativeBytes,objects),q.rows,key(q)+' decoded native');
    q.runContexts=new Map([...objects.values()].filter(o=>o.Source).map(o=>[o.path.join('.'),o.runContext??0]));
    q.instancePaths=new Set([...objects.values()].map(o=>o.path.join('.')));
    const paths=q.rows.map(r=>sourcePath(r.path));setEqual(files(q.src),paths,key(q)+' source membership');
    q.sources=new Map();
    for(const r of q.rows){
      const file=bounded(q.src,sourcePath(r.path)),bytes=fs.readFileSync(file);
      assert.equal(bytes.length,r.bytes,r.path+' length');assert.equal(sha(bytes),r.sha256,r.path+' source hash');
      q.sources.set(r.path,{...r,file,data:bytes});
    }
  }
  return data;
}
const rootFiles=['.gitattributes','.gitignore','README.md','release.json'];
function exportPaths(places,tools=true){
  return [...rootFiles,...Object.keys(policy.planning),...places.flatMap(q=>[key(q)+'/place.rbxl',key(q)+'/bindings.json',...q.rows.map(r=>key(q)+'/src/'+sourcePath(r.path))]),...(tools?require('./export-tools.json').map(f=>'tools/'+relative(f)):[])].sort();
}
function snapshotIntegrity(root,places,withTools=true){
  const inventory=exportPaths(places,withTools);
  const scanned=files(root,['.git','SHA256SUMS']);
  setEqual(scanned,inventory,'export allowlist');
  const sums=fs.readFileSync(bounded(root,'SHA256SUMS'),'utf8').trimEnd().split(/\r?\n/).map(line=>{
    const m=/^([0-9a-f]{64})  (.+)$/.exec(line);assert(m,'bad checksum row');return {path:relative(m[2]),digest:m[1]};
  });
  setEqual(sums.map(r=>r.path),inventory,'SHA256SUMS');
  for(const r of sums){
    assert.equal(hash(bounded(root,r.path)),r.digest,'snapshot checksum '+r.path);
    if(r.path.startsWith('planning/'))assert.equal(r.digest,policy.planning[r.path],'approved planning content '+r.path);
    if(policy.rootDocs?.[r.path])assert.equal(r.digest,policy.rootDocs[r.path],'approved root content '+r.path);
  }
  return inventory.length;
}
module.exports={key,policy,ids,nativeRows,verifyNative,verifyManifest,compareRows,readPackages,exportPaths,snapshotIntegrity,rootFiles};
