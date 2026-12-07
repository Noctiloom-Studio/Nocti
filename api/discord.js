import { createHash, createPublicKey, verify } from "node:crypto";

const APPLICATION = "1578883486050427100";
const GUILD = "1562904114516459521";
const OWNER = "505719844423860225";
const PROJECTS = {
  aetherium: ["Aetherium", 0x83dfd5, "https://noctiloom-studio.github.io/Aetherium/"],
  afterglow: ["Afterglow — Beyond Midnight", 0xc48157],
  outer: ["Outer Reach Online", 0x6da9df],
  dumpling: ["Dumpling Legends", 0xf0b77a],
  sunrain: ["SunRain", 0x9aca83],
  tidelands: ["Tidelands", 0x70b6be],
  last: ["Last Signal", 0x9e9fe5],
  library: ["Bibliothèque Noctiloom Studio", 0x83dfd5, "https://noctiloom-studio.github.io/"],
  studio: ["Noctiloom Studio", 0x83dfd5],
  nocti: ["Nocti", 0x83dfd5],
  other: ["Autre projet", 0x83dfd5],
};
const TYPES = {
  update: "Mise à jour", info: "Infos", project: "Projet", fix: "Corrections",
  release: "Sortie", maintenance: "Maintenance", event: "Événement",
  dev: "Journal de développement", feedback: "Appel à retours", other: "Autre annonce",
};
const NO_MENTIONS = { parse: [] };
const privateReply = (content) => ({ type: 4, data: { content, flags: 64, allowed_mentions: NO_MENTIONS } });
const label = (name, component) => ({ type: 18, label: name, component });
const select = (custom_id, options) => ({ type: 3, custom_id, options, required: true });
const row = (...components) => ({ type: 1, components });

function modal() {
  return { type: 9, data: { custom_id: "nocti:draft", title: "Annonce Noctiloom Studio", components: [
    label("Jeu ou appli", select("project", Object.entries(PROJECTS).map(([value, [label]]) => ({ value, label })))),
    label("Type de message", select("category", Object.entries(TYPES).map(([value, label]) => ({ value, label })))),
    label("Titre", { type: 4, custom_id: "headline", style: 1, required: true, max_length: 120 }),
    label("Contenu", { type: 4, custom_id: "body", style: 2, required: true, max_length: 3900, placeholder: "Ajoute une intro, puis des sections avec ## Nouveautés ou ## Corrections." }),
    label("Salon de publication", { type: 8, custom_id: "channel", channel_types: [0, 5], required: true }),
  ] } };
}

function playLink(url, name) {
  if (!url) return [];
  return [{ type: 2, style: 5, label: name === "Aetherium" ? "Jouer à Aetherium" : "Ouvrir la bibliothèque", url }];
}

function formatAnnouncement(body) {
  const intro = [];
  const sections = [];
  let section;
  let fence;

  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const marker = line.match(/^\s*(\x60{3,}|~{3,})(.*)$/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
    }
    const heading = !fence && line.match(/^##[ \t]+(.+?)\s*$/);
    if (heading) {
      section = { name: heading[1], lines: [] };
      sections.push(section);
    } else {
      (section?.lines ?? intro).push(line);
    }
  }

  const fields = sections.map(({ name, lines }) => ({
    name, value: lines.join("\n").trim(), inline: false,
  }));
  if (!fields.length || fields.length > 25 ||
      fields.some(({ name, value }) => name.length > 256 || !value || value.length > 1024)) {
    return { description: body };
  }
  const description = intro.join("\n").trim();
  return { ...(description ? { description } : {}), fields };
}

