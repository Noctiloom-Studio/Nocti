// Illustrations for owner-only announcement previews. Never fetch user-entered URLs.
const API = "https://discord.com/api/v10";
const MAX = 8 * 1024 * 1024;
const TOTAL = 20 * 1024 * 1024;
const TYPES = {"image/png":"png","image/jpeg":"jpg","image/webp":"webp","image/gif":"gif"};
const ID = /^\d{17,20}$/;
const mentions = {parse:[]};
export const imageButton = {type:2,style:2,label:"Ajouter / modifier les illustrations",custom_id:"nocti:images"};
const fail = message => {throw new Error(message);};

export function imageModal() {
  return {type:9,data:{custom_id:"nocti:images:submit",title:"Illustrations de l’annonce",components:[
    {type:18,label:"Images depuis ton appareil (facultatif)",description:"PNG, JPEG, WebP, GIF · 8 Mio par fichier, 20 Mio au total.",component:{type:19,custom_id:"files",min_values:0,max_values:4,required:false,file_types:[".png",".jpg",".jpeg",".webp",".gif"]}},
    {type:18,label:"Liens publics (facultatif)",description:"Une URL HTTPS directe par ligne. Quatre images au total.",component:{type:4,custom_id:"urls",style:2,required:false,max_length:3000}},
  ]}};
}

export function publicImageUrl(value) {
  let u;
  try {u=new URL(value);} catch {fail("URL d’image invalide.");}
  if(u.protocol!=="https:"||u.username||u.password||u.port) fail("Utilise une URL HTTPS publique.");
  if(u.hostname==="github.com") {
    const m=u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if(!m) fail("Utilise un lien GitHub vers un fichier image.");
    u=new URL("https://raw.githubusercontent.com/"+m[1]+"/"+m[2]+"/"+m[3]);
  }
  if(!/\.(png|jpe?g|webp|gif)$/i.test(u.pathname)||
    /^(localhost|cdn\.discordapp\.com|media\.discordapp\.net)$/i.test(u.hostname)||
    !u.hostname.includes(".")||/^[\d.]+$/.test(u.hostname)||u.hostname.includes(":")||
    /\.(local|internal|localhost)$/i.test(u.hostname)) fail("Utilise un lien direct vers une image publique PNG, JPEG, WebP ou GIF.");
  return u.href;
}

function cdnUrl(value) {
  let u;
  try {u=new URL(value);} catch {fail("Pièce jointe invalide.");}
  if(u.protocol!=="https:"||u.hostname!=="cdn.discordapp.com"||u.username||u.password||u.port||
    !/^\/(?:ephemeral-)?attachments\/\d{17,20}\/\d{17,20}\/[^/]+$/.test(u.pathname)) fail("Pièce jointe Discord invalide.");
  return u.href;
}

