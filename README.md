# Nocti pour Discord

La commande /nocti ouvre un formulaire pour choisir un jeu ou une appli, la catégorie, le titre, le contenu et le salon. Elle affiche un aperçu privé avant publication. Le texte saisi accepte le Markdown Discord. L’embed utilise la couleur du projet. Les mentions ne déclenchent aucune notification.

## Copier des permissions

Utilise `/nocti-permissions` et cherche le nom de la source et de la destination dans les deux champs. Les suggestions indiquent s’il s’agit d’un salon ou d’une catégorie. L’aperçu privé indique le nombre de règles copiées et le nombre de règles propres à la destination qui seront retirées. La confirmation remplace les permissions spécifiques des rôles et membres sur la destination. Les permissions générales du serveur ne sont pas modifiées. Les salons synchronisés avec une catégorie de destination suivent ses modifications.

La commande est réservée au propriétaire de Nocti sur le serveur. Le bot doit voir les deux salons et disposer des droits de gestion du salon et de ses permissions pour écrire sur la destination.

## Activation sur Vercel, depuis le navigateur

1. Importe le dépôt `Noctiloom-Studio/Nocti` dans un projet Vercel dédié. Le code peut être public.
2. Dans les variables de production du projet Vercel, configure `DISCORD_PUBLIC_KEY` avec la clé publique affichée dans General Information sur Discord Developer Portal. Configure `DISCORD_BOT_TOKEN` comme variable sensible avec le token du bot Nocti. Ne mets jamais le token dans GitHub.
3. Déploie en production avec ces deux variables. Le déploiement enregistre la commande /nocti sur le serveur Noctiloom Studio.
4. Dans Discord Developer Portal, sous General Information, règle Interactions Endpoint URL sur l’adresse publique de production Vercel suivie de `/api/discord`. Discord vérifie l’URL. Le point d’entrée doit être accessible sans écran de connexion Vercel.
5. Arrête la version Windows pour éviter qu’elle réenregistre son ancienne commande. Dans Discord, lance /nocti et teste dans un salon privé où Nocti a les permissions Voir le salon, Envoyer des messages et Intégrer des liens.

Le bot est configuré pour l’application Nocti existante et le serveur Noctiloom Studio. Le formulaire de cette version utilise le contenu saisi dans Discord.
