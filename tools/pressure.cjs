'use strict';
const {fs,path,assert,command}=require('./core.cjs');
// The prefix makes each extra value opaque. A separate use after the original
// block keeps it live over that block without a 200-argument diagnostic call.
function pressure(dir,file,tmp){
  const src=fs.readFileSync(file,'utf8'),probe=path.join(tmp,'pressure.luau');
  const trials=new Map();
  function attempt(count){
    if(trials.has(count))return trials.get(count);
    const names=Array.from({length:count},(_,i)=>'__catPressure'+i);
    fs.writeFileSync(probe,names.map(n=>'local '+n+' = __catOpaque()').join('\n')+'\ndo\n'+src+'\nend\n'+names.map(n=>'__catObserve('+n+')').join('\n'));
    let diagnostic=null;
    try{command(path.join(dir,'luau-compile.exe'),['--null','-O1','-g2',probe]);}catch(e){
      diagnostic=e.message.split('CompileError:').at(-1).trim();
      if(!/Out of (local )?registers|exceeded limit/i.test(diagnostic))throw e;
    }
    trials.set(count,diagnostic);return diagnostic;
  }
  assert.equal(attempt(0),null,'probe with zero added variables');
  let pass=0,fail=201;assert(attempt(fail),'unqualified pressure probe ceiling');
  while(fail-pass>1){const n=Math.floor((pass+fail)/2);if(attempt(n))fail=n;else pass=n;}
  const diagnostic=trials.get(fail);
  return {addedPassing:pass,firstFailing:fail,diagnostic,estimatedPeakAllocatorLocals:/local registers.*limit 200/.test(diagnostic)?200-pass:null,
    method:'Opaque prefix locals held through the original chunk. Pinned offline compiler only.'};
}
module.exports={pressure};
