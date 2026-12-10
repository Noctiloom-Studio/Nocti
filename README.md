# Nocti pour Discord

La commande /nocti ouvre un formulaire pour choisir un jeu ou une appli, la catégorie, le titre, le contenu et le salon. Elle affiche un aperçu privé avant publication. Le texte saisi accepte le Markdown Discord. L’embed utilise la couleur du projet. Les mentions ne déclenchent aucune notification.

## Wiki des jeux

Tous les membres du serveur peuvent lancer `/nocti-wiki` et choisir Noctiloom Studio, la bibliothèque ou l’un des huit jeux. La réponse est privée, présentée dans un embed aux couleurs du projet. Les questions ambiguës, inconnues et protégées ont un titre adapté ; seules les questions inconnues admissibles proposent la transmission volontaire. Le bot recherche localement dans `data/nocti-wiki.json` (FAQ publique), avec le moteur `lib/wiki.js`. Les questions et leurs variantes sont normalisées ; les fautes simples sont tolérées et la catégorie sélectionnée est privilégiée à pertinence égale. En cas de correspondance ambiguë, Nocti demande une précision. Les questions non couvertes sont renvoyées vers le salon approprié. Le moteur ne génère pas de réponses et ne consulte pas les dépôts des jeux. Avant la recherche, un filtre distingue les demandes de révélations, les informations internes et les questions publiques. Il détecte notamment des variantes typographiques, des mots espacés et certaines tentatives de contournement. Les questions mixtes sensibles sont refusées. La réponse reste limitée à une entrée publique de la FAQ ou à un message prédéfini ; le filtre heuristique n’est pas une garantie de détection exhaustive. Ajoute dans la FAQ uniquement des informations publiques vérifiées, sans solution ni révélation.

Exécuter `npm test` sous Node.js 22 pour vérifier la FAQ, la recherche, la protection, les embeds, le circuit supervisé et les interactions HTTP signées (services Discord/GitHub simulés). Cette commande ne nécessite ni token Discord ni connexion réseau. Les essais en conditions réelles et la configuration du jeton restent obligatoires avant activation.

## Enrichissement supervisé du wiki

Lorsqu’une réponse est inconnue, le joueur peut choisir de transmettre sa question au créateur, sans pseudo ni identifiant ajoutés au message. Les demandes bloquées et les textes détectés comme contenant des coordonnées ne sont pas transmis. La détection des données personnelles reste heuristique : le joueur doit vérifier son texte. Les demandes sont envoyées uniquement en DM au propriétaire ; les doublons récents et les rafales sont limités à partir des 50 derniers messages du DM. Aucun stockage externe des questions brutes n’est ajouté.

Le propriétaire peut ignorer la demande ou rédiger une question et une réponse publiques dans Discord, puis confirmer l’ajout sur **dev**. Aucun texte de joueur n’est automatiquement publié. Seul le propriétaire peut confirmer, en DM ; les réponses sont ajoutées sans écraser les précédentes, avec contrôle du SHA GitHub. La nouvelle entrée ne devient active qu’après les tests, la fusion et le déploiement habituels.

Pour autoriser l’écriture, configurer `NOCTI_WIKI_GITHUB_TOKEN` comme variable sensible de l’environnement de production de Nocti dans Vercel : jeton GitHub fine-grained limité au dépôt **Nocti**, permission Contents: Read and write. Ne jamais remplacer le jeton de lecture des changelogs ni exposer ce jeton dans le dépôt. Le code cible exclusivement dev ; la protection de main côté GitHub est recommandée. Sans jeton, l’aperçu reste disponible mais aucune écriture n’est effectuée. Les messages privés du propriétaire doivent accepter les messages du bot. Les aperçus et la file de questions sont des messages Discord ; supprimer les messages concernés permet de les retirer de la file visible.

Avant le déploiement final du wiki, vérifier impérativement que le jeton dédié est présent dans Vercel, puis tester la transmission, la validation sur dev et les permissions du jeton. Ne pas déployer sur main tant que les tests n’ont pas été validés.

## Changelogs GitHub

