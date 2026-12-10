'use strict';
const {fs,path,assert,command}=require('./core.cjs');
const {key}=require('./packages.cjs');
const names=['InventoryDefinitions','MaterialRecord','PassRecord','InventoryRecord','FIRecord','LB4Contract','SlotLedger'];
function contracts(dir,packages,tmp){
  const map=[],code=['local groups={}'];
  for(const tier of ['published','recovery']){
    const records=packages.filter(q=>q.build===tier && q.environment==='Main').map(q=>q.sources.get('ServerScriptService.LobbyInventory.InventoryRecord').sha256);
    assert.equal(records[0],records[1],tier+' Main cross-place InventoryRecord');
  }
  for(const q of packages){
    const selected=[...names,...(q.role==='Gameplay'?['OwnerTestPolicy','OwnerTestGate']:[])];
    const label=key(q),parts=[...q.sources.values()];
    code.push('do local M={} local parent=setmetatable({}, {__index=function(_,k) return k end}); local script={Parent=parent}; local function require(k) return assert(M[k],k) end');
    for(const name of selected){
      const rows=parts.filter(r=>r.path.endsWith('.'+name));
      assert.equal(rows.length,1,label+' '+name);const r=rows[0];
      map.push({role:label,module:name,path:r.path,sha256:r.sha256});
      code.push('M.'+name+'=(function()\n'+r.data.toString()+'\nend)()');
    }
    code.push('groups['+JSON.stringify(label)+']=M end');
    function source(id){return q.sources.get(id).data.toString();}
    for(const client of ['ScenarioClient','TestSaves',...(q.role==='Gameplay'?['OwnerTestUI']:[])]){
      const bytes=source('StarterPlayer.StarterPlayerScripts.'+client);
      if(q.environment==='Main')assert.equal(bytes.replace(/--[^\n]*/g,'').trim(),'',label+' inert client '+client);
      else assert.match(bytes,/GetService/,label+' Lab client '+client);
    }
    const ctx=source('ServerStorage.LB4.CleanContext');
    if(q.environment==='TestLab'){
      for(const term of ['LB13CleanRelease','LB13/1','game.PlaceVersion==(game.PlaceId==C.Lobby and p.lobby or p.gameplay)','LB13Regular','Fresh','Retained'])assert(ctx.includes(term),label+' pin/context '+term);
    }else assert(!ctx.includes('FamilyTD_LB13_TestSlots_v1'),label+' production storage');
    if(q.role==='Gameplay'){
      const server=source('ServerScriptService.FamilyTDServer');
      assert.equal(server.includes('ownerRemote.OnServerInvoke'),q.environment==='TestLab',label+' owner remote handler');
    }
  }
  code.push(fs.readFileSync(path.join(__dirname,'contract-vectors.luau'),'utf8'));
  const file=path.join(tmp,'contracts.luau');fs.writeFileSync(file,code.join('\n'));
  const output=command(path.join(dir,'luau.exe'),[file]).toString().trim().split(/\r?\n/);
  assert.equal(output.at(-1),'PASS all eight modules sets','contract runner did not finish');
  return {map,groups:output.slice(0,-1)};
}
module.exports={contracts};
