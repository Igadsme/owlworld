/**
 * Copies the unpacker for compressed pictures out of three.js, and rewrites the two places where it
 * builds functions from text. Our security policy forbids that, and plain closures do the same.
 *
 *   npm run assets:basis
 */
import fs from 'node:fs';

const FROM = 'node_modules/three/examples/jsm/libs/basis';
const TO = 'public/assets/basis';

/** Calls from script into the compiled code. */
const INVOKER = `var invokerFn=function(...given){
var stack=needsDestructorStack?[]:null;var wired=[];var self;
if(isClassMethodFunc)self=argTypes[1]["toWireType"](stack,this);
for(var i=0;i<argCount-2;++i)wired.push(argTypes[i+2]["toWireType"](stack,given[i]));
var rv=isClassMethodFunc?cppInvokerFunc(cppTargetFunc,self,...wired):cppInvokerFunc(cppTargetFunc,...wired);
if(needsDestructorStack)runDestructors(stack);
else for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i)
if(argTypes[i].destructorFunction!==null)argTypes[i].destructorFunction(i===1?self:wired[i-2]);
if(returns)return argTypes[0]["fromWireType"](rv)};`;
/** Calls from the compiled code into script. */
const CALLER = `var invokerFunction=function(obj,func,destructorsRef,args){
var offset=0;var given=types.map(type=>{var value=type.readValueFromPointer(args+offset);offset+=type["argPackAdvance"];return value});
var rv=kind===1?new func(...given):kind===0?func.call(obj,...given):func.call(...given);
if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv)};`;

let code = fs.readFileSync(`${FROM}/basis_transcoder.js`, 'utf8');
const swap = (start: string, end: string, by: string): void => {
  const from = code.indexOf(start);
  const to = code.indexOf(end, from);
  if (from < 0 || to < 0 || code.indexOf(start, from + 1) >= 0)
    throw new Error(`The unpacker has changed: "${start}" is not where it was.`);
  code = code.slice(0, from) + by + code.slice(to + end.length);
};
swap('let[args,invokerFnBody]=createJsInvoker(', '(...closureArgs);', INVOKER);
swap('var functionBody=`return function (obj', 'newFunc(Function,params)(...args);', CALLER);
if (/newFunc\(Function|new Function|\beval\(/.test(code))
  throw new Error('The unpacker still builds functions from text.');
fs.mkdirSync(TO, { recursive: true });
fs.writeFileSync(`${TO}/basis_transcoder.js`, code);
fs.copyFileSync(`${FROM}/basis_transcoder.wasm`, `${TO}/basis_transcoder.wasm`);
console.log(`${TO}: ${code.length} characters`);