function preview(data) {
  const fields = Object.fromEntries(data.components.map(({ component }) => [component.custom_id, component]));
  const projectKey = fields.project?.values?.[0];
  const typeKey = fields.category?.values?.[0];
  const project = Object.hasOwn(PROJECTS, projectKey) && PROJECTS[projectKey];
  const category = Object.hasOwn(TYPES, typeKey) && TYPES[typeKey];
  const channel = fields.channel?.values?.[0];
  const title = fields.headline?.value?.trim();
  const description = fields.body?.value?.trim();
  if (!project || !category || !/^\d{17,20}$/.test(channel) || !title || !description || title.length > 120 || description.length > 3900) {
    return privateReply("Vérifie les champs et relance /nocti.");
  }
  const [name, color, url] = project;
  return { type: 4, data: {
    flags: 64, content: "Aperçu privé · salon choisi <#" + channel + ">",
    embeds: [{
      author: { name: name + " · " + category, icon_url: "https://avatars.githubusercontent.com/u/362256846?v=4" },
      title, color, ...formatAnnouncement(description), timestamp: new Date().toISOString(),
    }],
    allowed_mentions: NO_MENTIONS,
    components: [row({ type: 2, style: 3, label: "Publier dans le salon", custom_id: "nocti:publish:" + channel + ":" + projectKey }, ...playLink(url, name))],
  } };
}

async function publish(interaction, token, send) {
  const [, , channel, projectKey] = interaction.data.custom_id.split(":");
  const project = Object.hasOwn(PROJECTS, projectKey) && PROJECTS[projectKey];
  const source = interaction.message;
  const embed = source?.embeds?.[0];
  if (!project || !/^\d{17,20}$/.test(channel) || !embed || !source.id) {
    return privateReply("Cet aperçu a expiré. Relance /nocti.");
  }
  if (!token) return privateReply("Nocti est en attente de configuration.");
  const [name, , url] = project;
  const links = playLink(url, name);
  try {
    const response = await send("https://discord.com/api/v10/channels/" + channel + "/messages", {
      method: "POST",
      headers: { authorization: "Bot " + token, "content-type": "application/json" },
      body: JSON.stringify({
        embeds: [{
          title: embed.title, description: embed.description, color: embed.color,
          author: embed.author && { name: embed.author.name, icon_url: embed.author.icon_url },
          fields: embed.fields?.map(({ name, value, inline }) => ({ name, value, inline })),
          footer: embed.footer && { text: embed.footer.text },
          timestamp: embed.timestamp,
        }],
        components: links.length ? [row(...links)] : [], allowed_mentions: NO_MENTIONS,
        nonce: source.id, enforce_nonce: true,
      }),
      signal: AbortSignal.timeout(1900),
    });
    if (response.status === 403 || response.status === 404) {
      return privateReply("Vérifie que Nocti peut voir ce salon, envoyer des messages et intégrer des liens.");
    }
    if (!response.ok) return privateReply("Discord a refusé la publication. Réessaie depuis l’aperçu.");
    const message = await response.json();
    return { type: 7, data: {
      content: "Annonce publiée dans <#" + channel + ">. [Voir le message](https://discord.com/channels/" + GUILD + "/" + channel + "/" + message.id + ")",
      embeds: [], components: [], allowed_mentions: NO_MENTIONS,
    } };
  } catch {
    return privateReply("Discord n’a pas confirmé la publication. Vérifie le salon avant de réessayer.");
  }
}

const permissionChannelTypes = [0, 2, 4, 5, 13, 15, 16];
const snowflake = /^\d{17,20}$/;
const permissionPrefix = "nocti:perm:";

function normalizeOverwrites(entries) {
  return entries.map(({ id, type, allow, deny }) => ({ id, type, allow, deny }))
    .sort((a, b) => a.type - b.type || a.id.localeCompare(b.id));
}

function permissionFingerprint(channel, entries) {
  return createHash("sha256").update(JSON.stringify([channel.type, channel.parent_id ?? null, entries]))
    .digest("hex").slice(0, 16);
}

const emptyChannelChoices = { type: 8, data: { choices: [] } };

