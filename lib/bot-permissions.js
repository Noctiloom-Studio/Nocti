import {PlanError,readPlan} from "./server-preview.js";
import {prepareTicket} from "./server-write.js";

// No private server inventory or deployment identifiers in this reference.
export const ESSENTIALS=Object.freeze({
 MANAGE_CHANNELS:16n,MANAGE_GUILD:32n,VIEW_CHANNEL:1024n,SEND_MESSAGES:2048n,
 EMBED_LINKS:16384n,ATTACH_FILES:32768n,READ_MESSAGE_HISTORY:65536n,
 MANAGE_ROLES:268435456n,SEND_MESSAGES_IN_THREADS:274877906944n
});
const LABELS={MANAGE_CHANNELS:"Gérer les salons",MANAGE_GUILD:"Gérer le serveur",VIEW_CHANNEL:"Voir les salons",SEND_MESSAGES:"Envoyer des messages",EMBED_LINKS:"Intégrer des liens",ATTACH_FILES:"Joindre des fichiers",READ_MESSAGE_HISTORY:"Lire l’historique des messages",MANAGE_ROLES:"Gérer les rôles / permissions",SEND_MESSAGES_IN_THREADS:"Envoyer des messages dans les fils"};
const ADMIN=8n,MANAGE=ESSENTIALS.MANAGE_ROLES;
const API="https://discord.com/api/v10",ID=/^\d{17,20}$/;
const check=(condition,message)=>{if(!condition)throw new PlanError(message);};
const names=(bits,keys=Object.keys(ESSENTIALS))=>keys.filter(k=>(bits&ESSENTIALS[k])!==0n);
const missing=(bits,keys=Object.keys(ESSENTIALS))=>keys.filter(k=>(bits&ESSENTIALS[k])===0n);
const required=Object.values(ESSENTIALS).reduce((a,b)=>a|b,0n);
const channelKeys=["VIEW_CHANNEL","MANAGE_CHANNELS","MANAGE_ROLES"];
const messageKeys=["SEND_MESSAGES","EMBED_LINKS","ATTACH_FILES","READ_MESSAGE_HISTORY","SEND_MESSAGES_IN_THREADS"];
const label=keys=>keys.map(k=>LABELS[k]).join(", ")||"aucun";
function identity(state,member){
 check(member?.user?.bot===true&&ID.test(member.user.id)&&Array.isArray(member.roles)&&member.roles.every(id=>state.roles.some(r=>r.id===id)),"Identité ou rôles de Nocti non vérifiables.");
 const matches=state.roles.filter(r=>r.name==="Nocti"&&r.managed&&member.roles.includes(r.id));
 check(matches.length===1,"Rôle géré de Nocti introuvable ou ambigu.");
 const role=matches[0];
 const base=state.roles.filter(r=>r.id===state.guildId||member.roles.includes(r.id)).reduce((n,r)=>n|BigInt(r.permissions),0n);
 return {role,base};
}
export function effectiveBits(state,c,member){
 let {base:p}=identity(state,member);
 if(p&ADMIN)return (1n<<64n)-1n;
 const e=c.permissionOverwrites.find(o=>o.type===0&&o.id===state.guildId);
 if(e)p=(p&~BigInt(e.deny))|BigInt(e.allow);
 let a=0n,d=0n;
 for(const o of c.permissionOverwrites)if(o.type===0&&o.id!==state.guildId&&member.roles.includes(o.id)){a|=BigInt(o.allow);d|=BigInt(o.deny);}
 p=(p&~d)|a;
 const m=c.permissionOverwrites.find(o=>o.type===1&&o.id===member.user.id);
 if(m)p=(p&~BigInt(m.deny))|BigInt(m.allow);
 return p;
}
export function botHealth(state,member){
 const {role,base}=identity(state,member),explicit=BigInt(role.permissions);
 const channels=state.channels.map(c=>{
 const p=effectiveBits(state,c,member);
 const keys=[...channelKeys,...([0,5,15,16].includes(c.type)?messageKeys:[])];
 const o=c.permissionOverwrites.find(o=>o.type===0&&o.id===role.id);
 const parent=state.channels.find(x=>x.id===c.parentId);
 const canon=entries=>JSON.stringify([...entries].sort((a,b)=>(a.type+":"+a.id).localeCompare(b.type+":"+b.id)).map(({id,type,allow,deny})=>({id,type,allow,deny})));
 return {id:c.id,name:c.name,type:c.type,missingEffective:missing(p,keys),explicitManagePermissions:Boolean(o&&(BigInt(o.allow)&MANAGE)),syncedWithParent:Boolean(parent&&canon(parent.permissionOverwrites)===canon(c.permissionOverwrites))};
 });
 return {schemaVersion:1,kind:"nocti-bot-health",guildId:state.guildId,checkedAt:state.exportedAt,roleId:role.id,roleName:role.name,
 administrator:Boolean(base&ADMIN),privilegedBitsOutsideReference:(base&~required).toString(),explicitPermissions:names(explicit),missingExplicit:missing(explicit),missingEffectiveGuild:missing(base),proposedRolePermissions:(explicit|required).toString(),channels};
}
export function bootstrap(state,member,reference){
 const h=botHealth(state,member);
 check(reference?.schemaVersion===1&&reference.kind==="nocti-bot-permission-reference"&&reference.guildId===state.guildId&&reference.roleId===h.roleId&&reference.roleName===h.roleName&&reference.administrator===false&&reference.applyMode==="manual-owner-authorization","Référentiel de droits incompatible.");
 const keys=reference.requiredPermissions;
 check(Array.isArray(keys)&&keys.length===Object.keys(ESSENTIALS).length&&new Set(keys).size===keys.length&&keys.every(k=>Object.hasOwn(ESSENTIALS,k)),"Le référentiel ne correspond pas à la liste fixe des droits essentiels.");
 check(typeof reference.proposedPermissions==="string"&&/^\d{1,20}$/.test(reference.proposedPermissions)&&BigInt(reference.proposedPermissions)===required,"Masque de permissions du référentiel incompatible.");
 const pilot=reference.channelPilot;
 check(pilot?.applyMode==="manual-owner-authorization"&&Array.isArray(pilot.proposedExplicitAllow)&&pilot.proposedExplicitAllow.length===1&&pilot.proposedExplicitAllow[0]==="MANAGE_ROLES"&&state.channels.some(c=>c.id===pilot.id&&c.name===pilot.name&&c.type!==4),"Salon pilote incompatible.");
 return {...h,kind:"nocti-bootstrap-report",pilot:h.channels.find(c=>c.id===pilot.id),manualOnly:true,
 instructions:["Paramètres du serveur > Rôles > Nocti > Permissions : activer les droits explicites manquants de la liste fixe.","Ne pas activer Administrateur. Ne pas déplacer les rôles.","Salon pilote > Modifier le salon > Permissions : ajouter le rôle Nocti et autoriser explicitement Gérer les permissions si nécessaire. Cela peut désynchroniser ce salon.","Relancer health, puis export. Les anciens plans et tickets peuvent devenir obsolètes."]};
}
export function prepareRepair({state,member,onboarding,channelId,ctx,token,now}){
 const {role,base}=identity(state,member);
 check(!(base&ADMIN),"Administrateur interdit pour Nocti.");
 const c=state.channels.find(c=>c.id===channelId);
 check(c&&[0,2,5,13,15,16].includes(c.type),"Choisis un salon individuel, hors catégorie et fils.");
 const p=effectiveBits(state,c,member);
 check((p&MANAGE)!==0n&&(base&MANAGE)!==0n,"Gérer les permissions est absent ou refusé : autorisation manuelle du propriétaire nécessaire.");
 const old=c.permissionOverwrites.find(o=>o.type===0&&o.id===role.id);
 check(!old||!(BigInt(old.allow)&MANAGE),"Gérer les permissions est déjà autorisé explicitement. Aucune correction nécessaire.");
 // Only make an existing effective right explicit; no change to other rights or roles.
 check(!old||!(BigInt(old.deny)&MANAGE),"Refus explicite : correction manuelle obligatoire.");
 const next={id:role.id,type:0,allow:(BigInt(old?.allow??"0")|MANAGE).toString(),deny:old?.deny??"0"};
 const after=[...c.permissionOverwrites.filter(o=>!(o.type===0&&o.id===role.id)),next];
 const plan={schemaVersion:1,kind:"nocti-permission-plan-draft",guildId:state.guildId,roles:state.roles,manualGuildRoleChanges:[],channels:[{id:c.id,name:c.name,type:c.type,parentId:c.parentId,profile:"BOT_REPAIR",before:c.permissionOverwrites,proposed:after}]};
 return prepareTicket({operation:"apply",file:plan,state,channelId,member,onboarding,ctx,token,now});
}
export async function permissionHealth(interaction,env,send,ctx,snapshot){
 const reply=content=>Response.json({type:4,data:{content,flags:64,allowed_mentions:{parse:[]}}});
 if(interaction.application_id!==ctx.app||interaction.guild_id!==ctx.guild||interaction.member?.user?.id!==ctx.owner||interaction.type!==2||interaction.data?.name!=="nocti-setup")return reply("Commande réservée au propriétaire.");
 const sub=interaction.data.options?.[0],args=sub?.options??[],action=sub?.name;
 if(interaction.data.options?.length!==1||sub?.type!==1||!["bootstrap","health","repair"].includes(action)||!Array.isArray(args))return reply("Action inconnue.");
 if(action==="health"&&args.length!==0||action==="bootstrap"&&(args.length!==1||args[0].name!=="fichier"||args[0].type!==11)||action==="repair"&&(args.length!==1||args[0].name!=="salon"||args[0].type!==7||typeof args[0].value!=="string"||!ID.test(args[0].value)))return reply("Paramètres invalides.");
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
 const get=async path=>{const r=await send(API+path,{method:"GET",headers:{authorization:"Bot "+token},signal:AbortSignal.timeout(5000)});check(r.ok,"Lecture Discord impossible (HTTP "+r.status+").");return r.json();};
 try{
 const ref=action==="bootstrap"?await readPlan(interaction,send):null;
 const prefix="/guilds/"+ctx.guild;
 const [roles,channels,member,onboarding]=await Promise.all([get(prefix+"/roles"),get(prefix+"/channels"),get(prefix+"/members/"+ctx.app),action==="repair"?get(prefix+"/onboarding"):null]);
 check(member?.user?.id===ctx.app,"Identité du bot incompatible.");
 const state=snapshot(ctx.guild,roles,channels);
 if(action==="repair"){
 const file=prepareRepair({state,member,onboarding,channelId:args[0].value,ctx,token});
 await finish("**Correction préparée — <#"+args[0].value+">**\nSeul le droit Gérer les permissions déjà détenu par Nocti sera rendu explicite. Le salon peut se désynchroniser de sa catégorie. Aucun droit modifié.\nTélécharge le ticket puis utilise /nocti-setup apply avec ce ticket, le même salon et confirmer: vrai dans les 10 minutes.",file,"nocti-apply-ticket.json");
 }else{
 const report=action==="bootstrap"?bootstrap(state,member,ref):botHealth(state,member);
 const blocked=report.channels.filter(c=>c.missingEffective.some(k=>channelKeys.includes(k))).length;
 const text="**"+(action==="bootstrap"?"Autorisation manuelle de Nocti":"Diagnostic des droits de Nocti")+"**\nAdministrateur : "+(report.administrator?"ACTIVÉ — à retirer":"désactivé")+"\nDroits explicites manquants : "+label(report.missingExplicit)+"\nDroits généraux effectifs manquants : "+label(report.missingEffectiveGuild)+"\nSalons avec droits de gestion ou visibilité manquants : "+blocked+" / "+report.channels.length+".\n"+(action==="bootstrap"?"Consulte les étapes manuelles dans le rapport joint, puis relance health et export.":"Consulte le détail par salon dans le rapport joint.")+"\nAucun droit modifié.";
 await finish(text,report,action==="bootstrap"?"nocti-bootstrap-report.json":"nocti-health.json");
 }
 }catch(e){try{await finish((e instanceof PlanError?e.message:"Diagnostic impossible.")+" Aucun droit n’a été modifié.");}catch{}}
 return new Response(null,{status:202});
}
