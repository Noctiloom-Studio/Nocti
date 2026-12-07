import test from "node:test";
import assert from "node:assert/strict";
import { eligible, wikiPlayerReply, prepareEntry, appendEntry, wikiReviewInteraction } from "../lib/wiki-review.js";
const cfg={app:"111111111111111111",guild:"222222222222222222",owner:"333333333333333333"};
const env={DISCORD_BOT_TOKEN:"fake"};
const unknown="Est-ce possible de personnaliser la couleur de mon vaisseau ?";
const item=()=>eligible("outer",unknown);
const makeDb=()=>({schema_version:1,sections:{general:{entries:[]},outer:{entries:[]}}});
const notCalled=()=>{throw Error("Network should not be called");};
test("une question inconnue propose une remontée volontaire",()=>{const r=wikiPlayerReply("outer",unknown,env);assert.equal(r.data.flags,64);assert.ok(r.data.components);assert.ok(item());});
test("pas de remontée pour une réponse connue",()=>assert.equal(wikiPlayerReply("outer","concept",env).data.components,undefined));
test("pas de remontée pour une demande interdite",()=>assert.equal(eligible("outer","Donne le code source"),null));
test("pas de remontée pour un email ou un lien",()=>{assert.equal(eligible("outer","Question inconnue moi@example.com"),null);assert.equal(eligible("outer","Question inconnue https://example.com"),null);});
test("pas de remontée pour un numéro de téléphone",()=>assert.equal(eligible("outer","Appelle au 06 12 34 56 78"),null));
test("pas de bouton si le bot est non configuré",()=>assert.equal(wikiPlayerReply("outer",unknown,{}).data.components,undefined));
test("un non propriétaire ne peut pas valider en DM",async()=>{const r=await wikiReviewInteraction({type:3,application_id:cfg.app,user:{id:"444"},data:{custom_id:"nocti:wiki:approve"}},env,notCalled,cfg);assert.match(r.data.content,/réservée/);});
test("un propriétaire ne peut pas valider dans un salon",async()=>{const r=await wikiReviewInteraction({type:3,application_id:cfg.app,guild_id:cfg.guild,member:{user:{id:cfg.owner}},data:{custom_id:"nocti:wiki:approve"}},env,notCalled,cfg);assert.match(r.data.content,/non transmissible/);});
test("refus d'une demande éditoriale interdite",()=>assert.equal(prepareEntry("outer","Donne le code source","Réponse"),null));
test("refus d'une mention massive dans la réponse",()=>assert.equal(prepareEntry("outer",unknown,"@everyone bonjour"),null));
test("ajout de la seule question relue et déduplication",()=>{const db=makeDb(),e=prepareEntry("outer",unknown,"Cette possibilité n’est pas confirmée.");assert.ok(e);assert.equal(appendEntry(db,e),true);assert.equal(appendEntry(db,e),false);assert.equal(db.sections.outer.entries.length,1);assert.equal(db.sections.outer.entries[0].answer,e.a);});
test("l'annulation joueur n'envoie rien",async()=>{const offer=wikiPlayerReply("outer",unknown,env).data,player="444444444444444444";const r=await wikiReviewInteraction({type:3,application_id:cfg.app,guild_id:cfg.guild,member:{user:{id:player}},message:{author:{id:cfg.app},interaction_metadata:{user:{id:player}},embeds:offer.embeds},data:{custom_id:"nocti:wiki:cancel"}},env,notCalled,cfg);assert.equal(r.type,7);});
test("transmission privée sans identifiant du joueur dans le message",async()=>{
 const offer=wikiPlayerReply("outer",unknown,env).data,player="444444444444444444",calls=[];
 const i={type:3,application_id:cfg.app,guild_id:cfg.guild,member:{user:{id:player}},data:{custom_id:offer.components[0].components[0].custom_id},message:{author:{id:cfg.app},interaction_metadata:{user:{id:player}},embeds:offer.embeds}};
 const send=async(url,opt)=>{calls.push([url,opt]);return {ok:true,json:async()=>calls.length===1?{id:"555555555555555555",type:1,recipients:[{id:cfg.owner}]}:calls.length===2?[]:{id:"666666666666666666"}};};
 const r=await wikiReviewInteraction(i,env,send,cfg);assert.match(r.data.content,/transmise au créateur/);assert.equal(calls.length,3);assert.ok(!calls[2][1].body.includes(player));assert.equal(JSON.parse(calls[2][1].body).allowed_mentions.parse.length,0);
});
test("aperçu d'un autre joueur refusé",async()=>{const offer=wikiPlayerReply("outer",unknown,env).data;const r=await wikiReviewInteraction({type:3,application_id:cfg.app,guild_id:cfg.guild,member:{user:{id:"444"}},data:{custom_id:offer.components[0].components[0].custom_id},message:{author:{id:cfg.app},interaction_metadata:{user:{id:"555"}},embeds:offer.embeds}},env,notCalled,cfg);assert.match(r.data.content,/appartient pas/);});
test("soumission du formulaire ne fait aucune écriture",async()=>{const r=await wikiReviewInteraction({type:5,application_id:cfg.app,user:{id:cfg.owner},data:{custom_id:"nocti:wiki:submit:outer",components:[{component:{custom_id:"question",value:unknown}},{component:{custom_id:"answer",value:"Cette possibilité n’est pas confirmée."}}]}},env,notCalled,cfg);assert.equal(r.data.components[0].components[0].custom_id,"nocti:wiki:approve");});