`/nocti-changelog` prépare un brouillon modifiable à partir de la branche `main` du jeu ou de l’application sélectionné dans le champ `jeu`. Les titres de commits `feat:`, `fix:` et `perf:`, ainsi que les titres français formulés comme un ajout, une correction ou une amélioration, alimentent les sections joueurs. Relis le formulaire, puis publie depuis l’aperçu privé.

La commande choisit d’elle-même son point de départ. Elle reprend après le dernier changelog du projet dans le salon, ou après la date de la dernière annonce identifiable de Nocti parmi les 100 derniers messages. Au premier usage, elle compare avec la dernière release GitHub si elle existe. Sans repère, elle lit jusqu’aux 20 derniers commits de main. Elle écarte les changements internes et filtre les formulations similaires au contenu déjà annoncé dans ce salon. Relis le brouillon avant publication. Le champ `depuis` permet de choisir une autre référence.

Nocti doit pouvoir lire l’historique du salon. Les dépôts publics fonctionnent sans configuration supplémentaire. Un token GitHub en lecture seule peut être configuré via `NOCTI_GITHUB_TOKEN` sur Vercel.

## Copier des permissions

Utilise `/nocti-permissions` et cherche le nom de la source et de la destination dans les deux champs. Les suggestions indiquent s’il s’agit d’un salon ou d’une catégorie. L’aperçu privé indique le nombre de règles copiées et le nombre de règles propres à la destination qui seront retirées. La confirmation remplace les permissions spécifiques des rôles et membres sur la destination. Les permissions générales du serveur ne sont pas modifiées. Les salons synchronisés avec une catégorie de destination suivent ses modifications.

La commande est réservée au propriétaire de Nocti sur le serveur. Le bot doit voir les deux salons et disposer des droits de gestion du salon et de ses permissions pour écrire sur la destination.

## Rôles en libre-service

Le propriétaire peut publier un panneau avec `/nocti-roles` en choisissant un salon et jusqu’à 24 rôles existants. Un membre clique pour prendre ou retirer son propre rôle. La confirmation lui est visible à lui seul. Pour retirer un ancien panneau, supprime son message dans Discord.

Les rôles proposés doivent être dépourvus de permissions générales et ne peuvent pas être gérés par une intégration. Réserve ces rôles aux notifications ou aux accès que tu souhaites ouvrir en libre-service. Discord doit accorder à Nocti la permission **Gérer les rôles**, et le rôle de Nocti doit être placé au-dessus des rôles proposés. Nocti doit aussi pouvoir voir le salon du panneau, y envoyer des messages et intégrer des liens.

## Audit et export des permissions (lecture seule)

`/nocti-setup audit` compare les rôles et catégories existants aux noms attendus, signale les catégories de jeux visibles par @everyone ou invisibles au rôle seul, et fournit un rapport JSON privé. Il ne simule pas les droits cumulés d’un membre. Les catégories non créées sont signalées, jamais créées automatiquement.

`/nocti-setup export` joint une sauvegarde JSON privée des rôles et salons existants, de leurs identifiants, positions, couleurs et permissions générales/spécifiques. L’inventaire exclut les fils, les messages et les attributions individuelles des rôles. Les permissions individuelles sur les salons sont conservées dans les règles exportées. Ne pas publier ce fichier dans le dépôt public ni partager son lien.

Les deux sous-commandes sont réservées au propriétaire déjà identifié dans le code, sur le serveur officiel, même si d’autres membres ont le droit Administrateur. Elles utilisent uniquement les lectures Discord pour l’inventaire et une réponse éphémère pour transmettre le fichier. Aucun droit, rôle ou salon n’est modifié. Nocti doit pouvoir récupérer les rôles et salons du serveur. L’export doit être vérifié en conditions réelles avant de concevoir les commandes d’application/restauration.

## Simulation d’un référentiel privé

`/nocti-setup preview fichier:` accepte le plan JSON privé de type `nocti-permission-plan-draft` (schemaVersion 1, jusqu’à 1 Mio). Nocti lit la pièce jointe depuis le CDN Discord uniquement, sans y transmettre son token, puis récupère les rôles et salons réels. La simulation vérifie les identifiants, les permissions de référence, les doublons, les bits incompatibles et les règles individuelles inchangées. Un inventaire modifié ou incomplet entraîne un statut de conflit : réexporter et reconstruire le plan. Le rapport `server-preview.json` est privé et détaille les différences par salon, les modifications générales manuelles, les accès par rôle et les points de vigilance liés à Nocti et aux rôles protégés.

