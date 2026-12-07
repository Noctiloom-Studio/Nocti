const token = process.env.DISCORD_BOT_TOKEN;
if (!token || !process.env.DISCORD_PUBLIC_KEY) {
  console.log("Configuration Discord en attente.");
} else if (process.env.VERCEL_ENV === "production") {
  const response = await fetch("https://discord.com/api/v10/applications/1578883486050427100/guilds/1562904114516459521/commands", {
    method: "POST",
    headers: { authorization: "Bot " + token, "content-type": "application/json" },
    body: JSON.stringify({ name: "nocti", description: "Préparer une annonce Noctiloom Studio", type: 1, options: [] }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Enregistrement de /nocti refusé par Discord (HTTP " + response.status + ").");
  console.log("Commande /nocti enregistrée.");
}
