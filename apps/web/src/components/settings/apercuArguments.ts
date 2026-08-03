import { parseCliArgs, scanCliArgs } from "@t3tools/shared/cliArgs";

/**
 * CE QUE TU VAS RÉELLEMENT LANCER — parce qu'un champ libre ne le dit pas.
 *
 * « Launch arguments » est une boîte de texte dont le contenu part tel quel
 * dans le lancement du CLI. Rien, dans l'écran, ne dit ce que la ligne va
 * devenir : ni comment elle est découpée, ni ce qui a été compris. On tape,
 * on espère, et on découvre au prochain démarrage de session — ou jamais,
 * parce qu'un argument mal compris ne fait pas toujours de bruit.
 *
 * L'aperçu répond à la seule question qui compte devant ce champ : « qu'est-ce
 * que j'obtiens ? ». Il montre les jetons EXACTS, produits par le découpeur de
 * production (`scanCliArgs`) — pas par une imitation qui dériverait de lui.
 *
 * ── L'alerte ────────────────────────────────────────────────────────────
 *
 * Un guillemet jamais refermé est silencieux : `--effort "high` rend
 * `["--effort", "high"]`, exactement comme si le guillemet n'avait pas existé.
 * Tant qu'il reste ouvert, tout ce qui suit est absorbé dans le MÊME jeton,
 * espaces compris — deux options tapées après lui n'en font plus qu'une, et
 * rien ne le signale.
 *
 * On ne CORRIGE pas la saisie : ce serait décider à la place de quelqu'un qui
 * sait peut-être ce qu'il fait. On la nomme.
 */
export interface ApercuDesArguments {
  /** Les jetons tels que le CLI les recevra, dans l'ordre. */
  readonly jetons: ReadonlyArray<string>;
  /** Ce qui cloche, en une phrase — ou `null` si la ligne est saine. */
  readonly alerte: string | null;
}

export function apercuDesArguments(saisie: string): ApercuDesArguments {
  const { tokens, guillemetOuvert } = scanCliArgs(saisie);

  if (guillemetOuvert === null) {
    return { jetons: tokens, alerte: null };
  }

  // Le message nomme le caractère ET la conséquence. Nos erreurs sont lues par
  // quelqu'un qui doit pouvoir agir : « guillemet ouvert » seul ne dit pas
  // quoi faire, ni ce qui se passe si on ne fait rien.
  const nom = guillemetOuvert === '"' ? 'guillemet double (")' : "apostrophe (')";
  return {
    jetons: tokens,
    alerte: `Un ${nom} est resté ouvert : tout ce qui le suit est réuni en un seul argument, espaces compris. Ferme-le, ou retire-le.`,
  };
}

/**
 * La ligne complète telle qu'elle sera lancée, commande comprise.
 *
 * Montrer les jetons sans la commande laisserait la moitié de la réponse dans
 * la tête du lecteur : c'est « codex app-server --chrome » qu'on lance, pas
 * « --chrome ». Le préfixe vient de l'appelant, parce qu'il diffère d'un
 * fournisseur à l'autre.
 */
export function ligneLancee(prefixe: ReadonlyArray<string>, jetons: ReadonlyArray<string>): string {
  return [...prefixe, ...jetons].map(citerSiNecessaire).join(" ");
}

/**
 * Un jeton se réaffiche entre guillemets DÈS QU'il en aurait besoin pour être
 * retapé à l'identique — espace, guillemet, ou jeton vide.
 *
 * Le jeton vide est le cas qu'on oublie : `--flag ""` produit une chaîne vide,
 * qui disparaîtrait purement de l'aperçu et ferait croire à un argument de
 * moins que ce qui part vraiment.
 */
function citerSiNecessaire(jeton: string): string {
  if (jeton.length === 0) return '""';
  if (!/[\s"']/.test(jeton)) return jeton;
  return `"${jeton.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/**
 * LA SECONDE LECTURE — celle de Claude, qui ne garde QUE les drapeaux.
 *
 * Codex passe les jetons verbatim à `codex app-server`. Claude, lui, fait
 * `parseCliArgs(launchArgs).flags` (`ClaudeAdapter.ts:3613`) : un
 * enregistrement. Le même champ, le même intitulé, deux destins.
 *
 * Trois choses y disparaissent en silence — mesurées le 03/08, pas déduites :
 *
 *   « --a 1 pos1 --b 2 pos2 » → positionnels `pos1`, `pos2` JETÉS
 *   « --config a --config b » → il ne reste que `config = b`
 *   « --chrome truc »         → `chrome = "truc"`, et non un drapeau + un mot
 *
 * Le troisième est le plus traître : on croit poser un drapeau booléen suivi
 * d'autre chose, on pose une option qui a mangé le mot d'après. Rien ne le
 * dit, ni à la saisie ni au lancement.
 */
export interface ApercuDesDrapeaux {
  /** Les drapeaux qui survivent, dans l'ordre de première apparition. */
  readonly drapeaux: ReadonlyArray<{ readonly nom: string; readonly valeur: string | null }>;
  /** Tout ce qui se perd ou se transforme, une phrase par cas. */
  readonly alertes: ReadonlyArray<string>;
}

/** Le nom d'un drapeau, ou `null` si le jeton n'en est pas un. */
function nomDuDrapeau(jeton: string): string | null {
  if (!jeton.startsWith("--")) return null;
  const reste = jeton.slice(2);
  if (reste.length === 0) return null;
  const egal = reste.indexOf("=");
  return egal === -1 ? reste : reste.slice(0, egal);
}

export function apercuDesDrapeaux(saisie: string): ApercuDesDrapeaux {
  const { tokens, guillemetOuvert } = scanCliArgs(saisie);
  const { flags, positionals } = parseCliArgs(saisie);
  const alertes: string[] = [];

  if (guillemetOuvert !== null) {
    alertes.push(apercuDesArguments(saisie).alerte ?? "");
  }

  // Les répétitions se comptent sur les JETONS, parce que l'enregistrement
  // rendu par `parseCliArgs` a déjà perdu la trace de ce qu'il a écrasé —
  // c'est précisément ce silence qu'on vient nommer.
  const vus = new Map<string, number>();
  for (const jeton of tokens) {
    const nom = nomDuDrapeau(jeton);
    if (nom !== null) vus.set(nom, (vus.get(nom) ?? 0) + 1);
  }
  const repetes = [...vus].filter(([, n]) => n > 1).map(([nom]) => `--${nom}`);
  if (repetes.length > 0) {
    alertes.push(
      `${repetes.join(", ")} ${repetes.length > 1 ? "sont écrits" : "est écrit"} plusieurs fois : seule la DERNIÈRE valeur est retenue, les précédentes disparaissent.`,
    );
  }

  if (positionals.length > 0) {
    alertes.push(
      `${positionals.map((mot) => `« ${mot} »`).join(", ")} ${positionals.length > 1 ? "ne seront pas transmis" : "ne sera pas transmis"} : ce fournisseur ne garde que les options commençant par « -- ».`,
    );
  }

  return {
    drapeaux: Object.entries(flags).map(([nom, valeur]) => ({ nom, valeur })),
    alertes,
  };
}
