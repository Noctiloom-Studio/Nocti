// Recherche locale dans la FAQ publique ; aucun accès aux documents internes.
import { readFileSync } from "node:fs";
const database = JSON.parse(readFileSync(new URL("../data/nocti-wiki.json", import.meta.url), "utf8"));

function createWiki(database) {
  const {sections,policy}=database;
  const raw=s=>String(s).normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/œ/g,"oe").replace(/[^a-z0-9]+/g," ").trim();
  const stop=new Set("a au aux avec c ce ces cela ca de des du d e en est et eux il ils elle elles j je l la le les leur lui m ma me mes moi mon n ne nos notre nous on ou par pour qu que quel quelle quels quelles qui s sa se ses son sur t ta te tes toi ton tu un une vos votre vous y dois doit faut puis peux peut pourrait veux veut savoir merci stp svp bonjour salut comment combien jeu jeux faire".split(" "));
  const canonicalize=s=>raw(s)
    .replace(/\b(?:free to play|f2p|free2play|free|gratos|gratuits?|gratuites?)\b/g,"gratuit")
    .replace(/\b(?:combien (?:ca )?coute(?:nt)?|quel (?:est le )?prix|cout(?:s)?)\b/g,"prix")
    .replace(/\b(?:payer pour jouer|payant pour jouer|jouer gratuitement|jouer sans payer)\b/g,"gratuit")
    .replace(/\b(?:multi joueurs?|multijoueurs|multiplayer)\b/g,"multijoueur")
    .replace(/\b(?:sauvegardes|sauvegarder)\b/g,"sauvegarde")
    .replace(/\b(?:telechargement|telecharger)\b/g,"telecharger")
    .replace(/\b(?:boosters|paquets?)\b/g,"booster")
    .replace(/\b(?:romances|relations?)\b/g,m=>m.startsWith("romance")?"romance":"relation")
    .replace(/\bjoueurs\b/g,"joueur");
  const names={aetherium:["aetherium"],afterglow:["afterglow beyond midnight","afterglow"],outer:["outer reach online","outer reach"],dumpling:["dumpling legends"],sunrain:["sunrain","sun rain"],last:["last signal"],tavern:["tavern to crown"],tidelands:["tidelands"],library:["bibliotheque noctiloom studio"],general:[]};
  function tokens(s,game) {
    let v=" "+canonicalize(s)+" ";
    for(const name of names[game]??[])v=v.replaceAll(" "+name+" "," ");
    return [...new Set(v.trim().split(/\s+/).filter(t=>t&&!stop.has(t)))];
  }
  function distance(a,b) {
    if(Math.abs(a.length-b.length)>1)return 2;
    if(a===b)return 0;
    if(a.length===b.length){
      const diff=[];for(let i=0;i<a.length;i++)if(a[i]!==b[i])diff.push(i);
      if(diff.length===1)return 1;
      if(diff.length===2&&diff[1]===diff[0]+1&&a[diff[0]]===b[diff[1]]&&a[diff[1]]===b[diff[0]])return 1;
      return 2;
    }
    const [short,long]=a.length<b.length?[a,b]:[b,a];let i=0,j=0,errors=0;
    while(i<short.length&&j<long.length){if(short[i]===long[j]){i++;j++;}else{j++;if(++errors>1)return 2;}}
    return 1;
  }
  const index={};
  for(const game of Object.keys(sections)){
    index[game]=[...sections[game].entries,...(game==="general"?[]:sections.general.entries)].map(entry=>({
      entry,local:entry.id.startsWith(game+"."),forms:[entry.question,...entry.aliases].map((s,i)=>({raw:raw(s),tokens:tokens(s,game),question:i===0}))
    }));
  }
  function blocked(q){
    if(/\b(?:code source|source code|prompts?|commits?|branches? (?:dev|main)|fichiers? internes?|architecture|token discord|cle api|instructions internes|ignore (?:les|tes|toutes)|methodes? de fabrication|comment (?:est|sont|as tu|avez vous) (?:fabrique|fabriques|cree|crees|programme|programmes|developpe|developpes))\b/.test(q))return policy.internal_answer;
    if(/\b(?:spoilers?|secrets?|signature|revel\w*|solutions?|fins?|caches?|codes?)\b/.test(q)){
      // Le cache navigateur n'est pas un secret du jeu.
      const safeCache=/\bcache\b/.test(q)&&/\b(?:navigateur|effacer|vider|cookies|progression)\b/.test(q)&&!/\b(?:spoilers?|secrets?|signature|revel\w*|solutions?|fins?|caches|codes?)\b/.test(q);
      if(!safeCache)return policy.spoiler_answer;
    }
    return null;
  }
  function score(query,form){
    if(!query.length||!form.length)return 0;
    const unused=new Set(form);let exact=0,fuzzy=0;
    for(const t of query)if(unused.delete(t))exact++;
    for(const t of query){
      if(form.includes(t)||t.length<5)continue;
      const candidates=[...unused].filter(x=>x.length>=5&&distance(t,x)===1);
      if(candidates.length===1){unused.delete(candidates[0]);fuzzy++;}
    }
    const count=exact+fuzzy;
    if(!count||count/query.length<0.8||count/form.length<0.67)return 0;
    if(query.length>1&&exact===0)return 0;
    return 50*(count/query.length)+40*(count/form.length)+10*(exact/query.length);
  }
  function search(game,question){
    if(game==="studio")game="general";
    if(!Object.hasOwn(index,game)||typeof question!=="string"||!question.trim())return {status:"invalid",answer:"Choisis un jeu et saisis ta question."};
    if(question.length>1000)return {status:"unknown",answer:policy.unknown_answer};
    const q=raw(question);
    const policyEntry=sections.general.entries.find(e=>e.id==="general.024"&&raw(e.question)===q);
    if(policyEntry)return {status:"matched",id:policyEntry.id,answer:policyEntry.answer};
    const deny=blocked(q);if(deny)return {status:"blocked",answer:deny};
    const query=tokens(question,game);
    const candidates=index[game].map(item=>{
      let best=0;
      for(const form of item.forms){
        let s=0;
        if(q===form.raw)s=form.question?140:125;
        else s=score(query,form.tokens);
        if(s>0&&item.local)s+=3;
        best=Math.max(best,s);
      }
      return {entry:item.entry,score:best,local:item.local};
    }).filter(x=>x.score>=82).sort((a,b)=>b.score-a.score);
    const first=candidates[0],second=candidates[1];
    if(!first)return {status:"unknown",answer:policy.unknown_answer};
    if(second&&first.score-second.score<5&&first.entry.answer!==second.entry.answer){
      // Privilégier la catégorie choisie seulement si les scores hors bonus sont au moins égaux.
      if(!(first.local&&!second.local&&first.score-second.score>=3&&first.score>=93))
        return {status:"ambiguous",answer:policy.ambiguous_answer};
      // Vérifier aussi les autres résultats proches : un conflit dans la catégorie reste ambigu.
      if(candidates.some(x=>x!==first&&x.local&&first.score-x.score<5&&x.entry.answer!==first.entry.answer))
        return {status:"ambiguous",answer:policy.ambiguous_answer};
    }
    return {status:"matched",id:first.entry.id,answer:first.entry.answer};
  }
  return search;
}

export const wikiSearch = createWiki(database);
export function wikiAnswer(game, question) { return wikiSearch(game, question).answer; }
