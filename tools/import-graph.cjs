'use strict';
const {key,policy}=require('./packages.cjs');
const d=require('./luau-definitions.json');
const scenario=require('./scenario-reachability.json');
const under=(name,roots)=>roots.some(root=>name===root || name.startsWith(root+'.'));
const locationSide=name=>under(name,d.serverContainers)?'server':under(name,d.clientContainers)?'client':null;
const enginePlayer=d.enginePlayerModule.split('.').slice(0,-2).join('.');
const engineScripts=enginePlayer+'.PlayerScripts';
const absent=Symbol('known missing optional child');

function entrySide(row,context){
  if(row.class==='LocalScript')return under(row.path,d.legacyClientContainers)?'client':null;
  if(row.class!=='Script')return null;
  if(context===2)return 'client';
  if(context===1)return 'server';
  if(context===0 && under(row.path,d.legacyServerContainers))return 'server';
  return null;
}
function scenarioReachability(lobby,roles,facts){
  const matches=(role,pin)=>role && role.placeId===pin.place && role.publishedVersion===pin.revision &&
    role.sha256===pin.native && role.bindingDigest===pin.bindings;
  const pin=scenario.packages[lobby.build];
  if(lobby.environment!=='TestLab' || lobby.role!=='Lobby' || !pin)return null;
  const gameplay=roles.find(q=>q.build===lobby.build && q.environment==='TestLab' && q.role==='Gameplay');
  if(policy.reviewSha256!==scenario.reviewSha256 || !matches(lobby,pin.lobby) || !matches(gameplay,pin.gameplay))return null;
  function bindingsMatch(q,sources){
    return Object.entries(sources).every(([name,[className,sha256]])=>{
      const row=q.sources.get(name);
      return row?.class===className && row.sha256===sha256 && q.runContexts.get(name)===0;
    });
  }
  if(!bindingsMatch(lobby,scenario.lobbySources) || !bindingsMatch(gameplay,scenario.gameplaySources))return null;
  const client=scenario.client;
  if([lobby,gameplay].some(q=>entrySide(q.sources.get(client),q.runContexts.get(client))!=='client'))return null;
  const imports=q=>facts.get(q.sources.get(client).sha256).imports;
  // Only the exact sites independently present in Gameplay may be inapplicable in Lobby.
  if(!scenario.imports.every(([location,target])=>{
    const term=['game',...target.split('.').map(part=>['child',part])];
    const hasSite=q=>imports(q).some(([point,resolved])=>
      point.join(':')===location.join(':') && JSON.stringify(resolved)===JSON.stringify(term));
    return target.startsWith('ReplicatedStorage.') && gameplay.sources.get(target)?.class==='ModuleScript' &&
      !lobby.instancePaths.has(target) && hasSite(lobby) && hasSite(gameplay);
  }))return null;
  return {source:client,sites:new Map(scenario.imports.map(([location,target])=>[location.join(':'),target]))};
}
function auditImports(q,facts,scope){
  const errors=new Set(),edges=new Map(),flows=new Map();
  const factFor=name=>facts.get(q.sources.get(name).sha256);
  const parameterId=(name,fn,index)=>JSON.stringify([name,fn,index]);
  function resolve(name,term,seen=new Set()){
    if(!term)return null;
    const [origin,...steps]=term;
    let resolved;
    switch(origin){
      case 'game':resolved=[];break;
      case 'script':resolved=name.split('.');break;
      case 'workspace':resolved=['Workspace'];break;
      case 'fallback': {
        const first=resolve(name,steps[0],seen);
        resolved=first===absent?resolve(name,steps[1],seen):first;
        if(!Array.isArray(resolved))return resolved;
        steps.splice(0,2);
        break;
      }
      case 'parameter': {
        const [fn,index,...tail]=steps;
        const id=parameterId(name,fn,index);
        if(seen.has(id))return null;
        const callers=flows.get(id)??[];
        if(!callers.length)return null;
        const passed=callers.map(([from,arg])=>resolve(from,arg,new Set([...seen,id])));
        if(!passed.every(value=>Array.isArray(value) && value.join('.')===enginePlayer))return null;
        resolved=enginePlayer.split('.');
        steps.splice(0,steps.length,...tail);
        break;
      }
      default:return null;
    }
    for(const [action,part] of steps){
      if(action==='parent'){
        if(!resolved.length)return null;
        resolved.pop();
      }else if(action==='ancestor'){
        const index=resolved.slice(0,-1).lastIndexOf(part);
        if(index<0)return null;
        resolved.length=index+1;
      }else{
        // Instance names and their path separators must remain distinct.
        if(part.includes('.'))return null;
        resolved.push(part);
        const target=resolved.join('.');
        if(action==='find' && ![enginePlayer,engineScripts,d.enginePlayerModule].includes(target) && !q.instancePaths.has(target))return absent;
      }
    }
    return resolved;
  }
  const targetPath=(from,term)=>{const value=resolve(from,term);return Array.isArray(value)?value.join('.'):value;};
  function error(name,location,message){
    errors.add(key(q)+' / '+name+(location?':'+location.join(':'):'')+' — '+message);
  }
  for(const [name] of q.sources){
    for(const [target,args,self] of factFor(name).flow){
      const local=target[0]==='function';
      const module=local?name:targetPath(name,target[1]);
      const exportName=target[2]?.[1];
      const fn=local?target[1]:q.sources.has(module)?factFor(module).exports[exportName]:null;
      if(!fn)continue;
      args.forEach((arg,index)=>{
        const id=parameterId(module,fn,index+(self?1:0));
        if(!flows.has(id))flows.set(id,[]);
        flows.get(id).push([name,arg]);
      });
    }
  }
  for(const [name] of q.sources){
    const imports=[];
    for(const [location,term] of factFor(name).imports){
      const target=targetPath(name,term);
      if(scope?.source===name && scope.sites.get(location.join(':'))===target)continue;
      if(target===d.enginePlayerModule || q.sources.get(target)?.class==='ModuleScript'){
        imports.push({target,location});
      }else{
        const detail=typeof target==='string'?'require target '+target+' is not a bound ModuleScript.':'Cannot trace this require.';
        error(name,location,detail+' Use a literal bound child path through script, a service, or a local alias of that path.');
      }
    }
    edges.set(name,imports);
  }
  const visited=new Set();
  function visit(name,side,chain){
    const id=side+'/'+name;
    if(visited.has(id))return;
    visited.add(id);
    for(const {target,location} of edges.get(name)){
      const builtin=target===d.enginePlayerModule;
      const requiredSide=builtin?'client':locationSide(target);
      if(requiredSide && side!==requiredSide){
        error(name,location,(side??'unproven')+' caller cannot import '+requiredSide+' module '+target+
          ' via '+[...chain,name,target].join(' -> ')+'. Move shared code into a replicated module or keep the require on its owning side.');
        continue;
      }
      if(!builtin)visit(target,side,[...chain,name]);
    }
  }
  for(const [name,row] of q.sources){
    const context=q.runContexts.get(name);
    const side=entrySide(row,context);
    const bound=locationSide(name);
    if(row.class==='Script' && ![0,1,2].includes(context)){
      error(name,null,'Review RunContext '+context+' and select Legacy, Server or Client for this bound game script.');
    }
    if(side && bound && side!==bound){
      error(name,null,side+' RunContext cannot run from this '+bound+' container. Move the entry or correct its RunContext.');
    }
    if(side)visit(name,side,[]);
  }
  for(const [name] of q.sources){
    if(visited.has('client/'+name) || visited.has('server/'+name))continue;
    visit(name,locationSide(name),[]);
  }
  return [...errors];
}
module.exports={auditImports,entrySide,scenarioReachability};
