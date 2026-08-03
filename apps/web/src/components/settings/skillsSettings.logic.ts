import type { ServerProvider, ServerProviderSkill } from "@t3tools/contracts";

/** Une skill, plus le provider qui la porte — sans ça, deux skills de même nom
 * venant de deux providers seraient indistinguables dans la liste. Absent pour
 * les skills d'un PROJET : le dossier `<projet>/.claude/skills` est le même
 * fichier quel que soit le compte qui le chargera, l'attribuer à l'un d'eux
 * serait inventer une provenance. */
export type SkillListee = ServerProviderSkill & { readonly provider?: string | undefined };

/**
 * La liste PLATE des skills de tous les providers, triée par nom.
 *
 * Extraite du composant pour être testable sans monter de React — comme
 * `session-logic` et `composer-logic`. Ce qui compte ici n'est pas le cas
 * nominal mais la DÉDUPLICATION : le même dossier de skills peut être partagé
 * par plusieurs instances de provider (Enzo a trois comptes Claude qui lisent
 * les mêmes skills). Sans dédup, il verrait chaque skill en triple et croirait
 * à un défaut.
 */
export function listerSkillsDesProviders(
  providers: ReadonlyArray<ServerProvider> | undefined,
): ReadonlyArray<SkillListee> {
  if (providers === undefined) return [];
  const parCle = new Map<string, SkillListee>();
  for (const provider of providers) {
    for (const skill of provider.skills ?? []) {
      // La CLÉ est le chemin quand il existe : c'est lui qui identifie une
      // skill sur le disque. Deux instances qui lisent le même dossier rendent
      // le même chemin, donc une seule entrée.
      const cle = skill.path || `${provider.instanceId}:${skill.name}`;
      if (parCle.has(cle)) continue;
      parCle.set(cle, { ...skill, provider: provider.displayName ?? provider.instanceId });
    }
  }
  return [...parCle.values()].toSorted((a, b) =>
    (a.displayName ?? a.name).localeCompare(b.displayName ?? b.name, "fr"),
  );
}

/**
 * Le filtre de recherche : nom, nom affiché et description.
 *
 * Une recherche qui cache une correspondance est cassée — la règle est reprise
 * d'Hermès (`609cd28b`), la seule moitié de leur travail sur le menu `/` qui
 * nous concerne. On cherche donc AUSSI dans la description : c'est souvent le
 * seul endroit où le mot qu'on a en tête se trouve.
 */
export function filtrerSkills(
  skills: ReadonlyArray<SkillListee>,
  recherche: string,
): ReadonlyArray<SkillListee> {
  const terme = recherche.trim().toLowerCase();
  if (terme.length === 0) return skills;
  return skills.filter((skill) =>
    [skill.name, skill.displayName, skill.description, skill.shortDescription]
      .filter((champ): champ is string => typeof champ === "string")
      .some((champ) => champ.toLowerCase().includes(terme)),
  );
}

/**
 * LE CHEMIN, RACCOURCI — mais jamais AMBIGU.
 *
 * La portée affichée disait « project » pour une skill vivant dans
 * `~/.claude/skills` : le découvreur l'avait bien trouvée sous
 * `<cwd>/.claude/skills`, donc « project » au sens du code — et « mon projet »
 * au sens du lecteur. Deux sens pour un mot, sur le seul repère de l'écran.
 *
 * On montre le chemin, qui n'a qu'un sens. Raccourci à ses deux derniers
 * segments parlants (`<dossier>/skills/<nom>` → `Palenza/…/ma-skill`), le
 * complet restant dans l'infobulle : un identifiant tronqué qui ne dit pas
 * qu'il l'est vaut le mensonge qu'il remplace.
 */
export function cheminLisible(chemin: string): string {
  const morceaux = chemin.split("/").filter(Boolean);
  // Le fichier terminal est toujours SKILL.md — il n'apprend rien, on le coupe.
  const utiles = morceaux.at(-1) === "SKILL.md" ? morceaux.slice(0, -1) : morceaux;
  const nom = utiles.at(-1) ?? chemin;
  // Le segment qui SITUE : le dossier au-dessus de `skills/`, c'est-à-dire
  // `.claude` → on remonte encore d'un cran pour tomber sur le vrai lieu.
  const iSkills = utiles.lastIndexOf("skills");
  const lieu = iSkills > 1 ? utiles[iSkills - 2] : iSkills === 1 ? utiles[0] : undefined;
  return lieu === undefined ? nom : `${lieu} › ${nom}`;
}

