import { registerCommands } from "./lib/register-commands.js";
import { MAX_PANEL_ROLES } from "./lib/reaction-roles.js";

const token = process.env.DISCORD_BOT_TOKEN;
const commandUrl = "https://discord.com/api/v10/applications/1578883486050427100/guilds/1562904114516459521/commands";
const gameChoices = [{"name":"Aetherium","value":"aetherium"},{"name":"Afterglow — Beyond Midnight","value":"afterglow"},{"name":"Outer Reach Online","value":"outer"},{"name":"Dumpling Legends","value":"dumpling"},{"name":"SunRain","value":"sunrain"},{"name":"Tidelands","value":"tidelands"},{"name":"Last Signal","value":"last"},{"name":"Tavern to Crown","value":"tavern"},{"name":"Bibliothèque Noctiloom Studio","value":"library"},{"name":"Nocti","value":"nocti"}];
const commands = [
  {name:"nocti-onboarding",description:"Gérer l’intégration communautaire et son panneau d’accueil",type:1,
   default_member_permissions:"0",options:[
    {name:"audit",description:"Analyser l’intégration et ses contraintes sans modification",type:1},
    {name:"export",description:"Télécharger une sauvegarde privée de l’intégration",type:1},
    {name:"preview",description:"Simuler la proposition sans modifier Discord",type:1,options:[{name:"fichier",description:"Proposition JSON d’intégration",type:11,required:true},{name:"sauvegarde",description:"Sauvegarde JSON source de l’intégration",type:11,required:true}]},
    {name:"panel",description:"Préparer, publier ou actualiser le panneau dans accueil",type:1,options:[{name:"confirmer",description:"Vrai pour publier ou actualiser après vérification",type:5,required:false}]}
   ]},
  {
    name: "nocti-setup", description: "Auditer et exporter la configuration du serveur", type: 1,
    default_member_permissions: "0",
    options: [
      {name:"audit",description:"Analyser les rôles et les accès sans modification",type:1},
      {name:"export",description:"Télécharger une sauvegarde privée des permissions",type:1},
      {name:"preview",description:"Simuler un fichier de permissions sans modifier le serveur",type:1,options:[{name:"fichier",description:"Plan JSON de permissions",type:11,required:true}]},
      {name:"bootstrap",description:"Vérifier le référentiel des droits et guider leur autorisation",type:1,options:[{name:"fichier",description:"Référentiel JSON des droits de Nocti",type:11,required:true}]},
      {name:"health",description:"Diagnostiquer les permissions effectives de Nocti",type:1},
      {name:"repair",description:"Préparer une correction limitée des permissions de Nocti",type:1,options:[{name:"salon",description:"Salon individuel à vérifier",type:7,required:true,channel_types:[0,2,5,13,15,16]}]},
      {name:"check",description:"Comparer le serveur à un référentiel sans modification",type:1,options:[{name:"fichier",description:"Plan JSON de permissions",type:11,required:true}]},
      ...[["apply-all","Préparer ou confirmer une étape globale"],["restore-all","Préparer ou confirmer une étape de restauration globale"]].map(([name,description])=>({name,description,type:1,options:[
        {name:"fichier",description:"Plan JSON ou ticket global signé",type:11,required:true},
        {name:"confirmer",description:"Vrai pour confirmer une seule catégorie du ticket",type:5,required:false}
      ]})),
      ...[["apply-category","Préparer ou confirmer une catégorie"],["restore-category","Préparer ou confirmer la restauration d’une catégorie"]].map(([name,description])=>({name,description,type:1,options:[
        {name:"fichier",description:"Plan JSON ou ticket groupé signé",type:11,required:true},
        {name:"categorie",description:"Catégorie et ses salons",type:7,required:true,channel_types:[4]},
        {name:"confirmer",description:"Vrai uniquement avec le ticket préparé",type:5,required:false}
      ]})),
      ...[["apply","Préparer ou confirmer les permissions d’un salon"],["restore","Préparer ou confirmer la restauration d’un salon"]].map(([name,description])=>({name,description,type:1,options:[
        {name:"fichier",description:"Plan JSON ou ticket signé Nocti",type:11,required:true},
        {name:"salon",description:"Salon individuel à traiter",type:7,required:true,channel_types:[0,2,5,13,15,16]},
        {name:"confirmer",description:"Vrai uniquement avec le ticket préparé et téléchargé",type:5,required:false},
      ]})),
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
  await registerCommands(commands, commandUrl, token);
}
