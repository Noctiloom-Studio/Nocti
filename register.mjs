const token = process.env.DISCORD_BOT_TOKEN;
const commandUrl = "https://discord.com/api/v10/applications/1578883486050427100/guilds/1562904114516459521/commands";
const commands = [
  { name: "nocti", description: "Préparer une annonce Noctiloom Studio", type: 1, options: [] },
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
