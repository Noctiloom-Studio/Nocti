import { MAX_PANEL_ROLES } from "./lib/reaction-roles.js";

const token = process.env.DISCORD_BOT_TOKEN;
const commandUrl = "https://discord.com/api/v10/applications/1578883486050427100/guilds/1562904114516459521/commands";
const gameChoices = [{"name":"Aetherium","value":"aetherium"},{"name":"Afterglow — Beyond Midnight","value":"afterglow"},{"name":"Outer Reach Online","value":"outer"},{"name":"Dumpling Legends","value":"dumpling"},{"name":"SunRain","value":"sunrain"},{"name":"Tidelands","value":"tidelands"},{"name":"Last Signal","value":"last"},{"name":"Tavern to Crown","value":"tavern"},{"name":"Bibliothèque Noctiloom Studio","value":"library"},{"name":"Nocti","value":"nocti"}];
const commands = [
  {
    name: "nocti-setup", description: "Auditer et exporter la configuration du serveur", type: 1,
    default_member_permissions: "0",
    options: [
      {name:"audit",description:"Analyser les rôles et les accès sans modification",type:1},
      {name:"export",description:"Télécharger une sauvegarde privée des permissions",type:1},
    ],
  },
  {
    name: "nocti-wiki", description: "Poser une question sur le studio ou ses jeux, sans spoilers", type: 1,
    options: [
      { name: "jeu", description: "Studio, bibliothèque ou jeu", type: 3, required: true,
        choices: [{name:"Noctiloom Studio",value:"studio"},...gameChoices.filter(choice => choice.value !== "nocti")] },
      { name: "question", description: "Ta question, sans données personnelles", type: 3, required: true, max_length: 300 },
    ],
  },
  {
    name: "nocti-changelog", description: "Préparer une annonce à partir de GitHub main", type: 1,
    options: [
      { name: "jeu", description: "Jeu ou application pour lequel préparer le changelog", type: 3, required: true,
        choices: gameChoices },
      { name: "salon", description: "Salon de publication et de suivi du changelog", type: 7, required: true, channel_types: [0, 5] },
      { name: "depuis", description: "Tag ou commit de départ (facultatif)", type: 3, max_length: 100 },
    ],
  },
  { name: "nocti", description: "Préparer une annonce Noctiloom Studio", type: 1, options: [] },
  {
    name: "nocti-roles", description: "Publier un panneau de rôles à boutons", type: 1,
    default_member_permissions: "268435456",
    options: [
      { name: "salon", description: "Salon dans lequel publier les boutons", type: 7, required: true, channel_types: [0, 5] },
      ...Array.from({ length: MAX_PANEL_ROLES }, (_, index) => ({
        name: "role" + (index + 1), description: "Rôle proposé en libre-service", type: 8, required: index === 0,
      })),
    ],
  },
  {
    name: "nocti-permissions", description: "Copier les permissions d’un salon ou d’une catégorie", type: 1,
    default_member_permissions: "16",
    options: [
      { name: "source", description: "Recherche le nom d’un salon ou d’une catégorie source", type: 3, required: true, autocomplete: true },
      { name: "destination", description: "Recherche le nom d’un salon ou d’une catégorie de destination", type: 3, required: true, autocomplete: true },
    ],
  },
];

if (!token || !process.env.DISCORD_PUBLIC_KEY) {
  console.log("Configuration Discord en attente.");
} else if (process.env.VERCEL_ENV === "production") {
  for (const command of commands) {
    const response = await fetch(commandUrl, {
      method: "POST",
      headers: { authorization: "Bot " + token, "content-type": "application/json" },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Enregistrement de /" + command.name + " refusé par Discord (HTTP " + response.status + ").");
    console.log("Commande /" + command.name + " enregistrée.");
  }
}
