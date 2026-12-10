'use strict';
const {fs,path,sha}=require('./core.cjs');
const history='runtime/MasterPlanner/History/Housekeeping-20261202T045118Z';
const cutoverSha='a2d5427b8bf44e8890c1b0708584b0e0baabedf9730061b4004c84a2972cb45d';
const mirrorSha='65ef0af5ae5a675c17c42260e013a31878ac18b74dee856baa99d0710b4389da';
const mirrorName='Frozen-AGENTS.mirror.md';
const limit=10000;

function checkCanonicalSize(root){
  const file=path.join(root,'AGENTS.md');
  const fix='Move historical notes into runtime/MasterPlanner/History/. Keep the standing instructions in AGENTS.md.';
  let size;
  try{
    const stat=fs.lstatSync(file);
    if(!stat.isFile())throw Error('expected a plain file');
    size=fs.readFileSync(file).length;
  }catch(error){throw Error('AGENTS.md is missing or unreadable. Restore the canonical file. '+fix+' ('+error.message+')');}
  if(size>limit)throw Error('AGENTS.md is '+size+' bytes. Limit '+limit+' bytes. '+fix);
  return size;
}
function checkMirror(legacy,recovery){
  const fix='Restore the frozen legacy AGENTS.md from the byte-matched '+history+'/'+mirrorName+' without editing the archive.';
  function check(file){
    if(!fs.lstatSync(file).isFile())throw Error('expected a plain mirror file at '+file);
    const bytes=fs.readFileSync(file);
    if(bytes.length!==7891 || sha(bytes)!==mirrorSha)throw Error('mirror pin mismatch at '+file);
  }
  try{
    check(recovery);
    let stat;
    try{stat=fs.lstatSync(legacy);}
    catch(error){if(error.code==='ENOENT')return 'absent';throw error;}
    if(!stat.isDirectory())throw Error('legacy path is not a plain directory');
    check(path.join(legacy,'AGENTS.md'));
    return 'verified';
  }catch(error){throw Error('Frozen legacy instruction check failed. '+fix+' ('+error.message+')');}
}
function checkCanonical(root){
  const bytes=checkCanonicalSize(root);
  const folder=path.join(root,history);
  let legacy;
  try{
    const cutover=fs.readFileSync(path.join(folder,'Verification.json'));
    if(sha(cutover)!==cutoverSha)throw Error('independent cutover receipt hash mismatch');
    legacy=JSON.parse(cutover).legacyWorkspace;
    if(!path.isAbsolute(legacy))throw Error('cutover receipt lacks the absolute legacy directory');
  }catch(error){throw Error('Restore the verified cutover receipt in '+history+'. '+error.message);}
  return {bytes,limit,legacyMirror:checkMirror(legacy,path.join(folder,mirrorName))};
}
module.exports={checkCanonical,checkCanonicalSize,checkMirror};
