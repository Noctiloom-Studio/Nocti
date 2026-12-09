import test from "node:test";
import assert from "node:assert/strict";
import {onboardingInventory,inspectOnboarding,onboardingCommand} from "../lib/onboarding.js";
const guild="100000000000000001",app="100000000000000002",owner="100000000000000003",botRole="100000000000000004",game="100000000000000005",pub="100000000000000006",hidden="100000000000000007";
const ctx={app,guild,owner};
const role=(id,name,permissions,position,managed=false)=>({id,name,permissions,position,managed});
const roles=[role(guild,"@everyone","3072",0),role(botRole,"Nocti","268435488",2,true),role(game,"Aetherium","0",1)];
const channels=[{id:pub,guild_id:guild,name:"public",type:0,permission_overwrites:[]},{id:hidden,guild_id:guild,name:"jeu",type:0,permission_overwrites:[{id:guild,type:0,allow:"0",deny:"1024"},{id:game,type:0,allow:"1024",deny:"0"}]}];
const info={id:guild,features:["COMMUNITY"]},bot={user:{id:app,bot:true},roles:[botRole]};
const onboarding={guild_id:guild,enabled:false,mode:1,default_channel_ids:[pub],prompts:[{id:"100000000000000008",title:"Jeux",type:0,single_select:false,required:false,in_onboarding:true,options:[{id:"100000000000000009",title:"Aetherium",channel_ids:[hidden],role_ids:[game]}]}]};
const inventory=()=>onboardingInventory(guild,info,onboarding,roles,channels,bot,app);
test("audit distinguishes public and role-gated channels, counts without claiming native compatibility",()=>{
 const a=inspectOnboarding(inventory());assert.equal(a.available.publicVisible,1);assert.equal(a.available.publicWritable,1);assert.equal(a.advanced.selected,2);assert.equal(a.advanced.publicWritable,1);assert.equal(a.configuredThresholdEstimate,false);assert.equal(a.botPermissions.administrator,false);assert.deepEqual(a.inventory.find(c=>c.id===hidden).accessibleWithRoles,[game]);
});
test("backup preserves native prompts and rejects invalid guild or bot",()=>{
 assert.deepEqual(inventory().onboarding,onboarding);
 assert.throws(()=>onboardingInventory(guild,info,{...onboarding,guild_id:app},roles,channels,bot,app));
 assert.throws(()=>onboardingInventory(guild,info,onboarding,roles,channels,{...bot,user:{id:app,bot:false}},app));
});
const interaction=action=>({type:2,application_id:app,guild_id:guild,member:{user:{id:owner}},id:"100000000000000010",token:"test-token",data:{name:"nocti-onboarding",options:[{name:action,type:1}]}});
test("owner guard and no write subcommands",async()=>{
 const send=()=>{throw Error("must not access API");};
 const r=await onboardingCommand({...interaction("audit"),member:{user:{id:app}}},{DISCORD_BOT_TOKEN:"test"},send,ctx);
 assert.equal((await r.json()).data.flags,64);
 const x=await onboardingCommand(interaction("apply"),{DISCORD_BOT_TOKEN:"test"},send,ctx);assert.match((await x.json()).data.content,/non reconnue/);
});
for(const action of ["audit","export"])test(action+" sends only private callback, guild GETs and private response",async()=>{
 const calls=[];let file;
 const send=async(url,o)=>{
 calls.push([new URL(url).pathname,o.method]);
 if(o.method==="POST"){assert.equal(JSON.parse(o.body).data.flags,64);return new Response(null,{status:204});}
 if(o.method==="PATCH"){assert.match(url,/\/webhooks\//);file=JSON.parse(await o.body.get("files[0]").text());return new Response(null,{status:204});}
 const path=new URL(url).pathname.split("/guilds/"+guild)[1];
 return Response.json({"":info,"/onboarding":onboarding,"/roles":roles,"/channels":channels,["/members/"+app]:bot}[path]);
 };
 assert.equal((await onboardingCommand(interaction(action),{DISCORD_BOT_TOKEN:"test"},send,ctx)).status,202);
 assert.equal(calls.filter(([p,m])=>p.includes("/guilds/")&&m==="GET").length,5);
 assert.equal(calls.length,7);assert.equal(file.kind,action==="audit"?"nocti-onboarding-audit":"nocti-onboarding-backup");
});
