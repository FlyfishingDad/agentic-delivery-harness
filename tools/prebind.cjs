'use strict';
const os=require('node:os');
const {fs,path,assert,sha,hash,json,serial,bounded,within,files,distinct,setEqual,sourcePath,indexCheck,command,flags}=require('./core.cjs');
const {policy,key,readPackages,snapshotIntegrity,nativeRows,compareRows}=require('./packages.cjs');
const {dependencies,metrics,lock}=require('./compiler.cjs');
const {contracts}=require('./contracts.cjs');
const {staticGate}=require('./static-gate.cjs');
const {checkCanonical}=require('./instructions.cjs');
const {pressure}=require('./pressure.cjs');
const client='StarterPlayer.StarterPlayerScripts.FamilyTDClient';
const parityKey=r=>[r.build,r.role,r.path].join('/');
function validateParity(places,reviews=[]){
  const approved=new Map(require('./parity.json').map(r=>[parityKey(r),r]));
  distinct(reviews.map(parityKey),'reviewed parity update');
  for(const r of reviews){
    const id=parityKey(r),old=approved.get(id);
    assert.deepEqual(r.previous,old?{TestLab:old.TestLab,Main:old.Main}:null,'previous parity '+id);
    assert(r.reason?.trim() && r.reviewer?.trim(),'parity review '+id);
    if(r.TestLab===r.Main)approved.delete(id);else approved.set(id,r);
  }
  const seen=[];
  for(const main of places.filter(q=>q.environment==='Main')){
    const lab=places.find(q=>q.build===main.build && q.role===main.role && q.environment==='TestLab');
    setEqual([...main.sources.keys()],[...lab.sources.keys()],key(main)+' cross-place path set');
    for(const [name,a] of main.sources){
      const b=lab.sources.get(name);assert.equal(a.class,b.class,name+' cross-place class');
      if(a.sha256===b.sha256)continue;
      const id=parityKey({...main,path:name}),r=approved.get(id);
      assert(r && r.class===a.class && r.Main===a.sha256 && r.TestLab===b.sha256,'unreviewed divergence '+id);
      seen.push(id);
    }
  }
  setEqual(seen,[...approved.keys()],'reviewed parity');
  for(const r of reviews){
    for(const env of ['Main','TestLab']){
      const q=places.find(q=>q.build===r.build && q.role===r.role && q.environment===env);
      assert.equal(q?.sources.get(r.path)?.sha256,r[env],'review does not describe actual pair '+parityKey(r));
    }
  }
  return Object.fromEntries(['published','recovery'].flatMap(b=>['Lobby','Gameplay'].map(r=>[b+'/'+r,seen.filter(s=>s.startsWith(b+'/'+r+'/')).length])));
}
function overlay(places,file){
  if(!file)return {changes:[],parity:[]};
  const doc=json(file),root=bounded(path.dirname(file),doc.staged);
  assert(doc.reviewer?.trim() && doc.architectureReview?.trim(),'semantic review of clients, panels, specialists and observers required');
  distinct(doc.changes.map(c=>c.package+'/'+c.path),'intended edits');
  const admitted=[];
  for(const q of places){
    const prefix=key(q)+'/src/';
    for(const [name,row] of q.sources){
      const rel=prefix+sourcePath(name),f=bounded(root,rel);
      if(!fs.existsSync(f))continue;
      admitted.push(rel);const bytes=fs.readFileSync(f),digest=sha(bytes);
      if(digest===row.sha256)continue;
      const c=doc.changes.find(c=>c.package===key(q)&&c.path===name);
      assert(c && c.before===row.sha256 && c.after===digest && c.reason?.trim(),'unexpected candidate edit '+rel);
      q.sources.set(name,{...row,sha256:digest,bytes:bytes.length,data:bytes,file:f});
    }
  }
  setEqual(files(root),admitted,'staged input');
  const actual=places.flatMap(q=>q.rows.filter(r=>r.sha256!==q.sources.get(r.path).sha256).map(r=>key(q)+'/'+r.path));
  setEqual(actual,doc.changes.map(c=>c.package+'/'+c.path),'intended changes');
  return doc;
}
function delta(now,base){
  return Object.fromEntries(['liveDebugLocals','upvalues','registers'].map(k=>[k,now[k]-base[k]]));
}
function measure(q,baseline,clientMetrics){
  const proposal=q.sources.get(client);if(!proposal)return;
  const {measurement:now,probe}=clientMetrics(proposal);
  const {measurement:before,probe:oldProbe}=clientMetrics(baseline);
  assert(now.declared<=before.declared,'FamilyTDClient net-new top-level locals '+key(q)+' '+before.declared+' -> '+now.declared);
  const limits={};
  for(const metric of ['liveDebugLocals','registers','upvalues']){
    const max=fn=>fn.reduce((a,b)=>a[metric]>=b[metric]?a:b);
    const peak=max(now.functions),old=max(before.functions);
    limits[metric]={current:peak,baseline:old,peakDelta:peak[metric]-old[metric]};
    if(metric==='registers')assert(peak.registers<=Math.max(200,old.registers),'client exceeds accepted register budget '+key(q));
  }
  return {...now,limits,pressureProbe:probe,addedPassingDelta:probe.addedPassing-oldProbe.addedPassing,declaredDelta:now.declared-before.declared,rootDelta:delta(now.root,before.root),
    warnings:now.functions.filter(f=>f.registers===190).map(f=>f.name+' #'+f.id+' reaches the 190-register limit')};
}
function protectedOutput(out,root,mode,places,changes){
  const parent=fs.realpathSync(path.dirname(path.resolve(out))),target=path.join(parent,path.basename(out));
  assert(!fs.existsSync(target),'output must be new '+target);
  const protectedRoots=places.flatMap(q=>[path.dirname(q.manifest),path.dirname(q.nativeFile),q.src]);
  if(mode==='snapshot')protectedRoots.push(root);
  if(changes)protectedRoots.push(bounded(path.dirname(changes),json(changes).staged));
  assert(protectedRoots.every(p=>!within(p,target) && !within(target,p)),'registered/place input output '+target);
  return target;
}
function post(q,manifest,filename){
  const record=json(manifest);assert.equal(record.role,q.role);assert.equal(record.baseHash,q.sha256,'post-bind baseline');
  assert.equal(record.native,q.role+'/'+filename,'post-bind filename');
  const native=fs.readFileSync(bounded(path.dirname(manifest),record.native));
  assert.equal(sha(native),record.sha256,'post-bind native');
  const expected=[...q.sources.values()].map(({path,class:cls,bytes,sha256})=>({path,class:cls,bytes,sha256}));
  compareRows(nativeRows(native),expected,'post-bind decoded');compareRows(record.sourceBindings,expected,'post-bind manifest');
  setEqual(record.changedSources,q.rows.filter(r=>r.sha256!==q.sources.get(r.path).sha256).map(r=>r.path),'post-bind changes');
  return {sha256:record.sha256,scripts:expected.length};
}
function invokeBinder(q,out,filename,synthetic=false){
  assert(/^[A-Za-z0-9][A-Za-z0-9_-]*\.rbxl$/.test(filename) || synthetic && filename==='fixture.bin','explicit output basename');
  assert(!fs.existsSync(out),'refuse existing binder output');
  const temp=fs.mkdtempSync(path.join(path.dirname(out),'.cat-bind-'));
  try{
    const sealed=path.join(temp,'sealed-input.bin');fs.writeFileSync(sealed,q.nativeBytes);
    const role=path.join(temp,q.role),src=path.join(role,'src');fs.mkdirSync(src,{recursive:true});
    for(const [name,v] of q.sources){
      const dest=path.join(src,sourcePath(name));fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,v.data);
    }
    fs.writeFileSync(path.join(temp,'Baseline.json'),serial([{role:q.role,native:sealed,filename,sha256:q.sha256,sourceCount:q.sources.size}]));
    const binder=path.join(__dirname,'Bind.cjs');assert.equal(hash(binder),lock.binder.sha256);
    command(process.execPath,[binder,temp]);const result=post(q,path.join(temp,q.role+'-Candidate-Bindings.json'),filename);
    fs.unlinkSync(sealed);fs.unlinkSync(path.join(temp,'Baseline.json'));
    fs.renameSync(temp,out);return result;
  }finally{if(fs.existsSync(temp))fs.rmSync(temp,{recursive:true});}
}
function gate(o){
  const start=performance.now();
  if(o.index){assert(!o.bind && !o.post && !o.changes && !o.facts,'index mode is independent');return {index:indexCheck(o.index,o.pin),elapsedMs:performance.now()-start};}
  const root=path.resolve(o.root||'.'),mode=o.mode||'snapshot';
  const instructions=mode==='canonical'?checkCanonical(root):null;
  const dir=dependencies();
  const {places:sealed,index}=readPackages(mode,root,o.map);
  const places=sealed.map(q=>({...q,sources:new Map(q.sources),before:q.sources}));
  const inventory=mode==='snapshot'?snapshotIntegrity(root,places):null;
  const changes=overlay(places,o.changes && path.resolve(o.changes));
  const changedPackages=new Set(changes.changes.map(c=>c.package));
  for(const q of places)q.staged=changedPackages.has(key(q));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cat-prebind-'));
  try{
    const qualified=staticGate(dir,sealed,places,tmp);
    const memo=new Map();
    function clientMetrics(row){
      if(!memo.has(row.sha256)){
        const file=path.join(tmp,'client-'+row.sha256+'.luau');
        fs.writeFileSync(file,row.data,{flag:'wx'});
        memo.set(row.sha256,{measurement:metrics(dir,file),probe:pressure(dir,file,tmp)});
      }
      return memo.get(row.sha256);
    }
    const clients={};
    for(const q of places){
      if(q.sources.has(client))clients[key(q)]=measure(q,q.before.get(client),clientMetrics);
    }
    const parity=validateParity(places,changes.parity),save=contracts(dir,places,tmp);
    for(const q of places.filter(q=>q.build==='published' && q.role==='Gameplay')){
      const pkg=key(q),candidate=changes.changes.some(c=>c.package===pkg) || ((o.bind || o.post) && o.package===pkg);
      // LB52B is the last pre-floor baseline. It remains readable for comparison and recovery.
      if(policy.release==='LB52B' && !candidate)continue;
      const measured=clients[pkg],floor=policy.activeClientHeadroom[q.environment];
      assert(measured.pressureProbe.addedPassing>=floor.minimumHeld,pkg+' held-local floor: '+measured.pressureProbe.addedPassing+' < '+floor.minimumHeld);
      assert(measured.root.registers<=floor.maximumChunkRegisters,pkg+' chunk register budget: '+measured.root.registers+' > '+floor.maximumChunkRegisters);
    }
    const result={mode,release:policy.release,flags:['-O1','-g2'],compiler:lock.luau,node:process.version,index,reviewSha256:policy.reviewSha256,inventory,instructions,
      roles:places.map(q=>({package:key(q),version:q.publishedVersion,native:q.sha256,bindings:q.rows.length})),changes:changes.changes,parity,clients,contracts:save,
      static:qualified.stats};
    if(o.facts){
      assert(!o.bind && !o.post,'record reviewed facts separately from binding');
      const target=protectedOutput(o.facts,root,mode,places,o.changes);
      fs.writeFileSync(target,serial(qualified.proposal)+'\n',{flag:'wx'});
    }
    if(qualified.errors.length){
      result.elapsedMs=Math.round(performance.now()-start);
      throw Object.assign(Error(qualified.errors.join('\n')), {audit:result});
    }
    if(o.bind||o.post){
      assert(!(o.bind&&o.post),'select bind or post');
      const q=places.find(q=>key(q)===o.package);assert(q && o.filename,'exact package and filename required');
      assert(/^[A-Za-z0-9][A-Za-z0-9_-]*\.rbxl$/.test(o.filename),'candidate filename');
      result.output=o.bind?invokeBinder(q,protectedOutput(o.bind,root,mode,places,o.changes),o.filename):post(q,o.post,o.filename);
    }
    result.elapsedMs=Math.round(performance.now()-start);return result;
  }finally{fs.rmSync(tmp,{recursive:true});}
}
if(require.main===module){
  let o;
  try{
    o=flags(process.argv.slice(2),['mode','root','map','changes','bind','post','package','filename','index','pin','json','facts']);
    const result=gate(o);
    if(o.json)fs.writeFileSync(o.json,serial({ok:true,...result})+'\n',{flag:'wx'});
    console.log('PASS',result.release||'index',result.roles?.map(q=>q.package+' '+q.bindings).join(', ')||result.index.count,Math.round(result.elapsedMs)+' ms');
    for(const [pkg,c] of Object.entries(result.clients||{}))console.log(pkg,'declared',c.declared,'peak debug locals',c.limits.liveDebugLocals.current.liveDebugLocals,'peak registers',c.limits.registers.current.registers,'peak upvalues',c.limits.upvalues.current.upvalues,...c.warnings);
  }catch(err){
    console.error('FAIL',err.message);
    if(o?.json && !fs.existsSync(o.json))fs.writeFileSync(o.json,serial({ok:false,error:err.message,...err.audit})+'\n',{flag:'wx'});
    process.exitCode=1;
  }
}
module.exports={gate,overlay,validateParity,post,invokeBinder,protectedOutput};
