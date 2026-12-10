import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {handle} from "../api/discord.js";
import {publicImageUrl,readSelection,downloadImages,previewSelection,imageEmbeds} from "../lib/announcement-images.js";
const app="1578883486050427100",guild="1562904114516459521",owner="505719844423860225",channel="222222222222222222",id="333333333333333333",fileId="444444444444444444";
const {privateKey,publicKey}=generateKeyPairSync("ed25519");
const env={DISCORD_PUBLIC_KEY:publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex"),DISCORD_BOT_TOKEN:"fake"};
const base={application_id:app,guild_id:guild,member:{user:{id:owner}},id,token:"test-token"};
const noNetwork=()=>{throw Error("Network not expected");};
async function call(interaction,send=noNetwork){
  const raw=JSON.stringify({...base,...interaction}),timestamp=String(Math.floor(Date.now()/1000));
  const signature=sign(null,Buffer.from(timestamp+raw),privateKey).toString("hex");
  return handle(new Request("https://example.test/api/discord",{method:"POST",headers:{"x-signature-timestamp":timestamp,"x-signature-ed25519":signature},body:raw}),env,send);
}
const field=(custom_id,props)=>({component:{custom_id,...props}});
const publishId="nocti:publish:"+channel+":outer";
const original={id,author:{id:app},content:"Aperçu privé",embeds:[{title:"Titre",description:"Texte",color:123}],components:[{type:1,components:[{type:2,style:3,custom_id:publishId,label:"Publier"}]}]};
const image="https://raw.githubusercontent.com/Noctiloom-Studio/Outer-Reach/main/image.png";
const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
const attachment={id:fileId,filename:"image.png",content_type:"image/png",size:png.length,url:"https://cdn.discordapp.com/ephemeral-attachments/"+channel+"/"+fileId+"/image.png?ex=123"};
const selection=(urls="",files=[])=>({custom_id:"nocti:images:submit",components:[field("urls",{value:urls}),field("files",{values:files})],resolved:{attachments:{[fileId]:attachment}}});
test("HTTPS public et conversion GitHub, aucun téléchargement arbitraire",()=>{
  assert.equal(publicImageUrl("https://github.com/Noctiloom-Studio/Outer-Reach/blob/main/image.png"),image);
  for(const u of ["http://example.org/a.png","https://127.0.0.1/a.png","https://user@example.org/a.png","https://example.org/a.svg","https://cdn.discordapp.com/a.png"]) assert.throws(()=>publicImageUrl(u));
  assert.throws(()=>readSelection(selection([1,2,3,4,5].map(i=>"https://example.org/"+i+".png").join("\n"))));
});
test("sélection des pièces jointes Discord, taille et signature",async()=>{
  const selected=readSelection(selection(image,[fileId]));
  const files=await downloadImages(selected.attachments,async(url,init)=>{assert.equal(url,attachment.url);assert.equal(init.redirect,"error");assert.equal(init.headers,undefined);return new Response(png);});
  assert.equal(files[0].filename,"nocti-image-1.png");
  await assert.rejects(()=>downloadImages([attachment],async()=>new Response(Buffer.alloc(png.length))));
  assert.throws(()=>readSelection({...selection("",[fileId]),resolved:{attachments:{[fileId]:{...attachment,size:9*1024*1024}}}}));
});
test("formulaire annonce et changelog conservent le bouton illustrations et les champs",async()=>{
  for(const custom_id of ["nocti:draft","nocti:changelog:"+channel+":outer:"+"a".repeat(40)]){
    const r=await (await call({type:5,data:{custom_id,components:[field("project",{values:["outer"]}),field("category",{values:["dev"]}),field("channel",{values:[channel]}),field("headline",{value:"Titre"}),field("body",{value:"Texte"})]}})).json();
    assert.equal(r.data.flags,64);
    assert.ok(r.data.components.flatMap(r=>r.components).some(c=>c.custom_id==="nocti:images"));
  }
  const r=await (await call({type:3,message:original,data:{custom_id:"nocti:images"}})).json();
  assert.equal(r.type,9);
  assert.equal(r.data.components[0].component.max_values,4);
  const denied=await (await call({type:3,member:{user:{id:fileId}},message:original,data:{custom_id:"nocti:images"}})).json();
  assert.match(denied.data.content,/réservée/);
});
test("URL publique, retrait et publication sans réseau de téléchargement",async()=>{
  const r=await (await call({type:5,message:original,data:selection(image)})).json();
  assert.equal(r.type,7);
  assert.equal(r.data.embeds[0].image.url,image);
  assert.equal(r.data.embeds[0].description,"Texte");
  const source={...original,...r.data};
  const removed=await (await call({type:5,message:source,data:selection()})).json();
  assert.equal(removed.data.embeds[0].image,undefined);
  assert.deepEqual(removed.data.attachments,[]);
  const published=await (await call({type:3,message:source,data:{custom_id:publishId}},async(url,init)=>{
    assert.match(url,/channels\/\d+\/messages$/);
    const payload=JSON.parse(init.body);
    assert.equal(payload.embeds[0].image.url,image);
    assert.deepEqual(payload.allowed_mentions,{parse:[]});
    return Response.json({id});
  })).json();
  assert.equal(published.type,7);
});
test("transfert multipart dans l’aperçu puis nouvelle pièce jointe dans le salon",async()=>{
  let staged;
  const r=await call({type:5,message:original,data:selection(image,[fileId])},async(url,init)=>{
    if(url.endsWith("/callback")){assert.equal(JSON.parse(init.body).type,6);return new Response(null,{status:204});}
    if(url.startsWith("https://cdn.discordapp.com"))return new Response(png);
    assert.equal(init.method,"PATCH");
    staged=JSON.parse(init.body.get("payload_json"));
    assert.equal(staged.embeds[0].image.url,"attachment://nocti-image-1.png");
    assert.equal(staged.embeds[1].image.url,image);
    assert.deepEqual(staged.attachments,[{id:0,filename:"nocti-image-1.png"}]);
    assert.equal(init.body.get("files[0]").size,png.length);
    return Response.json({});
  });
  assert.equal(r.status,202);
  assert.ok(staged);
  const attached={...attachment,filename:"nocti-image-1.png",url:attachment.url.replace("/image.png","/nocti-image-1.png")};
  const source={...original,...staged,attachments:[attached],embeds:[{...staged.embeds[0],image:{url:attached.url}},staged.embeds[1]]};
  assert.equal(previewSelection(source).urls[0],image);
  let sent=false,finished=false;
  const pub=await call({type:3,message:source,data:{custom_id:publishId}},async(url,init)=>{
    if(url.endsWith("/callback"))return new Response(null,{status:204});
    if(url.startsWith("https://cdn.discordapp.com"))return new Response(png);
    if(init.method==="POST"){const p=JSON.parse(init.body.get("payload_json"));assert.equal(p.embeds[0].image.url,"attachment://nocti-image-1.png");assert.equal(p.embeds[1].image.url,image);assert.equal(init.body.get("files[0]").size,png.length);sent=true;return Response.json({id});}
    const p=JSON.parse(init.body);assert.deepEqual(p.attachments,[]);assert.match(p.content,/Annonce publiée/);finished=true;return Response.json({});
  });
  assert.equal(pub.status,202);assert.ok(sent&&finished);
});
test("plusieurs images conservent l'URL de suivi du changelog uniquement dans le premier embed",()=>{
  const url="https://github.com/Noctiloom-Studio/Outer-Reach/commit/"+"a".repeat(40);
  const e=imageEmbeds({...original.embeds[0],url},[image,"https://example.org/2.gif"]);
  assert.equal(e[0].url,url);assert.equal(e[1].url,undefined);
});