/* ────────────────────────────────────────────────────────────────────────────
 * QUEL PROJET LE PANNEAU REGARDE
 *
 * Les Réglages sont une route à part : au moment où on les ouvre, il n'y a
 * plus de fil à l'écran. Le projet « affiché » est donc celui du DERNIER fil
 * ouvert — la même clé que la reprise de session (`lastOpenedThreadKey`),
 * écrite à chaque entrée dans un fil.
 *
 * Le repli n'est pas un détail : sans lui, quelqu'un qui n'a jamais ouvert de
 * fil verrait un panneau vide sans savoir pourquoi. On prend alors le projet
 * le plus récemment touché — et on DIT lequel des deux chemins a servi, parce
 * que « le projet de ton fil » et « ton projet le plus récent » ne sont pas la
 * même affirmation.
 * ──────────────────────────────────────────────────────────────────────────── */

// Générique sur l'identifiant d'environnement : les tests le passent en chaîne
// nue, l'application en `EnvironmentId` marqué. Sans ça, le composant devrait
// re-marquer la valeur à la main — un cast, c'est-à-dire une promesse que le
// compilateur ne vérifie plus.
export interface FilPourProjet<EnvId extends string = string> {
  readonly environmentId: EnvId;
  readonly id: string;
  readonly projectId: string;
  readonly worktreePath?: string | null | undefined;
}

export interface ProjetPourSkills<EnvId extends string = string> {
  readonly environmentId: EnvId;
  readonly id: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly updatedAt: string;
}

export interface ProjetAffiche<EnvId extends string = string> {
  readonly environmentId: EnvId;
  readonly titre: string;
  /** Le dossier où les skills du projet sont VRAIMENT lues. */
  readonly cwd: string;
  readonly source: "fil" | "projet-le-plus-recent";
}

export function projetAffiche<EnvId extends string>(input: {
  readonly derniereCle: string | null | undefined;
  readonly fils: ReadonlyArray<FilPourProjet<EnvId>>;
  readonly projets: ReadonlyArray<ProjetPourSkills<EnvId>>;
}): ProjetAffiche<EnvId> | null {
  const parFil = projetDuDernierFil(input);
  if (parFil !== null) return parFil;

  // Le plus récemment TOUCHÉ, pas le premier de la liste : l'ordre d'arrivée
  // des projets ne veut rien dire pour qui regarde.
  let recent: ProjetPourSkills<EnvId> | null = null;
  for (const projet of input.projets) {
    if (recent === null || projet.updatedAt > recent.updatedAt) recent = projet;
  }
  if (recent === null) return null;
  return {
    environmentId: recent.environmentId,
    titre: recent.title,
    cwd: recent.workspaceRoot,
    source: "projet-le-plus-recent",
  };
}

function projetDuDernierFil<EnvId extends string>(input: {
  readonly derniereCle: string | null | undefined;
  readonly fils: ReadonlyArray<FilPourProjet<EnvId>>;
  readonly projets: ReadonlyArray<ProjetPourSkills<EnvId>>;
}): ProjetAffiche<EnvId> | null {
  const cle = input.derniereCle;
  if (typeof cle !== "string" || cle.length === 0) return null;
  // On coupe au PREMIER deux-points : un identifiant de fil peut légitimement
  // en contenir (même raison que `cibleDeReprise`).
  const coupure = cle.indexOf(":");
  if (coupure <= 0) return null;
  const environmentId = cle.slice(0, coupure);
  const threadId = cle.slice(coupure + 1);
  if (threadId.length === 0) return null;

  const fil = input.fils.find(
    (candidat) => candidat.environmentId === environmentId && candidat.id === threadId,
  );
  if (fil === undefined) return null;
  const projet = input.projets.find(
    (candidat) => candidat.environmentId === environmentId && candidat.id === fil.projectId,
  );
  if (projet === undefined) return null;

  // L'ARBRE DE TRAVAIL GAGNE. Un fil sur worktree tourne dans ce dossier-là :
  // c'est SON `.claude/skills` que l'agent charge, pas celui du dépôt
  // principal. Afficher les skills de la racine serait montrer un autre
  // dossier que celui qui s'exécute.
  const cwd = fil.worktreePath ?? projet.workspaceRoot;
  // On rend l'identifiant du PROJET trouvé, pas la chaîne découpée de la clé :
  // ce sont les mêmes caractères, mais seul le premier porte encore sa marque.
  return { environmentId: projet.environmentId, titre: projet.title, cwd, source: "fil" };
}

