import test from "node:test";
import assert from "node:assert/strict";
import {ESSENTIALS,botHealth,bootstrap,prepareRepair,permissionHealth} from "../lib/bot-permissions.js";
import {verifyTicket,permissionWriteRequest,discordRefusal} from "../lib/server-write.js";
const guild="100000000000000000",app="100000000000000001",owner="100000000000000002",roleId="100000000000000003",channelId="100000000000000004",other="100000000000000005";
const ctx={guild,app,owner},token="fake-token";
const roles=[{id:guild,name:"@everyone",position:0,permissions:"3072",managed:false},{id:roleId,name:"Nocti",position:1,permissions:"268454960",managed:true},{id:other,name:"Assistant",position:2,permissions:"65536",managed:false}];
const before=[{id:guild,type:0,allow:"0",deny:"0"}];
const channel={id:channelId,name:"reflet",type:0,parentId:null,permissionOverwrites:before};
const state={guildId:guild,exportedAt:"2026-01-01T00:00:00Z",roles,channels:[channel]};
const member={user:{id:app,bot:true},roles:[roleId,other]};
const onboarding={guild_id:guild,enabled:false,default_channel_ids:[]};
const input={state,member,onboarding,channelId,ctx,token,now:1800000000000};
const ref={schemaVersion:1,kind:"nocti-bot-permission-reference",guildId:guild,roleId,roleName:"Nocti",requiredPermissions:Object.keys(ESSENTIALS),proposedPermissions:"275146460208",administrator:false,applyMode:"manual-owner-authorization",channelPilot:{name:"reflet",id:channelId,proposedExplicitAllow:["MANAGE_ROLES"],applyMode:"manual-owner-authorization"}};
test("distinguishes explicit role rights from all inherited rights",()=>{
 const h=botHealth(state,member);
 assert.deepEqual(h.missingExplicit,["ATTACH_FILES","READ_MESSAGE_HISTORY","SEND_MESSAGES_IN_THREADS"]);
 assert.deepEqual(h.missingEffectiveGuild,["ATTACH_FILES","SEND_MESSAGES_IN_THREADS"]);
 assert.equal(h.administrator,false);assert.equal(h.proposedRolePermissions,ref.proposedPermissions);
 const blocked=botHealth({...state,channels:[{...channel,permissionOverwrites:[...before,{id:app,type:1,allow:"0",deny:"268435456"}]}]},member);
 assert.ok(blocked.channels[0].missingEffective.includes("MANAGE_ROLES"));
});
test("bootstrap accepts the reference format, rejects modified scope or administrator",()=>{
 assert.equal(bootstrap(state,member,ref).manualOnly,true);
 for(const r of [{...ref,administrator:true},{...ref,guildId:app},{...ref,proposedPermissions:"8"},{...ref,requiredPermissions:[...ref.requiredPermissions,"ADMINISTRATOR"]},{...ref,channelPilot:{...ref.channelPilot,proposedExplicitAllow:["ADMINISTRATOR"]}}])assert.throws(()=>bootstrap(state,member,r));
});
test("repair adds only an already effective explicit management right and yields a verified apply ticket",()=>{
 const t=prepareRepair(input);
 assert.equal(t.operation,"apply");
 assert.deepEqual(t.after.find(o=>o.id===roleId),{id:roleId,type:0,allow:"268435456",deny:"0"});
 assert.equal(verifyTicket({...input,operation:"apply",file:t}).channel.id,channelId);
 const r=permissionWriteRequest(channelId,t.before,t.after);
 assert.deepEqual(r,{path:"/channels/"+channelId+"/permissions/"+roleId,method:"PUT",body:{type:0,allow:"268435456",deny:"0"}});
 assert.deepEqual(permissionWriteRequest(channelId,t.after,t.before),{path:"/channels/"+channelId+"/permissions/"+roleId,method:"DELETE"});
});
test("repair refuses missing effective rights and administrator and categories",()=>{
 assert.throws(()=>prepareRepair({...input,state:{...state,channels:[{...channel,permissionOverwrites:[{id:guild,type:0,allow:"0",deny:"268435456"}]}]}}),/manuelle/);
 assert.throws(()=>prepareRepair({...input,state:{...state,roles:roles.map(r=>r.id===roleId?{...r,permissions:"8"}:r)}}),/Administrateur/);
 assert.throws(()=>prepareRepair({...input,state:{...state,channels:[{...channel,type:4}]}}),/individuel/);
});
test("Discord refusal reports code without leaking arbitrary response text",async()=>{
 assert.equal(await discordRefusal(Response.json({code:50013,message:"secret"},{status:403})),"HTTP 403 · Discord 50013 (permissions insuffisantes)");
 assert.equal(await discordRefusal(new Response("not JSON",{status:403})),"HTTP 403");
});
test("private health reads inventory and no server writes; nonowner refused",async()=>{
 const interaction={application_id:app,guild_id:guild,member:{user:{id:owner}},type:2,id:"100000000000000006",token:"test",data:{name:"nocti-setup",options:[{name:"health",type:1}]}};
 const calls=[];const send=async(url,o)=>{
 calls.push([url,o.method]);
 if(url.endsWith("/callback")){assert.equal(JSON.parse(o.body).data.flags,64);return new Response(null,{status:204});}
 if(url.endsWith("/roles"))return Response.json(roles);
 if(url.endsWith("/channels"))return Response.json([channel]);
 if(url.endsWith("/members/"+app))return Response.json(member);
 if(url.endsWith("/messages/@original")){const report=JSON.parse(await o.body.get("files[0]").text());assert.equal(report.kind,"nocti-bot-health");return Response.json({});}
 throw Error("unexpected");
 };
 const snapshot=()=>state;
 await permissionHealth({...interaction,member:{user:{id:other}}},{DISCORD_BOT_TOKEN:token},send,ctx,snapshot);
 assert.equal(calls.length,0);
 await permissionHealth(interaction,{DISCORD_BOT_TOKEN:token},send,ctx,snapshot);
 assert.deepEqual(calls.map(c=>c[1]),["POST","GET","GET","GET","PATCH"]);
});
