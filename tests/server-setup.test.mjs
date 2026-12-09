import test from "node:test";
import assert from "node:assert/strict";
import {snapshot,inspect,roleCanView,setupReadOnly} from "../lib/server-setup.js";
const guild="100000000000000000", app="100000000000000001", owner="100000000000000002", game="100000000000000003", category="100000000000000004";
const roles=[{id:guild,name:"@everyone",position:0,permissions:"1024"},{id:game,name:"Aetherium",position:1,permissions:"0"}];
const channels=[{id:category,guild_id:guild,type:4,name:"🛸 AETHERIUM",position:0,permission_overwrites:[{id:guild,type:0,allow:"0",deny:"1024"},{id:game,type:0,allow:"1024",deny:"0"}]}];
const context={app,guild,owner};
const interaction={application_id:app,guild_id:guild,member:{user:{id:owner}},type:2,id:"100000000000000005",token:"test-token",data:{name:"nocti-setup",options:[{name:"export",type:1}]}};
test("snapshot retains permission strings and category visibility",()=>{
 const s=snapshot(guild,roles,channels);
 assert.equal(s.roles[0].permissions,"1024");
 assert.equal(roleCanView(s,s.channels[0],guild),false);
 assert.equal(roleCanView(s,s.channels[0],game),true);
 assert.ok(inspect(s).warnings.includes("Catégorie absente : Afterglow"));
 assert.throws(()=>snapshot(guild,roles,[{...channels[0],guild_id:app}]));
});
test("non-owner and wrong guild cannot call any Discord endpoint",async()=>{
 const send=()=>{throw Error("unexpected network");};
 for(const i of [{...interaction,member:{user:{id:game}}},{...interaction,guild_id:app},{...interaction,application_id:guild}]){
 const r=await setupReadOnly(i,{DISCORD_BOT_TOKEN:"fake"},send,context);
 assert.equal((await r.json()).data.flags,64);
 }
});
test("export uses private acknowledgment, read-only guild requests and attachment",async()=>{
 const calls=[];
 const send=async(url,opts)=>{
 calls.push([url,opts]);
 if(url.endsWith("/callback")) return new Response(null,{status:204});
 if(url.endsWith("/roles")) return Response.json(roles);
 if(url.endsWith("/channels")) return Response.json(channels);
 if(url.endsWith("/messages/@original")){
 const payload=JSON.parse(opts.body.get("payload_json"));
 assert.equal(payload.attachments[0].filename,"server-backup.json");
 const file=JSON.parse(await opts.body.get("files[0]").text());
 assert.equal(file.guildId,guild);
 assert.deepEqual(file.channels[0].permissionOverwrites,channels[0].permission_overwrites);
 return Response.json({});
 }
 throw Error("unexpected endpoint");
 };
 assert.equal((await setupReadOnly(interaction,{DISCORD_BOT_TOKEN:"fake"},send,context)).status,202);
 assert.deepEqual(JSON.parse(calls[0][1].body),{type:5,data:{flags:64}});
 assert.deepEqual(calls.map(c=>c[1].method),["POST","GET","GET","PATCH"]);
 assert.equal(calls.length,4);
});
test("audit flags public game category, with no modification",()=>{
 const s=snapshot(guild,roles,[{...channels[0],permission_overwrites:[]}]);
 assert.ok(inspect(s).warnings.some(w=>w.includes("visible par @everyone")));
});
test("failed inventory sends a private error, not a misleading backup",async()=>{
 let edited=false;
 const send=async(url,opts)=>{
 if(url.endsWith("/callback"))return new Response(null,{status:204});
 if(url.endsWith("/messages/@original")){edited=true;assert.match(JSON.parse(opts.body).content,/échoué/);return Response.json({});}
 return new Response(null,{status:403});
 };
 assert.equal((await setupReadOnly(interaction,{DISCORD_BOT_TOKEN:"fake"},send,context)).status,202);
 assert.equal(edited,true);
});
