'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const hash = file => sha(fs.readFileSync(file));
const json = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const serial = value => JSON.stringify(value,null,2);
function relative(value) {
  assert.equal(typeof value,'string');
  assert(value && value.split('/').every(s=>s && s!=='.' && s!=='..' && !/[\\:*?"<>|\x00-\x1f]/.test(s) && !/[. ]$/.test(s) && !/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i.test(s)), 'unsafe path '+value);
  return value;
}
function within(root,target) {
  const rel=path.relative(path.resolve(root),path.resolve(target));
  return !path.isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+path.sep);
}
function bounded(root,rel) {
  let p=fs.realpathSync(root);
  for(const component of relative(rel).split('/')){
    p=path.join(p,component);
    if(fs.existsSync(p)) assert(!fs.lstatSync(p).isSymbolicLink(),'link '+p);
  }
  return p;
}
function files(root,skip=[],sub='') {
  return fs.readdirSync(path.join(root,sub),{withFileTypes:true}).flatMap(entry=>{
    const rel=sub?sub+'/'+entry.name:entry.name;
    if(skip.includes(rel)) return [];
    relative(rel);
    assert(!entry.isSymbolicLink(),'link '+rel);
    if(entry.isDirectory()) return files(root,skip,rel);
    assert(entry.isFile(),'unexpected entry '+rel);
    return [rel];
  }).sort();
}
function distinct(rows,label) {
  assert.equal(new Set(rows.map(s=>s.toLowerCase())).size,rows.length,'duplicate '+label);
}
function setEqual(actual,expected,label) {
  distinct(actual,label); distinct(expected,label);
  const a=new Set(actual),b=new Set(expected);
  for(const f of b) assert(a.has(f),'missing '+label+' '+f);
  for(const f of a) assert(b.has(f),'unexpected '+label+' '+f);
}
function sourcePath(instance) {
  assert(/^[A-Za-z0-9_ -]+(?:\.[A-Za-z0-9_ -]+)*$/.test(instance),'instance '+instance);
  return relative(instance.replaceAll('.','/')+'.luau');
}
function indexCheck(file,pin,acceptedPlaceLocks=false) {
  if(pin) assert.equal(hash(file),pin,'accepted artifact index hash');
  const root=path.dirname(file),doc=json(file),names=doc.files.map(r=>r.path);
  assert.equal(doc.count,names.length,'index count');
  const listed=new Set(names);
  const excludedLocks=[];
  const covered=files(root,[path.basename(file)]).filter(f=>{
    if(acceptedPlaceLocks && pin && f.endsWith('.rbxl.lock') && listed.has(f.slice(0,-5))){
      excludedLocks.push(f);return false;
    }
    return true;
  });
  setEqual(covered,names,'artifact index');
  let bytes=0;
  for(const r of doc.files){
    const data=fs.readFileSync(bounded(root,r.path));
    assert.equal(data.length,r.bytes,r.path+' length');assert.equal(sha(data),r.sha256,r.path+' hash');bytes+=data.length;
  }
  return {count:names.length,bytes,sha256:hash(file),excludedLocks};
}
function command(exe,args,opts={}) {
  const r=spawnSync(exe,args,{windowsHide:true,maxBuffer:64*1024*1024,...opts});
  if(r.error) throw r.error;
  if(r.status!==0) throw Error(path.basename(exe)+' '+(r.stderr?.toString().trim()||r.stdout?.toString().trim()||r.status));
  return r.stdout;
}
function flags(args,allowed) {
  const obj={};
  for(let i=0;i<args.length;i+=2) {
    const flag=args[i].replace(/^--/,'');
    assert(args[i]==='--'+flag && allowed.includes(flag) && args[i+1] && !(flag in obj),'invalid option '+args[i]);obj[flag]=args[i+1];
  }
  return obj;
}
module.exports={fs,path,assert,sha,hash,json,serial,relative,within,bounded,files,distinct,setEqual,sourcePath,indexCheck,command,flags};
