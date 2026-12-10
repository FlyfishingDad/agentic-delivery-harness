-- Modules are loaded from the exact staged bytes. These fixtures have no Roblox services.
local function rejects(f) assert(not pcall(f), "expected refusal") end
local function op(action,seq)
 return {action=action,id=string.rep("a",16)..seq,seq=seq,expiresAt=1000000}
end
for _,env in {"Main","TestLab"} do
 for _,tier in {"published","recovery"} do
  local lobby=groups[tier.."/"..env.."/Lobby"]
  local gameRole=groups[tier.."/"..env.."/Gameplay"]
  local other=tier=="published" and "recovery" or "published"
  local otherGame=groups[other.."/"..env.."/Gameplay"]
  local otherLobby=groups[other.."/"..env.."/Lobby"]
  local inventory=lobby.InventoryRecord
  local legacy=inventory.new()
  for version=1,4 do
   legacy.schemaVersion=version
   if version==2 then legacy.pass={run="old",token="token",state="Reserved",expires=50,sponsor=1} end
   if version==3 then legacy.materialRun={run=string.rep("r",16),job=string.rep("j",16),epoch=string.rep("e",16),waves={["1"]={mask=7,claimed=3}}} end
   if version==4 then legacy.houseCatGift="Claimed" end
   for _,reader in {inventory,gameRole.InventoryRecord,otherGame.InventoryRecord,otherLobby.InventoryRecord} do
    assert(reader.valid(legacy) and reader.valid(reader.copy(legacy)), "legacy inventory "..version)
   end
  end
  local bad=inventory.copy(legacy);bad.schemaVersion=99
  assert(not inventory.valid(bad) and inventory.apply(bad,op("GiftClaim",1),10)==nil,"unknown inventory")
  -- Compatible readers can round trip an active schema-5 value without creating a reward themselves.
  local writer=groups["published/"..env.."/Lobby"].InventoryRecord
  local invite=op("TomInvite",1);invite.roll=2
  local pending=writer.apply(legacy,invite,10)
  assert(pending.schemaVersion==5 and pending.queuedPasses==legacy.queuedPasses and inventory.valid(pending),"schema-5 pending")
  local collect=op("TomCollect",2);collect.invitation=invite.id
  local settled=writer.apply(otherGame.InventoryRecord.copy(pending),collect,11)
  for _,r in {inventory,gameRole.InventoryRecord,otherLobby.InventoryRecord,otherGame.InventoryRecord} do
   local copy=r.copy(settled)
   assert(r.valid(copy) and r.receipt(copy,collect)=="Committed" and copy.tomVisit.Battery==1 and copy.revision==2,"collection recovery")
   assert(copy.materialRun.waves["1"].claimed==3 and copy.pass.token=="token","older fields survived")
  end
  assert(writer.apply(settled,collect,12).tomVisit.Battery==1,"duplicate award")
  local fi=gameRole.FIRecord
  local ctx={enabled=true,at=1,account=7}
  local old={version=1,balance=37,revision=0,journal={}}
  local award={id="synthetic-boss",kind="BossEarned",delta=500,provenance={trusted=true,eligible=true,boss="Kitten",wave=9}}
  local earned=fi.apply(old,award,ctx)
  local duplicate=lobby.FIRecord.apply(earned,award,ctx)
  local spent=otherGame.FIRecord.apply(duplicate,{id="synthetic-spend",kind="RepairSpend",delta=-11},ctx)
  for _,r in {fi,lobby.FIRecord,otherGame.FIRecord,otherLobby.FIRecord} do
   local d=r.read(spent)
   assert(d.balance==526 and d.lifetimeVerifiedEarned==500 and d.operationCount==2, "spendable vs lifetime FI")
   rejects(function() r.read({version=99}) end)
  end
  local c=gameRole.LB4Contract
  local universe=env=="Main" and 10768481029 or 10769386847
  local l=env=="Main" and 113170636185568 or 134744620864604
  local g=env=="Main" and 89393109527326 or 120037170388857
  for _,route in {c,lobby.LB4Contract} do
   assert(route.role(false,l,universe)=="Lobby" and route.role(false,g,universe)=="Gameplay" and route.role(false,g,1)=="Unavailable","route authority")
  end
  if env=="Main" then
   assert(next(gameRole.OwnerTestPolicy)==nil and gameRole.OwnerTestGate.new().seal==nil,"production test gate")
   local stores={}
   local adapter={GetAsync=function(_,k)return stores[k] end,UpdateAsync=function(_,k,fn)local n=fn(stores[k]);if n then stores[k]=n end return n end}
   local d=fi.migrate(nil,ctx);d.version=3;d.sequence=0;d.writerGeneration=0;d.archive={count=0,through=0};d.pending={}
   stores.User_7=d
   local t=2
   local first=lobby.FIRecord.Ledger.new(adapter,"lobby",function()return t end)
   local nextWriter=fi.Ledger.new(adapter,"gameplay",function()return t end)
   first:acquire(7);rejects(function() nextWriter:acquire(7) end)
   t=200;local new=nextWriter:acquire(7);assert(new.writerGeneration==2)
   rejects(function() first:fenced(7,function(v)v.balance=0 return v end) end)
   assert(stores.User_7.lb42Writer.session=="gameplay")
   local committed=nextWriter:transaction(7,award)
   local replay=nextWriter:transaction(7,award)
   assert(committed.sequence==1 and replay.sequence==1 and replay.balance==500 and replay.lifetimeVerifiedEarned==500,"fenced settlement replay")
   local writes=0
   local failed=fi.Ledger.new({GetAsync=function()error("failed read")end,UpdateAsync=function()writes+=1 end},"failed",function()return t end)
   rejects(function() failed:acquire(7) end);assert(writes==0,"failed read must preserve storage")
   assert(next(lobby.SlotLedger)==nil)
   local checkpoint=gameRole.SlotLedger.capture({health=2500,wave=3,players={[7]={cash=900}}})
   local target={};otherGame.SlotLedger.restore(target,checkpoint,{["7"]=true})
   assert(target.health==2500 and target.wave==3 and target.players[7].cash==900)
   rejects(function() otherGame.SlotLedger.restore({},checkpoint,{}) end)
  else
   assert(gameRole.OwnerTestPolicy.Enabled and gameRole.OwnerTestPolicy.Universe==universe and gameRole.OwnerTestPolicy.Place==g)
   local gate=gameRole.OwnerTestGate.new();local calls=0
   local proxy=gate:wrap({save=function()calls+=1 end});proxy:save();assert(gate:seal());rejects(function()proxy:save()end);assert(calls==1)
   for _,kind in {"Retained","Fresh"} do
    local ledger=lobby.SlotLedger
    local k=ledger.saveKey(7,kind);assert(k==(kind=="Fresh" and "tester:7:fresh" or "tester:7"))
    rejects(function()ledger.saveKey(7,"Regular")end)
    local context={owner=7,generation="one",writer="job",kind=kind}
    local record={schema=1,owner=7,generation="one",slots={one={}},sequence=0,saveKind=kind,writer="job",untilAt=20}
    local result=gameRole.SlotLedger.change(record,context,"inventory",function()return settled end,5)
    assert(otherLobby.SlotLedger.valid(result,7,kind).slots.one.inventory.tomVisit.Battery==1)
    rejects(function()otherGame.SlotLedger.change(result,context,"inventory",function()return {} end,21)end)
    rejects(function()ledger.valid(result,7,kind=="Fresh" and "Retained" or "Fresh")end)
   end
  end
  print("PASS "..tier.."/"..env.." inventory, FI, routing, controls, writer and recovery")
 end
end
print("PASS all eight modules sets")
