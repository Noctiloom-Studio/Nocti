import test from "node:test";
import assert from "node:assert/strict";
import {registerCommands} from "../lib/register-commands.js";
const commands=[{name:"one"},{name:"two"}];
const url="https://example.invalid/commands";
const limited=(delay)=>Response.json({retry_after:delay},{status:429});
test("waits for retry_after and retries same command before proceeding",async()=>{
 const calls=[], waits=[];
 const replies=[limited(2.5),new Response(null,{status:201}),new Response(null,{status:200})];
 await registerCommands(commands,url,"fake",{send:async(u,o)=>{assert.equal(u,url);calls.push(JSON.parse(o.body).name);return replies.shift();},wait:async(ms)=>waits.push(ms),log:()=>{}});
 assert.deepEqual(calls,["one","one","two"]);
 assert.deepEqual(waits,[2750]);
});
test("honors retry header even if body absent",async()=>{
 const waits=[]; let i=0;
 await registerCommands([commands[0]],url,"fake",{send:async()=>++i===1?new Response(null,{status:429,headers:{"retry-after":"3"}}):new Response(null,{status:200}),wait:async(ms)=>waits.push(ms),log:()=>{}});
 assert.deepEqual(waits,[3250]);
});
test("does not retry non-rate-limit failures",async()=>{
 let count=0;
 await assert.rejects(registerCommands(commands,url,"fake",{send:async()=>{count++;return new Response(null,{status:403});},wait:async()=>assert.fail("unexpected retry"),log:()=>{}}),/HTTP 403/);
 assert.equal(count,1);
});
test("persistent rate limit fails without unbounded waits",async()=>{
 let count=0;
 await assert.rejects(registerCommands(commands,url,"fake",{send:async()=>{count++;return limited(1);},wait:async()=>{},log:()=>{}}),/HTTP 429/);
 assert.equal(count,5);
 await assert.rejects(registerCommands(commands,url,"fake",{send:async()=>limited(3600),wait:async()=>assert.fail("unexpected wait"),log:()=>{}}),/HTTP 429/);
});