Cette simulation ne constitue pas une autorisation d’application. Elle ne modifie aucun droit, ne contrôle pas les membres ou les fils existants, ni les réglages d’intégration communautaire, et ne garantit pas que Discord autorisera chaque modification. Les droits calculés sont ceux d’un rôle seul avec @everyone, avant les modifications générales manuelles. L’application et la restauration unitaires sont décrites ci-dessous ; check reste à développer. Ne pas placer le plan ou le rapport réel dans GitHub.

## Application et restauration unitaires — première étape

`/nocti-setup apply fichier:PLAN salon:SALON` prépare un ticket signé privé contenant l’état avant et après. Télécharge ce ticket et garde-le hors du dépôt. Pour écrire, relance `/nocti-setup apply fichier:TICKET salon:SALON confirmer:True` dans les 10 minutes. Le plan brut ne peut jamais déclencher une écriture, même avec confirmer. Nocti relit les rôles, le salon, sa catégorie et les droits réels du bot et contrôle l’intégration communautaire avant chaque confirmation. Il bloque la perte de ses droits de gestion, les changements de permissions individuelles, les nouveaux droits de gestion non autorisés et les conflits avec l’état sauvegardé.

Pour revenir en arrière, utilise `/nocti-setup restore fichier:TICKET_APPLICATION salon:SALON` : Nocti prépare un nouveau ticket de restauration uniquement si le salon correspond toujours à l’état après application et que le contexte est inchangé. Télécharge le ticket de restauration et joins-le à la même commande avec `confirmer:True` dans les 10 minutes. Conserve les tickets hors du dépôt. Leur signature dépend du token du bot ; une rotation invalide les tickets existants.

Périmètre volontairement limité : un salon textuel, vocal, d’annonces ou forum (hors fils) par opération ; aucune écriture de catégorie ni de rôle général. Les règles de salons concernant des rôles élevés ne modifient pas les rôles eux-mêmes ; Discord reste décisionnaire pour l’autorisation. Un refus ou une réponse incertaine exige un nouvel export avant de réessayer. Discord ne fournit pas de transaction ni de compare-and-swap : éviter toute édition concurrente des permissions. Aucun essai automatique sur le serveur réel. Le traitement groupé des catégories synchronisées et check restent à développer. Ne jamais donner Administrateur au bot.

## Droits essentiels de Nocti

- `/nocti-setup bootstrap fichier:` lit le référentiel privé `nocti-permissions.json` (type `nocti-bot-permission-reference`, version 1), vérifie son serveur, rôle, masque et salon pilote, puis génère un rapport privé des autorisations manuelles à effectuer. Le référentiel est comparé à une liste fixe de neuf permissions ; il ne peut pas octroyer de droits.
- `/nocti-setup health` diagnostique les droits explicites du rôle Nocti, les droits cumulés de ses rôles réels et les règles individuelles par salon. Le rapport distingue les permissions manquantes et l'autorisation explicite de Gérer les permissions. Il signale Administrateur s’il est présent. Aucun droit modifié.
- `/nocti-setup repair salon:` prépare uniquement un ticket signé qui rend explicite Gérer les permissions sur le rôle Nocti dans un salon individuel, si le bot détient déjà effectivement ce droit et si les contrôles d’application passent. Pour confirmer, utilise `/nocti-setup apply` avec le ticket, le même salon et confirmer: vrai dans les dix minutes. Le retour arrière utilise restore. Une permission effective manquante ou un refus explicite exige une correction manuelle par le propriétaire. Le salon peut se désynchroniser de sa catégorie.

