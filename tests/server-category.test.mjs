import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {categorySteps,prepareCategory,verifyCategory,checkConfiguration,categoryCommand,readDiscordJson,stepOutcomes,prepareGlobal,verifyGlobal} from "../lib/server-category.js";
import {discordBudget} from "../lib/discord-budget.js";
const guild="100000000000000000",app="100000000000000001",owner="100000000000000002",game="100000000000000003",bot="100000000000000004",cat="100000000000000005",synced="100000000000000006",special="100000000000000007",fid="100000000000000008";
const ctx={guild,app,owner},token="fake-token",now=1800000000000;
const roles=[{id:guild,name:"@everyone",position:0,permissions:"3072",managed:false},{id:game,name:"Aetherium",position:1,permissions:"0",managed:false},{id:bot,name:"Nocti",position:2,permissions:"268438544",managed:true}];
const b=[{id:guild,type:0,allow:"1024",deny:"0"},{id:bot,type:0,allow:"268436480",deny:"0"}];
const a=[{id:guild,type:0,allow:"0",deny:"1024"},{id:game,type:0,allow:"3072",deny:"0"},{id:bot,type:0,allow:"268436480",deny:"0"}];
const d=[{id:guild,type:0,allow:"1024",deny:"2048"},{id:bot,type:0,allow:"268438528",deny:"0"}];
const e=[{id:guild,type:0,allow:"0",deny:"3072"},{id:game,type:0,allow:"1024",deny:"2048"},{id:bot,type:0,allow:"268438528",deny:"0"}];
const channels=[{id:cat,name:"Aetherium",type:4,parentId:null,permissionOverwrites:b},{id:synced,name:"reflet",type:0,parentId:cat,permissionOverwrites:b},{id:special,name:"annonces",type:5,parentId:cat,permissionOverwrites:d}];
const state={guildId:guild,exportedAt:"2026-01-01T00:00:00Z",roles,channels};
const plan={schemaVersion:1,kind:"nocti-permission-plan-draft",guildId:guild,roles,manualGuildRoleChanges:[],channels:channels.map((c,i)=>({id:c.id,name:c.name,type:c.type,parentId:c.parentId,profile:"TEST",before:c.permissionOverwrites,proposed:i===2?e:a}))};
const member={user:{id:app,bot:true},roles:[bot]},onboarding={guild_id:guild,enabled:false,default_channel_ids:[]};
const input={file:plan,state,member,onboarding,operation:"apply-category",categoryId:cat,ctx,token,now};
const applyState=(rows)=>({...state,channels:state.channels.map(c=>({...c,permissionOverwrites:rows.find(r=>r.id===c.id).rules}))});
test("category simulation reserves direct writes and recognizes optional propagation",()=>{
 const ticket=prepareCategory(input);
 assert.equal(ticket.schemaVersion,2);
 assert.equal(ticket.steps.length,3);
 assert.deepEqual(ticket.steps[0].affected,[cat]);
 assert.deepEqual(ticket.steps[0].possiblePropagation,[synced]);
 assert.deepEqual(ticket.steps.map(s=>s.id),[cat,synced,special]);
 const steps=verifyCategory({...input,file:ticket}).steps;
 assert.equal(steps.length,3);
 assert.equal(stepOutcomes(steps[0],ticket.after).length,2);
 assert.deepEqual(state.channels,channels);
});
test("rejects a synced child staying on old permissions without a safe detach",()=>{
 const p={...plan,channels:plan.channels.map(c=>c.id===synced?{...c,proposed:b}:c)};
 assert.throws(()=>prepareCategory({...input,file:p}),/Synchronisation incompatible/);
});
test("rejects stale ticket, altered ticket, missing manual rights and onboarding conflicts",()=>{
 const t=prepareCategory(input);
 assert.throws(()=>verifyCategory({...input,file:{...t,after:[]}}),/altéré/);
 assert.throws(()=>verifyCategory({...input,file:t,now:now+600001}),/expiré/);
 assert.throws(()=>verifyCategory({...input,file:t,state:{...state,channels:[...channels,{id:fid,name:"new",type:0,parentId:cat,permissionOverwrites:b}]}}),/Contexte/);
 const s={...state,channels:channels.map(c=>c.id===cat?{...c,permissionOverwrites:b.filter(o=>o.id!==bot)}:c)};
 const p={...plan,channels:plan.channels.map(c=>c.id===cat?{...c,before:s.channels[0].permissionOverwrites}:c)};
 assert.throws(()=>prepareCategory({...input,state:s,file:p}),/manuellement/);
 assert.throws(()=>prepareCategory({...input,onboarding:{...onboarding,enabled:true,default_channel_ids:[synced]}}),/intégration/);
});
test("restore accepts a verified partial prefix and exact full state, not unknown state",()=>{
 const t=prepareCategory(input);
 const steps=categorySteps(t.before,t.after);
 for(const rows of [...stepOutcomes(steps[0],t.after),t.after]){
  const restore={...input,operation:"restore-category",file:t,state:applyState(rows),now:now+1000000};
  const r=prepareCategory(restore);
  assert.deepEqual(r.after,t.before);
  assert.equal(verifyCategory({...restore,file:r}).p.operation,"restore-category");
 }
 const unknown=structuredClone(t.before);unknown[2].rules=a;
 assert.throws(()=>prepareCategory({...input,operation:"restore-category",file:t,state:applyState(unknown)}),/État non reconnu/);
});
test("check compares target rather than original permissions",()=>{
 const t=prepareCategory(input);
 assert.equal(checkConfiguration(plan,state).channels.filter(c=>c.conform).length,0);
 assert.ok(checkConfiguration(plan,state).channels[0].differences.length);
 assert.equal(checkConfiguration(plan,applyState(t.after)).channels.filter(c=>c.conform).length,3);
});
for(const propagate of [true,false])test("integration: propagation="+propagate+", owner only, stops on 403 and resumes or restores",async()=>{
 const url="https://cdn.discordapp.com/attachments/100000000000000010/"+fid+"/plan.json";
 let received=plan,uploaded,current=structuredClone(channels),writes=[],lastText="";
 const make=(confirm=false,user=owner,op="apply-category")=>({application_id:app,guild_id:guild,member:{user:{id:user}},type:2,id:"100000000000000009",token:"test",data:{name:"nocti-setup",options:[{name:op,type:1,options:[{name:"fichier",type:11,value:fid},{name:"categorie",type:7,value:cat},{name:"confirmer",type:5,value:confirm}]}],resolved:{attachments:{[fid]:{id:fid,filename:"plan.json",size:500,url}}}}});
 const norm=rules=>JSON.stringify([...rules].sort((a,b)=>a.id.localeCompare(b.id)));
 let failSpecial=true,limited=false,readRetryCount=0;
 const send=async(u,o)=>{
 if(u===url)return Response.json(received);
 if(u.endsWith("/callback")){assert.equal(JSON.parse(o.body).data.flags,64);return new Response(null,{status:204});}
 if(u.endsWith("/roles"))return Response.json(roles);
 if(u.endsWith("/members/"+app))return Response.json(member);
 if(u.endsWith("/onboarding")){if(writes.length===1&&!limited){limited=true;readRetryCount++;return Response.json({retry_after:0.01},{status:429});}return Response.json(onboarding);}
 if(u.endsWith("/guilds/"+guild+"/channels"))return Response.json(current.map(c=>({...c,guild_id:guild,parent_id:c.parentId,permission_overwrites:c.permissionOverwrites})));
 if(u.endsWith("/messages/@original")){
  if(o.body instanceof FormData){uploaded=JSON.parse(await o.body.get("files[0]").text());lastText=JSON.parse(o.body.get("payload_json")).content;}else lastText=JSON.parse(o.body).content;
  return Response.json({});
 }
 const id=u.split("/").at(-1);assert.equal(o.method,"PATCH");
 writes.push(id);
 if(id===special&&failSpecial)return Response.json({code:50013},{status:403});
 const target=JSON.parse(o.body).permission_overwrites;
 const old=current.find(c=>c.id===id).permissionOverwrites;
 current=current.map(c=>c.id===id||propagate&&id===cat&&c.parentId===cat&&norm(c.permissionOverwrites)===norm(old)?{...c,permissionOverwrites:target}:c);
 return Response.json({});
 };
 const env={DISCORD_BOT_TOKEN:token};
 await categoryCommand(make(false,game),env,send,ctx);assert.deepEqual(writes,[]);
 await categoryCommand(make(true),env,send,ctx);assert.deepEqual(writes,[]);
 await categoryCommand(make(),env,send,ctx);const initial=uploaded;assert.equal(initial.kind,"nocti-category-ticket");assert.deepEqual(writes,[]);
 received=initial;await categoryCommand(make(true),env,send,ctx);
 assert.deepEqual(writes,propagate?[cat,special]:[cat,synced,special]);assert.equal(readRetryCount,1);assert.equal(uploaded.verified,propagate?1:2);assert.match(lastText,/50013/);
 assert.equal(uploaded.pending,special);assert.equal(uploaded.completed.length,propagate?1:2);assert.ok(uploaded.differences.find(c=>c.id===special).rules.length);
 received=initial;await categoryCommand(make(),env,send,ctx);
 assert.equal(uploaded.steps.length,1);assert.deepEqual(uploaded.origin,initial.before);
 received=uploaded;failSpecial=false;await categoryCommand(make(true),env,send,ctx);assert.match(lastText,/Catégorie vérifiée/);
 assert.deepEqual(current.map(c=>norm(c.permissionOverwrites)),initial.after.map(c=>norm(c.rules)));
 received=initial;await categoryCommand(make(false,owner,"restore-category"),env,send,ctx);
 assert.equal(uploaded.operation,"restore-category");received=uploaded;failSpecial=false;
 await categoryCommand(make(true,owner,"restore-category"),env,send,ctx);
 assert.match(lastText,/Catégorie vérifiée/);
 assert.deepEqual(current.map(c=>norm(c.permissionOverwrites)),channels.map(c=>norm(c.permissionOverwrites)));
});

