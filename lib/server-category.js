import {createHash,createHmac,timingSafeEqual} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {snapshot} from "./server-setup.js";
import {readPlan,previewPlan,PlanError} from "./server-preview.js";
import {ensureSafe,discordRefusal} from "./server-write.js";
import {discordBudget} from "./discord-budget.js";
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
 assert(f?.kind==="nocti-category-ticket"&&[1,2].includes(f.schemaVersion)&&typeof f.signature==="string"&&/^[a-f0-9]{64}$/.test(f.signature),"Ticket groupé signé requis.");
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
// Discord may propagate a category PATCH to none, some or all synced children.
// Plan every necessary direct write; a verified propagation can eliminate one.
export function categorySteps(before,after){
 assert(before.length===after.length&&before.every((c,i)=>same(meta(c),meta(after[i]))),"Périmètre modifié.");
 const steps=[],work=structuredClone(before),catChanges=!equal(before[0].rules,after[0].rules);
 const push=i=>{
  const prior=structuredClone(work),target=after[i];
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
 assert(steps.length<=MAX,"Catégorie trop grande pour une seule opération (maximum "+MAX+" écritures directes).");
 return steps;
}
// Every eligible propagated child must reach its signed target; unexpected changes
// are never accepted, even when the category itself was updated correctly.
export function stepOutcomes(step,target){
 if(step.id!==step.before[0].id)return [step.after];
 const eligible=step.before.slice(1).map((c,j)=>({c,i:j+1})).filter(({c})=>equal(c.rules,step.before[0].rules));
 assert(eligible.every(({i})=>equal(target[i].rules,step.after[0].rules)),"Propagation vers une cible différente interdite.");
 assert(eligible.length<MAX,"Propagation trop large pour une seule opération.");
 let outcomes=[step.after];
 for(const {i} of eligible)outcomes=outcomes.concat(outcomes.map(rows=>{
  const next=structuredClone(rows);next[i].rules=clean(step.after[0].rules);return next;
 }));
 return outcomes;
}
// Enumerate all safe prefixes (including partial propagation), bounded by MAX.
function paths(before,after,visit=()=>{}){
 const seen=new Set(),states=[];
 const walk=rows=>{
  const key=JSON.stringify(rows);if(seen.has(key))return;
  seen.add(key);states.push(rows);
  const step=categorySteps(rows,after)[0];if(!step)return;
  for(const observed of stepOutcomes(step,after)){
   visit({...step,after:observed});
   walk(observed);
  }
 };
 walk(before);return states;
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
function validatePaths(state,member,onboarding,operation,before,after,rollback){
 const reachable=paths(before,after,step=>preflight(state,member,onboarding,operation,[step]));
 // An application must be reversible from every allowed prefix. A restoration
 // is itself the rollback; its safe prefixes support continuation, not undoing
 // the restoration back into a potentially inconsistent partial application.
 if(operation==="apply-category")for(const rows of reachable)paths(rows,rollback,step=>preflight(state,member,onboarding,"restore-category",[step]));
 return reachable;
}
export function prepareCategory({file,state,member,onboarding,operation,categoryId,ctx,token,now=Date.now()}){
 const selected=scope(state,categoryId),before=current(selected);
 let after,origin=before;
 if(operation==="apply-category"&&file?.kind!=="nocti-category-ticket")after=targetFromPlan(file,state,selected);
 else{
  const original=unpack(file,token,ctx);
  assert(original.categoryId===categoryId&&original.roleFingerprint===roleHash(state)&&same(original.botRoleIds,[...member.roles].sort()),"Contexte de reprise ou restauration incompatible.");
  assert(operation===original.operation||(operation==="restore-category"&&original.operation==="apply-category"),"Action incompatible avec le ticket.");
  // A renewed ticket carries the initial operation baseline, so the first
  // signed backup remains sufficient for a full rollback after a resume.
  const baseline=original.origin??original.before;
  const history=paths(baseline,original.after);
  assert(history.some(s=>same(s,before)),"État non reconnu : reprise ou restauration automatique bloquée. Vérifie l’export réel.");
  if(operation===original.operation){
   assert(original.onboardingFingerprint===hash(onboarding),"Intégration communautaire modifiée depuis le ticket.");
   after=original.after;origin=baseline;
  }else after=baseline;
 }
 const steps=categorySteps(before,after);
 assert(steps.length,"Aucune modification nécessaire.");
 validatePaths(state,member,onboarding,operation,before,after,origin);
 return signed({schemaVersion:2,kind:"nocti-category-ticket",operation,guildId:ctx.guild,ownerId:ctx.owner,appId:ctx.app,categoryId,createdAt:now,roleFingerprint:roleHash(state),botRoleIds:[...member.roles].sort(),onboardingFingerprint:hash(onboarding),origin,before,after,steps:steps.map(s=>({id:s.id,affected:[s.id],possiblePropagation:s.id===before[0].id?s.before.slice(1).filter(c=>equal(c.rules,s.before[0].rules)).map(c=>c.id):[]}))},token);
}
export function verifyCategory(input){
 const {file,state,member,onboarding,operation,categoryId,ctx,token,now=Date.now()}=input;
 const p=unpack(file,token,ctx);
 assert(p.schemaVersion===2,"Ancien ticket : prépare un nouveau ticket signé avec confirmer:False.");
 assert(p.operation===operation&&p.categoryId===categoryId,"Ticket d’une autre action ou catégorie.");
 assert(Number.isFinite(p.createdAt)&&now>=p.createdAt&&now-p.createdAt<=TTL,"Ticket expiré.");
 assert(p.roleFingerprint===roleHash(state)&&same(p.botRoleIds,[...member.roles].sort())&&p.onboardingFingerprint===hash(onboarding)&&same(p.before,current(scope(state,categoryId))),"Contexte modifié depuis la préparation.");
 const steps=categorySteps(p.before,p.after);
 validatePaths(state,member,onboarding,operation,p.before,p.after,p.origin);
 return {p,steps};
}
// A global campaign is a signed manifest, not an unbounded transaction.
// Each confirmation executes at most one category using the existing engine.
function globalRows(state){
 const cats=state.channels.filter(c=>c.type===4).sort((a,b)=>a.id.localeCompare(b.id));
 assert(cats.length>0&&cats.length<=25&&state.channels.length<=150,"Périmètre global trop grand ou vide.");
 const groups=cats.map(c=>({id:c.id,rows:current(scope(state,c.id))}));
 assert(new Set(state.channels.map(c=>c.id)).size===state.channels.length&&groups.reduce((n,g)=>n+g.rows.length,0)===state.channels.length,"Les salons hors catégorie ne sont pas pris en charge par le mode global.");
 return groups;
}
const globalSign=(p,t)=>createHmac("sha256",t).update("nocti-global-v1\0").update(JSON.stringify(p)).digest("hex");
function globalUnpack(file,token,ctx){
 assert(file?.kind==="nocti-global-ticket"&&file.schemaVersion===1&&typeof file.signature==="string"&&/^[a-f0-9]{64}$/.test(file.signature),"Ticket global signé requis.");
 const {signature,...p}=file;
 assert(timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(globalSign(p,token),"hex")),"Ticket global altéré.");
 assert(p.guildId===ctx.guild&&p.ownerId===ctx.owner&&p.appId===ctx.app&&["apply-all","restore-all"].includes(p.operation),"Ticket global destiné à un autre usage.");
 return p;
}
function sameGroups(a,b){
 return a.length===b.length&&a.every((g,i)=>g.id===b[i].id&&g.rows.length===b[i].rows.length&&g.rows.every((c,j)=>same(meta(c),meta(b[i].rows[j]))));
}
function globalReachable(origin,after,before){
 assert(sameGroups(origin,after)&&sameGroups(origin,before),"Périmètre global modifié.");
 assert(origin.every((g,i)=>paths(g.rows,after[i].rows).some(rows=>same(rows,before[i].rows))),"État global non reconnu : exporte avant toute nouvelle action.");
}
function validateGlobal(state,member,onboarding,operation,origin,before,after){
 assert(sameGroups(origin,before)&&sameGroups(before,after),"Périmètre global modifié.");
 const pending=before.map((g,i)=>({id:g.id,before:g.rows,after:after[i].rows,origin:origin[i].rows})).filter(g=>!same(g.before,g.after));
 if(operation==="restore-all")pending.reverse();
 const blockers=[];
 for(const g of pending){
  try{validatePaths(state,member,onboarding,operation==="apply-all"?"apply-category":"restore-category",g.before,g.after,g.origin);}
  catch(e){if(!(e instanceof PlanError))throw e;blockers.push(g.before[0].name+" : "+e.message);}
 }
 return {pending,blockers};
}
export function prepareGlobal({file,state,member,onboarding,operation,ctx,token,now=Date.now()}){
 const before=globalRows(state);
 let origin=before,after;
 if(operation==="apply-all"&&file?.kind!=="nocti-global-ticket"){
  const report=previewPlan(file,state);
  assert(report.status==="review-only","Le plan global ne correspond pas à l’inventaire réel. Réexporte et actualise le plan.");
  after=before.map(g=>({id:g.id,rows:targetFromPlan(file,state,scope(state,g.id))}));
 }else{
  const old=globalUnpack(file,token,ctx);
  assert(old.roleFingerprint===roleHash(state)&&same(old.botRoleIds,[...member.roles].sort()),"Rôles ou identité du bot modifiés depuis le ticket global.");
  assert(operation===old.operation||(operation==="restore-all"&&old.operation==="apply-all"),"Action incompatible avec le ticket global.");
  globalReachable(old.origin,old.after,before);
  if(operation===old.operation){
   assert(old.onboardingFingerprint===hash(onboarding),"Intégration communautaire modifiée depuis le ticket global.");
   origin=old.origin;after=old.after;
  }else after=old.origin;
 }
 const {pending,blockers}=validateGlobal(state,member,onboarding,operation,origin,before,after);
 if(blockers.length)return {blocked:true,report:{schemaVersion:1,kind:"nocti-global-readiness",operation,checkedAt:state.exportedAt,pending:pending.map(g=>({id:g.id,name:g.before[0].name})),blockers}};
 if(!pending.length)return {complete:true,count:before.length};
 const next=pending[0];
 const p={schemaVersion:1,kind:"nocti-global-ticket",operation,guildId:ctx.guild,ownerId:ctx.owner,appId:ctx.app,createdAt:now,roleFingerprint:roleHash(state),botRoleIds:[...member.roles].sort(),onboardingFingerprint:hash(onboarding),origin,before,after,selectedCategoryId:next.id,remainingCategories:pending.length,steps:categorySteps(next.before,next.after).map(s=>s.id)};
 return {...p,signature:globalSign(p,token)};
}
export function verifyGlobal({file,state,member,onboarding,operation,ctx,token,now=Date.now()}){
 const manifest=globalUnpack(file,token,ctx);
 assert(manifest.operation===operation,"Ticket global d’une autre action.");
 assert(Number.isFinite(manifest.createdAt)&&now>=manifest.createdAt&&now-manifest.createdAt<=TTL,"Ticket global expiré : prépare la prochaine étape.");
 assert(manifest.roleFingerprint===roleHash(state)&&same(manifest.botRoleIds,[...member.roles].sort())&&manifest.onboardingFingerprint===hash(onboarding)&&same(manifest.before,globalRows(state)),"Contexte global modifié depuis la préparation.");
 globalReachable(manifest.origin,manifest.after,manifest.before);
 const {pending,blockers}=validateGlobal(state,member,onboarding,operation,manifest.origin,manifest.before,manifest.after);
 assert(!blockers.length&&pending.length&&pending[0].id===manifest.selectedCategoryId,"Étape globale non autorisée ou bloquée.");
 const next=pending[0];
 return {manifest,p:{...manifest,categoryId:next.id,before:next.before,after:next.after,origin:next.origin},steps:categorySteps(next.before,next.after)};
}
export function ruleDifferences(actual,target){
 const key=o=>o.type+":"+o.id;
 const a=new Map(actual.map(o=>[key(o),o])),b=new Map(target.map(o=>[key(o),o]));
 return [...new Set([...a.keys(),...b.keys()])].sort().flatMap(k=>{
  const before=a.get(k)??null,expected=b.get(k)??null;
  return same(before,expected)?[]:[{id:(before??expected).id,type:(before??expected).type,actual:before,expected}];
 });
}
export function checkConfiguration(file,state){
 assert(file?.kind==="nocti-permission-plan-draft"&&file.schemaVersion===1&&file.guildId===state.guildId&&Array.isArray(file.channels)&&Array.isArray(file.roles)&&Array.isArray(file.manualGuildRoleChanges),"Référentiel incompatible.");
 // Validate proposed rules and identities using the same read-only parser.
 const plannedRoles=new Map(file.roles.map(r=>[r.id,r]));
 const manual=new Map(file.manualGuildRoleChanges.map(r=>[r.id,r]));
 const roles=state.roles.map(r=>({...r,permissions:plannedRoles.get(r.id)?.permissions??r.permissions}));
 const prepared={...file,channels:file.channels.map(c=>({...c,before:state.channels.find(x=>x.id===c.id)?.permissionOverwrites??c.before}))};
 const report=previewPlan(prepared,{...state,roles});
 const channels=file.channels.map(c=>{const live=state.channels.find(x=>x.id===c.id);return {id:c.id,name:c.name,conform:Boolean(live&&same(meta(live),meta(c))&&equal(live.permissionOverwrites,c.proposed)),metadataConform:Boolean(live&&same(meta(live),meta(c))),differences:ruleDifferences(clean(live?.permissionOverwrites??[]),clean(c.proposed))};});
 const roleResults=file.roles.map(r=>{const live=state.roles.find(x=>x.id===r.id);const target=manual.get(r.id)?.proposedPermissions??r.permissions;return {id:r.id,name:r.name,conform:Boolean(live&&live.name===r.name&&live.position===r.position&&live.managed===r.managed&&live.permissions===target),manual:manual.has(r.id),actualPermissions:live?.permissions??null,expectedPermissions:target};});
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
 if(interaction.data.options?.length!==1||sub?.type!==1||!["apply-category","restore-category","check","apply-all","restore-all"].includes(operation)||!Array.isArray(args))return reply("Action inconnue.");
 const global=["apply-all","restore-all"].includes(operation);
 const f=args.find(o=>o.name==="fichier"&&o.type===11),confirm=args.find(o=>o.name==="confirmer"&&o.type===5)?.value;
 let id=args.find(o=>o.name==="categorie"&&o.type===7)?.value;
 if(!f||(operation==="check"?args.length!==1:![undefined,false,true].includes(confirm)||(global?(id!==undefined||args.length!==(confirm===undefined?1:2)):(typeof id!=="string"||!ID.test(id)||args.length!==(confirm===undefined?2:3)))))return reply("Paramètres invalides.");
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
 const start=Date.now(),deadline=start+45000;
 const budget=discordBudget(send,{deadline});
 const get=path=>readDiscordJson(budget.request,API+path,headers,{deadline});
 // Serial reads avoid issuing other requests while a global rate limit is active.
 const load=async(rawChannels)=>{const roles=await get(prefix+"/roles"),member=await get(prefix+"/members/"+ctx.app),onboarding=await get(prefix+"/onboarding"),channels=rawChannels??await get(prefix+"/channels");assert(member?.user?.id===ctx.app,"Identité du bot incompatible.");return {state:snapshot(ctx.guild,roles,channels),member,onboarding};};
 let attempted=0,verified=0,p=null,lastObserved=null,completed=[],pending=null,manifest=null,scopeVerified=false;
 try{
 const file=await readPlan({...interaction,data:{...interaction.data,options:[{options:[f]}]}},send);
 if(operation==="check"){
  const roles=await get(prefix+"/roles"),channels=await get(prefix+"/channels");
  const report=checkConfiguration(file,snapshot(ctx.guild,roles,channels));
  await finish("**Conformité du serveur — lecture seule**\n"+report.channels.filter(c=>c.conform).length+"/"+report.channels.length+" catégories et salons conformes · "+report.roles.filter(r=>r.conform).length+"/"+report.roles.length+" rôles conformes.\n"+report.conflicts.length+" conflit(s). Consulte le rapport joint. Aucun droit modifié.",report,"nocti-check.json");
 }else{
 const data=await load(),input={...data,file,operation,categoryId:id,ctx,token};
 if(confirm!==true){
  const t=global?prepareGlobal(input):prepareCategory(input);
  if(global){
   if(t.blocked)await finish("**Configuration globale bloquée — lecture seule**\n"+t.report.blockers.length+" catégorie(s) bloquée(s). Consulte le rapport joint. Aucun droit modifié.",t.report,"nocti-global-readiness.json");
   else if(t.complete)await finish("**Configuration globale conforme**\nToutes les catégories correspondent à l’objectif du ticket. Aucun droit modifié.");
   else await finish("**Étape globale préparée — <#"+t.selectedCategoryId+">**\n"+t.remainingCategories+" catégorie(s) restante(s), "+t.steps.length+" écritures directes maximum pour cette étape. Conserve le ticket initial. Confirme ce fichier dans les 10 minutes ; une seule catégorie sera traitée.",t,"nocti-"+operation+"-ticket.json");
  }else await finish("**Catégorie préparée — <#"+id+">**\n"+t.steps.length+" écritures directes au maximum, "+t.before.length+" éléments contrôlés. Aucun droit modifié. Télécharge et conserve le ticket, puis confirme avec le même fichier dans les 10 minutes. Des salons synchronisés peuvent être modifiés par propagation.",t,"nocti-"+operation+"-ticket.json");
 }else{
  const result=global?verifyGlobal(input):verifyCategory(input);p=result.p;manifest=result.manifest??null;id=p.categoryId??id;
  const categoryOperation=operation==="apply-all"?"apply-category":operation==="restore-all"?"restore-category":operation;
  let live=data;
  const observe=data=>current(scope(data.state,id));
  const outsideOK=data=>!manifest||same(globalRows(data.state).filter(g=>g.id!==id),manifest.before.filter(g=>g.id!==id));
  const contextOK=data=>roleHash(data.state)===p.roleFingerprint&&same([...data.member.roles].sort(),p.botRoleIds)&&hash(data.onboarding)===p.onboardingFingerprint&&outsideOK(data);
  lastObserved={checkedAt:live.state.exportedAt,rows:observe(live)};
  while(!same(lastObserved.rows,p.after)){
   assert(attempted<MAX&&Date.now()+10000<deadline,"Budget de temps ou d’écritures atteint : arrêt avant la prochaine écriture.");
   assert(contextOK(live),"Contexte intermédiaire modifié : arrêt.");
   const step=categorySteps(lastObserved.rows,p.after)[0];
   const outcomes=stepOutcomes(step,p.after);
   for(const rows of outcomes)preflight(live.state,live.member,live.onboarding,categoryOperation,[{...step,after:rows}]);
   const target=step.after.find(c=>c.id===step.id);
   scopeVerified=false;
   const r=await budget.request(API+"/channels/"+target.id,{method:"PATCH",headers:{...headers,"content-type":"application/json","X-Audit-Log-Reason":"Nocti - category confirmed by owner"},body:JSON.stringify({permission_overwrites:target.rules}),signal:AbortSignal.timeout(5000)},10000,()=>{pending=target.id;attempted++;});
   if(!r.ok)throw new PlanError("Discord a refusé "+target.name+" ("+await discordRefusal(r)+").");
   // Verify the scope first. Do not spend three more reads on a known mismatch.
   const rawChannels=await get(prefix+"/channels");
   const observedScope={state:snapshot(ctx.guild,live.state.roles,rawChannels)};
   lastObserved={checkedAt:observedScope.state.exportedAt,rows:observe(observedScope)};
   assert(outsideOK(observedScope)&&outcomes.some(rows=>same(rows,lastObserved.rows)),"État inattendu après écriture : arrêt. Consulte les différences du rapport.");
   scopeVerified=true;
   const observed=await load(rawChannels);
   assert(contextOK(observed),"Rôles ou intégration modifiés après écriture : arrêt.");
   completed.push({id:target.id,propagated:lastObserved.rows.filter((c,i)=>c.id!==target.id&&!equal(c.rules,step.before[i].rules)).map(c=>c.id)});
   verified++;pending=null;live=observed;
  }
  await finish("**Catégorie vérifiée — <#"+id+">**\n"+verified+" écriture(s) directe(s) vérifiée(s), "+p.after.length+" éléments conformes au ticket. Conserve le ticket original. Aucun rôle général demandé en écriture."+(manifest?"\n"+(manifest.remainingCategories-1)+" catégorie(s) restante(s). "+(manifest.remainingCategories>1?"Prépare la prochaine étape avec le ticket global initial et confirmer:False.":"Objectif global atteint."):""));
 }
 }
 }catch(e){
 try{
 const detail=e instanceof PlanError?e.message:"Erreur de lecture ou d’écriture.";
 await finish(detail+(attempted?"\nArrêt : "+verified+" écriture(s) vérifiée(s) sur "+attempted+" tentée(s). Exporte avant toute nouvelle action. Garde le ticket initial : prépare une reprise ou une restauration avec ce ticket et confirmer:False ; seuls les états intermédiaires reconnus sont acceptés.":" Aucun droit modifié par cette commande."),attempted?{schemaVersion:1,kind:"nocti-category-execution-report",operation,categoryId:id,attempted,verified,detail,api:budget.stats(),completed,pending,pendingScopeMatches:Boolean(pending&&scopeVerified),lastObservedAt:lastObserved?.checkedAt??null,observationMayBeStale:Boolean(pending),differences:p&&lastObserved?p.after.map(c=>{const live=lastObserved.rows.find(x=>x.id===c.id);return {id:c.id,name:c.name,metadataConform:Boolean(live&&same(meta(live),meta(c))),rules:ruleDifferences(live?.rules??[],c.rules)};}):[],unexpectedChannels:p&&lastObserved?lastObserved.rows.filter(c=>!p.after.some(x=>x.id===c.id)).map(meta):[]}:null,"nocti-category-execution.json");
 }catch{}
 }
 return new Response(null,{status:202});
}
