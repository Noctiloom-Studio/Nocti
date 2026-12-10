import { ONBOARD_BUTTON, welcomeCommand } from "../lib/welcome-panel.js";
import { onboardingCommand } from "../lib/onboarding.js";
import { categoryCommand } from "../lib/server-category.js";
import { permissionHealth } from "../lib/bot-permissions.js";
import { snapshot as permissionSnapshot } from "../lib/server-setup.js";
import { permissionWrite } from "../lib/server-write.js";
import { setupReadOnly } from "../lib/server-setup.js";
import { createHash, createPublicKey, verify } from "node:crypto";
import { ROLE_BUTTON, publishRolePanel, togglePanelRole } from "../lib/reaction-roles.js";
import { wikiPlayerReply, wikiReviewInteraction } from "../lib/wiki-review.js";
import { imageButton, imageModal, readSelection, downloadImages, imageEmbeds, multipart, previewSelection, isAnnouncementPreview, deferredUpdate } from "../lib/announcement-images.js";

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
  tavern: ["Tavern to Crown", 0xc89252, "https://noctiloom-studio.github.io/Tavern-to-Crown/"],
  other: ["Autre projet", 0x83dfd5],
};
const RELEASE_REPOS = {
  "aetherium": "Aetherium",
  "afterglow": "Afterglow",
  "outer": "Outer-Reach",
  "dumpling": "Dumpling-Legends",
  "sunrain": "SunRain",
  "tidelands": "Tidelands",
  "last": "Last-Signal",
  "tavern": "Tavern-to-Crown",
  "library": "Noctiloom-Studio.github.io",
  "nocti": "Nocti"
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

function preview(data, changelog = null) {
  const fields = Object.fromEntries(data.components.map(({ component }) => [component.custom_id, component]));
  const projectKey = changelog?.projectKey ?? fields.project?.values?.[0];
  const typeKey = changelog ? 'update' : fields.category?.values?.[0];
  const project = Object.hasOwn(PROJECTS, projectKey) && PROJECTS[projectKey];
  const category = Object.hasOwn(TYPES, typeKey) && TYPES[typeKey];
  const channel = changelog?.channel ?? fields.channel?.values?.[0];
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
      ...(changelog ? { url: releaseCommitUrl(projectKey, changelog.sha) } : {}),
    }],
    allowed_mentions: NO_MENTIONS,
    components: [row({ type: 2, style: 3, label: "Publier dans le salon", custom_id: "nocti:publish:" + channel + ":" + projectKey + (changelog ? ":" + changelog.sha : "") }, ...playLink(url, name)), row(imageButton)],
  } };
}

async function publish(interaction, token, send, prepared = null) {
  const [, , channel, projectKey, sha] = interaction.data.custom_id.split(":");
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
    const signal = AbortSignal.timeout(prepared ? 15000 : 2200);
    if (sha) {
      if (!commitSha.test(sha) || embed.url !== releaseCommitUrl(projectKey, sha)) return privateReply("Cet aperçu de changelog est invalide.");
      const { checkpoint } = await readChangelogHistory(channel, projectKey, token, send, signal);
      if (checkpoint && (checkpoint.sha === sha || BigInt(checkpoint.messageId) > BigInt(source.id))) {
        return privateReply("Une annonce plus récente existe déjà dans ce salon. Relance /nocti-changelog.");
      }
    }
    const selection = prepared ?? previewSelection(source);
    if (!prepared && selection.attachments.length) return privateReply("Ajoute à nouveau les illustrations.");
    const files = prepared?.files ?? [];
    const images = [...files.map(f => "attachment://" + f.filename), ...selection.urls];
    const payload = {
      embeds: imageEmbeds(embed, images),
      components: links.length ? [row(...links)] : [], allowed_mentions: NO_MENTIONS,
      nonce: source.id, enforce_nonce: true,
    };
    const transfer = multipart(payload, files);
    const response = await send("https://discord.com/api/v10/channels/" + channel + "/messages", {
      method: "POST", headers: { authorization: "Bot " + token, ...transfer.headers },
      body: transfer.body, signal,
    });
    if (response.status === 403 || response.status === 404) {
      return privateReply("Vérifie que Nocti peut voir ce salon, envoyer des messages, intégrer des liens et joindre des fichiers si nécessaire.");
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

const commitSha = /^[a-f0-9]{40}$/i;
const githubRef = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,99}$/;

function releaseCommitUrl(projectKey, sha) {
  return "https://github.com/Noctiloom-Studio/" + RELEASE_REPOS[projectKey] + "/commit/" + sha;
}

async function readChangelogHistory(channel, projectKey, token, send, signal) {
  const response = await send("https://discord.com/api/v10/channels/" + channel + "/messages?limit=100", {
    headers: { authorization: "Bot " + token }, signal,
  });
  if (!response.ok) throw Error("Nocti doit pouvoir voir ce salon et lire son historique.");
  const messages = await response.json();
  const prefix = releaseCommitUrl(projectKey, "");
  const project = PROJECTS[projectKey][0];
  const points = [];
  let checkpoint = null;
  let previousAnnouncement = null;
  for (const message of messages) {
    if (message.author?.id !== APPLICATION || !snowflake.test(message.id)) continue;
    const embed = message.embeds?.[0];
    const sha = embed?.url?.startsWith(prefix) ? embed.url.slice(prefix.length) : "";
    const marked = commitSha.test(sha);
    if (marked) checkpoint ??= { sha, messageId: message.id };
    if (!marked && !["Mise à jour", "Sortie"].some(type => embed?.author?.name === project + " · " + type)) continue;
    const sentAt = Date.parse(message.timestamp);
    if (Number.isFinite(sentAt)) previousAnnouncement ??= sentAt;
    for (const text of [embed.description, ...(embed.fields ?? []).map(field => field.value)]) {
      points.push(...(text ?? "").split("\n").map(line => line.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean));
    }
  }
  return { checkpoint, previousAnnouncement, points };
}

function changelogWords(line) {
  const ignored = new Set(["ajout", "ajoute", "corrige", "correction", "ameliore", "amelioration", "mise", "jour",
    "les", "des", "dans", "une", "pour", "sur", "par", "avec", "est", "plus", "jeu"]);
  return new Set((line.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])
    .filter(word => !ignored.has(word)));
}

