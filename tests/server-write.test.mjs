import test from "node:test";
import assert from "node:assert/strict";
import {prepareTicket,verifyTicket,permissionWrite} from "../lib/server-write.js";
import {PlanError} from "../lib/server-preview.js";
const guild="100000000000000000",app="100000000000000001",owner="100000000000000002",game="100000000000000003",channelId="100000000000000004",bot="100000000000000005",fid="100000000000000006";
const ctx={guild,app,owner},token="fake-token",now=1800000000000;
const roles=[{id:guild,name:"@everyone",position:0,permissions:"3072",managed:false},{id:game,name:"Aetherium",position:1,permissions:"0",managed:false},{id:bot,name:"Nocti",position:2,permissions:"268438544",managed:true}];
const before=[{id:guild,type:0,allow:"1024",deny:"0"}];
const after=[{id:guild,type:0,allow:"0",deny:"1024"},{id:game,type:0,allow:"3072",deny:"0"},{id:bot,type:0,allow:"1024",deny:"0"}];
const channel={id:channelId,name:"reflet",type:0,parentId:null,permissionOverwrites:before};
const state={guildId:guild,exportedAt:"2026-01-01T00:00:00Z",roles,channels:[channel]};
const plan={schemaVersion:1,kind:"nocti-permission-plan-draft",guildId:guild,roles,manualGuildRoleChanges:[],channels:[{id:channelId,name:channel.name,type:0,parentId:null,profile:"DISCUSSION",before,proposed:after}]};
const member={user:{id:app,bot:true},roles:[bot]},onboarding={guild_id:guild,enabled:false,default_channel_ids:[]};
const input={operation:"apply",file:plan,state,channelId,member,onboarding,ctx,token,now};
const prepared=()=>prepareTicket(input);
test("preparation is read-only and signs precise before/after state",()=>{
 const copy=structuredClone(state);const t=prepared();
 assert.match(t.signature,/^[a-f0-9]{64}$/);assert.deepEqual(t.before,before);assert.equal(t.after.length,3);assert.deepEqual(state,copy);
 assert.equal(verifyTicket({...input,file:t}).channel.id,channelId);
});
test("confirmation rejects unsigned plan, tampering, foreign owner, wrong operation and expiration",()=>{
 const t=prepared();
 for(const x of [{...input,file:plan},{...input,file:{...t,after:[]}},{...input,file:t,ctx:{...ctx,owner:game}},{...input,file:t,operation:"restore"},{...input,file:t,now:now+600001}])assert.throws(()=>verifyTicket(x),PlanError);
});
test("stale role or salon or bot member state blocks confirmation",()=>{
 const t=prepared();
 for(const x of [{state:{...state,channels:[{...channel,permissionOverwrites:after}]}},{state:{...state,roles:roles.map(r=>r.id===game?{...r,permissions:"1024"}:r)}},{member:{...member,roles:[game,bot]}}])assert.throws(()=>verifyTicket({...input,file:t,...x}),PlanError);
});
test("restore reverses only a matching signed applied state; stale states refused",()=>{
 const t=prepared();const applied={...state,channels:[{...channel,permissionOverwrites:after}]};
 const restore={...input,operation:"restore",file:t,state:applied,now:now+10000000};
 const reversed=prepareTicket(restore);
 assert.deepEqual(reversed.after,before);assert.equal(verifyTicket({...restore,file:reversed}).operation,"restore");
 assert.throws(()=>prepareTicket({...restore,state}),PlanError);
 assert.throws(()=>prepareTicket({...restore,file:{...t,before:[]}}),PlanError);
});
test("onboarding default, bot lockout, elevated grants and categories are blocked",()=>{
 assert.throws(()=>prepareTicket({...input,onboarding:{...onboarding,enabled:true,default_channel_ids:[channelId]}}),/intégration/);
 for(const proposed of [[...after.filter(o=>o.id!==bot)],[...after.map(o=>o.id===game?{...o,allow:"268438528"}:o)]]){
 const p={...plan,channels:[{...plan.channels[0],proposed}]};assert.throws(()=>prepareTicket({...input,file:p}),PlanError);
 }
 assert.throws(()=>prepareTicket({...input,state:{...state,channels:[{...channel,type:4}]}}),/catégories/);
});
test("integration requires owner, preparation before write and verified final state",async()=>{
 const url="https://cdn.discordapp.com/attachments/100000000000000010/"+fid+"/plan.json";
 let current=before, uploaded, calls=[];
 const make=(file,confirm=false,user=owner,op="apply")=>({application_id:app,guild_id:guild,member:{user:{id:user}},type:2,id:"100000000000000007",token:"interaction-test",data:{name:"nocti-setup",options:[{name:op,type:1,options:[{name:"fichier",type:11,value:fid},{name:"salon",type:7,value:channelId},{name:"confirmer",type:5,value:confirm}]}],resolved:{attachments:{[fid]:{id:fid,filename:"plan.json",size:500,url}}}}});
 let received=plan;
 const send=async(u,o)=>{
 calls.push([u,o.method]);
 if(u===url)return Response.json(received);
 if(u.endsWith("/callback")){assert.equal(JSON.parse(o.body).data.flags,64);return new Response(null,{status:204});}
 if(u.endsWith("/roles"))return Response.json(roles);
 if(u.endsWith("/members/"+app))return Response.json(member);
 if(u.endsWith("/onboarding"))return Response.json(onboarding);
 const raw=()=>({...channel,guild_id:guild,parent_id:null,permission_overwrites:current});
 if(u.endsWith("/guilds/"+guild+"/channels"))return Response.json([raw()]);
 if(u.endsWith("/channels/"+channelId)){if(o.method==="PATCH"){current=JSON.parse(o.body).permission_overwrites;}return Response.json(raw());}
 if(u.endsWith("/messages/@original")){
 if(o.body instanceof FormData){uploaded=JSON.parse(await o.body.get("files[0]").text());}return Response.json({});
 }
 throw Error("unexpected");
 };
 await permissionWrite(make(plan,false,game),{DISCORD_BOT_TOKEN:token},send,ctx);assert.equal(calls.length,0);
 await permissionWrite(make(plan,true),{DISCORD_BOT_TOKEN:token},send,ctx);assert.equal(calls.some(([u,m])=>u.endsWith("/channels/"+channelId)&&m==="PATCH"),false);
 calls=[];await permissionWrite(make(plan),{DISCORD_BOT_TOKEN:token},send,ctx);
 assert.ok(uploaded?.signature);assert.deepEqual(current,before);const original=uploaded;
 received=original;await permissionWrite(make(original,true),{DISCORD_BOT_TOKEN:token},send,ctx);
 assert.equal(calls.filter(([u,m])=>u.endsWith("/channels/"+channelId)&&m==="PATCH").length,1);assert.deepEqual(current,original.after);
 await permissionWrite(make(original,false,owner,"restore"),{DISCORD_BOT_TOKEN:token},send,ctx);
 assert.equal(uploaded.operation,"restore");received=uploaded;
 await permissionWrite(make(uploaded,true,owner,"restore"),{DISCORD_BOT_TOKEN:token},send,ctx);assert.deepEqual(current,before);
});
