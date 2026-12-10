import test from "node:test";
import assert from "node:assert/strict";
import {panelContext,panelPayload,welcomeCommand,ONBOARD_BUTTON} from "../lib/welcome-panel.js";
const id=n=>String(100000000000000000n+BigInt(n));
const guild=id(1),app=id(2),owner=id(3),botId=id(4),user=id(5);
const games=["Aetherium","Last Signal","Outer Reach","SunRain","Tidelands","Dumpling Legends","Afterglow","Tavern to Crown"];
const names=[...games,"Noctien / Noctienne","Playtests"];
const role=(id,name,permissions,position,managed=false)=>({id,name,permissions,position,managed});
const rule=(id,allow="0",deny="0")=>({id,type:0,allow,deny});
function fixture(){
 const roles=[role(guild,"@everyone","3072",0),role(botId,"Nocti","268435456",11,true),...names.map((n,i)=>role(id(10+i),n,"0",i+1))];
 const channel=(n,name,type,parent_id,permission_overwrites)=>({id:id(n),guild_id:guild,name,type,parent_id,permission_overwrites});
 const channels=[channel(30,"🏠 COMMUNAUTE",4,null,[]),channel(31,"🏠accueil",0,id(30),[rule(guild,"1024","2048"),rule(botId,"83968")])];
 for(let i=0;i<8;i++){
   const rules=[rule(guild,"0","1024"),rule(id(10+i),"1024")];
   channels.push(channel(40+i,games[i],4,null,rules));
   for(let j=0;j<4;j++)channels.push(channel(100+i*4+j,"salon"+i+j,0,id(40+i),rules));
 }
 channels.push(channel(50,"🎙️ DIRECT",4,null,[rule(guild,"0","1024"),rule(id(18),"1024"),rule(id(19),"1024")]));
 channels.push(channel(51,"Communauté",2,id(50),[rule(guild,"0","1024"),rule(id(18),"1024")]));
 channels.push(channel(52,"Session de playtest",2,id(50),[rule(guild,"0","1024"),rule(id(19),"1024")]));
 return {roles,channels,bot:{user:{id:app,bot:true},roles:[botId]}};
}
const context=f=>panelContext(guild,app,f.roles,f.channels,f.bot);
test("panel has eight game buttons and one playtest button",()=>{
 const c=context(fixture()),p=panelPayload(c);
 assert.equal(c.welcome.id,id(31));assert.equal(c.mapped.length,9);
 assert.deepEqual(p.components.map(r=>r.components.length),[4,4,1]);
 assert.equal(new Set(p.components.flatMap(r=>r.components.map(b=>b.custom_id))).size,9);
 assert.deepEqual(p.allowed_mentions,{parse:[]});
 assert.ok(!p.components.flatMap(r=>r.components).some(b=>b.custom_id===ONBOARD_BUTTON+id(18)));
});
test("blocks elevated roles, staff scope, open welcome and missing roles",()=>{
 const f=fixture();f.roles[2].permissions="8";assert.throws(()=>context(f));
 const g=fixture();g.channels[1].permission_overwrites.push(rule(id(10),"1024"));assert.throws(()=>context(g));
 const h=fixture();h.channels[1].permission_overwrites[0].deny="0";assert.throws(()=>context(h));
 const j=fixture();j.roles.pop();assert.throws(()=>context(j));
 const k=fixture();k.channels[2].permission_overwrites.push(rule(id(11),"268435456"));assert.throws(()=>context(k));
});
const ctx={app,guild,owner};
const interaction=(type,data,memberId=owner)=>({type,data,application_id:app,guild_id:guild,id:id(900),token:"test",member:{user:{id:memberId},roles:[]}});
const command=confirmed=>interaction(2,{name:"nocti-onboarding",options:[{name:"panel",type:1,options:[{name:"confirmer",type:5,value:confirmed}]}]});
const panelMessage=f=>({id:id(901),channel_id:id(31),author:{id:app},...panelPayload(context(f))});
function mock(f,{existing=false,pending=false,memberRoles=[]}={}){
 const calls=[];let result="";
 const send=async(url,o)=>{
  const path=new URL(url).pathname.replace("/api/v10","");calls.push([path,o.method]);
  if(path.startsWith("/interactions/")){assert.equal(JSON.parse(o.body).data.flags,64);return new Response(null,{status:204});}
  if(path.startsWith("/webhooks/")){result=JSON.parse(o.body).content;return new Response(null,{status:204});}
  if(path==="/guilds/"+guild+"/roles")return Response.json(f.roles);
  if(path==="/guilds/"+guild+"/channels")return Response.json(f.channels);
  if(path==="/guilds/"+guild+"/members/"+app)return Response.json(f.bot);
  if(path==="/guilds/"+guild+"/members/"+user)return Response.json({user:{id:user,bot:false},pending,roles:memberRoles});
  if(path==="/channels/"+id(31)+"/messages/"+id(901)){
   assert.equal(o.method,"PATCH");assert.deepEqual(JSON.parse(o.body),panelPayload(context(f)));return Response.json(panelMessage(f));
  }
  if(path==="/channels/"+id(31)+"/messages"){
   if(o.method==="GET")return Response.json(existing?[panelMessage(f)]:[]);
   assert.equal(o.method,"POST");assert.equal(JSON.parse(o.body).enforce_nonce,true);return Response.json(panelMessage(f));
  }
  if(path==="/guilds/"+guild+"/members/"+user+"/roles/"+id(10)){
   if(o.method==="PUT")memberRoles.push(id(10));else if(o.method==="DELETE")memberRoles.splice(memberRoles.indexOf(id(10)),1);else throw Error("Unexpected request");
   return new Response(null,{status:204});
  }
  throw Error("Unexpected route "+path);
 };
 return {send,calls,result:()=>result};
}
const run=(i,m)=>welcomeCommand(i,{DISCORD_BOT_TOKEN:"test"},m.send,ctx);
test("owner preview never publishes and confirmed publication is limited to accueil",async()=>{
 const f=fixture(),m=mock(f);await run(command(false),m);assert.match(m.result(),/prêt à publier/);assert.equal(m.calls.filter(([p,v])=>p.startsWith("/channels/")&&v==="POST").length,0);
 const n=mock(f);await run(command(true),n);assert.match(n.result(),/Panneau publié/);assert.equal(n.calls.filter(([p,v])=>p.startsWith("/channels/")&&v==="POST").length,1);
 const x=mock(f,{existing:true});await run(command(true),x);assert.match(x.result(),/Panneau actualisé/);assert.equal(x.calls.filter(([p,v])=>p.startsWith("/channels/")&&v==="PATCH").length,1);assert.equal(x.calls.filter(([p,v])=>p.startsWith("/channels/")&&v==="POST").length,0);
 const y=mock(f);const unauthorized=command(true);unauthorized.member.user.id=user;await run(unauthorized,y);assert.equal(y.calls.length,0);
});
test("click only changes own allowed role, verifies result and respects screening",async()=>{
 const f=fixture(),click={...interaction(3,{custom_id:ONBOARD_BUTTON+id(10)},user),message:panelMessage(f),channel_id:id(31)};
 const m=mock(f);await run(click,m);assert.match(m.result(),/Rôle ajouté/);assert.equal(m.calls.filter(([p,v])=>p.includes("/roles/")&&v==="PUT").length,1);
 const n=mock(f,{memberRoles:[id(10)]});await run(click,n);assert.match(n.result(),/Rôle retiré/);
 const x=mock(f,{pending:true});await run(click,x);assert.match(x.result(),/Action bloquée/);assert.equal(x.calls.filter(([p,v])=>v==="PUT"||v==="DELETE").length,0);
 const y=mock(f);await run({...click,message:{...click.message,author:{id:user}}},y);assert.equal(y.calls.length,0);
 const z=mock(f);await run({...click,data:{custom_id:ONBOARD_BUTTON+botId}},z);assert.equal(z.calls.filter(([p,v])=>v==="PUT"||v==="DELETE").length,0);
});

test("old community button cannot add or remove the base role",async()=>{
 const f=fixture(),message=panelMessage(f);message.components[2].components.push({type:2,style:2,label:"Vocal communautaire",custom_id:ONBOARD_BUTTON+id(18)});
 const click={...interaction(3,{custom_id:ONBOARD_BUTTON+id(18)},user),message,channel_id:id(31)};
 const m=mock(f,{memberRoles:[id(18)]});await run(click,m);assert.match(m.result(),/Action bloquée/);assert.equal(m.calls.filter(([p,v])=>v==="PUT"||v==="DELETE").length,0);
 const n=mock(f);await run(click,n);assert.equal(n.calls.filter(([p,v])=>v==="PUT"||v==="DELETE").length,0);
});
