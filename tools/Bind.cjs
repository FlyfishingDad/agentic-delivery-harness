const fs=require('node:fs'), p=require('node:path'),z=require('node:zlib'),crypto=require('node:crypto')
const root=p.resolve(process.argv[2])
const bases=JSON.parse(fs.readFileSync(p.join(root,"Baseline.json"),"utf8").replace(/^\uFEFF/,""))
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const word=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
function decodeReferences(b,n){
 let previous=0
 return Array.from({length:n},(_,i)=>{
  let value=0;for(let j=0;j<4;j++)value=(value*256+b[j*n+i])>>>0
  return previous+=((value>>>1)^-(value&1))
 })
}
function parse(bytes){
 const chunks=[],objects=new Map(),classes=new Map()
 for(let offset=32;offset<bytes.length;){
  const start=offset,tag=bytes.toString('ascii',offset,offset+4),compressed=bytes.readUInt32LE(offset+4),length=bytes.readUInt32LE(offset+8)
  offset+=16;const data=bytes.subarray(offset,offset+(compressed||length));offset+=data.length
  const b=compressed?z.zstdDecompressSync(data):data
  if(b.length!==length)throw Error('chunk size')
  const chunk={tag,b,raw:bytes.subarray(start,offset)};chunks.push(chunk)
  if(tag==='INST'||tag==='PROP'){
   chunk.id=b.readUInt32LE(0);const end=8+b.readUInt32LE(4)
   chunk.name=b.toString('utf8',8,end);chunk.at=end+1
   if(tag==='INST'){
    const refs=decodeReferences(b.subarray(end+5),b.readUInt32LE(end+1));classes.set(chunk.id,refs)
    for(const id of refs)objects.set(id,{class:chunk.name})
   }
  }else if(tag==='PRNT'){
   const n=b.readUInt32LE(1),refs=decodeReferences(b.subarray(5),n),parents=decodeReferences(b.subarray(5+4*n),n)
   refs.forEach((id,i)=>objects.get(id).parent=parents[i])
  }
 }
 for(const c of chunks.filter(c=>c.tag==='PROP'&&['Name','Source','Text'].includes(c.name))){
  let at=c.at
  for(const id of classes.get(c.id)){
   const size=c.b.readUInt32LE(at);at+=4;objects.get(id)[c.name]=c.b.subarray(at,at+size);at+=size
  }
  if(at!==c.b.length)throw Error('string table')
 }
 function getPath(id){if(id===-1)return [];const o=objects.get(id);return [...getPath(o.parent),String(o.Name||o.class)]}
 for(const [id,o] of objects)o.path=getPath(id)
 return {chunks,objects,classes}
}
for(const base of bases){
const original=fs.readFileSync(base.native)
if(hash(original)!==base.sha256)throw Error("baseline")
const {chunks,objects,classes}=parse(original), changed=[]
const src=p.join(root,base.role,'src')
for(const c of chunks.filter(c=>c.tag==='PROP'&&c.name==='Source')){
 const parts=[c.b.subarray(0,c.at)]
 for(const id of classes.get(c.id)){
  const o=objects.get(id), source=fs.readFileSync(p.join(src,...o.path)+'.luau')
  if(!source.equals(o.Source))changed.push(o.path.join('.'))
  parts.push(word(source.length),source)
 }
 const bytes=Buffer.concat(parts)
 if(!bytes.equals(c.b)){const blob=z.zstdCompressSync(bytes);c.raw=Buffer.concat([c.raw.subarray(0,4),word(blob.length),word(bytes.length),word(0),blob])}
}

const out=Buffer.concat([original.subarray(0,32),...chunks.map(c=>c.raw)])
const native=base.filename || ('LB34-'+base.role+'-29.rbxl')
fs.writeFileSync(p.join(root,base.role,native),out)
const decoded=parse(fs.readFileSync(p.join(root,base.role,native)))
const bindings=[...decoded.objects.values()].filter(o=>o.Source).map(o=>{
 if(!o.Source.equals(fs.readFileSync(p.join(src,...o.path)+'.luau')))throw Error(o.path.join('.'))
 return {path:o.path.join('.'),class:o.class,bytes:o.Source.length,sha256:hash(o.Source)}
})
if(bindings.length!==base.sourceCount)throw Error('sources')
const record={baseHash:base.sha256,role:base.role,native:base.role+'/'+native,sha256:hash(out),changedSources:changed,sourceBindings:bindings}
fs.writeFileSync(p.join(root,base.role+'-Candidate-Bindings.json'),JSON.stringify(record,null,2))
console.log(record.sha256,changed,bindings.length)


}

