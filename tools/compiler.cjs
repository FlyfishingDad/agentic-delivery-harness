'use strict';
const {fs,path,assert,hash,json,command}=require('./core.cjs');
const z=require('node:zlib');
const lock=require('./dependencies.json');
function dependencies(){
  assert.equal(process.version,lock.node.version,'Node release');
  assert.equal(hash(process.execPath),lock.node.sha256,'use the official pinned Windows Node x64 executable');
  const probe=Buffer.from('Zstandard fixture');
  assert.deepEqual(z.zstdDecompressSync(z.zstdCompressSync(probe)),probe);
  const dir=process.env.CATTD_LUAU || path.join(process.env.LOCALAPPDATA,'CatTD','toolchains',lock.luau.version);
  for(const [name,digest] of Object.entries(lock.luau.files)) assert.equal(hash(path.join(dir,name)),digest,name+' dependency');
  assert.equal(hash(path.join(__dirname,'Bind.cjs')),lock.binder.sha256,'legacy binder');
  return dir;
}
function compile(dir,paths){
  // Limit the Windows argument line. Each binding is sent to the compiler, including identical copies.
  let part=[],len=0;
  const flush=()=>{if(part.length) command(path.join(dir,'luau-compile.exe'),['--null','-O1','-g2',...part]);part=[];len=0;};
  for(const p of paths){if(len+p.length>22000)flush();part.push(p);len+=p.length+3;}flush();
}
function headers(bytes,offset=0){
  let i=offset;
  function u8(){assert(i<bytes.length,'short bytecode');return bytes[i++];}
  function varint(){let n=0;for(let m=1;m<=2**28;m*=128){const b=u8();n+=(b&127)*m;if(b<128)return n;}throw Error('bad varint');}
  function skip(n){i+=n;assert(i<=bytes.length,'short bytecode section');}
  assert.equal(u8(),14,'unqualified bytecode version');assert.equal(u8(),3);
  const strings=varint();for(let n=0;n<strings;n++)skip(varint());
  while(u8()!==0)varint();
  const functions=[];
  for(let n=varint();n>0;n--){
    const size=varint(),start=i;functions.push({registers:u8(),arguments:u8(),upvalues:u8()});skip(size-(i-start));
  }
  const root=varint();assert(root<functions.length,'invalid root prototype');
  return {functions,root,end:i};
}
function prototypes(dir,paths){
  const measured=new Map();
  let part=[],length=0;
  function flush(){
    if(!part.length)return;
    const bytes=command(path.join(dir,'luau-compile.exe'),['--binary','-O1','-g2',...part]);
    let offset=0;
    for(const file of part){
      const result=headers(bytes,offset);
      measured.set(file,result.functions.map(f=>f.registers));
      offset=result.end;
    }
    assert.equal(offset,bytes.length,'trailing bytecode');
    part=[];length=0;
  }
  for(const file of paths){
    if(length+file.length>22000)flush();
    part.push(file);length+=file.length+3;
  }
  flush();
  return measured;
}
function metrics(dir,file){
  const ast=JSON.parse(command(path.join(dir,'luau-ast.exe'),[file])).root;
  const names=ast.body.flatMap(s=>s.type==='AstStatLocal'?s.vars.map(v=>v.name):s.type==='AstStatLocalFunction'?[s.name.name]:[]);
  const exe=path.join(dir,'luau-compile.exe');
  const data=headers(command(exe,['--binary','-O1','-g2',file]));
  const dis=command(exe,['--text','-O1','-g2',file]).toString();
  const parts=[...dis.matchAll(/^Function (\d+) \((.*?)\):\r?$/gm)];
  assert.equal(parts.length,data.functions.length,'compiler function labels');
  const funcs=parts.map((match,n)=>{
    assert.equal(Number(match[1]),n);
    const body=dis.slice(match.index,parts[n+1]?.index??dis.length);
    const events=new Map();
    for(const m of body.matchAll(/^local \d+ .*?: reg \d+, start pc (\d+) line \d+, end pc (\d+) line \d+/gm)){
      // BytecodeBuilder prints the inclusive last instruction. The end event is at the next PC.
      const start=+m[1],end=Number(m[2])+1;events.set(start,(events.get(start)||0)+1);events.set(end,(events.get(end)||0)-1);
    }
    let live=0,peak=0;
    for(const [,delta] of [...events].sort((a,b)=>a[0]-b[0])){live+=delta;peak=Math.max(peak,live);}
    const f=data.functions[n],line=Number(body.match(/^\s*(\d+): /m)?.[1]||0);
    return {id:n,name:n===data.root?'<chunk>':match[2],line,liveDebugLocals:peak,...f,
      debugNameMarginAgainst200:200-peak,upvalueMargin:200-f.upvalues,registerMargin:255-f.registers,projectRegisterMargin:200-f.registers};
  });
  return {declared:names.length,names,root:funcs[data.root],functions:funcs};
}
module.exports={dependencies,compile,metrics,prototypes,lock};
