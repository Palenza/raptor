import type { ServerProvider } from "@t3tools/contracts";

/**
 * LA ROTATION EST-ELLE SEULEMENT POSSIBLE ?
 *
 * Le reste de l'écran raconte l'état de chaque compte : qui est écarté,
 * pourquoi, jusqu'à quand. Personne ne disait la chose d'avant — celle qui
 * décide si tout cet appareillage veut dire quelque chose chez toi.
 *
 * Ordre fondateur du 03/08 : « Si une personne n'a qu'un seul compte, elle
 * n'aura pas le privilège de débloquer la rotation, puisqu'on ne va pas
 * rotationner sur un seul compte. C'est minimum deux comptes. »
 *
 * ── La subtilité qui rend « minimum deux » insuffisant ───────────────────
 *
 * La rotation ne franchit PAS la frontière d'un fournisseur. Vérifié sur le
 * chemin EXÉCUTÉ, jamais sur un commentaire — un commentaire est la mémoire
 * de quelqu'un, pas un état :
 *
 *   ProviderRuntimeIngestion.ts:804  lit le driver du compte mort
 *   ProviderRuntimeIngestion.ts:816  candidatsPourDriver({ instances, driver })
 *   comptesCandidats.ts:31           if (config.driver !== entree.driver) continue;
 *
 * Ce contrat : « Tous les comptes du MÊME driver ». Un
 * tour mort sur Claude ne peut pas repartir sur Codex — ni le modèle, ni
 * l'authentification, ni la facturation ne suivent.
 *
 * Donc un compte Claude + un compte Codex, c'est bien deux comptes, et c'est
 * ZÉRO rotation. Compter les comptes sans regarder leur fournisseur donnerait
 * exactement le faux positif le plus démoralisant : on annonce un relais qui
 * ne se déclenchera jamais, et le jour où le seul compte Max tombe, personne
 * ne comprend pourquoi rien n'a pris le relais.
 *
 * ── Ce que ce module NE fait pas ─────────────────────────────────────────
 *
 * Il ne juge pas la santé des comptes : deux comptes dont un est au mur
 * restent une rotation possible — c'est justement le cas qu'elle sert. Il
 * répond à « le montage peut-il relayer ? », pas à « relaie-t-il en ce
 * moment ? », qui est le métier de `rotationPresentation.logic`.
 */

export interface PiloteRelayable {
  readonly driver: string;
  readonly nom: string;
  readonly comptes: number;
}

export interface EtatDeRotation {
  /** Au moins un fournisseur a deux comptes ou plus. */
  readonly possible: boolean;
  /** Les fournisseurs qui peuvent relayer, du plus fourni au moins fourni. */
  readonly relayables: ReadonlyArray<PiloteRelayable>;
  /** Ceux qui n'ont qu'un compte — un de plus les débloquerait. */
  readonly solitaires: ReadonlyArray<PiloteRelayable>;
}

/** Le nombre de comptes à partir duquel un relais existe. Deux, par nature. */
export const COMPTES_MINIMUM_POUR_RELAYER = 2;

/**
 * Le nom qu'on montre pour un compte.
 *
 * `displayName` d'abord — c'est celui qu'on a choisi soi-même. À défaut, le
 * nom du pilote : jamais l'identifiant technique, qui ne dit rien à personne.
 */
function nomDuPilote(provider: ServerProvider): string {
  return provider.displayName ?? provider.driver;
}

/**
 * `nomLisible` traduit une clé de pilote en nom montrable — « claudeAgent »
 * devient « Claude ». Le catalogue qui sait faire ça vit dans les composants ;
 * ce module reste pur et se contente de l'accepter. Sans lui, on retombe sur
 * la clé technique, qui est laide mais jamais fausse.
 */
export function etatDeRotation(
  providers: ReadonlyArray<ServerProvider>,
  nomLisible?: (driver: string) => string | undefined,
): EtatDeRotation {
  const parPilote = new Map<string, { nom: string; comptes: number }>();

  for (const provider of providers) {
    // Un compte désactivé ne relaie rien : l'inclure gonflerait le compte et
    // promettrait un relais que le moteur ne tentera jamais.
    if (!provider.enabled) continue;
    const courant = parPilote.get(provider.driver);
    parPilote.set(provider.driver, {
      // Le nom du GROUPE est celui du pilote, pas celui d'un compte
      // particulier : « Claude », pas « Claude Perso ».
      nom: courant?.nom ?? nomLisible?.(provider.driver) ?? nomDuPilote(provider),
      comptes: (courant?.comptes ?? 0) + 1,
    });
  }

  const tous = [...parPilote]
    .map(([driver, { nom, comptes }]) => ({ driver, nom, comptes }))
    .toSorted((a, b) => b.comptes - a.comptes || a.driver.localeCompare(b.driver));

  const relayables = tous.filter((p) => p.comptes >= COMPTES_MINIMUM_POUR_RELAYER);
  return {
    possible: relayables.length > 0,
    relayables,
    solitaires: tous.filter((p) => p.comptes < COMPTES_MINIMUM_POUR_RELAYER),
  };
}

/**
 * La phrase montrée en haut de Fournisseurs, ou `null` s'il n'y a rien à dire.
 *
 * Rien à dire = aucun compte du tout. À ce moment-là l'écran a un problème
 * plus urgent que la rotation, et une bannière de plus serait du bruit sur un
 * écran déjà vide.
 */
export function phraseDeRotation(etat: EtatDeRotation): {
  readonly ton: "actif" | "inactif";
  readonly titre: string;
  readonly detail: string;
} | null {
  if (etat.relayables.length === 0 && etat.solitaires.length === 0) return null;

  // Les noms d'ici sont français — c'est la langue du code de ce dépôt. Les
  // TEXTES rendus sont anglais, comme partout ailleurs dans Raptor : une
  // phrase française au milieu de « Session · Weekly » ajouterait une langue
  // de plus à un écran qui en mélange déjà trop.

  if (!etat.possible) {
    const noms = etat.solitaires.map((p) => p.nom).join(", ");
    return {
      ton: "inactif",
      titre: "Rotation inactive",
      // On nomme le geste EXACT qui la débloque. « Ajoutez un compte » serait
      // faux : ajouter un compte d'un autre fournisseur ne change rien.
      detail: `Only one account on ${noms}. A failed turn is retried on another account of the SAME provider, so a second ${etat.solitaires[0]?.nom ?? ""} account is what turns this on.`,
    };
  }

  const actifs = etat.relayables.map((p) => `${p.nom} (${p.comptes} accounts)`).join(", ");
  const enAttente =
    etat.solitaires.length === 0
      ? ""
      : ` ${etat.solitaires.map((p) => p.nom).join(", ")} ${etat.solitaires.length > 1 ? "have" : "has"} a single account — no relay on that side.`;

  return {
    ton: "actif",
    titre: "Rotation active",
    detail: `A failed turn moves to another account on its own: ${actifs}.${enAttente}`,
  };
}
