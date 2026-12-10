import {snapshot, roleCanView} from "./server-setup.js";
import {discordBudget} from "./discord-budget.js";
import {readPlan} from "./server-preview.js";
import {previewOnboarding} from "./onboarding-preview.js";

const API="https://discord.com/api/v10";
const ID=/^\d{17,20}$/;
const mentions={parse:[]};
const reply=content=>Response.json({type:4,data:{content,flags:64,allowed_mentions:mentions}});
const eligibleNames=new Set(["Noctien / Noctienne","Playtests","Aetherium","Afterglow","SunRain","Tidelands","Outer Reach","Tavern to Crown","Last Signal","Dumpling Legends"]);
const textTypes=new Set([0,5,15,16]);

export function onboardingInventory(guild, info, onboarding, roles, channels, bot, app, now=new Date()){
 if(info?.id!==guild||!Array.isArray(info.features)||onboarding?.guild_id!==guild||
    typeof onboarding.enabled!=="boolean"||![0,1].includes(onboarding.mode)||
    !Array.isArray(onboarding.default_channel_ids)||!onboarding.default_channel_ids.every(x=>typeof x==="string"&&ID.test(x))||
    !Array.isArray(onboarding.prompts)||bot?.user?.id!==app||bot.user.bot!==true||!Array.isArray(bot.roles))
   throw Error("Inventaire d’intégration invalide.");
 for(const p of onboarding.prompts){
   if(!p||!ID.test(p.id)||typeof p.title!=="string"||![0,1].includes(p.type)||
     !["single_select","required","in_onboarding"].every(k=>typeof p[k]==="boolean")||!Array.isArray(p.options)||
     p.options.some(o=>!o||!ID.test(o.id)||typeof o.title!=="string"||!["channel_ids","role_ids"].every(k=>Array.isArray(o[k])&&o[k].every(x=>typeof x==="string"&&ID.test(x)))))
     throw Error("Questions Discord invalides.");
 }
 const state=snapshot(guild,roles,channels,now);
 if(bot.roles.some(id=>!state.roles.some(r=>r.id===id)))throw Error("Rôles du bot incomplets.");
 return {schemaVersion:1,kind:"nocti-onboarding-backup",guildId:guild,exportedAt:now.toISOString(),
   scope:"native onboarding and permission inventory; excludes members, screening and server guide",
   guild:{features:info.features, rulesChannelId:info.rules_channel_id??null, publicUpdatesChannelId:info.public_updates_channel_id??null},
   onboarding,botRoleIds:[...bot.roles],roles:state.roles,channels:state.channels};
}

export function inspectOnboarding(state){
 const {guildId,roles,channels,onboarding}=state;
 const everyone=roles.find(r=>r.id===guildId);
 const botRoles=roles.filter(r=>state.botRoleIds.includes(r.id));
 const base=botRoles.reduce((v,r)=>v|BigInt(r.permissions),BigInt(everyone.permissions));
 const botTop=Math.max(0,...botRoles.map(r=>r.position));
 const botPermissions={administrator:Boolean(base&8n),manageGuild:Boolean(base&32n),manageRoles:Boolean(base&268435456n)};
 const candidates=roles.filter(r=>eligibleNames.has(r.name)).map(r=>({id:r.id,name:r.name,
   assignable:!r.managed&&BigInt(r.permissions)===0n&&r.position<botTop}));
 const safeRoles=new Set(candidates.filter(r=>r.assignable).map(r=>r.id));
 const inventory=channels.filter(c=>c.type!==4).map(c=>{
   const visible=roleCanView(state,c,guildId);
   const ow=c.permissionOverwrites.find(o=>o.type===0&&o.id===guildId);
   const bits=ow?(BigInt(everyone.permissions)&~BigInt(ow.deny))|BigInt(ow.allow):BigInt(everyone.permissions);
   const writable=visible&&textTypes.has(c.type)&&Boolean((bits&8n)||(bits&2048n));
   return {id:c.id,name:c.name,type:c.type,parentId:c.parentId,publicVisible:visible,publicWritable:writable,
      accessibleWithRoles:candidates.filter(r=>r.assignable&&roleCanView(state,c,r.id)).map(r=>r.id)};
 });
 const byId=new Map(inventory.map(c=>[c.id,c]));
 const defaults=[...new Set(onboarding.default_channel_ids)];
 const associated=[...new Set(onboarding.prompts.flatMap(p=>p.options.flatMap(o=>o.channel_ids)))];
 const count=ids=>({selected:ids.length,publicVisible:ids.filter(id=>byId.get(id)?.publicVisible).length,publicWritable:ids.filter(id=>byId.get(id)?.publicWritable).length});
 const standard=count(defaults),advanced=count([...new Set([...defaults,...associated])]),available=count(inventory.map(c=>c.id));
 const warnings=[];
 if(!state.guild.features.includes("COMMUNITY"))warnings.push("Fonctionnalité Communauté non activée.");
 if(!botPermissions.manageGuild||!botPermissions.manageRoles||botPermissions.administrator)warnings.push("Droits du bot à vérifier avant toute écriture.");
 if(candidates.length!==eligibleNames.size||candidates.some(r=>!r.assignable))warnings.push("Rôles libre-service absents, ambigus ou non attribuables à vérifier.");
 for(const id of defaults){if(!byId.get(id)?.publicVisible)warnings.push("Salon par défaut absent ou non public : "+id);}
 for(const p of onboarding.prompts)for(const o of p.options){
   for(const id of o.role_ids)if(!safeRoles.has(id))warnings.push("Rôle hors liste libre-service dans une réponse : "+id);
   for(const id of o.channel_ids)if(!byId.has(id))warnings.push("Salon absent ou non admissible dans une réponse : "+id);
 }
 if(available.publicWritable<5)warnings.push("Moins de cinq salons publics en écriture : aucune activation native présumée compatible avec les droits actuels.");
 const estimated=onboarding.mode===1?advanced:standard;
 return {schemaVersion:1,kind:"nocti-onboarding-audit",guildId,checkedAt:state.exportedAt,
   communityEnabled:state.guild.features.includes("COMMUNITY"),enabled:onboarding.enabled,mode:onboarding.mode,
   prompts:onboarding.prompts.length,botPermissions,candidates,inventory,standard,advanced,available,
   configuredThresholdEstimate:estimated.selected>=7&&estimated.publicWritable>=5,
   warnings,limitations:["Estimation locale des seuils Discord (7 salons, 5 publics en écriture). Le mode avancé et la validation réelle côté Discord restent à confirmer.",
   "Droits publics et rôles seuls uniquement ; pas de test des membres, du guide du serveur ou du règlement natif.",
   "Aucune mutation Discord ; sauvegarde non importable à ce stade."]};
}

