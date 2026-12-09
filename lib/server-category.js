import {createHash,createHmac,timingSafeEqual} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {snapshot} from "./server-setup.js";
import {readPlan,previewPlan,PlanError} from "./server-preview.js";
import {ensureSafe,discordRefusal} from "./server-write.js";
const API="https://discord.com/api/v10",ID=/^\d{17,20}$/,TTL=600000,MAX=6;
const assert=(x,m)=>{if(!x)throw new PlanError(m);};
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const clean=a=>a.map(({id,type,allow,deny})=>({id,type,allow,deny})).sort((a,b)=>(a.type+":"+a.id).localeCompare(b.type+":"+b.id));
const equal=(a,b)=>JSON.stringify(clean(a))===JSON.stringify(clean(b));
const roleHash=s=>hash(s.roles.map(({id,name,position,permissions,managed})=>({id,name,position,permissions,managed})).sort((a,b)=>a.id.localeCompare(b.id)));
const meta=c=>({id:c.id,name:c.name,type:c.type,parentId:c.parentId});
const current=s=>s.map(c=>({...meta(c),rules:clean(c.permissionOverwrites)}));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function scope(state,id){
 const cat=state.channels.find(c=>c.id===id&&c.type===4);
 assert(cat,"Catégorie introuvable.");
 return [cat,...state.channels.filter(c=>c.parentId===id).sort((a,b)=>a.id.localeCompare(b.id))];
}
const sign=(p,t)=>createHmac("sha256",t).update("nocti-category-v1\0").update(JSON.stringify(p)).digest("hex");
const signed=(p,t)=>({...p,signature:sign(p,t)});
function unpack(f,t,ctx){
 assert(f?.kind==="nocti-category-ticket"&&f.schemaVersion===1&&typeof f.signature==="string"&&/^[a-f0-9]{64}$/.test(f.signature),"Ticket groupé signé requis.");
 const {signature,...p}=f;
 assert(timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(sign(p,t),"hex")),"Ticket groupé altéré.");
 assert(p.guildId===ctx.guild&&p.ownerId===ctx.owner&&p.appId===ctx.app&&["apply-category","restore-category"].includes(p.operation),"Ticket destiné à un autre usage.");
 return p;
}
function explicit(state,member,rules){
 // Require a direct allow on the managed bot role, not just inherited permissions.
 const bot=state.roles.find(r=>r.name==="Nocti"&&r.managed&&member.roles.includes(r.id));
 return Boolean(bot&&rules.some(o=>o.type===0&&o.id===bot.id&&(BigInt(o.allow)&268435456n)!==0n));
}
// A category edit propagates to all children whose rules match its current rules.
// Construct exact intermediate snapshots and avoid temporary unapproved states.
export function categorySteps(before,after){
 assert(before.length===after.length&&before.every((c,i)=>same(meta(c),meta(after[i]))),"Périmètre modifié.");
 const steps=[],work=structuredClone(before),catChanges=!equal(before[0].rules,after[0].rules);
 const push=i=>{
  const prior=structuredClone(work),target=after[i];
  if(i===0){for(let j=1;j<work.length;j++)if(equal(work[j].rules,work[0].rules))work[j].rules=clean(target.rules);}
  work[i].rules=clean(target.rules);
  steps.push({id:target.id,before:prior,after:structuredClone(work)});
 };
 if(catChanges){
  for(let i=1;i<work.length;i++){
   if(equal(before[i].rules,before[0].rules)&&!equal(after[i].rules,after[0].rules)){
    assert(!equal(after[i].rules,before[0].rules),"Synchronisation incompatible : "+before[i].name+" doit conserver les anciennes règles de la catégorie. Intervention manuelle nécessaire.");
    push(i);
   }
  }
  push(0);
 }
 for(let i=1;i<work.length;i++)if(!equal(work[i].rules,after[i].rules))push(i);
 assert(same(work,after),"Ordre de synchronisation non vérifié.");
 return steps;
}
function preflight(state,member,onboarding,operation,steps){
 assert(member?.user?.bot===true&&Array.isArray(member.roles),"Identité du bot non vérifiable.");
 assert(steps.length<=MAX,"Catégorie trop grande pour une seule opération (maximum "+MAX+" écritures directes).");
 for(const step of steps){
  const sim={...state,channels:state.channels.map(c=>{const x=step.before.find(r=>r.id===c.id);return x?{...c,permissionOverwrites:x.rules}:c;})};
  const direct=step.before.find(c=>c.id===step.id),next=step.after.find(c=>c.id===step.id);
  assert(explicit(state,member,direct.rules),"Autorise manuellement Gérer les permissions pour Nocti dans "+direct.name+", puis réexporte et actualise le plan.");
  assert(explicit(state,member,next.rules),"La cible retirerait l’autorisation explicite de Nocti dans "+direct.name+".");
  for(let i=0;i<step.before.length;i++){
   const a=step.before[i],b=step.after[i];
   if(equal(a.rules,b.rules))continue;
   const c=sim.channels.find(c=>c.id===a.id);
   try{ensureSafe(sim,c,b.rules,member,onboarding,operation==="apply-category"?"apply":"restore",{allowCategory:true});}
   catch(e){throw new PlanError(a.name+" : "+e.message);}
  }
 }
}
function targetFromPlan(file,state,selected){
 assert(Array.isArray(file?.channels),"Plan JSON requis.");
 const ids=new Set(selected.map(c=>c.id));
 const plans=file.channels.filter(c=>ids.has(c.id));
 const report=previewPlan({...file,channels:plans},{...state,channels:selected});
 assert(report.status==="review-only","Le périmètre ou les rôles ont changé : réexporte avant de reconstruire le plan.");
 return selected.map(c=>({...meta(c),rules:clean(plans.find(p=>p.id===c.id).proposed)}));
}
export function prepareCategory({file,state,member,onboarding,operation,categoryId,ctx,token,now=Date.now()}){
 const selected=scope(state,categoryId),before=current(selected);
 let after;
 if(operation==="apply-category")after=targetFromPlan(file,state,selected);
 else{
  const original=unpack(file,token,ctx);
  assert(original.operation==="apply-category"&&original.categoryId===categoryId&&original.roleFingerprint===roleHash(state)&&same(original.botRoleIds,[...member.roles].sort()),"Contexte de restauration incompatible.");
  const history=categorySteps(original.before,original.after);
  assert([original.before,...history.map(s=>s.after)].some(s=>same(s,before)),"État non reconnu : restauration automatique bloquée. Vérifie l’export réel.");
  after=original.before;
 }
 const steps=categorySteps(before,after);
 assert(steps.length,"Aucune modification nécessaire.");
 preflight(state,member,onboarding,operation,steps);
 // Verify that the reverse path is also feasible before any write.
 for(const step of steps)preflight(state,member,onboarding,"restore-category",categorySteps(step.after,before));
 return signed({schemaVersion:1,kind:"nocti-category-ticket",operation,guildId:ctx.guild,ownerId:ctx.owner,appId:ctx.app,categoryId,createdAt:now,roleFingerprint:roleHash(state),botRoleIds:[...member.roles].sort(),onboardingFingerprint:hash(onboarding),before,after,steps:steps.map(s=>({id:s.id,affected:s.after.filter((c,i)=>!equal(c.rules,s.before[i].rules)).map(c=>c.id)}))},token);
}
export function verifyCategory(input){
 const {file,state,member,onboarding,operation,categoryId,ctx,token,now=Date.now()}=input;
 const p=unpack(file,token,ctx);
 assert(p.operation===operation&&p.categoryId===categoryId,"Ticket d’une autre action ou catégorie.");
 assert(Number.isFinite(p.createdAt)&&now>=p.createdAt&&now-p.createdAt<=TTL,"Ticket expiré.");
 assert(p.roleFingerprint===roleHash(state)&&same(p.botRoleIds,[...member.roles].sort())&&p.onboardingFingerprint===hash(onboarding)&&same(p.before,current(scope(state,categoryId))),"Contexte modifié depuis la préparation.");
 const steps=categorySteps(p.before,p.after);
 preflight(state,member,onboarding,operation,steps);
 for(const step of steps)preflight(state,member,onboarding,"restore-category",categorySteps(step.after,p.before));
 return {p,steps};
}
export function checkConfiguration(file,state){
 assert(file?.kind==="nocti-permission-plan-draft"&&file.schemaVersion===1&&file.guildId===state.guildId&&Array.isArray(file.channels)&&Array.isArray(file.roles)&&Array.isArray(file.manualGuildRoleChanges),"Référentiel incompatible.");
 // Validate proposed rules and identities using the same read-only parser.
 const plannedRoles=new Map(file.roles.map(r=>[r.id,r]));
 const manual=new Map(file.manualGuildRoleChanges.map(r=>[r.id,r]));
 const roles=state.roles.map(r=>({...r,permissions:plannedRoles.get(r.id)?.permissions??r.permissions}));
 const prepared={...file,channels:file.channels.map(c=>({...c,before:state.channels.find(x=>x.id===c.id)?.permissionOverwrites??c.before}))};
 const report=previewPlan(prepared,{...state,roles});
 const channels=file.channels.map(c=>{const live=state.channels.find(x=>x.id===c.id);return {id:c.id,name:c.name,conform:Boolean(live&&same(meta(live),meta(c))&&equal(live.permissionOverwrites,c.proposed))};});
 const roleResults=file.roles.map(r=>{const live=state.roles.find(x=>x.id===r.id);const target=manual.get(r.id)?.proposedPermissions??r.permissions;return {id:r.id,name:r.name,conform:Boolean(live&&live.name===r.name&&live.position===r.position&&live.managed===r.managed&&live.permissions===target),manual:manual.has(r.id)};});
 return {schemaVersion:1,kind:"nocti-configuration-check",guildId:state.guildId,checkedAt:state.exportedAt,channels,roles:roleResults,conflicts:report.conflicts,extraChannels:state.channels.filter(c=>!file.channels.some(p=>p.id===c.id)).map(c=>c.name),extraRoles:state.roles.filter(r=>!plannedRoles.has(r.id)).map(r=>r.name)};
}
// Only retry read-only requests after an explicit 429. Respect the server's delay
// and the shared interaction budget; never retry a permission mutation.
export async function readDiscordJson(send,url,headers,{deadline,clock=Date.now,wait=sleep}){
 for(let attempt=0;;attempt++){
  const remaining=deadline-clock();
  assert(remaining>0,"Budget de lecture atteint.");
  const r=await send(url,{method:"GET",headers,signal:AbortSignal.timeout(Math.max(1,Math.min(5000,Math.floor(remaining))))});
  if(r.ok)return r.json();
  if(r.status!==429)throw new PlanError("Lecture Discord impossible (HTTP "+r.status+").");
  const data=await r.json().catch(()=>({}));
  const values=[data?.retry_after,r.headers.get("retry-after"),r.headers.get("x-ratelimit-reset-after")].filter(x=>x!==null&&x!==undefined&&x!=="").map(Number).filter(x=>Number.isFinite(x)&&x>=0);
  const delay=Math.ceil(Math.max(1,...values)*1000)+250;
  assert(attempt<2&&delay+5000<deadline-clock(),"Lecture Discord limitée (HTTP 429) : délai de reprise supérieur au budget restant ou limite persistante.");
  await wait(delay);
 }
}
export async function categoryCommand(interaction,env,send,ctx){
 const reply=content=>Response.json({type:4,data:{content,flags:64,allowed_mentions:{parse:[]}}});
 if(interaction.application_id!==ctx.app||interaction.guild_id!==ctx.guild||interaction.member?.user?.id!==ctx.owner||interaction.type!==2||interaction.data?.name!=="nocti-setup")return reply("Commande réservée au propriétaire.");
 const sub=interaction.data.options?.[0],args=sub?.options??[],operation=sub?.name;
 if(interaction.data.options?.length!==1||sub?.type!==1||!["apply-category","restore-category","check"].includes(operation)||!Array.isArray(args))return reply("Action inconnue.");
 const f=args.find(o=>o.name==="fichier"&&o.type===11),id=args.find(o=>o.name==="categorie"&&o.type===7)?.value,confirm=args.find(o=>o.name==="confirmer"&&o.type===5)?.value;
 if(!f||(operation==="check"?args.length!==1:typeof id!=="string"||!ID.test(id)||![undefined,false,true].includes(confirm)||args.length!==(confirm===undefined?2:3)))return reply("Paramètres invalides.");
 const token=env.DISCORD_BOT_TOKEN;
 if(!token||!ID.test(interaction.id)||!interaction.token)return reply("Nocti est en attente de configuration.");
 const callback=API+"/interactions/"+interaction.id+"/"+encodeURIComponent(interaction.token)+"/callback",original=API+"/webhooks/"+ctx.app+"/"+encodeURIComponent(interaction.token)+"/messages/@original";
 const ack=await send(callback,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:5,data:{flags:64}}),signal:AbortSignal.timeout(1800)}).catch(()=>null);
 if(!ack?.ok)return new Response(null,{status:202});
 const finish=async(content,file,filename)=>{
 const payload={content,allowed_mentions:{parse:[]}};let body,headers;
 if(file){body=new FormData();payload.attachments=[{id:0,filename}];body.append("payload_json",JSON.stringify(payload));body.append("files[0]",new Blob([JSON.stringify(file,null,2)],{type:"application/json"}),filename);}
 else{body=JSON.stringify(payload);headers={"content-type":"application/json"};}
 const r=await send(original,{method:"PATCH",headers,body,signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error("Réponse Discord refusée.");
 };
 const headers={authorization:"Bot "+token},prefix="/guilds/"+ctx.guild;
 const start=Date.now(),deadline=start+35000;
 const get=path=>readDiscordJson(send,API+path,headers,{deadline});
 // Serial reads avoid issuing other requests while a global rate limit is active.
 const load=async()=>{const roles=await get(prefix+"/roles"),member=await get(prefix+"/members/"+ctx.app),onboarding=await get(prefix+"/onboarding"),channels=await get(prefix+"/channels");assert(member?.user?.id===ctx.app,"Identité du bot incompatible.");return {state:snapshot(ctx.guild,roles,channels),member,onboarding};};
 let attempted=0,verified=0,p=null;
 try{
 const file=await readPlan({...interaction,data:{...interaction.data,options:[{options:[f]}]}},send);
 if(operation==="check"){
  const roles=await get(prefix+"/roles"),channels=await get(prefix+"/channels");
  const report=checkConfiguration(file,snapshot(ctx.guild,roles,channels));
  await finish("**Conformité du serveur — lecture seule**\n"+report.channels.filter(c=>c.conform).length+"/"+report.channels.length+" catégories et salons conformes · "+report.roles.filter(r=>r.conform).length+"/"+report.roles.length+" rôles conformes.\n"+report.conflicts.length+" conflit(s). Consulte le rapport joint. Aucun droit modifié.",report,"nocti-check.json");
 }else{
 const data=await load(),input={...data,file,operation,categoryId:id,ctx,token};
 if(confirm!==true){
  const t=prepareCategory(input);
  await finish("**Catégorie préparée — <#"+id+">**\n"+t.steps.length+" écritures directes, "+t.before.length+" éléments contrôlés. Aucun droit modifié. Télécharge et conserve le ticket, puis confirme avec le même fichier dans les 10 minutes. Des salons synchronisés peuvent être modifiés par propagation.",t,"nocti-"+operation+"-ticket.json");
 }else{
  const result=verifyCategory(input);p=result.p;
  let live=data;
  for(const step of result.steps){
   assert(Date.now()+5000<deadline,"Budget de temps atteint : arrêt avant la prochaine écriture.");
   assert(roleHash(live.state)===p.roleFingerprint&&same([...live.member.roles].sort(),p.botRoleIds)&&hash(live.onboarding)===p.onboardingFingerprint&&same(current(scope(live.state,id)),step.before),"État intermédiaire modifié : arrêt.");
   preflight(live.state,live.member,live.onboarding,operation,[step]);
   const target=step.after.find(c=>c.id===step.id);
   attempted++;
   // Whole-array replacement avoids intermediate category sync after each individual rule.
   const r=await send(API+"/channels/"+target.id,{method:"PATCH",headers:{...headers,"content-type":"application/json","X-Audit-Log-Reason":"Nocti - category confirmed by owner"},body:JSON.stringify({permission_overwrites:target.rules}),signal:AbortSignal.timeout(5000)});
   if(!r.ok)throw new PlanError("Discord a refusé "+target.name+" ("+await discordRefusal(r)+").");
   const observed=await load();
   assert(roleHash(observed.state)===p.roleFingerprint&&same([...observed.member.roles].sort(),p.botRoleIds)&&hash(observed.onboarding)===p.onboardingFingerprint&&same(current(scope(observed.state,id)),step.after),"Propagation ou état final non conforme : arrêt.");
   verified++;
   // The verified post-write snapshot is the preflight for the next step.
   live=observed;
  }
  await finish("**Catégorie vérifiée — <#"+id+">**\n"+verified+" écriture(s) directe(s) vérifiée(s), "+p.after.length+" éléments conformes au ticket. Conserve le ticket original. Aucun rôle général demandé en écriture.");
 }
 }
 }catch(e){
 try{
 const detail=e instanceof PlanError?e.message:"Erreur de lecture ou d’écriture.";
 await finish(detail+(attempted?"\nArrêt : "+verified+" écriture(s) vérifiée(s) sur "+attempted+" tentée(s). Exporte avant toute nouvelle action. Garde le ticket initial : restore-category accepte un état intermédiaire exact reconnu, sinon intervention manuelle.":" Aucun droit modifié par cette commande."),attempted?{schemaVersion:1,kind:"nocti-category-execution-report",operation,categoryId:id,attempted,verified,detail}:null,"nocti-category-execution.json");
 }catch{}
 }
 return new Response(null,{status:202});
}
