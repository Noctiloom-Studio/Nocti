const API = "https://discord.com/api/v10";
const ID = /^\d{17,20}$/;
export const ROLE_BUTTON = "nocti:role:";
export const MAX_PANEL_ROLES = 24;
const BUTTONS_PER_ROW = 5;

function canOffer(role, guild) {
  return role && role.id !== guild && role.name !== "Noctien / Noctienne" && role.managed === false && role.permissions === "0";
}

function discordRequest(token, send) {
  const signal = AbortSignal.timeout(2400);
  return (path, method = "GET", body) => send(API + path, {
    method, signal,
    headers: { authorization: "Bot " + token, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function publishRolePanel(interaction, guild, token, send) {
  if (!token) return "Le jeton de Nocti n’est pas configuré.";
  const options = Object.fromEntries((interaction.data.options ?? []).map(({ name, value }) => [name, value]));
  const channel = options.salon;
  const ids = Array.from({ length: MAX_PANEL_ROLES }, (_, index) => options["role" + (index + 1)])
    .filter(id => id !== undefined);
  if (!ID.test(channel) || !ids.length || ids.some(id => !ID.test(id)) || new Set(ids).size !== ids.length) {
    return "Choisis un salon et des rôles différents.";
  }
  const roles = ids.map(id => interaction.data.resolved?.roles?.[id]);
  if (roles.some(role => !canOffer(role, guild))) {
    return "Choisis des rôles sans permissions générales. Les rôles gérés par Discord ou une intégration et le rôle communautaire de base sont exclus.";
  }

  const buttons = roles.map(role => ({
    type: 2, style: 2, label: role.name.slice(0, 80), custom_id: ROLE_BUTTON + role.id,
  }));
  const rows = [];
  for (let start = 0; start < buttons.length; start += BUTTONS_PER_ROW) {
    rows.push({ type: 1, components: buttons.slice(start, start + BUTTONS_PER_ROW) });
  }

  try {
    const request = discordRequest(token, send);
    const response = await request("/channels/" + channel + "/messages", "POST", {
      embeds: [{
        title: "Choisis tes rôles",
        description: "Clique sur un bouton pour ajouter ou retirer le rôle correspondant.",
        color: 0x83dfd5,
      }],
      components: rows,
      allowed_mentions: { parse: [] },
      nonce: interaction.id, enforce_nonce: true,
    });
    if (!response.ok) return "Nocti n’a pas pu publier. Vérifie ses permissions dans le salon choisi.";
    const message = await response.json();
    return "Panneau publié dans <#" + channel + ">. [Voir le message](https://discord.com/channels/" + guild + "/" + channel + "/" + message.id + ")";
  } catch {
    return "Discord n’a pas confirmé la publication. Vérifie le salon avant de réessayer.";
  }
}

export async function togglePanelRole(interaction, { application, guild }, token, send) {
  const id = interaction.data.custom_id.slice(ROLE_BUTTON.length);
  const member = interaction.member;
  if (!token || interaction.message?.author?.id !== application ||
      !ID.test(id) || !ID.test(member?.user?.id) || !Array.isArray(member.roles)) {
    return "Ce bouton de rôle est indisponible.";
  }

  try {
    const request = discordRequest(token, send);
    const response = await request("/guilds/" + guild + "/roles/" + id);
    if (!response.ok || !canOffer(await response.json(), guild)) {
      return "Ce rôle n’est plus disponible en libre-service.";
    }

    const remove = member.roles.includes(id);
    const result = await request("/guilds/" + guild + "/members/" + member.user.id + "/roles/" + id, remove ? "DELETE" : "PUT");
    if (!result.ok) return "Nocti n’a pas pu modifier ce rôle. Vérifie la permission Gérer les rôles et leur ordre sur le serveur.";
    return remove ? "Rôle retiré." : "Rôle ajouté.";
  } catch {
    return "Discord n’a pas confirmé la modification. Vérifie tes rôles avant de réessayer.";
  }
}