test("read retries honor Discord seconds and the largest supplied delay",async()=>{
 let time=0,calls=0;const delays=[];
 const send=async(url,o)=>{assert.equal(o.method,"GET");calls++;
  if(calls===1)return Response.json({retry_after:1.5},{status:429,headers:{"retry-after":"2","x-ratelimit-reset-after":"1"}});
  return Response.json({ok:true});
 };
 const result=await readDiscordJson(send,"https://discord.com/api/v10/test",{},{deadline:20000,clock:()=>time,wait:async ms=>{delays.push(ms);time+=ms;}});
 assert.deepEqual(result,{ok:true});assert.deepEqual(delays,[2250]);assert.equal(calls,2);
});
test("read refuses long waits and repeated 429; other HTTP errors never retry",async()=>{
 for(const [status,retry,deadline,expectedCalls] of [[429,30,20000,1],[429,1,20000,3],[403,1,20000,1]]){
  let time=0,calls=0;
  await assert.rejects(()=>readDiscordJson(async()=>{calls++;return Response.json({retry_after:retry},{status});},"https://discord.com/api/v10/test",{},{deadline,clock:()=>time,wait:async ms=>{time+=ms;}}),new RegExp("HTTP "+status));
  assert.equal(calls,expectedCalls);
 }
});

