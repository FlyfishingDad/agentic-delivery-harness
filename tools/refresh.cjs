'use strict';
const os=require('node:os');
const {fs,path,assert,sha,hash,json,serial,relative,within,files,bounded,setEqual,command,flags}=require('./core.cjs');
const {key,policy,readPackages,exportPaths,snapshotIntegrity}=require('./packages.cjs');
const {gate}=require('./prebind.cjs');
const remote='https://github.com/FlyfishingDad/CatTD-Project.git';
const git=(dir,...args)=>command('git',['-C',dir,...args]).toString().trim();
const head=dir=>git(dir,'rev-parse','HEAD');
const remoteHead=dir=>{const s=git(dir,'ls-remote','--exit-code',remote,'refs/heads/main');assert(/^[0-9a-f]{40}\s+refs\/heads\/main$/.test(s));return s.slice(0,40);};
function checkout(dir){
  assert.equal(git(dir,'--version'),'git version 2.56.0.windows.4','qualified Git for Windows');
  assert.equal(git(dir,'symbolic-ref','--short','HEAD'),'main');
  assert.equal(git(dir,'remote','get-url','--all','origin'),remote);
  assert.equal(git(dir,'remote','get-url','--push','--all','origin'),remote);
  assert.equal(git(dir,'status','--porcelain=v1','--untracked-files=all'),'','dirty checkout');
}
function privacy(file){
  const p=json(file);const age=Date.now()-Date.parse(p.verifiedAt);
  assert(age>=-60000 && age<15*60000 && p.repository_full_name==='FlyfishingDad/CatTD-Project' && p.visibility==='private' && String(p.id)==='1468070171' && p.default_branch==='main' && p.clone_url===remote,'fresh independent GitHub repository metadata required');
}
function auditTools(){
  const allow=require('./export-tools.json'),seal=require('./export-seal.json');
  setEqual(files(__dirname),allow,'tool export');
  setEqual(Object.keys(seal),allow.filter(n=>n!=='export-seal.json'),'tool seal');
  for(const [f,d] of Object.entries(seal))assert.equal(hash(bounded(__dirname,f)),d,'audited tool '+f);
}
function checkedClone(dir){
  for(const f of require('./export-tools.json')){
    assert.equal(hash(bounded(dir,'tools/'+f)),hash(bounded(__dirname,f)),'tool mirror '+f);
  }
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cat-clone-check-'));
  try{
    const receipt=path.join(tmp,'verified.json');
    command(process.execPath,[bounded(dir,'tools/prebind.cjs'),'--mode','snapshot','--root',dir,'--json',receipt]);
    const result=json(receipt);assert(result.ok);return result;
  }finally{fs.rmSync(tmp,{recursive:true});}
}
function stage(o){
  checkout(o.checkout);const base=head(o.checkout);assert.equal(remoteHead(o.checkout),base,'remote main advanced');
  assert(!fs.existsSync(o.out),'stage directory already exists');
  auditTools();
  const canonical=gate({mode:'canonical',root:o.root,map:o.map});
  const {places}=readPackages('canonical',o.root,o.map);
  const allow=exportPaths(places);
  const oldFiles=files(o.checkout,['.git']);
  const oldTracked=git(o.checkout,'ls-files','-z').split('\0').filter(Boolean);
  setEqual(oldFiles,oldTracked,'starting checkout (includes ignored files)');
  const parent=fs.realpathSync(path.dirname(path.resolve(o.out))),target=path.join(parent,path.basename(o.out));
  assert(!within(o.root,target) && !within(o.checkout,target),'use a separate staging destination');
  const temp=fs.mkdtempSync(path.join(parent,'.cat-snapshot-'));
  try{
    command('git',['clone','--no-local','--no-checkout','--branch','main',path.resolve(o.checkout),temp]);
    assert.equal(head(temp),base);
    const emit=(f,data)=>{const dest=path.join(temp,relative(f));fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,data,{flag:'wx'});};
    const layout=places.map(q=>{const {build,environment,role,placeId,publishedVersion,native,sha256,scripts}=q;return {build,environment,role,placeId,publishedVersion,native,sha256,scripts};});
    emit('release.json',serial({release:policy.release,asOf:policy.asOf,places:layout})+'\n');
    for(const q of places){
      const folder=key(q);emit(folder+'/place.rbxl',q.nativeBytes);emit(folder+'/bindings.json',serial(q.rows)+'\n');
      for(const s of q.sources.values())emit(folder+'/src/'+require('./core.cjs').sourcePath(s.path),s.data);
    }
    for(const f of ['.gitattributes','.gitignore','README.md',...Object.keys(policy.planning)]){
      const expected=policy.planning[f]||policy.rootDocs[f];
      const selected=policy.planningSources?.[f];
      if(selected)assert(f.startsWith('planning/') && selected.startsWith('runtime/'),'bounded reviewed planning source '+f);
      let bytes=fs.readFileSync(selected?bounded(o.root,selected):bounded(o.checkout,f));
      if(sha(bytes)!==expected && policy.documentUpdates?.[f]){
        const update=policy.documentUpdates[f];assert.equal(sha(bytes),update.previous,'unreviewed document '+f);
        bytes=Buffer.concat([bytes,Buffer.from('\n'+fs.readFileSync(bounded(__dirname,update.append),'utf8'))]);
      }
      assert.equal(sha(bytes),expected,'approved document '+f);
      emit(f,bytes);
    }
    for(const f of require('./export-tools.json'))emit('tools/'+f,fs.readFileSync(bounded(__dirname,f)));
    setEqual(files(temp,['.git']),allow,'staged export');
    emit('SHA256SUMS',allow.map(f=>hash(bounded(temp,f))+'  '+f).join('\n')+'\n');
    const result=checkedClone(temp);
    git(temp,'add','-A','--','.');
    const diff=git(temp,'diff','--cached','--name-status');
    if(diff){
      const who=field=>{try{return git(o.checkout,'config','--get','user.'+field);}catch{return field==='name'?'CatTD Release Backup':'cattd-backup@localhost';}};
      git(temp,'-c','user.name='+who('name'),'-c','user.email='+who('email'),'commit','-m','Back up '+policy.release+' accepted release and engineering tools');
    }
    assert.equal(git(temp,'status','--porcelain'),'');
    assert.equal(head(o.checkout),base);checkout(o.checkout);
    assert.equal(remoteHead(o.checkout),base,'remote main advanced during stage');
    fs.renameSync(temp,target);
    return {base,sha:head(target),tree:git(target,'rev-parse','HEAD^{tree}'),noop:!diff,diff,canonicalMs:canonical.elapsedMs,snapshotMs:result.elapsedMs,roles:result.roles};
  }finally{if(fs.existsSync(temp))fs.rmSync(temp,{recursive:true});}
}
function publish(o){
  checkout(o.checkout);auditTools();privacy(o.privacy);
  assert(/^[a-f0-9]{40}$/.test(o.sha) && head(o.stage)===o.sha,'expected prepared commit');
  assert.equal(git(o.stage,'status','--porcelain'),'','dirty stage');
  checkedClone(o.stage);
  const before=remoteHead(o.checkout),local=head(o.checkout);
  const base=git(o.stage,'rev-parse','HEAD^');
  assert.equal(git(o.stage,'show','-s','--format=%P',o.sha),base,'expected one prepared parent');
  assert(before===base || before===o.sha,'remote main changed');
  assert(local===base || local===o.sha,'checkout main changed');
  if(local!==o.sha){
    git(o.checkout,'fetch','--no-tags',path.resolve(o.stage),o.sha);
    checkout(o.checkout);assert.equal(head(o.checkout),local);
    git(o.checkout,'merge','--ff-only',o.sha);
  }
  if(before!==o.sha){
    privacy(o.privacy);
    assert.equal(remoteHead(o.checkout),base,'remote main changed before push');
    try{git(o.checkout,'push','origin',o.sha+':refs/heads/main');}
    catch(e){if(remoteHead(o.checkout)!==o.sha)throw Error('Backup pending. Remote readback differs: '+e.message);}
  }
  assert.equal(remoteHead(o.checkout),o.sha,'post-push remote SHA');checkout(o.checkout);
  return {repository:'FlyfishingDad/CatTD-Project',branch:'main',sha:o.sha,tree:git(o.checkout,'rev-parse','HEAD^{tree}')};
}
function readback(o){
  assert(!fs.existsSync(o.out),'clone destination must be new');
  command('git',['clone','--branch','main','--single-branch',remote,path.resolve(o.out)]);
  checkout(o.out);assert.equal(head(o.out),o.sha,'independent remote checkout SHA');assert.equal(remoteHead(o.out),o.sha);
  const result=checkedClone(o.out);checkout(o.out);
  return {repository:'FlyfishingDad/CatTD-Project',branch:'main',sha:o.sha,tree:git(o.out,'rev-parse','HEAD^{tree}'),release:policy.release,verifiedAt:new Date().toISOString(),status:'verified',clean:true,roles:result.roles,checksummedFiles:result.inventory,compileMs:result.elapsedMs};
}
if(require.main===module){
  try{
    const o=flags(process.argv.slice(2),['action','root','checkout','out','map','stage','sha','privacy','json']);
    const f={stage,publish,readback}[o.action];assert(f,'choose stage, publish or readback');
    const r=f(o);if(o.json)fs.writeFileSync(o.json,serial(r)+'\n',{flag:'wx'});console.log(serial(r));
  }catch(e){console.error('FAIL',e.message);process.exitCode=1;}
}
module.exports={stage,publish,readback,auditTools,privacy};
