// Private, read-only preview. Never treats an uploaded plan as authorization to write.
const ID=/^\d{17,20}$/;
const UINT=/^(0|[1-9]\d{0,19})$/;
const LIMIT=1024*1024;
const validBits=x=>typeof x==="string"&&UINT.test(x)&&BigInt(x)<(1n<<64n);
const fail=message=>{throw new PlanError(message);};
export class PlanError extends Error {}
const assert=(condition,message)=>{if(!condition)fail(message);};
const key=o=>o.type+":"+o.id;
const canonical=entries=>JSON.stringify([...entries].sort((a,b)=>key(a).localeCompare(key(b))).map(({id,type,allow,deny})=>({id,type,allow,deny})));
const equal=(a,b)=>canonical(a)===canonical(b);
const mapById=(items,label)=>{
  assert(Array.isArray(items),label+" : liste absente.");
  const m=new Map();
  for(const item of items){
    assert(item&&typeof item.id==="string"&&ID.test(item.id)&&!m.has(item.id),label+" : identifiant invalide ou dupliqué.");
    m.set(item.id,item);
  }
  return m;
};
function validateOverwrites(entries,roles){
  assert(Array.isArray(entries)&&entries.length<=100,"Liste de permissions invalide.");
  const seen=new Set();
  for(const o of entries){
    assert(o&&typeof o.id==="string"&&ID.test(o.id)&&[0,1].includes(o.type)&&validBits(o.allow)&&validBits(o.deny),"Règle de permission invalide.");
    assert(!(BigInt(o.allow)&BigInt(o.deny)),"Une permission est à la fois autorisée et refusée.");
    assert(!seen.has(key(o)),"Règle de permission dupliquée.");
    assert(o.type===1||roles.has(o.id),"Rôle inconnu dans les permissions.");
    seen.add(key(o));
  }
}
function changedBits(before,after){
  return ((BigInt(before?.allow??"0")^BigInt(after?.allow??"0"))|(BigInt(before?.deny??"0")^BigInt(after?.deny??"0"))).toString();
}
function effective(state,channel,roleIds){
  const ids=new Set(roleIds);
  const everyone=state.roles.find(r=>r.id===state.guildId);
  let p=BigInt(everyone.permissions);
  for(const r of state.roles)if(ids.has(r.id))p|=BigInt(r.permissions);
  if(p&8n)return (1n<<64n)-1n;
  const e=channel.permissionOverwrites.find(o=>o.type===0&&o.id===state.guildId);
  if(e)p=(p&~BigInt(e.deny))|BigInt(e.allow);
  let a=0n,d=0n;
  for(const o of channel.permissionOverwrites)if(o.type===0&&o.id!==state.guildId&&ids.has(o.id)){a|=BigInt(o.allow);d|=BigInt(o.deny);}
  return (p&~d)|a;
}
export async function readPlan(interaction,send){
  const nested=interaction.data?.options?.[0]?.options;
  assert(Array.isArray(nested)&&nested.length===1&&nested[0].name==="fichier"&&nested[0].type===11,"Joins le fichier JSON dans le champ fichier.");
  const id=nested[0].value;
  const a=interaction.data?.resolved?.attachments?.[id];
  assert(typeof id==="string"&&ID.test(id)&&a?.id===id&&typeof a.filename==="string"&&/\.json$/i.test(a.filename)&&Number.isInteger(a.size)&&a.size>0&&a.size<=LIMIT,"Fichier JSON invalide (maximum 1 Mio).");
  let url;
  try{url=new URL(a.url);}catch{fail("Adresse de pièce jointe invalide.");}
  assert(url.protocol==="https:"&&["cdn.discordapp.com","media.discordapp.net"].includes(url.hostname)&&!url.username&&!url.password&&!url.port&&/^\/(?:attachments|ephemeral-attachments)\/\d+\/\d+\//.test(url.pathname),"Adresse de pièce jointe Discord refusée.");
  const r=await send(url.href,{method:"GET",redirect:"error",signal:AbortSignal.timeout(6000)});
  assert(r.ok&&r.body,"Impossible de lire la pièce jointe Discord.");
  const reader=r.body.getReader();
  const chunks=[];let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>LIMIT){await reader.cancel();fail("Fichier trop volumineux (maximum 1 Mio).");}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));}catch{fail("Le fichier ne contient pas un JSON UTF-8 valide.");}
}
export function previewPlan(plan,state){
  assert(plan?.schemaVersion===1&&plan.kind==="nocti-permission-plan-draft"&&plan.guildId===state.guildId,"Version, type de fichier ou serveur incompatible.");
  const roles=mapById(state.roles,"Rôles réels"), desiredRoles=mapById(plan.roles,"Rôles du fichier");
  const live=mapById(state.channels,"Salons réels"), desired=mapById(plan.channels,"Salons du fichier");
  const conflicts=[],warnings=[],changes=[],manual=[];
  for(const [id,r] of desiredRoles){
    assert(validBits(r.permissions)&&typeof r.name==="string"&&Number.isInteger(r.position),"Rôle du fichier invalide.");
    const actual=roles.get(id);
    if(!actual||["name","position","permissions","managed"].some(k=>actual[k]!==r[k]))conflicts.push("Rôle modifié ou absent : "+r.name);
  }
  for(const [id,r] of roles)if(!desiredRoles.has(id))conflicts.push("Nouveau rôle non couvert : "+r.name);
  const bot=state.roles.find(r=>r.name==="Nocti"&&r.managed);
  const future=[];
  for(const [id,c] of desired){
    assert(typeof c.name==="string"&&Number.isInteger(c.type)&&typeof c.profile==="string","Salon du fichier invalide.");
    validateOverwrites(c.before,desiredRoles);validateOverwrites(c.proposed,desiredRoles);
    assert(equal(c.before.filter(o=>o.type===1),c.proposed.filter(o=>o.type===1)),"Les permissions individuelles ne peuvent pas être modifiées.");
    const actual=live.get(id);
    if(!actual||["name","type","parentId"].some(k=>actual[k]!==c[k])||!equal(actual.permissionOverwrites,c.before)){
      conflicts.push("Salon modifié ou absent : "+c.name);continue;
    }
    const proposed={...actual,permissionOverwrites:c.proposed};
    future.push(proposed);
    const before=new Map(c.before.map(o=>[key(o),o])),after=new Map(c.proposed.map(o=>[key(o),o]));
    const rules=[];
    for(const k of new Set([...before.keys(),...after.keys()])){
      const b=before.get(k),a=after.get(k);
      if(b&&a&&equal([b],[a]))continue;
      const r=roles.get((a??b).id);
      const protectedRole=r&&bot&&r.position>=bot.position&&r.id!==bot.id;
      rules.push({roleId:(a??b).id,roleName:r?.name??"Membre",before:b??null,proposed:a??null,changedBits:changedBits(b,a),protectedRole:Boolean(protectedRole)});
    }
    if(rules.length)changes.push({id,name:c.name,type:c.type,parentId:c.parentId,profile:c.profile,rules});
    if(bot){
      const now=effective(state,actual,[bot.id]),next=effective(state,proposed,[bot.id]);
      if((now&1024n)===0n||(now&268435456n)===0n)warnings.push("Accès ou gestion des permissions de Nocti à vérifier : "+c.name);
      if((next&1024n)===0n||(next&268435456n)===0n)warnings.push("Risque de perte d’accès de Nocti : "+c.name);
    }
  }
  for(const [id,c] of live)if(!desired.has(id))conflicts.push("Nouveau salon non couvert : "+c.name);
  assert(Array.isArray(plan.manualGuildRoleChanges),"Liste des modifications manuelles absente.");
  const manualIds=new Set();
  for(const r of plan.manualGuildRoleChanges){
    assert(r&&roles.has(r.id)&&!manualIds.has(r.id)&&validBits(r.beforePermissions)&&validBits(r.proposedPermissions),"Modification de rôle invalide.");
    manualIds.add(r.id);
    assert(!(BigInt(r.proposedPermissions)&8n),"Attribution Administrateur interdite.");
    const actual=roles.get(r.id);
    if(actual.permissions!==r.beforePermissions||actual.name!==r.name)conflicts.push("Permissions générales modifiées : "+actual.name);
    manual.push({id:r.id,name:actual.name,beforePermissions:r.beforePermissions,proposedPermissions:r.proposedPermissions});
  }
  const futureState={...state,channels:future};
  const viewers=future.map(c=>({id:c.id,name:c.name,visibleToRoles:state.roles.filter(r=>(effective(futureState,c,[r.id])&1024n)!==0n).map(r=>r.name)}));
  if(!bot)warnings.push("Rôle géré de Nocti introuvable.");
  if(changes.some(c=>c.rules.some(r=>r.protectedRole)))warnings.push("Certaines règles concernent des rôles au-dessus de Nocti : intervention manuelle ou vérification Discord nécessaire.");
  warnings.push("Les changements de catégorie peuvent se propager aux salons synchronisés. Aucun ordre d’écriture n’est encore validé.");
  warnings.push("Intégration communautaire, membres, fils et permissions cumulées non vérifiés. Les droits listés sont ceux des rôles seuls, avant modifications générales manuelles.");
  return {schemaVersion:1,kind:"nocti-permission-preview",guildId:state.guildId,checkedAt:state.exportedAt,status:conflicts.length?"conflict":"review-only",conflicts,warnings,summary:{channels:live.size,changedChannels:changes.length,changedRules:changes.reduce((n,c)=>n+c.rules.length,0),manualRoleChanges:manual.length},changes,manualGuildRoleChanges:manual,visibilityByRole:viewers};
}
export function previewText(report){
  const s=report.summary;
  return "**Simulation privée des permissions**\n"+(report.conflicts.length?"⚠️ Conflits détectés : "+report.conflicts.length+". Réexporte le serveur avant de refaire le plan.":"Aucun conflit avec les permissions exportées.")+"\n"+
    s.changedChannels+" / "+s.channels+" catégories et salons concernés · "+s.changedRules+" règles à modifier · "+s.manualRoleChanges+" rôles à traiter manuellement.\n"+
    report.warnings.length+" point(s) de vigilance. Consulte le rapport joint.\n**Aucune modification effectuée.**";
}