test("partial propagation and legacy signed backups are recognized without trusting arbitrary changes",()=>{
 const second={...channels[1],id:fid,name:"retours"};
 const extraState={...state,channels:[...channels,second]};
 const extraPlan={...plan,channels:[...plan.channels,{...plan.channels[1],id:fid,name:second.name}]};
 const x={...input,state:extraState,file:extraPlan};
 const t=prepareCategory(x),first=categorySteps(t.before,t.after)[0];
 const possibilities=stepOutcomes(first,t.after);
 assert.equal(possibilities.length,4);
 const partial=possibilities[1];
 const live={...extraState,channels:extraState.channels.map(c=>({...c,permissionOverwrites:partial.find(r=>r.id===c.id).rules}))};
 const resumed=prepareCategory({...x,state:live,file:t,now:now+1000000});
 assert.deepEqual(resumed.origin,t.before);assert.equal(resumed.steps.length,2);
 const {signature,origin,...legacy}=t;legacy.schemaVersion=1;
 const old={...legacy,signature:createHmac("sha256",token).update("nocti-category-v1\\0".replace("\\0","\0")).update(JSON.stringify(legacy)).digest("hex")};
 assert.throws(()=>verifyCategory({...x,file:old}),/Ancien ticket/);
 const restored=prepareCategory({...x,state:live,file:old,operation:"restore-category"});
 assert.deepEqual(restored.after,t.before);
});
test("unexpected changes to unrelated child rules are not a reachable prefix",()=>{
 const t=prepareCategory(input),wrong=structuredClone(t.before);
 wrong[0].rules=a;wrong[2].rules=b;
 assert.throws(()=>prepareCategory({...input,file:t,state:applyState(wrong)}),/État non reconnu/);
});