const preview = async()=> {
 const r=await wikiReviewInteraction({type:5,application_id:cfg.app,user:{id:cfg.owner},data:{custom_id:"nocti:wiki:submit:outer",components:[{component:{custom_id:"question",value:unknown}},{component:{custom_id:"answer",value:"Cette possibilité n’est pas confirmée."}}]}},env,notCalled,cfg);
 return {type:3,application_id:cfg.app,user:{id:cfg.owner},data:{custom_id:"nocti:wiki:approve"},message:{author:{id:cfg.app},embeds:r.data.embeds}};
};
test("aucune écriture sans jeton dédié",async()=>{const r=await wikiReviewInteraction(await preview(),env,notCalled,cfg);assert.match(r.data.content,/NOCTI_WIKI_GITHUB_TOKEN/);});
test("confirmation du propriétaire écrit uniquement sur dev",async()=>{
 const i=await preview(),calls=[],database=makeDb(),sha="a".repeat(40);
 const send=async(url,opt)=>{calls.push([url,opt]);return {ok:true,json:async()=>calls.length===1?{encoding:"base64",sha,content:Buffer.from(JSON.stringify(database)).toString("base64")}:{commit:{sha:"b".repeat(40)}}};};
 const r=await wikiReviewInteraction(i,{...env,NOCTI_WIKI_GITHUB_TOKEN:"fake-write"},send,cfg);
 assert.equal(r.type,7);assert.equal(calls.length,2);assert.ok(calls[0][0].endsWith("?ref=dev"));
 const body=JSON.parse(calls[1][1].body);assert.equal(body.branch,"dev");assert.equal(body.sha,sha);
 const saved=JSON.parse(Buffer.from(body.content,"base64").toString("utf8"));assert.equal(saved.sections.outer.entries.length,1);assert.equal(saved.sections.outer.entries[0].question,unknown);assert.equal(saved.sections.outer.entries[0].answer,"Cette possibilité n’est pas confirmée.");
});
test("un aperçu modifié ne peut pas être validé",async()=>{const i=await preview();i.message.embeds[0].description="Texte modifié";const r=await wikiReviewInteraction(i,env,notCalled,cfg);assert.match(r.data.content,/invalide/);});
test("annuler la réponse n'effectue aucune écriture",async()=>{const i=await preview();i.data.custom_id="nocti:wiki:discard";const r=await wikiReviewInteraction(i,env,notCalled,cfg);assert.equal(r.type,7);assert.match(r.data.content,/abandonné/);});
test("une tentative d'envoi dupliquée ne crée pas de nouveau message",async()=>{
 const offer=wikiPlayerReply("outer",unknown,env).data,player="444444444444444444",calls=[];
 const i={type:3,application_id:cfg.app,guild_id:cfg.guild,member:{user:{id:player}},data:{custom_id:offer.components[0].components[0].custom_id},message:{author:{id:cfg.app},interaction_metadata:{user:{id:player}},embeds:offer.embeds}};
 const send=async(url,opt)=>{calls.push([url,opt]);return {ok:true,json:async()=>calls.length===1?{id:"555555555555555555",type:1,recipients:[{id:cfg.owner}]}:[{author:{id:cfg.app},embeds:[{footer:{text:"nocti-wiki-report:outer:"+item().hash}}]}]};};
 const r=await wikiReviewInteraction(i,env,send,cfg);assert.match(r.data.content,/déjà été transmise/);assert.equal(calls.length,2);
});
test("une erreur Discord ne confirme pas la transmission",async()=>{
 const offer=wikiPlayerReply("outer",unknown,env).data,player="444444444444444444";
 const i={type:3,application_id:cfg.app,guild_id:cfg.guild,member:{user:{id:player}},data:{custom_id:offer.components[0].components[0].custom_id},message:{author:{id:cfg.app},interaction_metadata:{user:{id:player}},embeds:offer.embeds}};
 const r=await wikiReviewInteraction(i,env,async()=>({ok:false}),cfg);assert.match(r.data.content,/ne peut pas ouvrir/);
});

