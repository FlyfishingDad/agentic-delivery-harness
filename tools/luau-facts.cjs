'use strict';
const {fs,path,assert,command}=require('./core.cjs');
const {prototypes,metrics}=require('./compiler.cjs');
const definitions=require('./luau-definitions.json');
const reviewedGlobals=new Set(definitions.globals);

function walk(node,visit,parent=null,field=null){
  if(!node || typeof node!=='object')return;
  if(Array.isArray(node)){
    for(const child of node)walk(child,visit,parent,field);
    return;
  }
  visit(node,parent,field);
  for(const [name,child] of Object.entries(node)){
    // The parser repeats the declaration record on each local reference.
    if(name==='local' && node.type==='AstExprLocal')continue;
    walk(child,visit,node,name);
  }
}
function unwrap(expr){
  while(['AstExprGroup','AstExprTypeAssertion'].includes(expr?.type))expr=expr.expr;
  return expr;
}
function string(expr){
  expr=unwrap(expr);
  return expr?.type==='AstExprConstantString'?expr.value:null;
}
function point(location){
  const [line,column]=location.split(' ')[0].split(',').map(Number);
  return [line+1,column+1];
}
function inspectAst(ast,bytes){
  const globals=[],imports=[],calls=[],uses=[],aliases=new Map(),assigned=new Set(),safeUses=new Set();
  const parameters=new Map(),localFunctions=new Map(),exports=new Map(),flow=[];
  const topReturn=ast.root.body.filter(node=>node.type==='AstStatReturn');
  const exportTable=topReturn.length===1 && unwrap(topReturn[0].list[0])?.local?.location;
  walk(ast.root,(node,parent,field)=>{
    if(node.type==='AstStatLocal'){
      node.vars.forEach((variable,i)=>aliases.set(variable.location,node.values[i]));
    }
    if(['AstStatAssign','AstStatCompoundAssign','AstStatFunction'].includes(node.type)){
      for(const expr of node.vars??[node.var??node.name]){
        if(expr?.type==='AstExprLocal')assigned.add(expr.local.location);
      }
    }
    if(node.type==='AstExprFunction'){
      node.args.forEach((arg,index)=>parameters.set(arg.location,['parameter',node.location,index]));
    }
    if(node.type==='AstStatLocalFunction')localFunctions.set(node.name.location,node.func.location);
    if(node.type==='AstStatFunction' && exportTable && unwrap(node.name.expr)?.local?.location===exportTable){
      exports.set(node.name.index,node.func.location);
    }
    if(node.type==='AstExprGlobal'){
      const write=parent.type==='AstStatAssign' && field==='vars' ||
        parent.type==='AstStatCompoundAssign' && field==='var' ||
        parent.type==='AstStatFunction' && field==='name';
      if(write || !reviewedGlobals.has(node.global))globals.push([node.global,write?'write':'read',...point(node.location)]);
    }
    if(node.type==='AstExprCall')calls.push(node);
    if(node.type==='AstExprGlobal' || node.type==='AstExprLocal')uses.push(node);
  });
  function value(expr,seen=new Set()){
    expr=unwrap(expr);
    switch(expr?.type){
      case 'AstExprGlobal':
        if(['game','script','workspace','require','pcall','xpcall','ypcall'].includes(expr.global))return [expr.global];
        return null;
      case 'AstExprLocal': {
        const id=expr.local.location;
        if(assigned.has(id) || seen.has(id))return null;
        if(parameters.has(id))return parameters.get(id);
        if(localFunctions.has(id))return ['function',localFunctions.get(id)];
        return value(aliases.get(id),new Set([...seen,id]));
      }
      case 'AstExprIndexName':
      case 'AstExprIndexExpr': {
        const base=value(expr.expr,seen);
        const child=expr.type==='AstExprIndexName'?expr.index:string(expr.index);
        return base && child?[...base,[child==='Parent'?'parent':'child',child]]:null;
      }
      case 'AstExprCall': {
        const callee=unwrap(expr.func),child=string(expr.args[0]);
        if(!expr.self && isRequire(callee))return ['module',value(expr.args[0],seen)];
        if(!expr.self || !child || callee?.type!=='AstExprIndexName')return null;
        const base=value(callee.expr,seen);
        if(callee.index==='GetService' && base?.length===1 && base[0]==='game')return ['game',['child',child]];
        if(['WaitForChild','FindFirstChild'].includes(callee.index) && (expr.args.length===1 ||
          callee.index==='WaitForChild' || expr.args[1]?.type==='AstExprConstantBool' && !expr.args[1].value)){
          return base?[...base,[callee.index==='FindFirstChild'?'find':'child',child]]:null;
        }
        if(callee.index==='FindFirstAncestor' && expr.args.length===1)return base?[...base,['ancestor',child]]:null;
        return null;
      }
      case 'AstExprBinary':
        if(expr.op==='Or'){
          const first=value(expr.left,seen),fallback=value(expr.right,seen);
          if(first && fallback)return ['fallback',first,fallback];
        }
        return null;
      default:return null;
    }
  }
  const isRequire=expr=>{const target=value(expr);return target?.length===1 && target[0]==='require';};
  for(const [id,expr] of aliases){
    if(!assigned.has(id) && isRequire(expr))safeUses.add(unwrap(expr).location);
  }
  for(const node of calls){
    const target=value(node.func);
    const root=target?.length===1?target[0]:null;
    const direct=root==='require',protectedCall=['pcall','xpcall','ypcall'].includes(root) && isRequire(node.args[0]);
    if(!direct && !protectedCall){
      if(target?.[0]==='function' && target.length===2 || target?.[0]==='module' && target.length===3){
        flow.push([target,node.args.map(arg=>value(arg)),node.self]);
      }
      continue;
    }
    const location=point(node.location);
    safeUses.add(unwrap(direct?node.func:node.args[0]).location);
    imports.push([location,value(node.args[direct?0:root==='xpcall'?2:1])]);
  }
  for(const expr of uses){
    // A first-class require that escapes the recognized calls cannot be traced.
    if(isRequire(expr) && !safeUses.has(expr.location))imports.push([point(expr.location),null]);
  }
  const suppression=[],markers=[];
  // Luau reports byte columns. Slice the original byte buffer before decoding.
  const lines=[0];
  for(let i=bytes.indexOf(10);i!==-1;i=bytes.indexOf(10,i+1))lines.push(i+1);
  const directive=new RegExp('^--![ \\t]*('+definitions.suppressionDirectives.join('|')+')\\b','i');
  const marker=new RegExp('\\b('+definitions.markers.join('|')+')\\b','i');
  for(const comment of ast.commentLocations??[]){
    const [a,b,c,d]=comment.location.match(/\d+/g).map(Number);
    const text=bytes.subarray(lines[a]+b,lines[c]+d).toString().replaceAll('\r\n','\n');
    const match=directive.exec(text);
    if(match)suppression.push([match[1],a+1,b+1]);
    if(marker.test(text))markers.push([text,a+1,b+1]);
  }
  return {globals,imports,suppression,markers,flow,exports:Object.fromEntries(exports)};
}
function inspect(dir,file,bytes,label){
  try{
    const ast=JSON.parse(command(path.join(dir,'luau-ast.exe'),[file]));
    assert(ast.root && !ast.errors?.length,'invalid Luau AST');
    return inspectAst(ast,bytes);
  }catch(error){throw Error(label+' — '+error.message+'; fix the Luau syntax before binding.');}
}
function analyze(dir,entries){
  let compiled;
  try{compiled=prototypes(dir,entries.map(row=>row.file));}
  catch(error){
    let failure=error.message;
    for(const row of entries)failure=failure.replaceAll(row.file,row.label);
    throw Error(failure+'; fix the Luau source before binding.');
  }
  const facts=new Map();
  for(const row of entries){
    const registers=compiled.get(row.file);
    const peak=Math.max(...registers);
    if(peak>definitions.functionRegisters){
      const fn=metrics(dir,row.file).functions.find(f=>f.registers===peak);
      throw Error(row.label+':'+fn.line+' — '+fn.name+' (function '+fn.id+') uses '+peak+
        ' registers; cap '+definitions.functionRegisters+'. Split the function or move a responsibility into a bound module.');
    }
    facts.set(row.sha256,{registers,...inspect(dir,row.file,row.data,row.label)});
  }
  return facts;
}
module.exports={analyze,inspectAst};
