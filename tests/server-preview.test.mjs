import test from "node:test";
import assert from "node:assert/strict";
import {previewPlan,readPlan,PlanError} from "../lib/server-preview.js";
import {setupReadOnly} from "../lib/server-setup.js";
const guild="100000000000000000", app="100000000000000001", owner="100000000000000002", game="100000000000000003", category="100000000000000004", bot="100000000000000005", file="100000000000000006";
const roles=[{id:guild,name:"@everyone",position:0,permissions:"1024",managed:false},{id:game,name:"Aetherium",position:1,permissions:"0",managed:false},{id:bot,name:"Nocti",position:2,permissions:"268436480",managed:true}];
const before=[{id:guild,type:0,allow:"1024",deny:"0"}];
const proposed=[{id:guild,type:0,allow:"0",deny:"1024"},{id:game,type:0,allow:"1024",deny:"0"},{id:bot,type:0,allow:"1024",deny:"0"}];
const channel={id:category,name:"Aetherium",type:4,parentId:null,permissionOverwrites:before};
const state={guildId:guild,exportedAt:"2026-01-01T00:00:00Z",roles,channels:[channel]};
const plan={schemaVersion:1,kind:"nocti-permission-plan-draft",guildId:guild,roles,manualGuildRoleChanges:[],channels:[{id:category,name:"Aetherium",type:4,parentId:null,profile:"CATEGORY_GAME",before,proposed}]};
const attachment={id:file,filename:"plan.json",size:500,url:"https://cdn.discordapp.com/attachments/100000000000000010/100000000000000006/plan.json?ex=123"};
const interaction={application_id:app,guild_id:guild,member:{user:{id:owner}},type:2,id:"100000000000000007",token:"test-token",data:{name:"nocti-setup",options:[{name:"preview",type:1,options:[{name:"fichier",type:11,value:file}]}],resolved:{attachments:{[file]:attachment}}}};
test("preview reports exact diffs and role visibility without mutation",()=>{
 const copy=structuredClone(state);const result=previewPlan(plan,state);
 assert.equal(result.status,"review-only");assert.equal(result.summary.changedChannels,1);assert.equal(result.summary.changedRules,3);
 assert.deepEqual(result.visibilityByRole[0].visibleToRoles,["Aetherium","Nocti"]);assert.deepEqual(state,copy);
});
test("rejects foreign guild, duplicate IDs, overlapping bits and individual changes",()=>{
 for(const bad of [{...plan,guildId:app},{...plan,channels:[...plan.channels,...plan.channels]},
 {...plan,channels:[{...plan.channels[0],proposed:[{id:game,type:0,allow:"1024",deny:"1024"}]}]},
 {...plan,channels:[{...plan.channels[0],proposed:[{id:owner,type:1,allow:"1024",deny:"0"}]}]}])assert.throws(()=>previewPlan(bad,state),PlanError);
});
test("detects stale permission baselines and uncovered channels",()=>{
 const changed={...state,channels:[{...channel,permissionOverwrites:[]}]};
 assert.equal(previewPlan(plan,changed).status,"conflict");
 assert.equal(previewPlan({...plan,channels:[]},state).status,"conflict");
});
test("comparison ignores overwrite array order",()=>{
 const entries=[...before,{id:game,type:0,allow:"0",deny:"1024"}];
 const p={...plan,channels:[{...plan.channels[0],before:entries}]};
 assert.equal(previewPlan(p,{...state,channels:[{...channel,permissionOverwrites:entries.slice().reverse()}]}).status,"review-only");
});
test("attachment download refuses foreign origins, oversize and malformed JSON",async()=>{
 const mutate=a=>({...interaction,data:{...interaction.data,resolved:{attachments:{[file]:{...attachment,...a}}}}});
 for(const a of [{url:"https://evil.example/attachments/1/2/file.json"},{url:"https://cdn.discordapp.com.evil.example/attachments/1/2/file.json"},{size:1048577}])await assert.rejects(readPlan(mutate(a),()=>assert.fail("network forbidden")),PlanError);
 await assert.rejects(readPlan(interaction,async()=>new Response("not JSON")),PlanError);
 const result=await readPlan(interaction,async(url,o)=>{assert.equal(o.redirect,"error");assert.equal(o.headers,undefined);return Response.json(plan);});
 assert.deepEqual(result,plan);
});
test("private preview integration uses GET for inventory, never writes server permissions",async()=>{
 const calls=[];const send=async(url,o)=>{
 calls.push([url,o.method]);
 if(url.endsWith("/callback")){assert.equal(JSON.parse(o.body).data.flags,64);return new Response(null,{status:204});}
 if(url===attachment.url)return Response.json(plan);
 if(url.endsWith("/roles"))return Response.json(roles);
 if(url.endsWith("/channels"))return Response.json([{...channel,guild_id:guild,parent_id:null,permission_overwrites:before}]);
 if(url.endsWith("/messages/@original")){
 const payload=JSON.parse(o.body.get("payload_json"));
 assert.equal(payload.attachments[0].filename,"server-preview.json");
 const result=JSON.parse(await o.body.get("files[0]").text());
 assert.equal(result.status,"review-only");return Response.json({});
 }
 throw Error("unexpected");
 };
 assert.equal((await setupReadOnly(interaction,{DISCORD_BOT_TOKEN:"fake"},send,{app,guild,owner})).status,202);
 assert.deepEqual(calls.map(c=>c[1]),["POST","GET","GET","GET","PATCH"]);
 assert.equal(calls.filter(c=>c[0].includes("/guilds/")).every(c=>c[1]==="GET"),true);
});
test("non-owner cannot download preview attachment",async()=>{
 const response=await setupReadOnly({...interaction,member:{user:{id:game}}},{DISCORD_BOT_TOKEN:"fake"},()=>assert.fail("no network"),{app,guild,owner});
 assert.match((await response.json()).data.content,/propriétaire/);
});
