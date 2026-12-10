import {snapshot,roleCanView} from "./server-setup.js";
import {discordBudget} from "./discord-budget.js";
const API="https://discord.com/api/v10", ID=/^\d{17,20}$/;
export const ONBOARD_BUTTON="nocti:welcome:v1:";
const mentions={parse:[]};
const entries=[
 ["Aetherium","Aetherium","⚗️","Aetherium"],["Last Signal","Last Signal","📡","Last Signal"],
 ["Outer Reach","Outer Reach Online","🚀","Outer Reach"],["SunRain","SunRain","🌱","SunRain"],
 ["Tidelands","Tidelands","🌊","Tidelands"],["Dumpling Legends","Dumpling Legends","🏵️","Dumpling Legends"],
 ["Afterglow","Afterglow","📱","Afterglow"],["Tavern to Crown","Tavern to Crown","👑","Tavern to Crown"],
 ["Playtests","Playtests","🧪","Direct","Session de playtest"]
];
const norm=s=>String(s).normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const unique=(items,predicate)=>{const a=items.filter(predicate);if(a.length!==1)throw Error("Élément absent ou ambigu.");return a[0];};
const effective=(state,channel,member)=>{
 let value=BigInt(state.roles.find(r=>r.id===state.guildId).permissions);
 for(const id of member.roles){const r=state.roles.find(r=>r.id===id);if(!r)throw Error("Rôle inconnu.");value|=BigInt(r.permissions);}
 if(value&8n)return value;
 const rules=channel.permissionOverwrites;
 const apply=o=>{if(o)value=(value&~BigInt(o.deny))|BigInt(o.allow);};
 apply(rules.find(o=>o.type===0&&o.id===state.guildId));
 let allow=0n,deny=0n;
 for(const o of rules)if(o.type===0&&member.roles.includes(o.id)&&o.id!==state.guildId){allow|=BigInt(o.allow);deny|=BigInt(o.deny);}
 value=(value&~deny)|allow;apply(rules.find(o=>o.type===1&&o.id===member.user.id));return value;
};
export function panelContext(guild,app,roles,channels,bot){
 const state=snapshot(guild,roles,channels);
 if(bot?.user?.id!==app||bot.user.bot!==true||!Array.isArray(bot.roles)||!bot.roles.length||new Set(bot.roles).size!==bot.roles.length)throw Error("Identité du bot invalide.");
 const br=bot.roles.map(id=>unique(state.roles,r=>r.id===id));
 if(!br.some(r=>r.name==="Nocti"&&r.managed===true))throw Error("Rôle Nocti absent.");
 const base=br.reduce((v,r)=>v|BigInt(r.permissions),BigInt(state.roles.find(r=>r.id===guild).permissions));
 if((base&8n)||!(base&268435456n))throw Error("Droits du bot incompatibles.");
 const top=Math.max(...br.map(r=>r.position));
 const category=name=>unique(state.channels,c=>c.type===4&&norm(c.name)===norm(name));
 const community=category("Communauté");
 const welcome=unique(state.channels,c=>c.parentId===community.id&&c.type===0&&norm(c.name)==="accueil");
 const everyone={user:{id:guild},roles:[]};
 const w=effective(state,welcome,everyone),b=effective(state,welcome,bot);
 const required=1024n|2048n|16384n|65536n;
 if(!(w&1024n)||(w&2048n)||(b&required)!==required)throw Error("Le salon accueil doit rester public en lecture seule et accessible à Nocti.");
 const safeMask=311385246784n|2184302144n;
 const mapped=entries.map(([name,label,emoji,cat,voice])=>{
  const role=unique(state.roles,r=>r.name===name);
  if(role.id===guild||role.managed!==false||role.permissions!=="0"||role.position>=top)throw Error("Rôle non attribuable.");
  const parent=category(cat);
  const children=voice?[unique(state.channels,c=>c.type===2&&c.parentId===parent.id&&c.name===voice)]:state.channels.filter(c=>c.parentId===parent.id);
  if(children.length!==(voice?1:4))throw Error("Structure de jeu ou de vocal modifiée.");
  const permitted=new Set([parent.id,...children.map(c=>c.id)]);
  for(const c of state.channels){
   const o=c.permissionOverwrites.find(o=>o.type===0&&o.id===role.id);
   if(o&&(BigInt(o.allow)&~safeMask || (!permitted.has(c.id)&&BigInt(o.allow)!==0n)))throw Error("Droits supplémentaires sur un rôle libre-service.");
   if(!permitted.has(c.id)&&!roleCanView(state,c,guild)&&roleCanView(state,c,role.id))throw Error("Accès hors périmètre.");
  }
  if(children.some(c=>roleCanView(state,c,guild)||!roleCanView(state,c,role.id)))throw Error("Accès du rôle non conforme.");
  return {id:role.id,name,label,emoji};
 });
 return {welcome,mapped};
}
export function panelPayload(context){
 const buttons=context.mapped.map(r=>({type:2,style:2,label:r.label,emoji:{name:r.emoji},custom_id:ONBOARD_BUTTON+r.id}));
 return {embeds:[{title:"Bienvenue chez Noctiloom Studio",description:"Retrouvez les jeux qui vous intéressent et personnalisez les espaces visibles sur le serveur.\n\n**Choisissez vos univers**\nChaque bouton donne accès aux salons du jeu correspondant. Cliquez de nouveau pour retirer le rôle.\n\n**Participez à votre rythme**\nLe rôle communautaire Noctien / Noctienne est attribué via l’intégration Discord. Le bouton Playtests ouvre les sessions de test.\n\nVous pouvez revenir ici à tout moment. Les choix effectués dans l’intégration Discord peuvent aussi modifier vos rôles.",color:0x42c7d9}],components:[buttons.slice(0,4),buttons.slice(4,8),buttons.slice(8)].map(components=>({type:1,components})),allowed_mentions:mentions};
}
const reply=content=>Response.json({type:4,data:{content,flags:64,allowed_mentions:mentions}});
const isPanel=(m,app)=>m?.author?.id===app&&m?.components?.some(row=>row.components?.some(c=>c.custom_id?.startsWith(ONBOARD_BUTTON)));
export async function welcomeCommand(interaction,env,send,{app,guild,owner}){
 const publish=interaction.type===2&&interaction.data?.name==="nocti-onboarding"&&interaction.data.options?.length===1&&interaction.data.options[0]?.name==="panel"&&interaction.data.options[0]?.type===1;
 const click=interaction.type===3&&typeof interaction.data?.custom_id==="string"&&interaction.data.custom_id.startsWith(ONBOARD_BUTTON);
 if(interaction.application_id!==app||interaction.guild_id!==guild||(!publish&&!click)||!ID.test(interaction.id)||!env.DISCORD_BOT_TOKEN||typeof interaction.token!=="string"||!interaction.token)return reply("Interaction indisponible.");
 const memberId=interaction.member?.user?.id;
 if(!ID.test(memberId)||publish&&memberId!==owner||click&&(!isPanel(interaction.message,app)||interaction.member?.user?.bot===true||interaction.member?.pending===true))return reply("Action non autorisée. Terminez d’abord l’intégration et acceptez le règlement.");
 const opts=publish?(interaction.data.options[0].options??[]):[];
 if(opts.length>1||opts.some(o=>o.name!=="confirmer"||o.type!==5||typeof o.value!=="boolean"))return reply("Option invalide.");
 const confirmed=opts[0]?.value===true;
 const token=encodeURIComponent(interaction.token),original=API+"/webhooks/"+app+"/"+token+"/messages/@original";
 let ack;
 try{ack=await send(API+"/interactions/"+interaction.id+"/"+token+"/callback",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:5,data:{flags:64}}),signal:AbortSignal.timeout(1800)});}catch{return new Response(null,{status:202});}
 if(!ack.ok)return reply("Impossible d’ouvrir la réponse privée.");
 const finish=async content=>{const r=await send(original,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({content,allowed_mentions:mentions}),signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error("Réponse refusée.");};
 let attempted=false;
 try{
  const budget=discordBudget(send,{deadline:Date.now()+40000});
  const headers={authorization:"Bot "+env.DISCORD_BOT_TOKEN,"content-type":"application/json"};
  const request=(path,method="GET",body)=>budget.request(API+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)},5000,()=>{if(method!=="GET")attempted=true;});
  const get=async path=>{for(let i=0;i<3;i++){const r=await request(path);if(r.ok)return r.json();if(r.status!==429)break;}throw Error("Lecture Discord refusée.");};
  const root="/guilds/"+guild;
  const roles=await get(root+"/roles"),channels=await get(root+"/channels"),bot=await get(root+"/members/"+app);
  const ctx=panelContext(guild,app,roles,channels,bot);
  if(publish){
   if(!confirmed){await finish("**Panneau d’accueil prêt à publier**\nSalon : <#"+ctx.welcome.id+"> · 9 rôles facultatifs vérifiés.\n"+ctx.mapped.map(x=>x.emoji+" "+x.label).join(" · ")+"\nRelance la commande avec confirmer:True pour publier ou actualiser le panneau. Aucun réglage natif ni droit modifié.");}
   else{
    const path="/channels/"+ctx.welcome.id+"/messages";
    const recent=await get(path+"?limit=100");
    if(!Array.isArray(recent))throw Error("Historique invalide.");
    const panels=recent.filter(m=>isPanel(m,app));
    if(panels.length>1)throw Error("Plusieurs panneaux : vérification manuelle nécessaire.");
    const existing=panels[0];
    if(existing){
     if(!ID.test(existing.id)||existing.channel_id!==ctx.welcome.id)throw Error("Panneau invalide.");
     const expected=panelPayload(ctx);
     const r=await request(path+"/"+existing.id,"PATCH",expected);
     if(!r.ok)throw Error("Actualisation refusée.");
     const m=await r.json();
     const ids=msg=>msg.components?.flatMap(row=>row.components.map(c=>c.custom_id))??[];
     if(m.id!==existing.id||m.channel_id!==ctx.welcome.id||!isPanel(m,app)||JSON.stringify(ids(m))!==JSON.stringify(ids(expected)))throw Error("Actualisation non vérifiée.");
     await finish("Panneau actualisé : https://discord.com/channels/"+guild+"/"+ctx.welcome.id+"/"+m.id+" . Aucun réglage natif ni permission modifié.");
    }
    else{
     const r=await request(path,"POST",{...panelPayload(ctx),nonce:interaction.id,enforce_nonce:true});
     if(!r.ok)throw Error("Publication refusée.");
     const m=await r.json();if(!ID.test(m.id)||m.channel_id!==ctx.welcome.id||!isPanel(m,app))throw Error("Publication non vérifiée.");
     await finish("Panneau publié : https://discord.com/channels/"+guild+"/"+ctx.welcome.id+"/"+m.id+" . Aucun réglage natif ni permission modifié.");
    }
   }
  }else{
   if((interaction.channel_id??interaction.channel?.id)!==ctx.welcome.id||interaction.message?.channel_id!==ctx.welcome.id)throw Error("Panneau hors accueil.");
   const role=ctx.mapped.find(r=>r.id===interaction.data.custom_id.slice(ONBOARD_BUTTON.length));
   if(!role)throw Error("Rôle non autorisé.");
   const member=await get(root+"/members/"+memberId);
   if(member.user?.id!==memberId||member.user.bot===true||member.pending===true||!Array.isArray(member.roles))throw Error("Membre non admissible.");
   const remove=member.roles.includes(role.id);
   const r=await request(root+"/members/"+memberId+"/roles/"+role.id,remove?"DELETE":"PUT");
   if(!r.ok)throw Error("Modification du rôle refusée.");
   const after=await get(root+"/members/"+memberId);
   if(after.user?.id!==memberId||!Array.isArray(after.roles)||after.roles.includes(role.id)===remove)throw Error("Attribution non vérifiée.");
   await finish((remove?"Rôle retiré : ":"Rôle ajouté : ")+role.name+".");
  }
 }catch{try{await finish(attempted?"Discord n’a pas confirmé le résultat. Vérifie le salon ou tes rôles avant de réessayer.":"Action bloquée : vérifie les accès, la structure du serveur ou l’acceptation du règlement. Aucune écriture demandée.");}catch{}}
 return new Response(null,{status:202});
}
