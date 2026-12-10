'use strict';
// Read-only decoder extracted from the pinned LB42 binder. See dependencies.json.
const z=require('node:zlib');
function decodeReferences(b,n){
 let previous=0
 return Array.from({length:n},(_,i)=>{
  let value=0;for(let j=0;j<4;j++)value=(value*256+b[j*n+i])>>>0
  return previous+=((value>>>1)^-(value&1))
 })
}
function decodeEnums(b,n){
 if(b.length!==4*n)throw Error('enum table size')
 return Array.from({length:n},(_,i)=>((b[i]*256+b[n+i])*256+b[2*n+i])*256+b[3*n+i])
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
 for(const c of chunks.filter(c=>c.tag==='PROP'&&c.name==='RunContext')){
  const ids=classes.get(c.id)
  if(c.b[c.at-1]!==18)throw Error('RunContext property must be an enum')
  decodeEnums(c.b.subarray(c.at),ids.length).forEach((value,i)=>{objects.get(ids[i]).runContext=value})
 }
 function getPath(id){if(id===-1)return [];const o=objects.get(id);return [...getPath(o.parent),String(o.Name||o.class)]}
 for(const [id,o] of objects)o.path=getPath(id)
 return {chunks,objects,classes}
}

module.exports={parse};
