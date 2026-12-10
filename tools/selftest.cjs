'use strict';
const os=require('node:os');
const {fs,path,assert,sha,hash,json,serial,sourcePath,bounded,files,indexCheck,setEqual,command,flags}=require('./core.cjs');
const {readPackages,key,verifyNative,verifyManifest,compareRows,exportPaths,snapshotIntegrity}=require('./packages.cjs');
const {compile,metrics,dependencies}=require('./compiler.cjs');
const {pressure}=require('./pressure.cjs');
const {invokeBinder,post,protectedOutput}=require('./prebind.cjs');
const {checkCanonicalSize,checkMirror}=require('./instructions.cjs');
const {staticGate}=require('./static-gate.cjs');
const z=require('node:zlib');
function synthetic(){
  const word=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;};
  const str=s=>Buffer.concat([word(Buffer.byteLength(s)),Buffer.from(s)]);
  const chunk=(tag,b,compressed=false)=>{
    const body=compressed?z.zstdCompressSync(b):b;
    return Buffer.concat([Buffer.from(tag),word(compressed?body.length:0),word(b.length),word(0),body]);
  };
  const prop=(name,val)=>chunk('PROP',Buffer.concat([word(3),str(name),Buffer.from([1]),str(val)]),true);
  const bytes=Buffer.concat([Buffer.alloc(32),chunk('INST',Buffer.concat([word(3),str('ModuleScript'),Buffer.from([0]),word(1),word(0)])),prop('Name','Example'),prop('Source','return 1'),chunk('PRNT',Buffer.concat([Buffer.from([0]),word(1),word(0),Buffer.from([0,0,0,1])]))]);
  const data=Buffer.from('return 2');
  const row={path:'Example',class:'ModuleScript',bytes:8,sha256:sha(Buffer.from('return 1'))};
  return {role:'Gameplay',nativeBytes:bytes,sha256:sha(bytes),rows:[row],sources:new Map([['Example',{...row,data,sha256:sha(data)}]])};
}
function test(o){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cat-gate-tests-')),results=[];
  const dir=dependencies(),pkg=readPackages(o.mode||'canonical',o.root).places;
  const record=(name,details={})=>results.push({name,...details});
  function refusal(name,fn,re){
    let message;try{fn();}catch(e){message=e.message;}
    assert(message && re.test(message),name+' expected '+re+' got '+message);record(name,{rejected:message.split('\n')[0]});
  }
  try{
    const instructions=path.join(tmp,'instructions'),legacy=path.join(instructions,'legacy');
    fs.mkdirSync(instructions);
    const canonical=path.join(instructions,'AGENTS.md');
    fs.writeFileSync(canonical,Buffer.alloc(10000,0x41));
    assert.equal(checkCanonicalSize(instructions),10000);record('inclusive 10,000-byte instruction limit');
    fs.appendFileSync(canonical,'A');
    refusal('10,001-byte instruction refusal',()=>checkCanonicalSize(instructions),/move historical notes/i);
    const mirror=path.join(o.root,'runtime/MasterPlanner/History/Housekeeping-20261202T045118Z/Frozen-AGENTS.mirror.md');
    if((o.mode||'canonical')==='canonical'){
      assert.equal(checkMirror(legacy,mirror),'absent');record('absent legacy directory skips mirror');
      fs.mkdirSync(legacy);
      refusal('missing legacy mirror in present directory',()=>checkMirror(legacy,mirror),/restore the frozen/i);
      const copy=path.join(legacy,'AGENTS.md');
      fs.mkdirSync(copy);
      refusal('unreadable legacy mirror path',()=>checkMirror(legacy,mirror),/expected a plain mirror/i);
      fs.rmdirSync(copy);fs.copyFileSync(mirror,copy);
      assert.equal(checkMirror(legacy,mirror),'verified');record('exact independently pinned mirror');
      const bytes=fs.readFileSync(copy);bytes[0]^=1;fs.writeFileSync(copy,bytes);
      refusal('same-length mirror hash refusal',()=>checkMirror(legacy,mirror),/mirror pin mismatch/i);
    }
    const row=(name,code,cls='ModuleScript')=>{
      const data=Buffer.from(code);
      return {path:name,class:cls,data,sha256:sha(data)};
    };
    const pkgFixture=(rows,contexts=[])=>({build:'published',environment:'Fixture',role:'Lobby',
      sources:new Map(rows.map(s=>[s.path,s])),runContexts:new Map(rows.map(s=>[s.path,0]).concat(contexts)),
      instancePaths:new Set(rows.map(s=>s.path))});
    const staticCheck=(rows,stage=[],ctx=[])=>{
      const q=pkgFixture(rows,ctx),proposed=pkgFixture(stage,ctx);
      proposed.staged=true;proposed.before=q.sources;
      const folder=fs.mkdtempSync(path.join(tmp,'static-'));
      return staticGate(dir,[q],stage.length?[proposed]:[],folder);
    };
    const sample='ReplicatedStorage.Bundle.Sample',sizeSource='--'+'.'.repeat(149998);
    const sized=staticCheck([row(sample,sizeSource)]);
    assert.equal(sized.stats.largestScriptBytes,150000);record('inclusive 150,000-byte bound script limit');
    refusal('150,001-byte bound script refusal',()=>staticCheck([row(sample,sizeSource+'A')]),/Sample.*150001.*Split the script/i);
    const registerCode=count=>'local function outer()\nlocal function inner()\nreturn table.pack('+
      Array.from({length:count},()=> 'os.clock()').join(',')+')\nend\nreturn inner\nend\nreturn outer';
    const exactFrame=staticCheck([row(sample,registerCode(189))]);
    assert.equal(exactFrame.stats.peakRegisters,190);record('inclusive 190-register emitted nested frame');
    refusal('nested 191-register frame refuses',()=>staticCheck([row(sample,registerCode(190))]),/Sample:.*inner.*191.*Split/);
    const bad=staticCheck([row(sample,'--!nocheck\n--!nolint UnknownGlobal\nMisspelled=Instance.new("Folder")\nreturn Misspeleed')]);
    for(const message of [/Global write to Misspelled/,/Unknown global Misspeleed/,/Remove --!nocheck/,/Remove --!nolint/]){
      assert(bad.errors.some(error=>message.test(error)),String(message));
    }
    record('global read, assignment and Luau suppression checks',{errors:bad.errors});
    const comments='-- TODO existing\nreturn "--!nocheck TODO HACK", [=[--!nolint HACK]=]';
    const allowed=staticCheck([row(sample,comments)],[row(sample,'--!nonstrict\n'+comments)]);
    assert.deepEqual(allowed.errors,[]);record('markers in strings and unchanged marker after line shift');
    const changed=staticCheck([row(sample,comments)],[row(sample,'-- TODO edited\n--[=[ HACK new ]=]\n'+comments)]);
    assert.equal(changed.errors.filter(error=>error.includes('HACK/TODO')).length,2);
    record('edited and added markers in real comments',{errors:changed.errors});
    const clientPath='StarterPlayer.StarterPlayerScripts.Fixture',serverPath='ServerScriptService.Private';
    const clientScript=row(clientPath,'local RS=game:GetService("ReplicatedStorage")\nlocal load=require\nlocal ok,value=pcall(load,RS.Bundle["Sample"])\nreturn value','LocalScript');
    const legitimate=row(sample,'local Players=game:GetService("Players")\nlocal scripts=Players.LocalPlayer:WaitForChild("PlayerScripts")\nreturn require(scripts:WaitForChild("PlayerModule"))');
    assert.deepEqual(staticCheck([clientScript,legitimate]).errors,[]);record('service and require aliases, protected call, literal child, real PlayerModule');
    const privateImport=row(sample,'local parent=game:GetService("ServerScriptService")\nreturn require(parent.Private)');
    const crossed=staticCheck([clientScript,legitimate,row(serverPath,'return 1')],[clientScript,privateImport,row(serverPath,'return 1')]);
    assert.match(crossed.errors[0],/client caller cannot import server.*Fixture -> .*Sample -> .*Private/);
    record('staged transitive client to server refusal',{errors:crossed.errors});
    const explicit='ReplicatedStorage.Fixture',clientMod=clientPath+'Module';
    const server=row(explicit,'return require(game.StarterPlayer.StarterPlayerScripts.FixtureModule)','Script');
    const reverse=staticCheck([server,row(clientMod,'return 1')],[],[[explicit,1]]);
    assert.match(reverse.errors[0],/server caller cannot import client/);record('explicit RunContext server to client refusal');
    const sibling='ReplicatedStorage.Bundle.Peer';
    assert.deepEqual(staticCheck([row(sample,'return require(script.Parent.Peer)'),row(sibling,'return math.pi')]).errors,[]);
    record('bound sibling and shared import');
    const dynamic=staticCheck([row(sample,'local load=require\nreturn load(script.Parent[script.Name])')]);
    assert.match(dynamic.errors[0],/Cannot trace this require.*literal bound child path/);record('untraceable computed import');
    const fixture=path.join(tmp,'calibration.luau');
    fs.writeFileSync(fixture,'local a,b=f(),g() do local c=a+b print(c) end local function add(x,y) return x+y+a end return add(b,f(b))');
    const m=metrics(dir,fixture),inner=m.functions.find(f=>f.name==='add');
    assert.deepEqual(m.names,['a','b','add']);assert.equal(m.root.liveDebugLocals,3);assert.equal(m.root.registers,7);
    assert.equal(inner.arguments,2);assert.equal(inner.upvalues,1);assert.equal(inner.liveDebugLocals,2);assert.equal(inner.registers,5);
    record('multi-name, nested scope, local function, capture, arguments and temporary registers',{root:m.root,child:inner});
    fs.writeFileSync(fixture,'local a=opaque()\nlocal function outer(x) local function inner(y)return a+x+y end return inner end\nreturn outer');
    assert.equal(metrics(dir,fixture).functions.find(f=>f.name==='inner').upvalues,2);record('nested upvalue capture');
    fs.writeFileSync(fixture,'local a=opaque()\nobserve(a)');
    const p=pressure(dir,fixture,tmp);assert(p.addedPassing>=198 && p.firstFailing===p.addedPassing+1);record('calibrated compiler pressure refusal',p);
    const q=synthetic(),dest=path.join(tmp,'synthetic'),manifest=path.join(dest,'Gameplay-Candidate-Bindings.json');
    invokeBinder(q,dest,'fixture.bin',true);const proof=post(q,manifest,'fixture.bin');
    record('legacy binder compressed synthetic source replacement, class, explicit name, native readback and manifest',proof);
    refusal('legacy fallback filename refused',()=>invokeBinder(q,path.join(tmp,'other'),undefined),/explicit output/);
    refusal('registered input destination',()=>protectedOutput(path.join(path.dirname(pkg[0].manifest),'new-test-output'),o.root,o.mode,pkg),/registered/);
    refusal('path escape',()=>bounded(tmp,'../escape'),/unsafe path/);
    refusal('duplicate path alias',()=>setEqual(['A','a'],['A'],'fixture'),/duplicate/);
    refusal('missing binding',()=>compareRows([],q.rows,'fixture'),/missing/);
    refusal('class drift',()=>compareRows([{...q.rows[0],class:'Script'}],q.rows,'fixture'),/fixture Example/);
    refusal('damaged native',()=>verifyNative(Buffer.concat([q.nativeBytes,Buffer.from('x')]),q.sha256,'fixture'),/native hash/);
    const receiptHash=hash(manifest);fs.appendFileSync(manifest,' ');
    refusal('damaged binding manifest',()=>verifyManifest(manifest,receiptHash,'fixture'),/manifest hash/);
    fs.writeFileSync(path.join(dest,'Gameplay','fixture.bin'),'corrupt');refusal('post-bind damaged native',()=>post(q,manifest,'fixture.bin'),/post-bind native/);
    const item=path.join(tmp,'index');fs.mkdirSync(item);
    fs.writeFileSync(path.join(item,'evidence.txt'),'OK');
    const idx=path.join(item,'Artifact-Index.json');
    fs.writeFileSync(idx,serial({count:1,files:[{path:'evidence.txt',bytes:2,sha256:sha('OK')}]}));const pin=hash(idx);
    indexCheck(idx,pin);fs.writeFileSync(path.join(item,'evidence.txt'),'NO');
    refusal('indexed data damage',()=>indexCheck(idx,pin),/evidence.txt hash/);fs.writeFileSync(path.join(item,'evidence.txt'),'OK');
    fs.appendFileSync(idx,' ');refusal('stale index pin',()=>indexCheck(idx,pin),/artifact index hash/);
    fs.writeFileSync(path.join(item,'missing-row.txt'),'x');refusal('partial index coverage',()=>indexCheck(idx),/unexpected artifact index/);
    const fakeExport=path.join(tmp,'export');fs.mkdirSync(fakeExport);
    for(const f of exportPaths([],false)){const dest=bounded(fakeExport,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,'');}
    fs.writeFileSync(path.join(fakeExport,'account-export.json'),'synthetic');
    refusal('private/out-of-scope export before Git',()=>snapshotIntegrity(fakeExport,[],false),/unexpected export allowlist account-export/);
    // Catch any binder spawn at the OS process boundary, even if a guard regresses.
    const spy=path.join(tmp,'spy.cjs'),log=path.join(tmp,'attempted-binder');
    fs.writeFileSync(spy,"const cp=require('node:child_process'),orig=cp.spawnSync;cp.spawnSync=function(x,a,o){if(a.some(s=>String(s).endsWith('Bind.cjs'))||a.includes('push')){require('node:fs').writeFileSync("+JSON.stringify(log)+",'attempted');throw Error('side effect reached')}return orig(x,a,o)}");
    function seeded(name,targets,change,pattern,reviewDivergence=false){
      const folder=fs.mkdtempSync(path.join(tmp,'negative-')),stage=path.join(folder,'staged'),changes=[];
      for(const [q,name] of targets){
        const s=q.sources.get(name),out=path.join(stage,key(q),'src',sourcePath(name));fs.mkdirSync(path.dirname(out),{recursive:true});
        const bytes=Buffer.from(change(s.data.toString()));fs.writeFileSync(out,bytes);changes.push({package:key(q),path:name,before:s.sha256,after:sha(bytes),reason:'Synthetic negative fixture'});
      }
      const parity=[];
      if(reviewDivergence){
        const [target,source]=targets[0];
        const old=require('./parity.json').find(r=>r.build===target.build && r.role===target.role && r.path===source);
        parity.push({...old,previous:{Main:old.Main,TestLab:old.TestLab},[target.environment]:changes[0].after,
          reviewer:'synthetic fixture',reason:'Isolated reviewed difference for a refusal case'});
      }
      const spec=path.join(folder,'intent.json');fs.writeFileSync(spec,serial({staged:'staged',changes,parity,reviewer:'synthetic fixture',architectureReview:'isolated negative test'}));
      const output=path.join(folder,'never-bound'),report=path.join(folder,'failure.json');
      const args=['--require',spy,path.join(__dirname,'prebind.cjs'),'--root',o.root,'--mode',o.mode||'canonical','--changes',spec,'--bind',output,'--filename','never.rbxl','--package','published/Main/Gameplay','--json',report];
      const run=require('node:child_process').spawnSync(process.execPath,args,{windowsHide:true,encoding:'utf8'});
      assert.equal(run.status,1,run.stderr);assert(!fs.existsSync(log) && !fs.existsSync(output),'binder or push attempted');
      const rejection=json(report);assert.equal(rejection.ok,false);assert.match(rejection.error,pattern);
      record(name,{exit:run.status,binderCalls:0,pushCalls:0,error:rejection.error});
    }
    const main=pkg.find(q=>key(q)==='published/Main/Gameplay');
    const client='StarterPlayer.StarterPlayerScripts.FamilyTDClient',shared='ServerScriptService.LobbyInventory.InventoryRecord';
    seeded('bad staged compile',[[main,client]],s=>s+'\nlocal =\n',/SyntaxError|Expected identifier/);
    seeded('net new top-level local',[[main,client]],s=>s+'\nlocal fixtureUnused=1\n',/net-new top-level/);
    seeded('new environment divergence',[[main,shared]],s=>s+'\n-- fixture\n',/unreviewed divergence/);
    seeded('unreviewed edit within approved divergent path',[[main,'ServerStorage.OwnerTestPolicy']],s=>s+'\n-- fixture\n',/unreviewed divergence/);
    seeded('changed saved-record invariant',pkg.filter(q=>q.build==='published').map(q=>[q,shared]),s=>s.replace('local key = prizeFor(v.roll)','local key = "Thanks"'),/collection recovery/);
    // A nested scope at the beginning changes no direct declarations and compiles without the stress prefix.
    const held=Array.from({length:177},(_,i)=>'held'+i);
    const nested=['do',...held.map(n=>'local '+n+'=opaque()'),...held.map(n=>'observe('+n+')'),'end',''].join('\n');
    seeded('active Main floor with unchanged direct-name count',[[main,client]],s=>nested+s,/published\/Main\/Gameplay held-local floor/,true);
    const labLobby=pkg.find(q=>key(q)==='published/TestLab/Lobby');
    const scenario='StarterPlayer.StarterPlayerScripts.ScenarioClient';
    const dispatch='if latest.phase=="Lobby" or latest.phase=="Returned" then lobby() else gameplay() end';
    assert(labLobby.sources.get(scenario).data.includes(dispatch),'expected reviewed dispatch guard');
    seeded('changed Lobby guard makes Gameplay imports reachable',[[labLobby,scenario]],
      source=>source.replace(dispatch,'if false then lobby() else gameplay() end'),
      /published\/TestLab\/Lobby.*ScenarioClient:107:10.*Config is not a bound ModuleScript/,true);
    return results;
  }finally{fs.rmSync(tmp,{recursive:true});}
}
if(require.main===module){
  try{const o=flags(process.argv.slice(2),['root','mode','json']);const results=test(o);
    if(o.json)fs.writeFileSync(o.json,serial(results)+'\n',{flag:'wx'});console.log('PASS',results.length,'calibrations, synthetic binder checks and refusal cases');
  }catch(e){console.error(e.stack);process.exitCode=1;}
}
module.exports={test};
