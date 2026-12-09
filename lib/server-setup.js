import { readPlan, previewPlan, previewText, PlanError } from "./server-preview.js";
// Read-only administration inventory. Never persist server data in the repository.
const API = "https://discord.com/api/v10";
const ID = /^\d{17,20}$/;
const BITS = { admin: 8n, view: 1024n, manageRoles: 268435456n };
const expectedRoles = ["Fondateur","Modération","Assistant Noctiloom","Nocti","Noctien / Noctienne","Playtests","Aetherium","Afterglow","SunRain","Tidelands","Outer Reach","Tavern to Crown","Last Signal","Dumpling Legends"];
const games = expectedRoles.slice(6);
const normalize = value => String(value).normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const same = (a,b) => normalize(a) === normalize(b);
const mentions = {parse:[]};
const reply = content => Response.json({type:4,data:{content,flags:64,allowed_mentions:mentions}});
const decimal = x => typeof x === "string" && /^\d+$/.test(x);
const bit = (value, mask) => (BigInt(value) & mask) !== 0n;

export function snapshot(guild, roles, channels, now = new Date()) {
  if (!ID.test(guild) || !Array.isArray(roles) || !Array.isArray(channels) ||
      !roles.some(r => r.id === guild) ||
      roles.some(r => !ID.test(r.id) || typeof r.name !== "string" || !decimal(r.permissions) || !Number.isInteger(r.position)) ||
      channels.some(c => !ID.test(c.id) || c.guild_id !== guild || typeof c.name !== "string" || !Number.isInteger(c.type) ||
        !Array.isArray(c.permission_overwrites) || c.permission_overwrites.some(o => !ID.test(o.id) || ![0,1].includes(o.type) || !decimal(o.allow) || !decimal(o.deny)))) {
    throw Error("Inventaire Discord incomplet ou invalide.");
  }
  return {schemaVersion:1,kind:"permission-snapshot",guildId:guild,exportedAt:now.toISOString(),
    scope:"guild roles and guild channels; excludes threads, member assignments and messages",
    roles:roles.map(r=>({id:r.id,name:r.name,position:r.position,permissions:r.permissions,color:r.color,colors:r.colors,hoist:r.hoist,mentionable:r.mentionable,managed:r.managed})),
    channels:channels.map(c=>({id:c.id,name:c.name,type:c.type,position:c.position,parentId:c.parent_id??null,
      permissionOverwrites:c.permission_overwrites.map(o=>({id:o.id,type:o.type,allow:o.allow,deny:o.deny}))}))};
}

// Effective visibility for @everyone or a single role, not a member with multiple roles.
export function roleCanView(state, channel, roleId) {
  const everyone=state.roles.find(r=>r.id===state.guildId);
  const role=state.roles.find(r=>r.id===roleId);
  if (!everyone || !role) throw Error("Rôle absent");
  let value=BigInt(everyone.permissions)|BigInt(role.permissions);
  if (value & BITS.admin) return true;
  for (const id of [...new Set([everyone.id,role.id])]) {
    const o=channel.permissionOverwrites.find(o=>o.type===0&&o.id===id);
    if(o) value=(value & ~BigInt(o.deny)) | BigInt(o.allow);
  }
  return Boolean(value & BITS.view);
}