test("budget honors exhausted buckets and keeps major resources separate",async()=>{
 let time=0,calls=0;const delays=[];
 const q=discordBudget(async()=>{calls++;return new Response(null,{status:204,headers:{"x-ratelimit-bucket":"shared","x-ratelimit-remaining":"0","x-ratelimit-reset-after":"2"}});},{deadline:20000,clock:()=>time,wait:async ms=>{delays.push(ms);time+=ms;}});
 const u="https://discord.com/api/v10/channels/";
 await q.request(u+cat);await q.request(u+synced);assert.deepEqual(delays,[]);
 await q.request(u+cat);assert.deepEqual(delays,[2250]);assert.equal(calls,3);
 assert.deepEqual(q.stats(),{requests:3,waitedMs:2250});
});
test("global 429 pauses other routes, long cooldown blocks writes before dispatch",async()=>{
 let time=0,calls=0,dispatch=0;const delays=[];
 const q=discordBudget(async()=>{calls++;return calls===1?Response.json({global:true,retry_after:2},{status:429}):new Response(null,{status:204});},{deadline:12000,clock:()=>time,wait:async ms=>{delays.push(ms);time+=ms;}});
 await q.request("https://discord.com/api/v10/guilds/"+guild+"/roles");
 await assert.rejects(()=>q.request("https://discord.com/api/v10/channels/"+cat,{method:"PATCH"},10000,()=>dispatch++),/Budget API/);
 assert.equal(dispatch,0);assert.equal(calls,1);
 await q.request("https://discord.com/api/v10/guilds/"+guild+"/channels");
 assert.deepEqual(delays,[2250]);assert.equal(calls,2);
});
const cat2="100000000000000011",child2="100000000000000012",cat3="100000000000000013";
const allChannels=[...channels,{id:cat2,name:"SunRain",type:4,parentId:null,permissionOverwrites:b},{id:child2,name:"arche",type:0,parentId:cat2,permissionOverwrites:b},{id:cat3,name:"Already done",type:4,parentId:null,permissionOverwrites:a}];
const allState={...state,channels:allChannels};
const allPlan={...plan,channels:[...plan.channels,...allChannels.slice(channels.length).map(c=>({id:c.id,name:c.name,type:c.type,parentId:c.parentId,profile:"TEST",before:c.permissionOverwrites,proposed:a}))]};
const allInput={...input,operation:"apply-all",state:allState,file:allPlan};
const stateFromGroups=groups=>({...allState,channels:allChannels.map(c=>({...c,permissionOverwrites:groups.flatMap(g=>g.rows).find(r=>r.id===c.id).rules}))});
test("global ticket stages categories, skips already-conforming category, retains original for restore",()=>{
 const t=prepareGlobal(allInput);
 assert.equal(t.kind,"nocti-global-ticket");assert.equal(t.remainingCategories,2);assert.equal(t.selectedCategoryId,cat);
 assert.equal(verifyGlobal({...allInput,file:t}).p.categoryId,cat);
 assert.throws(()=>verifyGlobal({...allInput,file:{...t,selectedCategoryId:cat2}}),/altéré/);
 assert.throws(()=>verifyGlobal({...allInput,file:t,now:now+600001}),/expiré/);
 const groups=structuredClone(t.before);groups[0]=t.after[0];
 const nextState=stateFromGroups(groups);
 assert.throws(()=>verifyGlobal({...allInput,file:t,state:nextState}),/Contexte global/);
 const next=prepareGlobal({...allInput,state:nextState,file:t,now:now+1000000});
 assert.equal(next.selectedCategoryId,cat2);assert.equal(next.remainingCategories,1);assert.deepEqual(next.origin,t.origin);
 const full=stateFromGroups(t.after);
 assert.equal(prepareGlobal({...allInput,state:full,file:t}).complete,true);
 const reverse=prepareGlobal({...allInput,state:full,file:t,operation:"restore-all"});
 assert.equal(reverse.selectedCategoryId,cat2);assert.deepEqual(reverse.after,t.origin);assert.equal(reverse.remainingCategories,2);
 assert.equal(verifyGlobal({...allInput,state:full,file:reverse,operation:"restore-all"}).p.categoryId,cat2);
 const restoredGroups=structuredClone(reverse.before);restoredGroups[1]=reverse.after[1];
 const nextReverse=prepareGlobal({...allInput,state:stateFromGroups(restoredGroups),file:reverse,operation:"restore-all"});
 assert.equal(nextReverse.selectedCategoryId,cat);assert.equal(nextReverse.remainingCategories,1);
 assert.equal(prepareGlobal({...allInput,state:stateFromGroups(reverse.after),file:reverse,operation:"restore-all"}).complete,true);
});
test("global blockers and unknown external changes do not authorize a write",()=>{
 const changed=allChannels.map(c=>c.id===cat2?{...c,permissionOverwrites:b.filter(o=>o.id!==bot)}:c);
 const p={...allPlan,channels:allPlan.channels.map(c=>c.id===cat2?{...c,before:changed.find(x=>x.id===cat2).permissionOverwrites}:c)};
 const blocked=prepareGlobal({...allInput,file:p,state:{...allState,channels:changed}});
 assert.equal(blocked.blocked,true);assert.match(blocked.report.blockers.join(" "),/manuellement/);
 const t=prepareGlobal(allInput);
 const wrong=structuredClone(t.before);wrong[2].rows[0].rules=b;
 assert.throws(()=>prepareGlobal({...allInput,file:t,state:stateFromGroups(wrong)}),/État global non reconnu/);
});
test("global interaction confirms only one category, then requires another signed ticket",async()=>{
 const url="https://cdn.discordapp.com/attachments/100000000000000010/"+fid+"/plan.json";
 let received=allPlan,uploaded,current=structuredClone(allChannels),writes=[],lastText="";
 const make=(confirm=false,user=owner,op="apply-all")=>({application_id:app,guild_id:guild,member:{user:{id:user}},type:2,id:"100000000000000009",token:"test",data:{name:"nocti-setup",options:[{name:op,type:1,options:[{name:"fichier",type:11,value:fid},{name:"confirmer",type:5,value:confirm}]}],resolved:{attachments:{[fid]:{id:fid,filename:"plan.json",size:500,url}}}}});
 const send=async(u,o)=>{
  if(u===url)return Response.json(received);
  if(u.endsWith("/callback"))return new Response(null,{status:204});
  if(u.endsWith("/roles"))return Response.json(roles);
  if(u.endsWith("/members/"+app))return Response.json(member);
  if(u.endsWith("/onboarding"))return Response.json(onboarding);
  if(u.endsWith("/guilds/"+guild+"/channels"))return Response.json(current.map(c=>({...c,guild_id:guild,parent_id:c.parentId,permission_overwrites:c.permissionOverwrites})));
  if(u.endsWith("/messages/@original")){
   if(o.body instanceof FormData){uploaded=JSON.parse(await o.body.get("files[0]").text());lastText=JSON.parse(o.body.get("payload_json")).content;}else lastText=JSON.parse(o.body).content;
   return Response.json({});
  }
  assert.equal(o.method,"PATCH");
  const id=u.split("/").at(-1);writes.push(id);
  current=current.map(c=>c.id===id?{...c,permissionOverwrites:JSON.parse(o.body).permission_overwrites}:c);
  return Response.json({});
 };
 const env={DISCORD_BOT_TOKEN:token};
 await categoryCommand(make(false,game),env,send,ctx);assert.deepEqual(writes,[]);
 await categoryCommand(make(true),env,send,ctx);assert.deepEqual(writes,[]);
 await categoryCommand(make(),env,send,ctx);const initial=uploaded;assert.equal(initial.kind,"nocti-global-ticket");assert.deepEqual(writes,[]);
 received=initial;await categoryCommand(make(true),env,send,ctx);
 assert.deepEqual(writes,[cat,synced,special]);assert.match(lastText,/1 catégorie\(s\) restante/);
 await categoryCommand(make(true),env,send,ctx);assert.equal(writes.length,3);
 await categoryCommand(make(),env,send,ctx);assert.equal(uploaded.selectedCategoryId,cat2);received=uploaded;
 await categoryCommand(make(true),env,send,ctx);assert.deepEqual(writes,[cat,synced,special,cat2,child2]);assert.match(lastText,/Objectif global atteint/);
 received=initial;await categoryCommand(make(false,owner,"restore-all"),env,send,ctx);const restore=uploaded;assert.equal(restore.selectedCategoryId,cat2);
 received=restore;await categoryCommand(make(true,owner,"restore-all"),env,send,ctx);
 assert.deepEqual(writes.slice(5),[cat2,child2]);assert.match(lastText,/1 catégorie\(s\) restante/);
 await categoryCommand(make(false,owner,"restore-all"),env,send,ctx);received=uploaded;assert.equal(received.selectedCategoryId,cat);
 await categoryCommand(make(true,owner,"restore-all"),env,send,ctx);
 assert.deepEqual(writes.slice(7),[cat,synced,special]);assert.match(lastText,/Objectif global atteint/);
});
