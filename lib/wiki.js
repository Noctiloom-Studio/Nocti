// Public player help. Keep answers independent of commits, private docs and save data.
const general = [
  ["jouer|lien|acces|telecharger|ouvrir|disponible|sortie|date", "La [bibliothèque Noctiloom Studio](https://noctiloom-studio.github.io/) indique les jeux accessibles et les liens officiels."],
  ["bug|bloque|probleme|erreur|signalement", "Dans le salon du jeu, indique ce que tu faisais, ton appareil et ton navigateur. Une capture de l’erreur peut aider."],
];
const entries = {
  aetherium: [
    ["sauvegarde|sauvegarder|exporter|importer|progression perdue", "Les options du jeu permettent d’exporter une sauvegarde et de la réimporter sur un autre navigateur ou appareil."],
    ["confrontation|confrontations|alliance|combat|ennemi", "Dans **Jouer → Confrontations**, compose ton alliance avec les cartes que tu possèdes. Tu peux choisir une carte par catégorie, avec au moins un Héros ou une Créature. Lis l’intention adverse avant de choisir entre Éclat, Flux et Garde."],
    ["booster|boosters|paquet|paquets|debuter|commencer", "Ouvre des boosters de la Saison 1, **Les Marches de Verre**, pour étoffer ta collection. Chaque booster révèle cinq cartes. Le Codex te permet de retrouver tes cartes."],
    ["codex|collection|recto|verso|carte|cartes", "Le **Codex** te permet de parcourir ta collection. Sélectionne une carte pour l’examiner en plein écran et la retourner."],
  ],
  afterglow: [
    ["rencontre|romance|relation|affinite|confiance", "Les relations se construisent au fil des rencontres et des choix. Les conversations te permettent d’apprendre à connaître les personnages et de leur parler de toi."],
    ["glow|argent|monnaie|travail", "Le **Glow** est la monnaie du jeu. Certaines activités et sorties consomment du temps ou du Glow. Le travail permet d’en gagner."],
    ["ville|carte|guide|lunea|debuter|commencer", "L’histoire se déroule à **Lunéa**. Le **Guide Urbain** te permet de repérer les lieux accessibles."],
  ],
  outer: [
    ["miner|mine|minage|minerai|asteroide|scanner|debuter|commencer", "Utilise le **scanner** pour identifier les ressources d’un astéroïde avant de commencer à miner. Le volume disponible dans ta soute limite ce que tu peux emporter."],
    ["soute|cargo|volume|transport", "La capacité de la soute est exprimée en **m³**. Vérifie le volume libre avant de partir récolter des ressources."],
  ],
  dumpling: [
    ["heros|equipe|composition|invocation|debuter|commencer", "Les **invocations** servent à recruter des héros. L’écran de composition permet de préparer une équipe avant de partir au combat."],
    ["campagne|raid|raids|combat", "La campagne et les raids sont deux activités de combat. Consulte les fiches de tes héros avant de choisir ton équipe."],
  ],
  sunrain: [
    ["scanner|terrarium|terrariums|jardin|debuter|commencer", "Le parcours de base de **SunRain** repose sur l’observation au scanner et la gestion du jardin de terrariums."],
    ["saison|saisons|torrent|torrents|accalmie|fournaise|fournaises", "Les trois saisons de **SunRain** sont les **Torrents**, l’**Accalmie** et les **Fournaises**."],
  ],
  tidelands: [],
  last: [],
  tavern: [
    ["rang|renommee|titre|progression|debuter|commencer", "La **renommée** fait progresser ton rang et ouvre l’accès à de nouvelles activités à la taverne. Les équipements apportent des bonus."],
    ["tables|jeux|mines|plinko|roulette|lancer de de|equipement", "Les activités se choisissent dans la taverne. Ton équipement s’affiche sur le mannequin, où tu peux comparer les bonus disponibles."],
  ],
  library: [
    ["catalogue|jeu|jeux|trouver|commencer|debuter", "La [bibliothèque](https://noctiloom-studio.github.io/) regroupe les jeux et permet d’ouvrir ceux qui sont accessibles."],
    ["profil|succes", "L’onglet **Profil** de la bibliothèque regroupe les succès disponibles sur la plateforme."],
  ],
};

export function wikiAnswer(game, question) {
  if (!Object.hasOwn(entries, game) || typeof question !== "string" || !question.trim()) {
    return "Choisis un jeu et saisis ta question.";
  }
  const normalized = question.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (/\b(?:spoilers?|secrets?|signature|revel\w*|solutions?|fins?|caches?|codes?)\b/.test(normalized)) {
    return "Je garde les découvertes du jeu intactes. Tu peux me demander comment fonctionnent les commandes, les menus ou les mécaniques de base.";
  }
  const search = " " + (normalized.match(/[a-z0-9]+/g) ?? []).join(" ") + " ";
  const score = keywords => keywords.split("|").reduce((total, term) =>
    total + (search.includes(" " + term + " ") ? term.split(" ").length : 0), 0);
  const answers = [...entries[game], ...general]
    .map(([keywords, answer]) => ({ score: score(keywords), answer }))
    .filter(entry => entry.score > 0).sort((a, b) => b.score - a.score);
  return answers[0]?.answer ??
    "Je n’ai pas encore de réponse vérifiée à cette question. Tu peux la poser dans le salon du jeu sur ce serveur.";
}