export function inspect(state) {
  const warnings=[];
  const findRole=name=>state.roles.filter(r=>same(r.name,name));
  const categories=state.channels.filter(c=>c.type===4);
  for(const name of expectedRoles) {
    const found=findRole(name);
    if(found.length!==1) warnings.push(found.length?"Rôle ambigu : "+name:"Rôle absent : "+name);
  }
  for(const name of [...games,"Communauté","Direct","Atelier"]) {
    const found=categories.filter(c=>same(c.name,name));
    if(found.length!==1) { warnings.push(found.length?"Catégorie ambiguë : "+name:"Catégorie absente : "+name); continue; }
    if(!games.includes(name)) continue;
    const target=findRole(name);
    for(const c of [found[0],...state.channels.filter(c=>c.parentId===found[0].id)]) {
      if(roleCanView(state,c,state.guildId)) warnings.push(name+" / "+c.name+" : visible par @everyone.");
      if(target.length===1&&!roleCanView(state,c,target[0].id)) warnings.push(name+" / "+c.name+" : invisible au rôle seul.");
    }
  }
  for(const r of state.roles) {
    if(!same(r.name,"Fondateur")&&bit(r.permissions,BITS.admin)) warnings.push("Administrateur à vérifier : "+r.name);
    if([...games,"Playtests","Noctien / Noctienne"].some(n=>same(n,r.name))&&BigInt(r.permissions)!==0n)
      warnings.push("Permissions générales à vérifier : "+r.name+" (libre-service).");
  }
  return {roles:state.roles.length,categories:categories.length,channels:state.channels.length-categories.length,warnings};
}
export function auditText(report) {
  const head="**Audit des permissions — lecture seule**\n"+report.roles+" rôles · "+report.categories+" catégories · "+report.channels+" salons (hors fils)\n"+report.warnings.length+" point(s) à vérifier.\n";
  const tail="\nAnalyse des rôles seuls, pas des droits cumulés des membres. Utilise /nocti-setup export pour le détail brut.";
  let result=head;
  for(const w of report.warnings) {
    const line="\n• "+w.replace(/[\x00-\x1f]/g," ");
    if(result.length+line.length+tail.length+40>1900){result+="\n… autres points dans le rapport joint.";break;}
    result+=line;
  }
  return result+tail;
}
export async function setupReadOnly(interaction, env, send, {app,guild,owner}) {
  if(interaction.application_id!==app||interaction.guild_id!==guild||interaction.member?.user?.id!==owner||
      interaction.type!==2||interaction.data?.name!=="nocti-setup") return reply("Commande réservée au propriétaire.");
  const options=interaction.data.options;
  const action=options?.[0]?.name;
  if(options?.length!==1||options[0].type!==1||!["audit","export","preview"].includes(action)) return reply("Sous-commande non reconnue.");
  if(!env.DISCORD_BOT_TOKEN) return reply("Nocti est en attente de configuration.");
  if(!ID.test(interaction.id)||typeof interaction.token!=="string"||!interaction.token) return reply("Interaction invalide.");
  const token=encodeURIComponent(interaction.token);
  const callback=API+"/interactions/"+interaction.id+"/"+token+"/callback";
  const original=API+"/webhooks/"+app+"/"+token+"/messages/@original";
  const jsonHeaders={"content-type":"application/json"};
  let ack;
  try {
    ack=await send(callback,{method:"POST",headers:jsonHeaders,body:JSON.stringify({type:5,data:{flags:64}}),signal:AbortSignal.timeout(1800)});
  } catch { return new Response(null,{status:202}); }
  if(!ack.ok) return reply("Impossible d’ouvrir la réponse privée.");
  const finish=async(content, file, filename)=>{
    const payload={content,allowed_mentions:mentions};
    let body,headers;
    if(file) {
      body=new FormData();
      payload.attachments=[{id:0,filename}];
      body.append("payload_json",JSON.stringify(payload));
      body.append("files[0]",new Blob([JSON.stringify(file,null,2)],{type:"application/json"}),filename);
    } else {body=JSON.stringify(payload);headers=jsonHeaders;}
    const r=await send(original,{method:"PATCH",headers,body,signal:AbortSignal.timeout(5000)});
    if(!r.ok) throw Error("Réponse Discord refusée.");
  };
  try {
    const plan=action==="preview"?await readPlan(interaction,send):null;
    const headers={authorization:"Bot "+env.DISCORD_BOT_TOKEN};
    const results=await Promise.all(["roles","channels"].map(path=>send(API+"/guilds/"+guild+"/"+path,{method:"GET",headers,signal:AbortSignal.timeout(5000)})));
    if(results.some(r=>!r.ok)) throw Error("Inventaire inaccessible.");
    const [roles,channels]=await Promise.all(results.map(r=>r.json()));
    const state=snapshot(guild,roles,channels);
    if(action==="export") await finish("**Export privé des permissions** · aucune modification effectuée. Conserve ce fichier hors du dépôt public.",state,"server-backup.json");
    else if(action==="preview"){const report=previewPlan(plan,state);await finish(previewText(report),report,"server-preview.json");}
    else {const report=inspect(state); await finish(auditText(report),report,"server-audit.json");}
  } catch(error) {
    try { await finish(error instanceof PlanError?error.message+" Aucun droit n’a été modifié.":"L’opération a échoué. Vérifie les accès de Nocti et réessaie. Aucun droit n’a été modifié."); } catch { /* Do not log interaction tokens or private server data. */ }
  }
  return new Response(null,{status:202});
}