export function readSelection(data) {
  const fields=Object.fromEntries((data.components??[]).map(x=>[x.component?.custom_id,x.component]));
  const ids=fields.files?.values??[];
  const urls=(fields.urls?.value??"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map(publicImageUrl);
  if(!Array.isArray(ids)||ids.length+urls.length>4||new Set(ids).size!==ids.length||new Set(urls).size!==urls.length)
    fail("Choisis quatre images différentes au maximum.");
  const attachments=ids.map(id=>{
    const a=data.resolved?.attachments?.[id];
    if(!ID.test(id)||!a||a.id!==id) fail("Pièce jointe introuvable.");
    return a;
  });
  validateAttachments(attachments);
  return {attachments,urls};
}

function validateAttachments(attachments) {
  if(!Array.isArray(attachments)||attachments.length>4) fail("Quatre images au maximum.");
  let sum=0;
  for(const a of attachments) {
    if(!Object.hasOwn(TYPES,a.content_type)||!Number.isInteger(a.size)||a.size<=0||a.size>MAX)
      fail("Seules les images PNG, JPEG, WebP et GIF de 8 Mio maximum sont acceptées.");
    cdnUrl(a.url);
    sum+=a.size;
  }
  if(sum>TOTAL) fail("Les images dépassent la limite totale de 20 Mio.");
}

function validSignature(b,type) {
  if(type==="image/png") return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(type==="image/jpeg") return b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255;
  if(type==="image/gif") return /^GIF8[79]a$/.test(b.subarray(0,6).toString("ascii"));
  return b.length>=12&&b.subarray(0,4).toString()==="RIFF"&&b.subarray(8,12).toString()==="WEBP";
}
export async function downloadImages(attachments,send) {
  validateAttachments(attachments);
  return Promise.all(attachments.map(async(a,i)=>{
    const r=await send(cdnUrl(a.url),{redirect:"error",signal:AbortSignal.timeout(15000)});
    if(!r.ok||!r.body) fail("Une image Discord est inaccessible. Ajoute-la à nouveau.");
    const reader=r.body.getReader(), chunks=[];
    let size=0;
    try {
      while(true) {
        const {done,value}=await reader.read();
        if(done) break;
        size+=value.byteLength;
        if(size>a.size||size>MAX) {await reader.cancel();fail("La taille de l’image ne correspond pas.");}
        chunks.push(Buffer.from(value));
      }
    } finally {reader.releaseLock();}
    const bytes=Buffer.concat(chunks);
    if(size!==a.size||!validSignature(bytes,a.content_type)) fail("Le fichier ne correspond pas à un format d’image accepté.");
    return {filename:"nocti-image-"+(i+1)+"."+TYPES[a.content_type],blob:new Blob([bytes],{type:a.content_type})};
  }));
}

export function cleanEmbed(embed) {
  return {title:embed.title,description:embed.description,color:embed.color,url:embed.url,
    author:embed.author&&{name:embed.author.name,icon_url:embed.author.icon_url},
    fields:embed.fields?.map(({name,value,inline})=>({name,value,inline})),
    footer:embed.footer&&{text:embed.footer.text},timestamp:embed.timestamp};
}
export function imageEmbeds(base,urls) {
  const first=cleanEmbed(base);
  if(!urls.length) return [first];
  return [{...first,image:{url:urls[0]}},...urls.slice(1).map(url=>({color:first.color,image:{url}}))];
}

export function multipart(payload,files) {
  if(!files.length) return {headers:{"content-type":"application/json"},body:JSON.stringify(payload)};
  const body=new FormData();
  body.append("payload_json",JSON.stringify({...payload,attachments:files.map((f,id)=>({id,filename:f.filename}))}));
  files.forEach((f,i)=>body.append("files["+i+"]",f.blob,f.filename));
  return {headers:{},body};
}

export function previewSelection(source) {
  const attachments=(source.attachments??[]).slice().sort((a,b)=>a.filename.localeCompare(b.filename));
  validateAttachments(attachments);
  const images=(source.embeds??[]).map(e=>e.image?.url).filter(Boolean);
  if(images.length>4||attachments.length>images.length) fail("Aperçu d’illustrations invalide.");
  // Uploaded previews are always first, in numbered file order. Verify their references.
  for(let i=0;i<attachments.length;i++) {
    const a=attachments[i];
    if(!/^nocti-image-[1-4]\.(png|jpg|webp|gif)$/.test(a.filename)) fail("Pièce jointe inattendue.");
    const ref=images[i];
    if(ref!=="attachment://"+a.filename) {
      let same=false;
      try {same=new URL(cdnUrl(ref)).pathname===new URL(cdnUrl(a.url)).pathname;} catch {}
      if(!same) fail("Référence d’image invalide. Ajoute à nouveau les illustrations.");
    }
  }
  return {attachments,urls:images.slice(attachments.length).map(publicImageUrl)};
}

export function isAnnouncementPreview(message,app) {
  return message?.author?.id===app && !!message.embeds?.[0]?.title &&
    message.components?.some(row=>row.components?.some(c=>c.custom_id?.startsWith("nocti:publish:")));
}

// Acknowledge within Discord's three-second deadline; perform transfer synchronously
// in the same Vercel invocation, then patch the private original response.
export async function deferredUpdate(interaction,app,send,work) {
  if(!ID.test(interaction.id)||!interaction.token) return Response.json({type:4,data:{flags:64,content:"Interaction invalide."}});
  const token=encodeURIComponent(interaction.token);
  let ack;
  try {
    ack=await send(API+"/interactions/"+interaction.id+"/"+token+"/callback",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:6}),signal:AbortSignal.timeout(1800)});
  } catch {return new Response(null,{status:202});}
  if(!ack.ok) return Response.json({type:4,data:{flags:64,content:"Impossible de modifier l’aperçu."}});
  const original=API+"/webhooks/"+app+"/"+token+"/messages/@original";
  const patch=async(payload,files=[])=>{
    const r=await send(original,{method:"PATCH",...multipart({...payload,allowed_mentions:mentions},files),signal:AbortSignal.timeout(15000)});
    if(!r.ok) fail("Discord a refusé la modification.");
  };
  try {await work(patch);}
  catch {
    try {await patch({content:"L’opération n’a pas abouti. Vérifie le salon avant de réessayer ou ajoute à nouveau les illustrations. L’aperçu reste privé."});} catch {}
  }
  return new Response(null,{status:202});
}
