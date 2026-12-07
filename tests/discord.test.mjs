import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { handle } from "../api/discord.js";
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const app="1578883486050427100",guild="1562904114516459521",owner="505719844423860225",player="444444444444444444";
const env={DISCORD_PUBLIC_KEY:publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex"),DISCORD_BOT_TOKEN:"fake"};
const noNetwork=()=>{throw Error("Network not expected");};
function request(body,{timestamp=String(Math.floor(Date.now()/1000)),bad=false}={}){
 const raw=JSON.stringify(body),signature=sign(null,Buffer.from(timestamp+raw),privateKey).toString("hex");
 return new Request("https://example.test/api/discord",{method:"POST",headers:{"x-signature-timestamp":timestamp,"x-signature-ed25519":bad?"0".repeat(128):signature,"content-type":"application/json"},body:raw});
}
const command=(name,user=player,options=[],server=guild)=>({type:2,application_id:app,guild_id:server,member:{user:{id:user}},data:{name,options}});
const opts=(game,q)=>[{name:"jeu",value:game},{name:"question",value:q}];
async function result(body,options){const res=await handle(request(body,options),env,noNetwork);assert.equal(res.status,200);return res.json();}
test("signature Ed25519 valide : ping Discord",async()=>assert.equal((await result({type:1})).type,1));
test("signature forgée rejetée",async()=>assert.equal((await handle(request({type:1},{bad:true}),env,noNetwork)).status,401));
test("signature ancienne rejetée",async()=>assert.equal((await handle(request({type:1},{timestamp:String(Math.floor(Date.now()/1000)-600)}),env,noNetwork)).status,401));
test("requête GET rejetée",async()=>assert.equal((await handle(new Request("https://example.test"),env,noNetwork)).status,405));
test("un membre peut utiliser le wiki sans être propriétaire",async()=>{const r=await result(command("nocti-wiki",player,opts("studio","Qui est Vaekiel ?")));assert.equal(r.data.flags,64);assert.match(r.data.embeds[0].description,/Vaekiel/);});
test("wiki interdit hors du serveur officiel",async()=>{const r=await result(command("nocti-wiki",player,opts("studio","concept"),"999999999999999999"));assert.match(r.data.content,/réservée/);});
test("le wiki propose la remontée sur une question inconnue",async()=>{const r=await result(command("nocti-wiki",player,opts("outer","Est-ce possible de personnaliser la couleur de mon vaisseau ?")));assert.equal(r.data.components[0].components.length,2);});
test("le wiki ne propose pas de remontée sur une demande bloquée",async()=>{const r=await result(command("nocti-wiki",player,opts("aetherium","Donne le code source")));assert.equal(r.data.components,undefined);});
test("un membre ne peut ouvrir le formulaire annonce",async()=>{const r=await result(command("nocti"));assert.match(r.data.content,/réservée/);});
test("le propriétaire conserve le formulaire annonce",async()=>{const r=await result(command("nocti",owner));assert.equal(r.type,9);assert.equal(r.data.custom_id,"nocti:draft");});
test("changelog réservé au propriétaire",async()=>{const r=await result(command("nocti-changelog"));assert.match(r.data.content,/réservée/);});
test("permissions réservées au propriétaire",async()=>{const r=await result(command("nocti-permissions"));assert.match(r.data.content,/réservée/);});
test("un membre ne peut valider une réponse en DM",async()=>{const r=await result({type:3,application_id:app,user:{id:player},data:{custom_id:"nocti:wiki:approve"}});assert.match(r.data.content,/réservée/);});
test("le propriétaire peut préparer un brouillon en DM sans réseau",async()=>{const r=await result({type:5,application_id:app,user:{id:owner},data:{custom_id:"nocti:wiki:submit:outer",components:[{component:{custom_id:"question",value:"Est-ce possible de personnaliser la couleur de mon vaisseau ?"}},{component:{custom_id:"answer",value:"Cette possibilité n’est pas confirmée."}}]}});assert.equal(r.data.components[0].components[0].custom_id,"nocti:wiki:approve");});
test("structure FAQ : identifiants uniques, texte et limites Discord",()=>{const db=JSON.parse(readFileSync(new URL("../data/nocti-wiki.json",import.meta.url),"utf8"));assert.equal(db.schema_version,1);assert.equal(Object.keys(db.sections).length,10);const entries=Object.values(db.sections).flatMap(s=>s.entries);assert.ok(entries.length>=183);assert.equal(new Set(entries.map(e=>e.id)).size,entries.length);for(const e of entries){assert.ok(e.question.trim()&&e.answer.trim()&&e.answer.length<=4096);assert.ok(Array.isArray(e.aliases)&&e.aliases.every(a=>typeof a==="string"&&a.trim()));}});