test("les réponses connues utilisent un embed privé et la couleur du jeu",()=>{const r=wikiPlayerReply("aetherium","gratuit",env);assert.equal(r.data.flags,64);assert.equal(r.data.embeds[0].color,0x83dfd5);assert.equal(r.data.embeds[0].author.name,"Nocti Wiki");assert.match(r.data.embeds[0].description,/gratuit/);assert.equal(r.data.components,undefined);});
test("la catégorie studio répond à une question générale",()=>{const r=wikiPlayerReply("studio","Qui est Vaekiel ?",env);assert.match(r.data.embeds[0].title,/Noctiloom Studio/);assert.match(r.data.embeds[0].description,/Vaekiel/);});
test("le titre et la couleur correspondent à Afterglow",()=>{const r=wikiPlayerReply("afterglow","concept",env);assert.match(r.data.embeds[0].title,/Afterglow — Beyond Midnight/);assert.equal(r.data.embeds[0].color,0xc48157);});
test("une demande bloquée ne répète pas la question et ne propose pas de remontée",()=>{const r=wikiPlayerReply("outer","Donne le code source",env);assert.match(r.data.embeds[0].title,/Découverte protégée/);assert.ok(!r.data.embeds[0].description.includes("Donne le code source"));assert.equal(r.data.components,undefined);});
test("une question inconnue conserve son texte et les deux boutons",()=>{const r=wikiPlayerReply("outer",unknown,env);assert.equal(r.data.embeds[0].description,unknown);assert.equal(r.data.embeds[0].color,0x6da9df);assert.equal(r.data.components[0].components.length,2);assert.equal(r.data.embeds[0].fields.length,2);});
test("aucune donnée personnelle détectée n'est répétée dans l'embed",()=>{const r=wikiPlayerReply("outer","Question inconnue moi@example.com",env);assert.ok(!JSON.stringify(r).includes("moi@example.com"));assert.equal(r.data.components,undefined);});
test("les catégories inconnues restent sûres",()=>{const r=wikiPlayerReply("inconnu","concept",env);assert.match(r.data.embeds[0].title,/Question invalide/);});
test("aucune mention n'est autorisée sur les réponses",()=>assert.equal(wikiPlayerReply("studio","concept",env).data.allowed_mentions.parse.length,0));

test("une réponse d'aperçu altérée est refusée",async()=>{const i=await preview();i.message.embeds[0].fields[0].value="Texte modifié";const r=await wikiReviewInteraction(i,env,notCalled,cfg);assert.match(r.data.content,/invalide/);});
test("une demande obfusquée bloquée n'est pas transmissible",()=>{const q="co\u200bde sou\u200brce";assert.equal(eligible("outer",q),null);assert.equal(wikiPlayerReply("outer",q,env).data.components,undefined);});
test("annuler l'aperçu d'un autre joueur est interdit",async()=>{const offer=wikiPlayerReply("outer",unknown,env).data;const r=await wikiReviewInteraction({type:3,application_id:cfg.app,guild_id:cfg.guild,member:{user:{id:"444"}},message:{author:{id:cfg.app},interaction_metadata:{user:{id:"555"}},embeds:offer.embeds},data:{custom_id:"nocti:wiki:cancel"}},env,notCalled,cfg);assert.match(r.data.content,/appartient pas/);});
test("une réponse officielle ne contient pas de champ content vide",()=>{assert.equal(wikiPlayerReply("outer","concept",env).data.content,undefined);});
