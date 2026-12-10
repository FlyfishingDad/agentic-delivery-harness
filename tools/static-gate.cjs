'use strict';
const {fs,path,sha,hash}=require('./core.cjs');
const {key}=require('./packages.cjs');
const {analyze}=require('./luau-facts.cjs');
const {auditImports,scenarioReachability}=require('./import-graph.cjs');
const {scriptBytes:scriptLimit,functionRegisters:registerLimit}=require('./luau-definitions.json');
const pins=['compiler.cjs','dependencies.json','import-graph.cjs','luau-definitions.json',
  'luau-facts.cjs','native.cjs','packages.cjs','scenario-reachability.json','static-gate.cjs'];
const cacheName='reviewed-static-facts.json';
const toolPins=()=>Object.fromEntries(pins.map(file=>[file,hash(path.join(__dirname,file))]));
const label=(q,row)=>key(q)+' / '+row.path;

function collect(places,dir,tmp){
  const distinct=new Map(),target=path.join(tmp,'analysis');
  for(const q of places){
    for(const row of q.sources.values()){
      if(row.data.length>scriptLimit){
        throw Error(label(q,row)+' has '+row.data.length+' raw bytes; cap '+scriptLimit+
          '. Split the script into bound modules before binding.');
      }
      if(!distinct.has(row.sha256))distinct.set(row.sha256,{...row,label:label(q,row)});
    }
  }
  const current=toolPins();
  const content=fs.readFileSync(path.join(__dirname,cacheName));
  const expected=require('./export-seal.json')[cacheName];
  if(sha(content)!==expected)throw Error(cacheName+' does not match its export seal. Restore the reviewed facts or regenerate and review the facts and seal together.');
  const cache=JSON.parse(content);
  // A different analyzer, compiler lock or definition invalidates the reviewed facts.
  const reusable=cache.schema===1 && JSON.stringify(cache.tools)===JSON.stringify(current);
  const found=new Map(),misses=[];
  for(const row of distinct.values()){
    const hit=reusable && cache.sources[row.sha256];
    if(hit?.bytes===row.data.length && hit.registers.length && Math.max(...hit.registers)<=registerLimit){
      found.set(row.sha256,hit);
    }else{
      if(!misses.length)fs.mkdirSync(target);
      const file=path.join(target,String(misses.length)+'.luau');
      fs.writeFileSync(file,row.data,{flag:'wx'});
      misses.push({...row,file});
    }
  }
  for(const [digest,fact] of analyze(dir,misses)){
    found.set(digest,{bytes:distinct.get(digest).data.length,...fact});
  }
  return {found,current,reused:distinct.size-misses.length,reanalyzed:misses.length};
}
function newMarkers(old,now){
  const available=new Map();
  for(const [text] of old)available.set(text,(available.get(text)??0)+1);
  return now.filter(([text])=>{
    const count=available.get(text)??0;
    if(count)available.set(text,count-1);
    return !count;
  });
}
function staticGate(dir,places,staged,tmp){
  // Check sealed bytes even when overlay replaces them. Rebuild only changed role graphs.
  const affected=staged.filter(q=>q.staged || q.environment==='TestLab' && q.role==='Lobby' &&
    staged.some(peer=>peer.staged && peer.build===q.build && peer.environment===q.environment && peer.role==='Gameplay'));
  const packages=[...places,...affected];
  const {found,current,reused,reanalyzed}=collect(packages,dir,tmp);
  const errors=new Set(),roleProofs=[];
  for(const q of packages){
    const report=(row,line,column,message)=>errors.add(label(q,row)+':'+line+':'+column+' — '+message);
    for(const row of q.sources.values()){
      const fact=found.get(row.sha256);
      for(const [name,action,line,column] of fact.globals){
        report(row,line,column,action==='write'?'Global write to '+name+'. Declare a local or a field in a bound module.':
          'Unknown global '+name+'. Correct the name or bind a local before reading it.');
      }
      for(const [name,line,column] of fact.suppression){
        report(row,line,column,'Remove --!'+name+' and fix the Luau diagnostics in this source.');
      }
      if(q.staged){
        const baseline=q.before.get(row.path);
        if(row.sha256!==baseline.sha256){
          for(const [,line,column] of newMarkers(found.get(baseline.sha256).markers,fact.markers)){
            report(row,line,column,'New or edited HACK/TODO comment. Resolve the issue or record the work in the Master To Do list.');
          }
        }
      }
    }
    const proposed=affected.includes(q);
    const scope=scenarioReachability(q,proposed?staged:places,found);
    if(scope)roleProofs.push({package:key(q),proposed,source:scope.source,sites:Object.fromEntries(scope.sites)});
    for(const error of auditImports(q,found,scope))errors.add(error);
  }
  return {errors:[...errors],stats:{bindings:places.reduce((sum,q)=>sum+q.sources.size,0),
    stagedRoleGraphs:packages.length-places.length,uniqueSourceHashes:found.size,reused,reanalyzed,
    functions:[...found.values()].reduce((sum,fact)=>sum+fact.registers.length,0),
    peakRegisters:Math.max(...[...found.values()].map(fact=>Math.max(...fact.registers))),
    largestScriptBytes:Math.max(...[...found.values()].map(fact=>fact.bytes)),roleProofs},
    proposal:{schema:1,tools:current,sources:Object.fromEntries([...found].sort(([a],[b])=>a.localeCompare(b)))}};
}
module.exports={staticGate,toolPins,newMarkers};