function channelSearch(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

async function permissionChannelChoices(options, token, send) {
  const focused = options?.find(option => option.focused &&
    ["source", "destination"].includes(option.name) && typeof option.value === "string");
  if (!focused || !token) return emptyChannelChoices;
  const query = channelSearch(focused.value);
  const selected = options.find(option => !option.focused &&
    ["source", "destination"].includes(option.name))?.value;
  try {
    const response = await send("https://discord.com/api/v10/guilds/" + GUILD + "/channels", {
      headers: { authorization: "Bot " + token }, signal: AbortSignal.timeout(1800),
    });
    if (!response.ok) return emptyChannelChoices;
    const channels = await response.json();
    if (!Array.isArray(channels)) return emptyChannelChoices;

    const choices = channels.filter(channel =>
      permissionChannelTypes.includes(channel.type) && channel.id !== selected &&
      (channel.id === query || channelSearch((channel.type === 4 ? "Catégorie " : "Salon ") + channel.name).includes(query))
    ).sort((a, b) => Number(b.type === 4) - Number(a.type === 4) ||
      a.position - b.position || a.name.localeCompare(b.name, "fr"))
      .slice(0, 25).map(channel => ({
        name: ((channel.type === 4 ? "Catégorie · " : "Salon · #") + channel.name).slice(0, 100),
        value: channel.id,
      }));
    return { type: 8, data: { choices } };
  } catch {
    return emptyChannelChoices;
  }
}

async function copyPermissions(ids, confirmation, token, send) {
  const [sourceId, destinationId] = ids;
  if (!snowflake.test(sourceId) || !snowflake.test(destinationId) || sourceId === destinationId) {
    return privateReply("Choisis deux salons ou catégories distincts.");
  }
  if (!token) return privateReply("Nocti est en attente de configuration.");
  const signal = AbortSignal.timeout(2200);
  const headers = { authorization: "Bot " + token, "content-type": "application/json" };
  const path = id => "https://discord.com/api/v10/channels/" + id;

  try {
    const responses = await Promise.all(ids.map(id => send(path(id), { headers, signal })));
    const unreadable = responses.findIndex(response => !response.ok);
    if (unreadable !== -1) {
      const response = responses[unreadable];
      const side = unreadable === 0 ? "source" : "destination";
      const channel = "<#" + ids[unreadable] + ">";
      if ([403, 404].includes(response.status)) {
        return privateReply("Nocti ne peut pas ouvrir la " + side + " " + channel + ". Dans ses permissions, autorise explicitement Voir le salon pour Nocti.");
      }
      return privateReply("Discord n’a pas pu lire la " + side + " " + channel + " (HTTP " + response.status + ").");
    }
    const [source, destination] = await Promise.all(responses.map(response => response.json()));
    if ([source, destination].some((channel, index) => channel.id !== ids[index] || channel.guild_id !== GUILD ||
        !permissionChannelTypes.includes(channel.type) || !Array.isArray(channel.permission_overwrites))) {
      return privateReply("Cette commande accepte les salons et catégories de Noctiloom Studio.");
    }
    const from = normalizeOverwrites(source.permission_overwrites);
    const to = normalizeOverwrites(destination.permission_overwrites);
    if (JSON.stringify(from) === JSON.stringify(to)) {
      return privateReply("Les deux salons ont déjà les mêmes permissions spécifiques.");
    }
    const fingerprints = [permissionFingerprint(source, from), permissionFingerprint(destination, to)];

    if (!confirmation) {
      const differences = to.filter(entry => !from.some(incoming => incoming.id === entry.id && incoming.type === entry.type)).length;
      const warnings = destination.type === 4
        ? " Les salons synchronisés avec la catégorie de destination suivront aussi la modification."
        : destination.parent_id ? " Le salon peut se désynchroniser de sa catégorie." : "";
      const result = privateReply(
        "Copier les permissions de <#" + sourceId + "> vers <#" + destinationId + "> ?\n" +
        "**" + from.length + " règle(s)** seront copiées et **" + differences + " règle(s) propres à la destination** seront retirées." + warnings
      );
      result.data.components = [row({
        type: 2, style: 4, label: "Confirmer le remplacement",
        custom_id: permissionPrefix + [...ids, ...fingerprints, Math.floor(Date.now() / 1000).toString(36)].join(":"),
      })];
      return result;
    }

    const [sourceHash, destinationHash, timestamp] = confirmation;
    if (!/^[a-z0-9]+$/.test(timestamp ?? "") ||
        Math.abs(Math.floor(Date.now() / 1000) - parseInt(timestamp, 36)) > 300 ||
        fingerprints[0] !== sourceHash || fingerprints[1] !== destinationHash) {
      return privateReply("L’aperçu a expiré ou les permissions ont changé. Relance /nocti-permissions.");
    }
    const response = await send(path(destinationId), {
      method: "PATCH", signal,
      headers: { ...headers, "X-Audit-Log-Reason": "Nocti - copie des permissions depuis " + sourceId },
      body: JSON.stringify({ permission_overwrites: from }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      const code = Number.isInteger(error?.code) ? " · code Discord " + error.code : "";
      if (response.status === 403) {
        return privateReply("Discord refuse l’écriture sur <#" + destinationId + ">" + code +
          ". Dans les permissions de cette destination, autorise explicitement Gérer le salon et Gérer les permissions pour Nocti.");
      }
      return privateReply("Discord a refusé la copie vers <#" + destinationId + "> (HTTP " + response.status + code + ").");
    }
    return { type: 7, data: {
      content: "Permissions de <#" + sourceId + "> copiées vers <#" + destinationId + ">.",
      components: [], allowed_mentions: NO_MENTIONS,
    } };
  } catch {
    return privateReply("Discord n’a pas confirmé le résultat. Vérifie les permissions de la destination avant de réessayer.");
  }
}

export async function handle(request, env = process.env, send = fetch) {
  if (request.method !== "POST") return new Response("Nocti · Discord", { status: 405 });
  const timestamp = request.headers.get("x-signature-timestamp") ?? "";
  const signature = request.headers.get("x-signature-ed25519") ?? "";
  const publicKey = env.DISCORD_PUBLIC_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(publicKey) || !/^[a-f0-9]{128}$/i.test(signature) ||
      !/^\d{10}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp) * 1000) > 300000) {
    return new Response("Signature invalide", { status: 401 });
  }
  const raw = Buffer.from(await request.arrayBuffer());
  const key = createPublicKey({ key: Buffer.from("302a300506032b6570032100" + publicKey, "hex"), format: "der", type: "spki" });
  if (!verify(null, Buffer.concat([Buffer.from(timestamp), raw]), key, Buffer.from(signature, "hex"))) {
    return new Response("Signature invalide", { status: 401 });
  }
  let interaction;
  try { interaction = JSON.parse(raw); } catch { return new Response("Requête invalide", { status: 400 }); }
  if (interaction.type === 1) return Response.json({ type: 1 });
  if (interaction.application_id !== APPLICATION || interaction.guild_id !== GUILD || interaction.member?.user?.id !== OWNER) {
    return Response.json(interaction.type === 4 ? emptyChannelChoices : privateReply("Cette commande est réservée au propriétaire de Nocti sur Noctiloom Studio."));
  }
  const data = interaction.data;
  if (interaction.type === 2 && data?.name === "nocti") return Response.json(modal());
  if (interaction.type === 4 && data?.name === "nocti-permissions") {
    return Response.json(await permissionChannelChoices(data.options, env.DISCORD_BOT_TOKEN, send));
  }
  if (interaction.type === 2 && data?.name === "nocti-permissions") {
    const options = Object.fromEntries((data.options ?? []).map(({ name, value }) => [name, value]));
    return Response.json(await copyPermissions([options.source, options.destination], null, env.DISCORD_BOT_TOKEN, send));
  }
  if (interaction.type === 3 && data?.custom_id?.startsWith(permissionPrefix)) {
    const [source, destination, ...confirmation] = data.custom_id.slice(permissionPrefix.length).split(":");
    return Response.json(await copyPermissions([source, destination], confirmation, env.DISCORD_BOT_TOKEN, send));
  }
  if (interaction.type === 5 && data?.custom_id === "nocti:draft") return Response.json(preview(data));
  if (interaction.type === 3 && data?.custom_id?.startsWith("nocti:publish:")) {
    return Response.json(await publish(interaction, env.DISCORD_BOT_TOKEN, send));
  }
  return Response.json(privateReply("Relance /nocti pour préparer une annonce."));
}

export default { fetch: (request) => handle(request) };