/* ────────────────────────────────────────────────────────────────────────────
 * DEUX SOURCES, JAMAIS UN SEUL COMPTE
 * ──────────────────────────────────────────────────────────────────────────── */

export interface SkillsSeparees {
  /** `<projet>/.claude/skills` — lues pour le projet affiché. */
  readonly projet: ReadonlyArray<SkillListee>;
  /** Le dossier de compte (`~/.claude/skills` et ses jumeaux par instance). */
  readonly globales: ReadonlyArray<SkillListee>;
  /**
   * Ni l'un ni l'autre : des skills que l'instantané du provider a trouvées
   * sous le dossier de travail du SERVEUR, qui n'est pas le projet regardé.
   * Elles existent, elles ne sont pas à ce projet, et les jeter en douce
   * serait cacher une skill à qui vient justement voir ses skills.
   */
  readonly autres: ReadonlyArray<SkillListee>;
}

const PORTEES_DE_COMPTE = new Set(["user", "personal"]);

/**
 * Sépare, ne fusionne pas.
 *
 * Fusionner donnerait un total juste et une PROVENANCE fausse : c'est
 * exactement le « 1 sur 1 » qu'on remplace, un nombre qui ne dit pas sur quoi
 * il porte. Chaque groupe répond à une question différente, et la seule chose
 * qu'on déduplique est la même skill vue deux fois.
 */
export function separerSkills(input: {
  readonly duProjet: ReadonlyArray<ServerProviderSkill>;
  readonly providers: ReadonlyArray<ServerProvider> | undefined;
}): SkillsSeparees {
  const projet = [...input.duProjet].toSorted(parNomAffiche);
  const cheminsDuProjet = new Set(projet.map((skill) => skill.path));

  const globales: Array<SkillListee> = [];
  const autres: Array<SkillListee> = [];
  for (const skill of listerSkillsDesProviders(input.providers)) {
    // Déjà comptée comme skill du projet : la même skill dans deux groupes
    // gonflerait le total de la seule façon qui trompe vraiment.
    if (cheminsDuProjet.has(skill.path)) continue;
    // La portée VIDE ne prouve rien. La ranger d'office en « globale »
    // fabriquerait une provenance qu'on n'a pas ; elle va donc dans le groupe
    // qui n'affirme rien, où son chemin reste visible.
    if (PORTEES_DE_COMPTE.has(skill.scope?.trim().toLowerCase() ?? "")) {
      globales.push(skill);
    } else {
      autres.push(skill);
    }
  }
  return { projet, globales, autres };
}

function parNomAffiche(a: ServerProviderSkill, b: ServerProviderSkill): number {
  return (a.displayName ?? a.name).localeCompare(b.displayName ?? b.name, "fr");
}

/** Où en est la lecture du dossier de skills du projet. */
export type LectureDuProjet = "connue" | "en-cours" | "echouee";

/**
 * LE COMPTE QUI DIT SUR QUOI IL PORTE.
 *
 * « 1 sur 1 » laissait croire qu'il n'y avait qu'une skill au monde. Chaque
 * nombre porte donc ici son groupe, et un groupe vide n'est pas passé sous
 * silence : zéro dans ce projet est une information, pas un blanc.
 *
 * `lecture` n'est pas un ornement. Tant qu'on n'a pas la réponse du serveur, la
 * liste du projet est vide — et écrire « 0 dans ce projet » ferait passer une
 * ATTENTE, ou une PANNE, pour une mesure. Zéro compté et zéro reçu ne sont pas
 * le même fait, et c'est le second qui ment.
 */
export function resumeDesSkills(separees: SkillsSeparees, lecture: LectureDuProjet): string {
  const duProjet =
    lecture === "connue"
      ? `${separees.projet.length} dans ce projet`
      : lecture === "en-cours"
        ? "projet en cours de lecture"
        : "projet non lu";
  const morceaux = [
    duProjet,
    `${separees.globales.length} ${separees.globales.length > 1 ? "globales" : "globale"}`,
  ];
  if (separees.autres.length > 0) {
    morceaux.push(`${separees.autres.length} hors de ce projet`);
  }
  return morceaux.join(" · ");
}