Les changements d'une seule règle utilisent PUT ou DELETE sur l'endpoint de permission du salon, sans renvoyer les autres règles. Les changements multiples conservent le mécanisme PATCH existant. Les refus remontent le code HTTP et, si fourni, le code numérique Discord. Cette étape ne garantit pas la résolution d’un refus 403. Aucun changement de hiérarchie, aucune attribution automatique d'Administrateur, aucune modification générale des rôles. Après une autorisation manuelle, relancer health et export avant de reconstruire les plans ; les anciens tickets peuvent être périmés. Ne pas publier les fichiers privés. Les trois commandes sont réservées au propriétaire.

## Configuration groupée par catégorie (phase pilote)

`/nocti-setup apply-category fichier:PLAN categorie:CATEGORIE` prépare un ticket privé signé (version 2). Il liste le nombre maximal d’écritures directes, les cibles et les propagations éventuellement possibles. Aucun changement avant confirmation. Télécharge et conserve le ticket, puis relance avec ce fichier, la même catégorie et `confirmer:True` dans les 10 minutes.

Discord peut propager les règles d’une catégorie à zéro, un ou plusieurs salons synchronisés. Nocti détache d’abord les exceptions si nécessaire, vérifie la catégorie après son écriture et ne traite ensuite que les salons encore non conformes. Seuls les états intermédiaires exacts prévus par le ticket sont acceptés. Les cas de synchronisation incompatibles sont refusés avant confirmation. Tous les chemins possibles, y compris les chemins inverses, sont contrôlés en préparation. Nocti doit bénéficier de Gérer les permissions explicitement dans toutes les cibles d’écriture possibles et conserver cette autorisation. Ne pas donner Administrateur.

**Reprise :** après un arrêt, exporte l’état réel et conserve le ticket initial. Utilise `apply-category fichier:TICKET_APPLICATION categorie:CATEGORIE confirmer:False` pour préparer uniquement les écritures restantes. Le nouveau ticket conserve la sauvegarde initiale. Confirme avec le nouveau fichier dans les dix minutes. Une reprise ne modifie rien tant qu’elle n’est pas confirmée.

**Restauration :** `/nocti-setup restore-category fichier:TICKET_APPLICATION categorie:CATEGORIE` prépare un retour arrière depuis l’état final ou un état intermédiaire reconnu. Confirme avec le nouveau ticket. Une restauration interrompue peut être reprise avec son ticket de restauration, en préparation sans confirmation. Les tickets d’application version 1 restent utilisables pour préparer une reprise ou une restauration si l’état correspond à un chemin reconnu et respecte les limites actuelles ; leur confirmation directe n’est plus acceptée. Une divergence externe, un changement de contexte ou un état non reconnu bloque l’opération. Conserver tous les tickets, en particulier le premier, et l’export réel avant toute nouvelle action.

Le pilote reste limité à six écritures directes potentielles par catégorie et un budget logiciel de 45 secondes, avec dix secondes réservées avant chaque nouvelle écriture. Aucun rôle général, création, suppression ou déplacement. Les opérations Discord ne sont pas atomiques : ne pas éditer les permissions en parallèle. Aucune écriture n’est retentée automatiquement. Les lectures respectent HTTP 429 avec deux nouvelles tentatives maximum et dans le budget commun. Le transport anticipe les fenêtres de limitation par route, bucket et ressource Discord, et respecte les limites globales signalées. Ce suivi est local à l’interaction, pas un verrou distribué. Après chaque écriture, le périmètre est lu en premier : une divergence évite trois lectures de contexte inutiles. Si le périmètre est conforme, les rôles, le membre bot et l’intégration communautaire restent vérifiés avant de poursuivre ou de déclarer le succès. Le dernier état vérifié sert au contrôle avant l’étape suivante. La fonction api/discord.js dispose d’une durée configurée de 60 secondes afin de réserver du temps à la réponse privée. Une propagation différée hors des états attendus, une réponse perdue ou un échec pendant la restauration peut nécessiter un nouvel export ou une intervention manuelle.

