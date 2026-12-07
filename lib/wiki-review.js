// File d'attente privée dans Discord ; seuls les textes relus sont écrits sur dev.
import { createHash } from "node:crypto";
import { wikiSearch } from "./wiki.js";

const prefix = "nocti:wiki:";
const projects = Object.freeze({
  studio:["Noctiloom Studio",0x83dfd5],
  library:["Bibliothèque Noctiloom Studio",0x83dfd5],
  aetherium:["Aetherium",0x83dfd5],
  afterglow:["Afterglow — Beyond Midnight",0xc48157],
  outer:["Outer Reach Online",0x6da9df],
  dumpling:["Dumpling Legends",0xf0b77a],
  sunrain:["SunRain",0x9aca83],
  last:["Last Signal",0x9e9fe5],
  tavern:["Tavern to Crown",0xc89252],
  tidelands:["Tidelands",0x70b6be]
});
const categories = Object.freeze(Object.fromEntries(Object.entries(projects).map(([k,[name]])=>[k,name])));
const author = {name:"Nocti Wiki",icon_url:"https://avatars.githubusercontent.com/u/362256846?v=4"};
const wikiEmbed = (game,title,description,extra={}) => ({
  author, title:(Object.hasOwn(projects,game)?projects[game][0]+" · ":"")+title,
  color:Object.hasOwn(projects,game)?projects[game][1]:0x83dfd5,
  description,footer:{text:"Noctiloom Studio · Wiki officiel"},...extra
});
const reference = (kind,item) => "Nocti Wiki · Réf. "+ "nocti-wiki-"+kind+":"+item.game+":"+(kind==="preview"?previewDigest(item.game,item.q,item.a):item.hash);
function readReference(s) {
  if(typeof s!=="string")return null;
  const match=s.match(/^(?:Nocti Wiki · Réf\. )?nocti-wiki-(offer|report|preview):([a-z]+):([a-f0-9]{24})$/);
  return match?{kind:match[1],game:match[2],hash:match[3]}:null;
}
const githubUrl = "https://api.github.com/repos/Noctiloom-Studio/Nocti/contents/data/nocti-wiki.json";
const discordUrl = "https://discord.com/api/v10";
const noMentions = {parse:[]};
const snowflake = /^\d{17,20}$/;
const reply = (content,extra={}) => ({type:4,data:{...(content?{content}:{}),flags:64,allowed_mentions:noMentions,...extra}});
const update = content => ({type:7,data:{content,embeds:[],components:[],allowed_mentions:noMentions}});
const btn = (label,custom_id,style=2) => ({type:2,style,label,custom_id});
const row = (...components) => ({type:1,components});
const category = game => game==="general"?"studio":game;
const sectionKey = game => game==="studio"?"general":game;
const normalize = s => s.normalize("NFKC").replace(/[\p{Cf}\p{Cc}]/gu," ").replace(/\s+/g," ").trim();
const key = s => normalize(s).normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const digest = (game,q) => createHash("sha256").update(game+"\n"+key(q)).digest("hex").slice(0,24);
const previewDigest = (game,q,a) => createHash("sha256").update(JSON.stringify([game,q,a])).digest("hex").slice(0,24);
const personal = s => /@|https?:|www\.|discord\.gg|(?:\d[\s().+-]*){7,}|<[^>]+>|\b(?:mon (?:nom|adresse|email|telephone|numero|mot de passe)|je m appelle|my (?:name|email|address))\b/i.test(key(s)) || /@|https?:|www\.|discord\.gg|<[^>]+>/.test(s);
export function eligible(game,question) {
  game=category(game);
  if(!Object.hasOwn(categories,game)||typeof question!=="string"||question.length>300)return null;
  const q=normalize(question);
  if(q.length<5||personal(question)||personal(q)||wikiSearch(game,question).status!=="unknown"||wikiSearch(game,q).status!=="unknown")return null;
  return {game,q,hash:digest(game,q)};
}
export function wikiPlayerReply(game,question,env={}) {
  game=category(game);
  const result=wikiSearch(game,question);
  const titles={matched:"Réponse",unknown:"Question sans réponse",ambiguous:"Précision nécessaire",blocked:"Découverte protégée",invalid:"Question invalide"};
  const item=result.status==="unknown"&&env.DISCORD_BOT_TOKEN&&eligible(game,question);
  if(!item)return reply("",{embeds:[wikiEmbed(game,titles[result.status]??"Réponse",result.answer)]});
  return reply("",{
    embeds:[wikiEmbed(game,"Question sans réponse",item.q,{
      fields:[{name:"Réponse de Nocti",value:result.answer},{name:"Aider à enrichir le wiki",value:"Tu peux transmettre cette question au créateur, sans ton pseudo ni ton identifiant. Ne partage aucune donnée personnelle."}],
      footer:{text:reference("offer",item)}
    })],
    components:[row(btn("Transmettre la question",prefix+"send:"+item.game+":"+item.hash,1),btn("Ne pas transmettre",prefix+"cancel",2))]
  });
}
function itemFromMessage(i,kind,app) {
  const m=i.message,e=m?.embeds?.[0];
  if(m?.author?.id!==app||typeof e?.footer?.text!=="string")return null;
  const ref=readReference(e.footer.text);
  if(!ref||ref.kind!==kind||!Object.hasOwn(categories,ref.game))return null;
  const {game,hash}=ref;
  const q=e.description;
  if(typeof q!=="string"||q.length>300)return null;
  const answer=e.fields?.[0]?.value;
  if(kind==="preview"?(typeof answer!=="string"||previewDigest(game,q,answer)!==hash):digest(game,q)!==hash)return null;
  return {game,q,hash,answer};
}
const discordHeaders = token => ({authorization:"Bot "+token,"content-type":"application/json"});
async function sendReport(item,env,send,owner,app) {
  if(!env.DISCORD_BOT_TOKEN)return "Le service de remontée n’est pas configuré.";
  const headers=discordHeaders(env.DISCORD_BOT_TOKEN),signal=AbortSignal.timeout(2200);
  try{
    const dm=await send(discordUrl+"/users/@me/channels",{method:"POST",headers,signal,body:JSON.stringify({recipient_id:owner})});
    if(!dm.ok)return "Nocti ne peut pas ouvrir les messages privés du créateur.";
    const channel=await dm.json();
    if(!snowflake.test(channel.id)||channel.type!==1||!channel.recipients?.some(x=>x.id===owner))return "Destination privée non vérifiée.";
    const history=await send(discordUrl+"/channels/"+channel.id+"/messages?limit=50",{headers,signal});
    if(!history.ok)return "La remontée privée est temporairement indisponible.";
    const messages=await history.json();
    if(!Array.isArray(messages))return "La remontée privée est temporairement indisponible.";
    const reports=messages.filter(m=>m.author?.id===app&&m.embeds?.some(e=>readReference(e.footer?.text)?.kind==="report"));
    if(reports.some(m=>m.embeds.some(e=>{const ref=readReference(e.footer?.text);return ref?.kind==="report"&&ref.game===item.game&&ref.hash===item.hash;})))return "Cette question a déjà été transmise récemment. Merci !";
    if(reports.filter(m=>Date.now()-Date.parse(m.timestamp)<600000).length>=8)return "Trop de questions ont été transmises récemment. Réessaie plus tard.";
    const response=await send(discordUrl+"/channels/"+channel.id+"/messages",{method:"POST",headers,signal,body:JSON.stringify({
      content:"Nouvelle question du wiki, transmise volontairement. Vérifie le texte avant toute publication.",
      embeds:[wikiEmbed(item.game,"Nouvelle question",item.q,{footer:{text:reference("report",item)}})],
      components:[row(btn("Rédiger une réponse",prefix+"draft",1),btn("Ignorer",prefix+"ignore",2))],
      allowed_mentions:noMentions,nonce:item.hash,enforce_nonce:true
    })});
    return response.ok?"Ta question a été transmise au créateur. Merci !":"Discord n’a pas confirmé la transmission.";
  }catch{return "Discord n’a pas confirmé la transmission. Tu peux réessayer plus tard.";}
}
function modal(item) {
  return {type:9,data:{custom_id:prefix+"submit:"+item.game,title:"Nouvelle réponse publique",components:[
    {type:18,label:"Question à ajouter au wiki",component:{type:4,custom_id:"question",style:1,required:true,max_length:300,value:item.q}},
    {type:18,label:"Réponse officielle (sans spoiler)",component:{type:4,custom_id:"answer",style:2,required:true,max_length:1000}}
  ]}};
}
export function prepareEntry(game,q,a) {
  game=category(game);
  if(!Object.hasOwn(categories,game)||typeof q!=="string"||typeof a!=="string"||q.length>300||a.length>1000)return null;
  q=normalize(q);a=a.trim();
  if(q.length<5||a.length<3||personal(q)||wikiSearch(game,q).status==="blocked"||/@(?:everyone|here)|<@|[\p{Cf}]|(?:[\w.+-]+@[\w.-]+\.[a-z]{2,})/iu.test(a))return null;
  return {game,q,a,hash:digest(game,q)};
}
export function appendEntry(db,item) {
  const section=db?.sections?.[sectionKey(item.game)];
  if(db?.schema_version!==1||!Array.isArray(section?.entries)||!Array.isArray(db.sections.general?.entries))throw Error("FAQ invalide");
  const existing=[...section.entries,...(item.game==="studio"?[]:db.sections.general.entries)];
  if(existing.some(e=>[e.question,...e.aliases].some(s=>key(s)===key(item.q))))return false;
  const id=sectionKey(item.game)+".supervised."+item.hash;
  if(Object.values(db.sections).some(s=>s.entries.some(e=>e.id===id)))return false;
  section.entries.push({id,question:item.q,aliases:[],answer:item.a});
  db.updated=new Date().toISOString().slice(0,10);
  return true;
}
async function approve(item,env,send) {
  const token=env.NOCTI_WIKI_GITHUB_TOKEN;
  if(!token)return "L’ajout sur dev est désactivé : configure NOCTI_WIKI_GITHUB_TOKEN. Ton aperçu reste disponible.";
  const signal=AbortSignal.timeout(2200),headers={authorization:"Bearer "+token,accept:"application/vnd.github+json","content-type":"application/json","X-GitHub-Api-Version":"2022-11-28"};
  try{
    const current=await send(githubUrl+"?ref=dev",{headers,signal});
    if(!current.ok)return "Impossible de lire la FAQ sur dev. Aucun ajout confirmé.";
    const file=await current.json();
    if(file.encoding!=="base64"||!/^[a-f0-9]{40}$/.test(file.sha??""))return "Format GitHub inattendu. Aucun ajout confirmé.";
    const db=JSON.parse(Buffer.from(file.content,"base64").toString("utf8"));
    if(!appendEntry(db,item))return "Cette question existe déjà dans la FAQ sur dev. Aucun doublon ajouté.";
    const result=await send(githubUrl,{method:"PUT",headers,signal,body:JSON.stringify({
      message:"docs: ajout d’une réponse wiki validée",branch:"dev",sha:file.sha,
      content:Buffer.from(JSON.stringify(db,null,2)+"\n","utf8").toString("base64")
    })});
    if(!result.ok)return result.status===409?"La FAQ a changé entre-temps. Réessaie depuis l’aperçu.":"GitHub a refusé l’ajout. Aucun ajout confirmé.";
    const saved=await result.json(),sha=saved.commit?.sha;
    if(!/^[a-f0-9]{40}$/.test(sha??""))return "GitHub a répondu sans référence de commit. Vérifie dev avant de réessayer.";
    return {ok:true,text:"Réponse ajoutée sur dev. Elle ne sera publique dans le bot qu’après validation, fusion et déploiement.\nhttps://github.com/Noctiloom-Studio/Nocti/commit/"+sha};
  }catch{return "GitHub n’a pas confirmé l’ajout. Vérifie dev avant de réessayer.";}
}
export async function wikiReviewInteraction(i,env,send,{app,guild,owner}) {
  const id=i.data?.custom_id;
  if(typeof id!=="string"||!id.startsWith(prefix))return null;
  if(i.application_id!==app)return reply("Action non autorisée.");
  if(i.type===3&&i.guild_id===guild){
    if(id===prefix+"cancel"){
      const initiator=i.message?.interaction_metadata?.user?.id??i.message?.interaction?.user?.id;
      if(!initiator||initiator!==i.member?.user?.id||!itemFromMessage(i,"offer",app))return reply("Cet aperçu ne t’appartient pas.");
      return update("Question non transmise.");
    }
    const item=itemFromMessage(i,"offer",app);
    if(!item||id!==prefix+"send:"+item.game+":"+item.hash||!eligible(item.game,item.q))return reply("Question non transmissible. Relance /nocti-wiki.");
    // Un aperçu éphémère ne peut être confirmé que par son demandeur.
    const initiator=i.message?.interaction_metadata?.user?.id??i.message?.interaction?.user?.id;
    if(!initiator||initiator!==i.member?.user?.id)return reply("Cet aperçu ne t’appartient pas.");
    const message=await sendReport(item,env,send,owner,app);
    return update(message);
  }
  // Les actions éditoriales ne sont possibles que dans les DM du propriétaire.
  if(i.guild_id||i.user?.id!==owner)return reply("Action réservée au créateur dans ses messages privés.");
  if(i.type===3&&[prefix+"draft",prefix+"ignore"].includes(id)){
    const item=itemFromMessage(i,"report",app);
    if(!item)return reply("Question invalide.");
    return id===prefix+"ignore"?update("Question ignorée. Aucun ajout au wiki."):modal(item);
  }
  if(i.type===5&&id.startsWith(prefix+"submit:")){
    const fields=Object.fromEntries((i.data.components??[]).flatMap(x=>x.component?[x.component]:(x.components??[])).map(x=>[x.custom_id,x.value]));
    const item=prepareEntry(id.slice((prefix+"submit:").length),fields.question,fields.answer);
    if(!item)return reply("Vérifie la question et la réponse : elles doivent être publiques, sans données personnelles ni demandes interdites.");
    return reply("Relis la question et la réponse. Valider les inscrira uniquement sur dev.",{
      embeds:[wikiEmbed(item.game,"Réponse à valider",item.q,{fields:[{name:"Réponse publique",value:item.a}],footer:{text:reference("preview",item)}})],
      components:[row(btn("Valider sur dev",prefix+"approve",3),btn("Annuler",prefix+"discard",2))]
    });
  }
  if(i.type===3&&[prefix+"approve",prefix+"discard"].includes(id)){
    const source=itemFromMessage(i,"preview",app);
    const item=source&&prepareEntry(source.game,source.q,source.answer);
    if(!item)return reply("Aperçu invalide.");
    if(id===prefix+"discard")return update("Brouillon abandonné. Aucun ajout au wiki.");
    const result=await approve(item,env,send);
    return typeof result==="string"?reply(result):update(result.text);
  }
  return reply("Action inconnue.");
}