export async function onboardingCommand(interaction,env,send,{app,guild,owner}){
 if(interaction.application_id!==app||interaction.guild_id!==guild||interaction.member?.user?.id!==owner||
   interaction.type!==2||interaction.data?.name!=="nocti-onboarding")return reply("Commande réservée au propriétaire.");
 const opts=interaction.data.options,action=opts?.[0]?.name;
 if(opts?.length!==1||opts[0].type!==1||!["audit","export","preview"].includes(action))return reply("Sous-commande non reconnue.");
 const nested=opts[0].options??[];
 if(action==="preview"){
   if(nested.length!==2||!["fichier","sauvegarde"].every(name=>nested.filter(o=>o.name===name&&o.type===11).length===1)||nested[0].value===nested[1].value)return reply("Joins la proposition et sa sauvegarde source, deux fichiers JSON distincts.");
 }else if(nested.length)return reply("Sous-commande non reconnue.");
 if(!env.DISCORD_BOT_TOKEN||!ID.test(interaction.id)||typeof interaction.token!=="string"||!interaction.token)return reply("Configuration ou interaction invalide.");
 const token=encodeURIComponent(interaction.token),original=API+"/webhooks/"+app+"/"+token+"/messages/@original";
 let ack;
 try{ack=await send(API+"/interactions/"+interaction.id+"/"+token+"/callback",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:5,data:{flags:64}}),signal:AbortSignal.timeout(1800)});}catch{return new Response(null,{status:202});}
 if(!ack.ok)return reply("Impossible d’ouvrir la réponse privée.");
 const finish=async(content,file,filename)=>{
   const payload={content,allowed_mentions:mentions};let body,headers;
   if(file){body=new FormData();payload.attachments=[{id:0,filename}];body.append("payload_json",JSON.stringify(payload));body.append("files[0]",new Blob([JSON.stringify(file,null,2)],{type:"application/json"}),filename);}
   else{headers={"content-type":"application/json"};body=JSON.stringify(payload);}
   const r=await send(original,{method:"PATCH",headers,body,signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error("Réponse refusée.");
 };
 try{
   const budget=discordBudget(send,{deadline:Date.now()+40000});
   const read=name=>readPlan({...interaction,data:{...interaction.data,options:[{...opts[0],options:[{...nested.find(o=>o.name===name),name:"fichier"}]}]}},send);
   const [plan,backup]=action==="preview"?await Promise.all([read("fichier"),read("sauvegarde")]):[null,null];
   const get=async(path)=>{
     for(let i=0;i<3;i++){
       const r=await budget.request(API+"/guilds/"+guild+path,{method:"GET",headers:{authorization:"Bot "+env.DISCORD_BOT_TOKEN}});
       if(r.ok)return r.json();
       if(r.status!==429)throw Error("Lecture Discord refusée.");
     }throw Error("Limite API.");
   };
   const info=await get(""), onboarding=await get("/onboarding"),roles=await get("/roles"),channels=await get("/channels"),bot=await get("/members/"+app);
   const state=onboardingInventory(guild,info,onboarding,roles,channels,bot,app);
   if(action==="export")await finish("**Sauvegarde privée de l’intégration** — aucune modification du serveur. Conserve le fichier hors du dépôt public.",state,"nocti-onboarding-backup.json");
   else if(action==="preview"){
     const report=previewOnboarding(plan,backup,state,inspectOnboarding(state));
     await finish("**Prévisualisation privée — aucune modification**\nÉtat : "+report.status+" · "+report.proposed.options+" réponses · "+report.proposed.thresholds.publicWritable+" salons publics en écriture.\n"+report.conflicts.length+" conflit(s) · "+report.blockers.length+" blocage(s). Aucun ticket d’écriture émis.",report,"nocti-onboarding-preview.json");
   }
   else{const report=inspectOnboarding(state);await finish("**Audit de l’intégration — lecture seule**\nCommunauté : "+(report.communityEnabled?"activée":"désactivée")+" · Intégration : "+(report.enabled?"active":"inactive")+"\n"+report.available.publicVisible+" salons publics · "+report.available.publicWritable+" publics en écriture · "+report.warnings.length+" point(s) à vérifier.\nAucun droit ni réglage modifié.",report,"nocti-onboarding-audit.json");}
 }catch{try{await finish("Audit/export/preview impossible : accès Discord, format des fichiers ou limite API à vérifier. Aucun réglage modifié.");}catch{}}
 return new Response(null,{status:202});
}
