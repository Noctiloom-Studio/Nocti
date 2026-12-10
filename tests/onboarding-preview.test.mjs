import test from "node:test";
import assert from "node:assert/strict";
import {previewOnboarding} from "../lib/onboarding-preview.js";
import {inspectOnboarding,onboardingCommand} from "../lib/onboarding.js";
const id=n=>String(100000000000000000n+BigInt(n));
const guild=id(1),app=id(2),owner=id(3),botId=id(4),date="2026-01-01T00:00:00.000Z";
const names=["Aetherium","Last Signal","Outer Reach","SunRain","Tidelands","Dumpling Legends","Afterglow","Tavern to Crown","Noctien / Noctienne","Playtests"];
const makeRole=(id,name,permissions,position,managed=false)=>({id,name,permissions,position,managed});
function fixture(){
 const roles=[makeRole(guild,"@everyone","3072",0),makeRole(botId,"Nocti","268435488",11,true),...names.map((n,i)=>makeRole(id(10+i),n,"0",i+1))];
 const channel=(n,name,type,permissionOverwrites=[])=>({id:id(n),name,type,parentId:null,permissionOverwrites});
 const channels=Array.from({length:5},(_,i)=>channel(30+i,"public"+i,0,i===0?[]:[{id:guild,type:0,allow:"0",deny:"2048"}]));
 const options=names.map((name,i)=>{
  const role=id(10+i),count=i<8?4:1;
  const ids=Array.from({length:count},(_,j)=>{
   const c=channel(100+i*4+j,name+j,i<8?0:2,[{id:guild,type:0,allow:"0",deny:"1024"},{id:role,type:0,allow:"1024",deny:"0"}]);
   channels.push(c);return c.id;
  });
  return {title:name,description:"Accès",emoji:"🌙",role_ids:[role],channel_ids:ids,existingOptionId:i===0?id(300):null};
 });
 const old={id:id(301),title:"Jeux",type:0,single_select:false,required:true,in_onboarding:true,options:[{id:id(300),title:"Aetherium",description:"",emoji:null,role_ids:[id(10)],channel_ids:[options[0].channel_ids[0]]}]};
 const state={schemaVersion:1,kind:"nocti-onboarding-backup",guildId:guild,exportedAt:date,guild:{features:["COMMUNITY"],rulesChannelId:id(31),publicUpdatesChannelId:null},onboarding:{guild_id:guild,enabled:true,mode:0,default_channel_ids:[id(31)],prompts:[old],below_requirements:false},roles,channels,botRoleIds:[botId]};
 const prompt=(title,options,existingPromptId=null)=>({title,options,existingPromptId,type:0,single_select:false,required:false,in_onboarding:true});
 const constraints=Object.fromEntries(["preserveV7","noChannelOrRoleCreation","noPermissionChanges","noDisableOnboardingForTesting","noMemberRoleMigrationWithoutReview","requireOwnerConfirmation","requireFreshSnapshot","requireRestorationFeasibilityReview"].map(k=>[k,true]));
 const plan={schemaVersion:1,kind:"nocti-onboarding-design-draft",status:"review-only-not-importable",guildId:guild,sourceExportedAt:date,constraints,nativeCandidate:{enabled:true,mode:1,default_channel_ids:channels.slice(0,5).map(c=>c.id),prompts:[prompt("Jeux",options.slice(0,8),old.id),prompt("Participation",options.slice(8))]}};
 return {plan,state,backup:structuredClone(state)};
}
const check=({plan,backup,state})=>previewOnboarding(plan,backup,state,inspectOnboarding(state));
test("valid role and channel mapping remains blocked by native threshold",()=>{
 const r=check(fixture());assert.equal(r.status,"blocked");assert.equal(r.baselineMatches,true);assert.equal(r.writeAuthorized,false);assert.equal(r.proposed.options,10);assert.deepEqual(r.proposed.thresholds,{selected:39,publicVisible:5,publicWritable:1});assert.equal(r.blockers.length,1);assert.equal(r.migration.restorationVerified,false);
});
test("stale roles, channel overwrites and native settings are rejected",()=>{
 for(const change of [s=>s.roles[2].permissions="8",s=>s.channels[0].permissionOverwrites.push({id:guild,type:0,allow:"0",deny:"2048"}),s=>s.onboarding.prompts[0].title="Changed"]){
   const f=fixture();change(f.state);const r=check(f);assert.equal(r.status,"conflict");assert.equal(r.writeAuthorized,false);
 }
});
test("ignores ordering of inventories, not prompt order or actual mappings",()=>{
 const f=fixture();f.state.roles.reverse();f.state.channels.reverse();assert.equal(check(f).baselineMatches,true);
 f.plan.nativeCandidate.prompts[0].options[0].channel_ids=f.plan.nativeCandidate.prompts[0].options[1].channel_ids;
 assert.ok(check(f).blockers.some(x=>x.includes("Salons incompatibles")));
});
test("rejects privileged role, duplicate options, disable request and missing safeguards",()=>{
 const f=fixture();f.plan.nativeCandidate.prompts[0].options[0].role_ids=[botId];assert.ok(check(f).blockers.some(x=>x.includes("Rôle non autorisé")));
 const g=fixture();g.plan.nativeCandidate.enabled=false;assert.throws(()=>check(g));
 const h=fixture();h.plan.constraints.noPermissionChanges=false;assert.throws(()=>check(h));
 const j=fixture();j.plan.nativeCandidate.prompts[0].options[1].existingOptionId=id(300);assert.throws(()=>check(j));
});
test("preview interaction downloads both attachments, only reads guild and replies privately",async()=>{
 const {plan,backup,state}=fixture();
 const a=id(900),b=id(901),url=x=>"https://cdn.discordapp.com/attachments/"+id(902)+"/"+x+"/file.json";
 const attachment=(id,obj)=>({id,filename:"file.json",size:JSON.stringify(obj).length,url:url(id)});
 const interaction={type:2,application_id:app,guild_id:guild,member:{user:{id:owner}},id:id(999),token:"test",data:{name:"nocti-onboarding",options:[{name:"preview",type:1,options:[{name:"fichier",type:11,value:a},{name:"sauvegarde",type:11,value:b}]}],resolved:{attachments:{[a]:attachment(a,plan),[b]:attachment(b,backup)}}}};
 let report;const calls=[];
 const send=async(url,o)=>{
  calls.push([url,o.method]);
  if(url.includes("cdn.discordapp.com"))return Response.json(url.includes("/"+a+"/")?plan:backup);
  if(o.method==="POST"){assert.equal(JSON.parse(o.body).data.flags,64);return new Response(null,{status:204});}
  if(o.method==="PATCH"){assert.match(url,/\/webhooks\//);report=JSON.parse(await o.body.get("files[0]").text());return new Response(null,{status:204});}
  assert.equal(o.method,"GET");
  const path=new URL(url).pathname.split("/guilds/"+guild)[1];
  return Response.json({"":{id:guild,features:state.guild.features,rules_channel_id:state.guild.rulesChannelId},"/onboarding":state.onboarding,"/roles":state.roles,"/channels":state.channels.map(c=>({...c,guild_id:guild,parent_id:c.parentId,permission_overwrites:c.permissionOverwrites})),["/members/"+app]:{user:{id:app,bot:true},roles:[botId]}}[path]);
 };
 assert.equal((await onboardingCommand(interaction,{DISCORD_BOT_TOKEN:"test"},send,{app,guild,owner})).status,202);
 assert.equal(report.status,"blocked");assert.equal(report.writeAuthorized,false);assert.equal(calls.length,9);assert.equal(calls.filter(([u,m])=>u.includes("/guilds/")&&m==="GET").length,5);
});