function draftFromCommits(commits, previousPoints) {
  const sections = { "Nouveautés": [], "Améliorations": [], "Corrections": [] };
  const skipped = /spoiler|secret|signature|solution|debug|workflow|readme|refactor|refonte interne|^merge\b|\[interne\]|\b(ci|chore|tests?|prototype|lint)\b/i;
  const seen = previousPoints.map(changelogWords).filter(words => words.size > 0);
  for (const { commit } of commits) {
    const subject = commit.message.split("\n")[0].trim();
    if (skipped.test(subject)) continue;
    const match = /^(feat|fix|perf)(?:\([^)]*\))?!?:\s*(.+)$/i.exec(subject);
    const kind = match?.[1].toLowerCase() ??
      (/^(ajoute|ajout|introduit|nouveaute|nouveauté)\b/i.test(subject) ? "feat" :
       /^(corrige|correction|répare)\b/i.test(subject) ? "fix" :
       /^(améliore|optimise|rééquilibre|affine|chargement)\b/i.test(subject) ? "perf" : null);
    if (!kind) continue;
    const section = ({ feat: "Nouveautés", fix: "Corrections", perf: "Améliorations" })[kind];
    if (sections[section].length >= 5) continue;
    const raw = (match?.[2] ?? subject)
      .replace(/[@<>]/g, "")
      .replace(/\s+\(#\d+\)$/, "")
      .replace(/^(?:ajoute|introduit)\s+/i, "Ajout ")
      .replace(/^corrige\s+/i, "Correction de ")
      .replace(/^améliore\s+/i, "Amélioration de ")
      .replace(/\s+/g, " ").trim().slice(0, 170);
    if (!raw) continue;
    const words = changelogWords(raw);
    if (!words.size) continue;
    const repeated = seen.some(previous => {
      const common = [...words].filter(word => previous.has(word)).length;
      return common === words.size && common === previous.size ||
        common >= 4 && common / (words.size + previous.size - common) >= 0.8;
    });
    if (repeated) continue;
    seen.push(words);
    sections[section].push(raw[0].toLocaleUpperCase("fr") + raw.slice(1));
  }
  return Object.entries(sections).filter(([, lines]) => lines.length).map(([section, lines]) =>
    "## " + section + "\n" + lines.map(line => "- " + line).join("\n")).join("\n\n");
}

async function changelogDraft(options, env, send) {
  const { salon: channel, depuis: manual } = options;
  const projectKey = options.jeu ?? options.projet;
  if (!Object.hasOwn(RELEASE_REPOS, projectKey) || !snowflake.test(channel)) {
    return privateReply("Choisis un jeu et un salon de publication.");
  }
  if (manual !== undefined && (!githubRef.test(manual) || manual.includes("..") || manual === "main")) {
    return privateReply("Indique un tag ou un SHA GitHub valide dans depuis.");
  }
  if (!env.DISCORD_BOT_TOKEN) return privateReply("Nocti est en attente de configuration.");
  const signal = AbortSignal.timeout(2400);
  const api = "https://api.github.com/repos/Noctiloom-Studio/" + RELEASE_REPOS[projectKey];
  const headers = { accept: "application/vnd.github+json", "user-agent": "Nocti-Noctiloom-Studio" };
  if (env.NOCTI_GITHUB_TOKEN) headers.authorization = "Bearer " + env.NOCTI_GITHUB_TOKEN;
  const github = path => send(api + path, { headers, signal });
  try {
    const [main, history, release] = await Promise.all([
      github("/commits?sha=main&per_page=20"),
      readChangelogHistory(channel, projectKey, env.DISCORD_BOT_TOKEN, send, signal),
      manual ? null : github("/releases/latest"),
    ]);
    if (!main.ok) return privateReply("Impossible de lire la branche main sur GitHub (HTTP " + main.status + ").");
    const recent = await main.json();
    const sha = recent[0]?.sha;
    if (!commitSha.test(sha)) return privateReply("GitHub n’a pas donné de commit main valide.");
    const checkpoint = history.checkpoint;
    const releaseTag = release?.ok && !checkpoint && !history.previousAnnouncement ? (await release.json()).tag_name : null;
    const base = manual ?? checkpoint?.sha ?? releaseTag;
    let commits;
    let basis;
    if (base) {
      if (base === sha) return privateReply("Tout ce qui est sur main figure déjà dans le dernier changelog de ce salon.");
      const comparison = await github("/compare/" + encodeURIComponent(base) + "..." + sha + "?per_page=100");
      if (!comparison.ok) return privateReply("GitHub a refusé la comparaison (HTTP " + comparison.status + "). Vérifie le point de départ.");
      const result = await comparison.json();
      if (result.status === "identical" && !manual && !checkpoint) {
        commits = recent;
        basis = "Premier brouillon · release actuelle et commits récents";
      } else {
        if (result.status === "identical") return privateReply("Main ne contient aucun changement depuis ce point de départ.");
        if (result.status !== "ahead") return privateReply("Le point de départ doit appartenir à l’historique de main.");
        if (!Array.isArray(result.commits)) return privateReply("GitHub n’a pas fourni de liste de changements exploitable.");
        if (result.total_commits > result.commits.length) {
          return privateReply("Il y a plus de 100 commits à relire. Indique une référence plus récente dans depuis pour couvrir la période voulue.");
        }
        commits = result.commits.slice().reverse();
        basis = manual ? "Depuis la référence choisie" : checkpoint ? "Depuis le dernier changelog publié" : "Depuis la dernière release GitHub";
      }
    } else {
      commits = history.previousAnnouncement ? recent.filter(item => Date.parse(item.commit.committer?.date) > history.previousAnnouncement) : recent;
      basis = history.previousAnnouncement ? "Depuis la dernière annonce retrouvée · fenêtre de 20 commits" : "Premier brouillon · 20 derniers commits au maximum";
    }
    const draft = draftFromCommits(commits, history.points);
    if (!draft) return privateReply("Je n’ai trouvé aucun changement à proposer pour les joueurs sur cette période. Rien n’a été publié.");
    return { type: 9, data: {
      title: "Relire le changelog",
      custom_id: ["nocti", "changelog", channel, projectKey, sha].join(":"),
      components: [
        label("Titre", { type: 4, custom_id: "headline", style: 1, max_length: 120, value: PROJECTS[projectKey][0] + " — Mise à jour" }),
        { ...label("Texte à vérifier avant publication", { type: 4, custom_id: "body", style: 2, max_length: 3900, value: draft }),
          description: basis },
      ],
    } };
  } catch (error) {
    return privateReply(error.message === "Nocti doit pouvoir voir ce salon et lire son historique." ? error.message :
      "GitHub ou Discord n’a pas répondu à temps. Réessaie dans un instant.");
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
  const data = interaction.data;
  const wikiReview = await wikiReviewInteraction(interaction, env, send, {app:APPLICATION,guild:GUILD,owner:OWNER});
  if (wikiReview) return Response.json(wikiReview);
  if (interaction.application_id === APPLICATION && interaction.guild_id === GUILD &&
      interaction.type === 2 && data?.name === "nocti-wiki") {
    const { jeu, question } = Object.fromEntries((data.options ?? []).map(({ name, value }) => [name, value]));
    return Response.json(wikiPlayerReply(jeu, question, env));
  }
  if (interaction.application_id === APPLICATION && interaction.guild_id === GUILD &&
      interaction.type === 3 && data?.custom_id?.startsWith(ROLE_BUTTON)) {
    return Response.json(privateReply(await togglePanelRole(interaction, {
      application: APPLICATION, guild: GUILD,
    }, env.DISCORD_BOT_TOKEN, send)));
  }
  if (interaction.type === 3 && data?.custom_id?.startsWith(ONBOARD_BUTTON)) return welcomeCommand(interaction, env, send, {app:APPLICATION,guild:GUILD,owner:OWNER});
  if (interaction.application_id !== APPLICATION || interaction.guild_id !== GUILD || interaction.member?.user?.id !== OWNER) {
    return Response.json(interaction.type === 4 ? emptyChannelChoices : privateReply("Cette commande est réservée au propriétaire de Nocti sur Noctiloom Studio."));
  }
  if (interaction.type === 2 && data?.name === "nocti-onboarding" && data.options?.[0]?.name === "panel") return welcomeCommand(interaction, env, send, {app:APPLICATION,guild:GUILD,owner:OWNER});
  if (interaction.type === 2 && data?.name === "nocti-onboarding") return onboardingCommand(interaction, env, send, {app:APPLICATION,guild:GUILD,owner:OWNER});
  if (interaction.type === 2 && data?.name === "nocti-setup") {
    if (["apply","restore"].includes(data.options?.[0]?.name)) return permissionWrite(interaction, env, send, {app:APPLICATION,guild:GUILD,owner:OWNER});
    if (["bootstrap","health","repair"].includes(data.options?.[0]?.name)) return permissionHealth(interaction, env, send, {app:APPLICATION,guild:GUILD,owner:OWNER}, permissionSnapshot);
    if (["apply-category","restore-category","check","apply-all","restore-all"].includes(data.options?.[0]?.name)) return categoryCommand(interaction, env, send, {app:APPLICATION,guild:GUILD,owner:OWNER});
    return setupReadOnly(interaction, env, send, {app:APPLICATION,guild:GUILD,owner:OWNER});
  }
  if (interaction.type === 2 && data?.name === "nocti-roles") {
    return Response.json(privateReply(await publishRolePanel(interaction, GUILD, env.DISCORD_BOT_TOKEN, send)));
  }
  if (interaction.type === 2 && data?.name === "nocti") return Response.json(modal());
  if (interaction.type === 2 && data?.name === "nocti-changelog") {
    const options = Object.fromEntries((data.options ?? []).map(({ name, value }) => [name, value]));
    return Response.json(await changelogDraft(options, env, send));
  }
  if (interaction.type === 5 && data?.custom_id?.startsWith("nocti:changelog:")) {
    const [, , channel, projectKey, sha] = data.custom_id.split(":");
    if (!commitSha.test(sha) || !Object.hasOwn(RELEASE_REPOS, projectKey)) return Response.json(privateReply("Brouillon invalide."));
    return Response.json(preview(data, { channel, projectKey, sha }));
  }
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
  if (interaction.type === 3 && data?.custom_id === "nocti:images") {
    if (!isAnnouncementPreview(interaction.message, APPLICATION)) return Response.json(privateReply("Cet aperçu a expiré."));
    return Response.json(imageModal());
  }
  if (interaction.type === 5 && data?.custom_id === "nocti:images:submit") {
    const source = interaction.message;
    if (!isAnnouncementPreview(source, APPLICATION)) return Response.json(privateReply("Cet aperçu a expiré."));
    let selection;
    try { selection = readSelection(data); } catch (error) { return Response.json(privateReply(error.message)); }
    const content = source.content.split("\n")[0] + (selection.attachments.length + selection.urls.length ? "\nIllustrations : " + (selection.attachments.length + selection.urls.length) : "");
    const payload = files => ({
      content, embeds: imageEmbeds(source.embeds[0], [...files.map(f => "attachment://" + f.filename), ...selection.urls]),
      components: source.components, attachments: [], allowed_mentions: NO_MENTIONS,
    });
    if (!selection.attachments.length) return Response.json({type:7,data:payload([])});
    return deferredUpdate(interaction, APPLICATION, send, async patch => {
      const files = await downloadImages(selection.attachments, send);
      await patch(payload(files), files);
    });
  }
  if (interaction.type === 3 && data?.custom_id?.startsWith("nocti:publish:")) {
    if (interaction.message?.attachments?.length) {
      if (!isAnnouncementPreview(interaction.message, APPLICATION)) return Response.json(privateReply("Cet aperçu a expiré."));
      let selection;
      try { selection = previewSelection(interaction.message); } catch (error) { return Response.json(privateReply(error.message)); }
      return deferredUpdate(interaction, APPLICATION, send, async patch => {
        const files = await downloadImages(selection.attachments, send);
        const result = await publish(interaction, env.DISCORD_BOT_TOKEN, send, {...selection, files});
        if (result.type === 7) await patch({...result.data, attachments: []});
        else await patch({content: interaction.message.content.split("\n")[0] + "\n" + result.data.content});
      });
    }
    return Response.json(await publish(interaction, env.DISCORD_BOT_TOKEN, send));
  }
  return Response.json(privateReply("Relance /nocti pour préparer une annonce."));
}

export default { fetch: (request) => handle(request) };
