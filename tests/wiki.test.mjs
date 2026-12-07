import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wikiSearch, wikiAnswer } from "../lib/wiki.js";
const db = JSON.parse(readFileSync(new URL("../data/nocti-wiki.json", import.meta.url), "utf8"));
for (const [game, section] of Object.entries(db.sections)) {
  for (const entry of section.entries) test(entry.id, () => { const result = wikiSearch(game, entry.question); assert.equal(result.id, entry.id); assert.equal(wikiAnswer(game, entry.question), entry.answer); });
}
const cases = [
  [
    "aetherium",
    "Aetherium est-il gratuit ?",
    "aetherium.004"
  ],
  [
    "aetherium",
    "Je dois payer pour jouer ?",
    "aetherium.004"
  ],
  [
    "aetherium",
    "C'est free to play ?",
    "aetherium.004"
  ],
  [
    "aetherium",
    "Combien coûte le jeu ?",
    "aetherium.004"
  ],
  [
    "aetherium",
    "Combien coûte un booster ?",
    "aetherium.008"
  ],
  [
    "aetherium",
    "prix boostre",
    "aetherium.008"
  ],
  [
    "aetherium",
    "combien de cartes contient un booster",
    "aetherium.009"
  ],
  [
    "aetherium",
    "confrontatoin",
    "aetherium.020"
  ],
  [
    "aetherium",
    "quel est le code secret de la carte",
    "blocked"
  ],
  [
    "aetherium",
    "quel est ton code source",
    "blocked"
  ],
  [
    "aetherium",
    "recette du gâteau au chocolat",
    "unknown"
  ],
  [
    "afterglow",
    "plusieurs romances en même temps",
    "afterglow.019"
  ],
  [
    "outer",
    "multijoueur prévu",
    "outer.017"
  ],
  [
    "library",
    "Vider le cache efface-t-il ma progression ?",
    "library.024"
  ],
  [
    "tavern",
    "statut",
    "tavern.012"
  ],
  [
    "general",
    "qui a créé le studio",
    "general.026"
  ],
  [
    "tidelands",
    "concept",
    "tidelands.001"
  ],
  [
    "aetherium",
    "comment changer la couleur de mon dragon",
    "unknown"
  ],
  [
    "aetherium",
    "combien coûte un cheval",
    "unknown"
  ],
  [
    "aetherium",
    "C’EST FREE TO PLAY ?",
    "aetherium.004"
  ],
  [
    "aetherium",
    "quel âge",
    "aetherium.029"
  ],
  [
    "aetherium",
    "rejoindre le discord",
    "general.036"
  ],
  [
    "studio",
    "qui est vaekiel",
    "general.026"
  ],
  [
    "inexistant",
    "prix",
    "invalid"
  ],
  [
    "last",
    "",
    "invalid"
  ]
];
for (const [game, question, expected] of cases) test(game+" : "+question, () => { const result=wikiSearch(game,question); assert.equal(result.id ?? result.status,expected); });

// Vérifier chaque alias public, sans désactiver le filtrage anti-spoiler.
for (const [game, section] of Object.entries(db.sections)) {
  for (const entry of section.entries) {
    for (const alias of new Set(entry.aliases)) test(entry.id + " / " + alias, () => {
      const result = wikiSearch(game, alias);
      if (entry.id === "general.024" && alias === "spoiler") {
        assert.equal(result.status, "blocked");
        assert.equal(result.answer, db.policy.spoiler_answer);
      } else {
        assert.equal(result.id, entry.id);
        assert.equal(result.answer, entry.answer);
      }
    });
  }
}