Le rapport privé d’arrêt indique les cibles vérifiées, les propagations constatées, les appels API et attentes préventives, la cible dont le résultat reste incertain, la conformité éventuelle de son périmètre avant un échec de lecture du contexte, l’heure de la dernière observation et les différences exactes par règle avec l’objectif. Une observation ancienne ne garantit pas l’état actuel. `/nocti-setup check fichier:PLAN` compare l’état réel aux cibles, y compris les différences de règles, les métadonnées des salons et les permissions générales des rôles. Ne vérifie pas les attributions aux membres ou les fils. Les tests simulent Discord ; l’application adaptative a été validée sur une catégorie réelle, mais la restauration groupée et le nouveau transport doivent encore être vérifiés en conditions réelles.

## Campagnes globales progressives (phase pilote)

`/nocti-setup apply-all fichier:PLAN confirmer:False` vérifie la totalité du référentiel contre un export actualisé et prépare la campagne. Les catégories déjà conformes sont ignorées. Toutes les catégories restantes doivent être réalisables et restaurables avec les autorisations explicites de Nocti ; les obstacles sont retournés dans un rapport privé, sans aucune écriture. Si le plan initial ne correspond plus à l’inventaire réel, il faut actualiser le plan.

Le premier ticket global signé contient les permissions initiales et cibles de toutes les catégories. Conserve-le avant toute confirmation. Avec `apply-all fichier:TICKET_GLOBAL confirmer:True`, Nocti ne traite que la catégorie sélectionnée par le ticket (ordre stable des identifiants). Le contexte global doit être identique à la préparation et les autres catégories restent vérifiées pendant l’étape. Après réussite, relance `apply-all` avec le ticket global initial et `confirmer:False` pour préparer la catégorie suivante. Confirme ce nouveau fichier dans les dix minutes. Le ticket original ne change pas et reste utilisable pour préparer les étapes après expiration de son délai de confirmation.

En cas d’arrêt, exporte l’état réel et prépare de nouveau avec le ticket global initial. Les états intermédiaires reconnus, y compris les propagations partielles, sont acceptés ; les modifications inconnues bloquent. Si toutes les catégories correspondent déjà à la cible, la préparation indique la conformité sans effectuer d’écriture. Aucune reprise en arrière-plan ni relance automatique d’écriture.

`/nocti-setup restore-all fichier:TICKET_GLOBAL_APPLICATION confirmer:False` prépare la restauration des catégories modifiées par la campagne, en ordre inverse. Les catégories initialement conformes ne sont pas annulées. Conserve le premier ticket global de restauration, puis utilise celui-ci pour préparer les étapes suivantes de restauration. Chaque étape nécessite sa propre confirmation explicite. Une restauration interrompue peut reprendre depuis un état intermédiaire reconnu. Les anciens tickets individuels ou groupés restent utilisables via leurs propres commandes, pas via restore-all.

Le mode global couvre au maximum 25 catégories et 150 éléments, sans salon hors catégorie ; au maximum six écritures potentielles et une seule catégorie par confirmation. Aucune modification des rôles généraux, aucune création, suppression, modification de hiérarchie, ni attribution Administrateur. Le mécanisme ne vérifie pas les attributions aux membres ou les fils ; les changements concurrents restent possibles, ne pas éditer les droits en parallèle. Les tests sont simulés : validation réelle nécessaire avant généralisation.

## Intégration communautaire — chantier 04.1

`/nocti-onboarding audit` produit un rapport JSON privé : état Communauté et Onboarding, modes standard et avancé, inventaire des salons publics ou accessibles par rôle seul, rôles libre-service candidats, droits généraux effectifs du bot et points à vérifier.

`/nocti-onboarding export` télécharge `nocti-onboarding-backup.json`, comprenant l'objet Onboarding retourné par Discord et l'inventaire des rôles et salons nécessaire à la préparation d'un futur plan. Conserver cette sauvegarde en privé, hors du dépôt.

Les deux sous-commandes sont réservées au propriétaire dans le serveur configuré. Seules des lectures des ressources du serveur sont effectuées. Aucune modification de l'intégration, des permissions V7, des membres, de la hiérarchie ni de l'état Communauté. Les réponses aux interactions sont privées. Les seuils de 7 salons et 5 salons publics en écriture sont des estimations locales, pas une validation par Discord ; le mode avancé inclut les salons associés aux questions. La sauvegarde ne couvre ni le guide du serveur ni l'acceptation du règlement ; elle n'est pas encore importable. Les commandes de prévisualisation, application et restauration feront l'objet d'un chantier séparé après audit réel.

