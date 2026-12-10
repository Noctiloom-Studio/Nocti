// Local simulation only. No payload produced here is an authorization to write.
const ID=/^\d{17,20}$/;
const uniqueIds=a=>Array.isArray(a)&&a.every(x=>typeof x==="string"&&ID.test(x))&&new Set(a).size===a.length;
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const sorted=a=>[...a].sort((a,b)=>String(a.id).localeCompare(String(b.id)));
const assert=(ok,message)=>{if(!ok)throw Error(message);};
const config=o=>({enabled:o.enabled,mode:o.mode,default_channel_ids:[...o.default_channel_ids].sort(),prompts:o.prompts.map(p=>({
 id:p.id,title:p.title,type:p.type,single_select:p.single_select,required:p.required,in_onboarding:p.in_onboarding,
 options:p.options.map(o=>({id:o.id,title:o.title,description:o.description??"",emoji:o.emoji??null,role_ids:[...o.role_ids].sort(),channel_ids:[...o.channel_ids].sort()}))
}))});
const roleRows=s=>sorted(s.roles.map(r=>({id:r.id,name:r.name,permissions:r.permissions,position:r.position,managed:r.managed})));
const channelRows=s=>sorted(s.channels.map(c=>({id:c.id,name:c.name,type:c.type,parentId:c.parentId,permissionOverwrites:[...c.permissionOverwrites].sort((a,b)=>a.type-b.type||a.id.localeCompare(b.id))})));
const names=["Aetherium","Last Signal","Outer Reach","SunRain","Tidelands","Dumpling Legends","Afterglow","Tavern to Crown","Noctien / Noctienne","Playtests"];
const safeguards=["preserveV7","noChannelOrRoleCreation","noPermissionChanges","noDisableOnboardingForTesting","noMemberRoleMigrationWithoutReview","requireOwnerConfirmation","requireFreshSnapshot","requireRestorationFeasibilityReview"];
const short=(s,max)=>typeof s==="string"&&s.trim().length>0&&s.length<=max;
export function previewOnboarding(plan,backup,state,audit){
 assert(plan?.schemaVersion===1&&plan.kind==="nocti-onboarding-design-draft"&&plan.status==="review-only-not-importable"&&plan.guildId===state.guildId,"Proposition ou serveur incompatible.");
 assert(safeguards.every(k=>plan.constraints?.[k]===true),"Contraintes de sécurité absentes.");
 assert(backup?.schemaVersion===1&&backup.kind==="nocti-onboarding-backup"&&backup.guildId===state.guildId&&backup.exportedAt===plan.sourceExportedAt,"Sauvegarde source incompatible.");
 assert(Array.isArray(backup.roles)&&Array.isArray(backup.channels)&&uniqueIds(backup.botRoleIds)&&backup.onboarding?.guild_id===state.guildId,"Sauvegarde invalide.");
 const conflicts=[],blockers=[],warnings=[];
 if(!equal(roleRows(backup),roleRows(state)))conflicts.push("Les rôles ont changé depuis la sauvegarde.");
 if(!equal(channelRows(backup),channelRows(state)))conflicts.push("Les salons ou leurs permissions ont changé depuis la sauvegarde.");
 if(!equal([...backup.botRoleIds].sort(),[...state.botRoleIds].sort()))conflicts.push("Les rôles du bot ont changé.");
 if(!equal(config(backup.onboarding),config(state.onboarding)))conflicts.push("L’intégration native a changé depuis la sauvegarde.");
 if(!equal([...backup.guild.features].sort(),[...state.guild.features].sort())||backup.guild.rulesChannelId!==state.guild.rulesChannelId||backup.guild.publicUpdatesChannelId!==state.guild.publicUpdatesChannelId)conflicts.push("Les paramètres communautaires ont changé.");
 const c=plan.nativeCandidate;
 assert(c?.enabled===true&&c.mode===1&&uniqueIds(c.default_channel_ids)&&c.default_channel_ids.length>0&&c.default_channel_ids.length<=100&&Array.isArray(c.prompts)&&c.prompts.length===2,"Parcours attendu : deux questions et mode avancé actif.");
 const byChannel=new Map(audit.inventory.map(x=>[x.id,x]));
 const byRole=new Map(audit.candidates.filter(x=>x.assignable).map(x=>[x.id,x]));
 const allPublic=audit.inventory.filter(x=>x.publicVisible).map(x=>x.id).sort();
 if(!equal([...c.default_channel_ids].sort(),allPublic))blockers.push("Les salons par défaut ne correspondent pas aux salons publics actuels.");
 if(c.default_channel_ids.some(id=>!byChannel.get(id)?.publicVisible))blockers.push("Salon par défaut absent ou non public.");
 const roleIds=new Set(),promptIds=new Set(),optionIds=new Set(),associations=[],proposedChannels=new Set(c.default_channel_ids);
 for(const [index,p] of c.prompts.entries()){
  assert(short(p.title,100)&&p.type===0&&p.single_select===false&&p.required===false&&p.in_onboarding===true&&Array.isArray(p.options)&&p.options.length===(index===0?8:2),"Question invalide : deux questions facultatives à choix multiples sont attendues.");
  const old=p.existingPromptId==null?null:state.onboarding.prompts.find(x=>x.id===p.existingPromptId);
  if(p.existingPromptId!=null){
   assert(typeof p.existingPromptId==="string"&&ID.test(p.existingPromptId)&&!promptIds.has(p.existingPromptId),"Identifiant de question réutilisé ou invalide.");
   promptIds.add(p.existingPromptId);if(!old)conflicts.push("Question existante introuvable : "+p.existingPromptId);
  }
  for(const o of p.options){
   assert(short(o.title,100)&&short(o.description,100)&&short(o.emoji,32)&&uniqueIds(o.role_ids)&&o.role_ids.length===1&&uniqueIds(o.channel_ids)&&o.channel_ids.length===(index===0?4:1),"Réponse invalide : un seul rôle et les salons associés sont attendus.");
   const id=o.role_ids[0],r=byRole.get(id);
   if(roleIds.has(id))blockers.push("Rôle proposé plusieurs fois : "+id);
   roleIds.add(id);
   if(!r||!names.slice(index===0?0:8,index===0?8:10).includes(r.name))blockers.push("Rôle non autorisé pour cette question : "+id);
   const entitled=audit.inventory.filter(x=>!x.publicVisible&&x.accessibleWithRoles.includes(id)).map(x=>x.id).sort();
   if(!equal([...o.channel_ids].sort(),entitled))blockers.push("Salons incompatibles avec les droits du rôle : "+(r?.name??id));
   for(const cid of o.channel_ids){proposedChannels.add(cid);if(!byChannel.has(cid))blockers.push("Salon absent ou catégorie interdite dans la proposition : "+cid);}
   if(o.existingOptionId!=null){
    assert(typeof o.existingOptionId==="string"&&ID.test(o.existingOptionId)&&!optionIds.has(o.existingOptionId),"Identifiant de réponse réutilisé ou invalide.");
    optionIds.add(o.existingOptionId);
    const previous=old?.options.find(x=>x.id===o.existingOptionId);
    if(!previous||!equal(previous.role_ids,o.role_ids))conflicts.push("Réponse existante introuvable ou attribution modifiée : "+o.existingOptionId);
   }
   associations.push({title:o.title,roleId:id,roleName:r?.name??null,channelIds:o.channel_ids,channels:o.channel_ids.map(id=>byChannel.get(id)?.name??null),existingOptionId:o.existingOptionId??null});
  }
 }
 if(roleIds.size!==10||names.some(n=>!associations.some(a=>a.roleName===n)))blockers.push("Les dix rôles libre-service ne sont pas couverts exactement.");
 if(!audit.communityEnabled||!audit.botPermissions.manageGuild||!audit.botPermissions.manageRoles||audit.botPermissions.administrator)blockers.push("Droits du bot ou mode Communauté incompatibles.");
 if(!state.onboarding.enabled)conflicts.push("Le parcours natif n’est plus actif ; aucune activation présumée.");
 const selected=[...proposedChannels].filter(id=>byChannel.has(id));
 const thresholds={selected:selected.length,publicVisible:selected.filter(id=>byChannel.get(id).publicVisible).length,publicWritable:selected.filter(id=>byChannel.get(id).publicWritable).length};
 const thresholdMet=thresholds.selected>=7&&thresholds.publicWritable>=5;
 if(!thresholdMet)blockers.push("Seuil local non atteint : au moins 7 salons comptabilisés et 5 salons publics en écriture. Ne pas modifier le parcours natif pour tester.");
 const removedPrompts=state.onboarding.prompts.filter(p=>!promptIds.has(p.id)).map(p=>({id:p.id,title:p.title}));
 const removedOptions=state.onboarding.prompts.flatMap(p=>p.options.filter(o=>!optionIds.has(o.id)).map(o=>({promptId:p.id,id:o.id,title:o.title,roleIds:o.role_ids})));
 if(removedPrompts.length||removedOptions.length)warnings.push("Suppression de questions/réponses : impact sur les choix des membres et les rôles existants à examiner.");
 warnings.push("La sauvegarde source est comparée à l’état réel sur les champs de configuration ; son SHA-256 de fichier brut n’est pas authentifié.");
 warnings.push("La restauration native et la conservation des attributions des membres ne sont pas validées. Aucun ticket d’écriture n’est émis.");
 return {schemaVersion:1,kind:"nocti-onboarding-preview",guildId:state.guildId,checkedAt:state.exportedAt,status:conflicts.length?"conflict":blockers.length?"blocked":"review-only",writeAuthorized:false,
 sourceExportedAt:backup.exportedAt,baselineMatches:conflicts.length===0,current:{enabled:state.onboarding.enabled,mode:state.onboarding.mode,belowRequirements:state.onboarding.below_requirements??null,prompts:state.onboarding.prompts.length,options:state.onboarding.prompts.reduce((n,p)=>n+p.options.length,0),thresholds:state.onboarding.mode===1?audit.advanced:audit.standard},
 proposed:{enabled:true,mode:1,prompts:2,options:associations.length,defaultChannelIds:c.default_channel_ids,thresholds,thresholdMet,associations},
 migration:{removedPrompts,removedOptions,memberAssignmentsChecked:false,restorationVerified:false},conflicts,blockers,warnings,limitations:audit.limitations};
}
