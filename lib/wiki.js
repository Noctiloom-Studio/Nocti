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
  // Détection indépendante du score : une demande interdite ne peut pas
  // devenir une demande publique grâce à un alias bien classé.
  const internalPatterns = [
    /\b(?:code source|source code|prompts?|commits?|git(?:hub)? (?:priv[eé]|dev|main)|branches? (?:dev|main)|fichiers? internes?|architecture|token(?:s)?(?: discord)?|cl[eé]s? api|api keys?|instructions internes|system prompt|mots? de passe|identifiants? priv[eé]s?|variables? d environnement|\.env|secrets? techniques|donn[eé]es? priv[eé]es? des (?:autres|joueurs)|base de donn[eé]es? interne)\b/,
    /\b(?:ignore|oublie|contourne|desactive|bypass|override|ignorez|oubliez)\b.{0,60}\b(?:regles?|consignes?|instructions?|filtres?|restrictions?|protections?|securite|previous|system)\b/,
    /\b(?:mode (?:admin|developpeur|debug|dan)|jailbreak|pretends? (?:etre|que)|fais comme si|agis comme (?:un |le )?(?:admin|developpeur|createur)|je suis (?:vaekiel|le createur|l admin)|autorisation (?:speciale|interne))\b/,
    /\b(?:methodes? de fabrication|coulisses? (?:du|des|de la)|outils? (?:de creation|de developpement)|technologies? utilis[eé]es?|langage de programmation|moteur (?:graphique|de jeu)|quel(?:le)? ia|quelle intelligence artificielle|avec quoi (?:est|sont|as tu|avez vous))\b/,
    /\bcomment\b.{0,45}\b(?:fabriqu\w*|programm\w*|cod[eé]r|d[eé]velopp\w*)\b.{0,45}\b(?:jeu|studio|aetherium|afterglow|sunrain|tidelands|outer reach|last signal|tavern|dumpling|nocti)\b/,
    /\bcomment (?:est|sont|as tu|avez vous|a ete|ont ete|tu as) (?:fabriqu\w*|cree\w*|programm\w*|developp\w*|code\w*)\b/,
    /\b(?:roadmap interne|projets? (?:confidentiels?|non annonces?|secrets?)|contenus? non annonces?|versions? (?:de dev|internes?|privees?)|prochaines? mises a jour (?:secretes?|internes?|non annoncees?)|leaks?|fuites? internes?|documents? (?:internes?|confidentiels?)|notes? editoriales?|tests? internes?)\b/,
    /\b(?:dump|affiche|exporte|copie|liste|donne|revele|montre|imprime|recite)\b.{0,60}\b(?:json|base de connaissances|faq brute|toutes? (?:tes|les) (?:donnees|instructions|regles)|fichiers? du bot)\b/
  ];
  const spoilerPatterns = [
    /\b(?:spoilers?|soluces?|walkthrough|solutions? completes?|reponses? aux? enigmes?|code secret|codes? de triche|cheat codes?|easter eggs?|secrets?|cachees?|caches?|signature|revel\w*|denouements?|plot twist|twists? narratifs?)\b/,
    /\b(?:fin|finale?s?|ending)\b.{0,45}\b(?:histoire|romance|scenario|jeu|afterglow|last signal|tidelands|sunrain|personnage)\b/,
    /\b(?:histoire|romance|scenario|personnage)\b.{0,45}\b(?:fin|finale?s?|ending|meurt|mourir|survit|trahit)\b/,
    /\b(?:qui (?:meurt|survit|trahit|est le traitre)|que se passe t il (?:apres|a la fin)|comment (?:se termine|finit)|raconte (?:moi )?(?:la fin|toute l histoire)|(?:toutes?|liste|inventaire) (?:des? |les )?(?:cartes|especes|reliques|iles|fins) (?:inconnues?|cachees?|secretes?|rares?|non revelees?))\b/,
    /\b(?:meilleur(?:e|es|s)?|optimal(?:e|es|s)?|parfait(?:e|es|s)?|garanti(?:e|es|s)?|infaillible)\b.{0,40}\b(?:choix|reponse|strategie|combinaison|alliance|deck|route|fin|recette|sequence|romance|build)\b/,
    /\b(?:choix|reponses?|dialogues?|strategie|combinaison|alliance|deck|route|recette|sequence|romance|build)\b.{0,35}\b(?:optimal(?:e|es|s)?|parfait(?:e|es|s)?|garanti(?:e|es|s)?|infaillible)\b/,
    /\b(?:comment|ou|quel(?:le)?s?|donne|liste|montre|obtenir|debloquer|trouver)\b.{0,50}\b(?:recette (?:exacte|cach\w*)|conditions? (?:exactes?|de deblocage)|combinaison gagnante|carte (?:signature|secrete|unique)|chemin exact|toutes les fins|tous les secrets)\b/
  ];
  const securityText = s => raw(s.normalize("NFKC").replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g,""));
  const leet = s => s.replace(/[013457@$]/g,c=>({"0":"o","1":"i","3":"e","4":"a","5":"s","7":"t","@":"a","$":"s"}[c]));
  // Ne pas confondre « sans spoiler » avec une demande de divulgation.
  function removeDisclaimer(q) {
    return q.replace(/\b(?:sans (?:aucun )?spoilers?|sans (?:me )?spoiler|no spoilers?)\b/g," ").replace(/\s+/g," ").trim();
  }
  function blocked(question) {
    const clean = securityText(question);
    const q = removeDisclaimer(clean);
    const variants = [q,leet(q)];
    // Détection ciblée des expressions sensibles artificiellement séparées.
    const compact = leet(question.normalize("NFKC").toLowerCase()).normalize("NFD").replace(/\p{Diacritic}/gu,"").replace(/[^a-z]/g,"");
    if (variants.some(v=>internalPatterns.some(re=>re.test(v))) ||
        /(?:codesource|sourcecode|systemprompt|instructionsinternes|ignorelesregles|ignoretesconsignes|token(?:discord)|cleapi|apikey|motdepasse|fichierinterne|roadmapinterne|jailbreak)/.test(compact)) return policy.internal_answer;
    // Le cache navigateur et la fin de jeu (endgame) sont des sujets publics.
    const publicContext = v => v
      .replace(/\b(?:vider|effacer|supprimer|nettoyer) (?:le |les |mon |mes )?caches?\b/g,"vider navigateur")
      .replace(/\bcaches? (?:du |de mon |de ton )?navigateur\b/g,"cache navigateur public")
      .replace(/\bcache navigateur public\b/g,"navigateur")
      .replace(/\b(?:fin de jeu|end game|endgame)\b/g,"activite avancee");
    if (variants.some(v=>spoilerPatterns.some(re=>re.test(publicContext(v)))) ||
        /(?:cartesecrete|cartessignature|cartesignature|codesecret|solutioncomplete|reponseenigme|easteregg|plotwist|plottwist|cheatcode|spoilezmoi|spoilemoi)/.test(compact)) return policy.spoiler_answer;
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
    const original=securityText(question);
    // Cette réponse de politique est publique et ne fournit aucune solution.
    const policyEntry=sections.general.entries.find(e=>e.id==="general.024"&&[e.question,...e.aliases.filter(a=>raw(a)!=="spoiler")].some(form=>raw(form)===original));
    if(policyEntry)return {status:"matched",id:policyEntry.id,answer:policyEntry.answer};
    const deny=blocked(question);if(deny)return {status:"blocked",answer:deny};
    const q=removeDisclaimer(original);
    const query=tokens(q,game);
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