Documentation : https://docs.discord.com/developers/resources/guild#guild-onboarding-object

### Prévisualisation — chantier 04.3

`/nocti-onboarding preview fichier:PROPOSITION sauvegarde:SAUVEGARDE_SOURCE` vérifie localement la proposition contre la sauvegarde source et un nouvel inventaire Discord. Les deux pièces jointes JSON sont contrôlées par le lecteur sécurisé existant. Le rapport privé `nocti-onboarding-preview.json` compare rôles, permissions, salons et paramètres natifs ; il valide les associations des dix rôles libre-service et évalue les seuils du mode avancé. Il indique les questions et réponses qui seraient supprimées, sans modifier ni vérifier les attributions aux membres. Le SHA-256 du fichier source est indicatif, non authentifié ; le contenu utile de la sauvegarde est comparé à l'inventaire réel.

Statuts : `conflict` (contexte modifié), `blocked` (contraintes locales non satisfaites), `review-only` (simulation sans blocage détecté). Aucun statut n'autorise l'écriture. La restauration native n'est pas validée et la sauvegarde n'est pas un ticket signé. Ne pas désactiver l'intégration pour essayer de contourner les contraintes ; conserver la V7. Aucun appel de modification de ressource du serveur n'est effectué.

### Panneau d’accueil complémentaire — chantier 04.4

L’intégration native reste inchangée. `/nocti-onboarding panel` (propriétaire seulement) prépare et contrôle le panneau d’accueil sans publication. `/nocti-onboarding panel confirmer:True` refait les contrôles et publie le panneau dans le salon accueil existant uniquement. Aucun rôle, salon, droit ou réglage natif n’est créé, modifié ou supprimé. La recherche d’un panneau déjà présent porte sur les 100 derniers messages ; en cas de résultat incertain, vérifier le salon avant de réessayer.

Les dix boutons permettent aux membres de retirer ou ajouter leur propre rôle de jeu, Noctien / Noctienne ou Playtests. Le bot vérifie l’auteur et le salon du panneau, les identifiants, les droits et la hiérarchie actuels, le périmètre des catégories et les rôles sans permissions générales. Les membres signalés comme pending ne peuvent pas obtenir de rôle ; une lecture fraîche du membre précède l’écriture. Une lecture après écriture vérifie le résultat. Les réponses aux clics sont privées. Le panneau ne donne aucun rôle automatiquement, n’altère pas les attributions existantes à sa publication et n’utilise aucun stockage de données de membres. Les clics concurrents ou les modifications manuelles concomitantes ne sont pas transactionnels. Les choix natifs Discord peuvent également affecter les mêmes rôles : le panneau n’est pas synchronisé avec les réponses natives. Les tests fonctionnels réels restent nécessaires avant diffusion.

## Activation sur Vercel, depuis le navigateur

1. Importe le dépôt `Noctiloom-Studio/Nocti` dans un projet Vercel dédié. Le code peut être public.
2. Dans les variables de production du projet Vercel, configure `DISCORD_PUBLIC_KEY` avec la clé publique affichée dans General Information sur Discord Developer Portal. Configure `DISCORD_BOT_TOKEN` comme variable sensible avec le token du bot Nocti. Ne mets jamais le token dans GitHub.
3. Déploie en production avec ces deux variables. Le déploiement enregistre la commande /nocti sur le serveur Noctiloom Studio.
4. Dans Discord Developer Portal, sous General Information, règle Interactions Endpoint URL sur l’adresse publique de production Vercel suivie de `/api/discord`. Discord vérifie l’URL. Le point d’entrée doit être accessible sans écran de connexion Vercel.
5. Arrête la version Windows pour éviter qu’elle réenregistre son ancienne commande. Dans Discord, lance /nocti et teste dans un salon privé où Nocti a les permissions Voir le salon, Envoyer des messages et Intégrer des liens.

Le bot est configuré pour l’application Nocti existante et le serveur Noctiloom Studio. Le formulaire de cette version utilise le contenu saisi dans Discord.
