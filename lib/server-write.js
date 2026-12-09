import {createHash,createHmac,timingSafeEqual} from "node:crypto";
import {snapshot} from "./server-setup.js";
import {readPlan,previewPlan,PlanError} from "./server-preview.js";

const API="https://discord.com/api/v10", ID=/^\d{17,20}$/;
const TTL=10*60*1000;
const VIEW=1024n,SEND=2048n,MANAGE_CHANNELS=16n,MANAGE_ROLES=268435456n;
const REQUIRED=VIEW|MANAGE_CHANNELS|MANAGE_ROLES;
const ADMIN=8n;
// Prevent new management/moderation grants through arbitrary uploaded plans.
const PRIVILEGED=[1,2,3,4,5,7,13,28,29,33,34,40,41,48].reduce((n,b)=>n|(1n<<BigInt(b)),0n);
const check=(condition,message)=>{if(!condition)throw new PlanError(message);};
const clean=entries=>entries.map(({id,type,allow,deny})=>({id,type,allow,deny})).sort((a,b)=>(a.type+":"+a.id).localeCompare(b.type+":"+b.id));
const equal=(a,b)=>JSON.stringify(clean(a))===JSON.stringify(clean(b));
const hash=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const roleHash=state=>hash(state.roles.map(({id,name,position,permissions,managed})=>({id,name,position,permissions,managed})).sort((a,b)=>a.id.localeCompare(b.id)));
const channelMeta=c=>({id:c.id,name:c.name,type:c.type,parentId:c.parentId});
const parentHash=(state,c)=>{const parent=state.channels.find(p=>p.id===c.parentId);return parent?hash([channelMeta(parent),clean(parent.permissionOverwrites)]):null;};
const base=(state,ids)=>state.roles.filter(r=>r.id===state.guildId||ids.includes(r.id)).reduce((n,r)=>n|BigInt(r.permissions),0n);
function effective(state,c,ids,memberId){
  let p=base(state,ids);if(p&ADMIN)return (1n<<64n)-1n;
  const e=c.permissionOverwrites.find(o=>o.type===0&&o.id===state.guildId);
  if(e)p=(p&~BigInt(e.deny))|BigInt(e.allow);
  let allow=0n,deny=0n;
  for(const o of c.permissionOverwrites)if(o.type===0&&o.id!==state.guildId&&ids.includes(o.id)){allow|=BigInt(o.allow);deny|=BigInt(o.deny);}
  p=(p&~deny)|allow;
  const m=c.permissionOverwrites.find(o=>o.type===1&&o.id===memberId);
  return m?(p&~BigInt(m.deny))|BigInt(m.allow):p;
}
export function ensureSafe(state,c,after,member,onboarding,operation,{allowCategory=false}={}){
  check((allowCategory?[0,2,4,5,13,15,16]:[0,2,5,13,15,16]).includes(c.type),"Cette première version traite les salons individuels, pas les catégories ni les fils.");
  check(member?.user?.bot===true&&ID.test(member.user.id)&&Array.isArray(member.roles)&&member.roles.every(id=>state.roles.some(r=>r.id===id)),"Identité ou rôles de Nocti non vérifiables.");
  const botRole=state.roles.find(r=>r.name==="Nocti"&&r.managed&&member.roles.includes(r.id));
  check(botRole,"Rôle géré de Nocti introuvable.");
  const b=base(state,member.roles);
  check(!(b&ADMIN),"Retire Administrateur à Nocti avant toute application.");
  check((b&MANAGE_CHANNELS)!==0n,"Nocti doit posséder Gérer les salons au niveau du serveur.");
  const now=effective(state,c,member.roles,member.user.id),next=effective(state,{...c,permissionOverwrites:after},member.roles,member.user.id);
  check((now&REQUIRED)===REQUIRED,"Nocti ne dispose pas actuellement des droits de gestion requis dans ce salon.");
  check((next&REQUIRED)===REQUIRED,"Le changement ferait perdre les accès de gestion de Nocti.");
  check(equal(c.permissionOverwrites.filter(o=>o.type===1),after.filter(o=>o.type===1)),"Permissions individuelles non modifiables.");
  for(const o of after){
    const old=c.permissionOverwrites.find(x=>x.type===o.type&&x.id===o.id);
    const added=BigInt(o.allow)&~BigInt(old?.allow??"0");
    check(!(added&ADMIN),"Attribution Administrateur interdite.");
    if(operation==="apply"&&o.type===0){
      const r=state.roles.find(r=>r.id===o.id);
      check(r,"Rôle inconnu.");
      if(r.id===botRole.id)check(!(added&PRIVILEGED&~b),"Nouveau droit de gestion du bot interdit.");
      else check(!(added&PRIVILEGED),"Nouveau droit de gestion ou modération spécifique interdit dans ce plan.");
      check(!r.managed||r.id===botRole.id||!added,"Droit ajouté à un rôle géré externe interdit.");
    }
  }
  check(onboarding?.guild_id===state.guildId&&typeof onboarding.enabled==="boolean"&&Array.isArray(onboarding.default_channel_ids),"Impossible de vérifier l’intégration communautaire.");
  if(onboarding.enabled&&onboarding.default_channel_ids.includes(c.id)){
    const old=effective(state,c,[],null)&(VIEW|SEND),proposed=effective(state,{...c,permissionOverwrites:after},[],null)&(VIEW|SEND);
    check((old&~proposed)===0n,"Ce salon par défaut de l’intégration communautaire perdrait un droit de lecture ou d’écriture.");
  }
}
function sign(payload,token){return createHmac("sha256",token).update("nocti-permission-ticket-v1\0").update(JSON.stringify(payload)).digest("hex");}
function unpack(file,token,ctx){
  check(file?.schemaVersion===1&&file.kind==="nocti-permission-ticket"&&typeof file.signature==="string"&&/^[a-f0-9]{64}$/.test(file.signature),"Ticket signé Nocti requis.");
  const {signature,...payload}=file;
  check(timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(sign(payload,token),"hex")),"Ticket altéré ou signature incompatible.");
  check(payload.guildId===ctx.guild&&payload.ownerId===ctx.owner&&payload.appId===ctx.app&&["apply","restore"].includes(payload.operation),"Ticket destiné à un autre compte, serveur ou usage.");
  return payload;
}
function ticket(payload,token){return {...payload,signature:sign(payload,token)};}
function createPayload(operation,state,c,after,member,ctx,now){
  return {schemaVersion:1,kind:"nocti-permission-ticket",operation,guildId:ctx.guild,ownerId:ctx.owner,appId:ctx.app,createdAt:now,channel:channelMeta(c),roleFingerprint:roleHash(state),parentFingerprint:parentHash(state,c),botRoleIds:[...member.roles].sort(),before:clean(c.permissionOverwrites),after:clean(after)};
}
export function prepareTicket({operation,file,state,channelId,member,onboarding,ctx,token,now=Date.now()}){
  const c=state.channels.find(c=>c.id===channelId);
  check(c,"Salon introuvable.");
  check(c.type!==4,"Les catégories sont exclues de ce chantier : leurs salons synchronisés nécessitent un traitement groupé.");
  let after;
  if(operation==="apply"){
    check(file?.guildId===ctx.guild&&Array.isArray(file.channels),"Plan JSON de ce serveur requis.");
    const targets=file.channels.filter(p=>p.id===channelId);
    check(targets.length===1,"Salon absent ou dupliqué dans le plan.");
    const p=targets[0];
    const report=previewPlan({...file,channels:[p]}, {...state,channels:[c]});
    check(report.status==="review-only","Le salon ou les rôles ont changé depuis le plan. Refaire la simulation.");
    after=p.proposed;
  }else{
    const original=unpack(file,token,ctx);
    check(original.operation==="apply"&&original.channel.id===channelId,"Choisis le ticket d’application du même salon.");
    check(original.roleFingerprint===roleHash(state)&&original.parentFingerprint===parentHash(state,c)&&hash(original.channel)===hash(channelMeta(c)),"Le contexte du salon a changé. Restauration automatique bloquée.");
    check(equal(c.permissionOverwrites,original.after),"L’état du salon ne correspond plus à l’application sauvegardée. Restauration bloquée.");
    after=original.before;
  }
  check(!equal(c.permissionOverwrites,after),"Aucune modification nécessaire.");
  ensureSafe(state,c,after,member,onboarding,operation);
  return ticket(createPayload(operation,state,c,after,member,ctx,now),token);
}
export function verifyTicket({operation,file,state,channelId,member,onboarding,ctx,token,now=Date.now()}){
  const p=unpack(file,token,ctx);
  check(p.operation===operation&&p.channel.id===channelId,"Ticket d’une autre action ou d’un autre salon.");
  check(Number.isFinite(p.createdAt)&&now>=p.createdAt&&now-p.createdAt<=TTL,"Confirmation expirée : prépare un nouveau ticket.");
  const c=state.channels.find(c=>c.id===channelId);
  check(c&&hash(channelMeta(c))===hash(p.channel)&&roleHash(state)===p.roleFingerprint&&parentHash(state,c)===p.parentFingerprint&&hash([...member.roles].sort())===hash(p.botRoleIds)&&equal(c.permissionOverwrites,p.before),"État modifié depuis la préparation. Aucun changement appliqué.");
  ensureSafe(state,c,p.after,member,onboarding,operation);
  return p;
}
// Single-rule changes use the dedicated overwrite endpoint; do not resend unrelated roles.
export function permissionWriteRequest(channel,before,after){
 const key=o=>o.type+":"+o.id;
 const b=new Map(before.map(o=>[key(o),o])),a=new Map(after.map(o=>[key(o),o]));
 const changed=[...new Set([...b.keys(),...a.keys()])].filter(k=>!equal(b.has(k)?[b.get(k)]:[],a.has(k)?[a.get(k)]:[]));
 if(changed.length===1){
  const k=changed[0],o=a.get(k)??b.get(k);
  return a.has(k)?{path:"/channels/"+channel+"/permissions/"+o.id,method:"PUT",body:{type:o.type,allow:o.allow,deny:o.deny}}:{path:"/channels/"+channel+"/permissions/"+o.id,method:"DELETE"};
 }
 return {path:"/channels/"+channel,method:"PATCH",body:{permission_overwrites:after}};
}
export async function discordRefusal(response){
 let code;
 try{const data=await response.json();if(Number.isSafeInteger(data?.code)&&data.code>=0)code=data.code;}catch{}
 const meaning={50001:"accès manquant",50013:"permissions insuffisantes",50035:"requête invalide"}[code];
 return "HTTP "+response.status+(code===undefined?"":" · Discord "+code+(meaning?" ("+meaning+")":""));
}
export async function permissionWrite(interaction,env,send,ctx){
  const reply=content=>Response.json({type:4,data:{content,flags:64,allowed_mentions:{parse:[]}}});
  if(interaction.application_id!==ctx.app||interaction.guild_id!==ctx.guild||interaction.member?.user?.id!==ctx.owner||interaction.type!==2||interaction.data?.name!=="nocti-setup")return reply("Commande réservée au propriétaire.");
  const sub=interaction.data.options?.[0],args=sub?.options??[],operation=sub?.name;
  if(interaction.data.options?.length!==1||sub?.type!==1||!["apply","restore"].includes(operation)||!Array.isArray(args))return reply("Action inconnue.");
  const fileOption=args.find(o=>o.name==="fichier"&&o.type===11),channel=args.find(o=>o.name==="salon"&&o.type===7)?.value,confirm=args.find(o=>o.name==="confirmer"&&o.type===5)?.value;
  if(!fileOption||typeof channel!=="string"||!ID.test(channel)||![undefined,false,true].includes(confirm)||args.length!==(confirm===undefined?2:3))return reply("Choisis un fichier JSON et un salon.");
  const token=env.DISCORD_BOT_TOKEN;
  if(!token||!ID.test(interaction.id)||!interaction.token)return reply("Nocti est en attente de configuration.");
  const callback=API+"/interactions/"+interaction.id+"/"+encodeURIComponent(interaction.token)+"/callback";
  const original=API+"/webhooks/"+ctx.app+"/"+encodeURIComponent(interaction.token)+"/messages/@original";
  const ack=await send(callback,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:5,data:{flags:64}}),signal:AbortSignal.timeout(1800)}).catch(()=>null);
  if(!ack?.ok)return new Response(null,{status:202});
  async function finish(content,file){
    const payload={content,allowed_mentions:{parse:[]}};
    let body,headers;
    if(file){const filename="nocti-"+operation+"-ticket.json";body=new FormData();payload.attachments=[{id:0,filename}];body.append("payload_json",JSON.stringify(payload));body.append("files[0]",new Blob([JSON.stringify(file,null,2)],{type:"application/json"}),filename);}
    else{headers={"content-type":"application/json"};body=JSON.stringify(payload);}
    const r=await send(original,{method:"PATCH",headers,body,signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error("Réponse Discord refusée.");
  }
  const headers={authorization:"Bot "+token};
  const get=async path=>{const r=await send(API+path,{method:"GET",headers,signal:AbortSignal.timeout(5000)});if(!r.ok)throw new PlanError("Lecture Discord impossible (HTTP "+r.status+").");return r.json();};
  let attempted=false;
  try{
    const file=await readPlan({...interaction,data:{...interaction.data,options:[{options:[fileOption]}]}},send);
    const prefix="/guilds/"+ctx.guild;
    const [roles,channels,member,onboarding]=await Promise.all([get(prefix+"/roles"),get(prefix+"/channels"),get(prefix+"/members/"+ctx.app),get(prefix+"/onboarding")]);
    check(member?.user?.id===ctx.app,"Identité du bot incompatible.");
    const state=snapshot(ctx.guild,roles,channels);
    const input={operation,file,state,channelId:channel,member,onboarding,ctx,token};
    if(confirm!==true){
      const prepared=prepareTicket(input);
      await finish("**"+(operation==="apply"?"Application":"Restauration")+" préparée — <#"+channel+">**\nAucun droit modifié. Télécharge ce ticket signé : il contient la sauvegarde et les droits cibles.\nRelance la même commande avec ce ticket et confirmer: vrai dans les 10 minutes. Conserve le ticket d’application pour une éventuelle restauration.",prepared);
    }else{
      const p=verifyTicket(input);
      attempted=true;
      const request=permissionWriteRequest(channel,p.before,p.after);
      const r=await send(API+request.path,{method:request.method,headers:{...headers,"content-type":"application/json","X-Audit-Log-Reason":"Nocti - "+operation+" confirme par le proprietaire"},...(request.body===undefined?{}:{body:JSON.stringify(request.body)}),signal:AbortSignal.timeout(8000)});
      if(!r.ok){
        await finish("Discord a refusé la modification ("+await discordRefusal(r)+"). Vérifie l’état réel avec /nocti-setup export avant une nouvelle tentative. Aucun autre salon n’a été demandé en écriture.");
      }else{
        const real=await get("/channels/"+channel);
        check(real.id===channel&&real.guild_id===ctx.guild&&Array.isArray(real.permission_overwrites)&&equal(real.permission_overwrites,p.after),"État final non confirmé.");
        await finish("**"+(operation==="apply"?"Application":"Restauration")+" vérifiée — <#"+channel+">**\nLes permissions correspondent au ticket. Aucun autre salon ou rôle général n’a été demandé en écriture. Conserve tes sauvegardes.");
      }
    }
  }catch(e){
    try{await finish(attempted?"Résultat non confirmé. Ne relance pas à l’aveugle : exporte l’état réel puis compare au ticket.":(e instanceof PlanError?e.message:"Préparation impossible.")+" Aucun droit n’a été modifié.");}catch{}
  }
  return new Response(null,{status:202});
}
