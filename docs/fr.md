# Keepa (prix Amazon)

Suivez les prix Amazon dans Gladys avec [Keepa](https://keepa.com) : chaque produit suivi devient un appareil Gladys avec son prix actuel, son prix le plus bas jamais vu et sa moyenne sur 90 jours, et vos scènes sont prévenues quand un prix baisse, atteint votre prix cible, touche son plus bas historique ou redevient disponible.

## Ce qu'il vous faut

- Un **abonnement à l'API Keepa** (payant) : souscrivez sur la [page API de Keepa](https://keepa.com/#!api) et copiez votre clé d'API privée. Keepa est un service en ligne : Gladys doit avoir accès à internet.
- L'**ASIN** de chaque produit à suivre : le code de 10 caractères dans l'adresse Amazon (`…/dp/B08N5WRWNW`). Vous pouvez aussi coller le lien complet du produit.

Chaque lecture d'un produit coûte **un jeton Keepa**. Votre abonnement recharge un nombre de jetons par minute : avec 10 produits lus toutes les heures, l'intégration consomme 240 jetons par jour.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Keepa (prix Amazon)** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

| Champ                                    | Ce qu'il faut saisir                                                                                                                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clé d'API Keepa                          | Votre clé privée, trouvée sur keepa.com.                                                                                                                                                           |
| Boutique Amazon                          | La boutique dont vous suivez les prix (amazon.fr, amazon.de, amazon.com…). Les prix sont dans sa devise.                                                                                           |
| Produits à suivre                        | ASIN ou liens de produits, séparés par des virgules. Ajoutez si vous le voulez un **prix cible** après deux-points, avec un point décimal : `B08N5WRWNW:199.99, B07XJ8C8F5`. 100 produits maximum. |
| Prix à suivre                            | Offre neuve la moins chère (Amazon ou vendeurs tiers, par défaut), vendu par Amazon, buy box (livraison comprise) ou offre d'occasion la moins chère.                                              |
| Seuil d'alerte de baisse (%)             | Baisse minimale, en pourcentage de la lecture précédente, qui déclenche **Baisse de prix** (5 % par défaut, 0 pour toute baisse).                                                                  |
| Intervalle de rafraîchissement (minutes) | Fréquence de lecture des prix, de 15 minutes à un jour (60 par défaut).                                                                                                                            |

Enregistrez, puis cliquez sur **Tester la connexion à Keepa** : le message indique votre solde de jetons et les entrées qui ne sont pas un produit valide. L'état de connexion de l'intégration passe au rouge quand Keepa refuse la clé, quand l'abonnement n'est pas actif ou quand les jetons sont épuisés.

## Appareils

Ouvrez l'onglet **Découverte** : chaque produit apparaît sous son nom Amazon. Ajoutez ceux que vous voulez. Chaque appareil a trois fonctionnalités en lecture seule, conservées en historique pour les graphiques :

- **Prix** : le prix actuel du type choisi (rien de nouveau n'est publié tant que le produit n'a pas d'offre) ;
- **Prix le plus bas** : le prix le plus bas jamais enregistré par Keepa ;
- **Prix moyen (90 jours)**.

Les prix survivent à un redémarrage (ils sont enregistrés dans le volume `/data` de l'intégration) : une alerte n'est jamais envoyée deux fois et un redémarrage ne coûte aucun jeton.

## Scènes et tableaux de bord

### Déclencheurs de scène

Chaque déclencheur peut être limité à un produit ; la scène reçoit le nom du produit, l'ASIN, le prix, la devise, le lien Amazon et le lien vers l'historique des prix Keepa.

- **Baisse de prix** : le prix a baissé d'au moins le seuil configuré depuis la lecture précédente (donne aussi le prix précédent et la baisse en pourcentage).
- **Prix cible atteint** : le prix a atteint ou est passé sous le prix cible indiqué dans la liste des produits (aussi à la première lecture d'un produit déjà sous sa cible).
- **Prix le plus bas jamais vu** : le prix est descendu au plus bas jamais enregistré par Keepa pour ce produit.
- **De nouveau disponible** : un produit qui n'avait plus d'offre est de nouveau disponible.

Chaque changement déclenche une seule fois : un prix qui reste bas ne répète pas l'alerte.

### Actions de scène

- **Rafraîchir les prix Amazon** : lit les prix maintenant, pour un produit ou pour tous. Sorties : le nombre de produits lus et les jetons Keepa restants.
- **Lire un prix Amazon** : donne les derniers prix connus d'un produit (nom, disponibilité, prix, prix le plus bas, moyenne sur 90 jours, prix cible, lien) aux actions suivantes — par exemple pour les envoyer dans un message.

### Widget de tableau de bord

Le widget **Prix Amazon** liste les produits suivis, les meilleures nouvelles en premier, avec un badge : cible atteinte, prix le plus bas, remise sur la moyenne à 90 jours ou indisponible. Touchez un produit pour voir ses détails et ses liens Amazon et Keepa. Il affiche aussi le solde de jetons Keepa, l'heure du dernier rafraîchissement et un bouton **Rafraîchir les prix**.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-keepa-prix-amazon/issues).
