// @effect-diagnostics nodeBuiltinImport:off - Ce garde LIT les sources de l'app web : il lui faut le disque brut, pas une couche Effect.
/**
 * UNE ADRESSE N'ARRIVE JAMAIS NUE À L'ÉCRAN.
 *
 * Le masquage existait déjà — `RedactedSensitiveText` floute l'adresse et la
 * révèle au clic — et il ne servait qu'à UN endroit sur trois. Deux surfaces
 * l'affichaient en clair, en permanence :
 *
 *   - `settings/TableauLocalSettings.tsx` : les trois comptes Claude, dans la
 *     page des réglages ;
 *   - `chat/ContextWindowMeter.tsx` : les mêmes comptes sous le rond de
 *     contexte — la pire des deux, parce que ce rond est visible à chaque
 *     instant du travail et part donc dans chaque capture d'écran, chaque
 *     partage de fenêtre, chaque démo.
 *
 * Ce n'est pas un oubli qu'on répare une fois. C'est une classe : le composant
 * de masquage n'est ni obligatoire ni évident, et la façon NATURELLE d'afficher
 * une adresse — `{compte.email}` — est justement celle qui la met à nu. Chaque
 * nouveau bloc « compte » qu'on écrira repartira de ce geste-là, en copiant le
 * voisin. D'où ce fil-piège : il ne demande pas qu'on se souvienne, il refuse.
 *
 * ── La forme la plus vicieuse, trouvée en réparant ────────────────────────
 *
 * `ContextWindowMeter` portait AUSSI un `title={compte.email}` — l'infobulle
 * native du navigateur. Elle rendait l'adresse entière au survol, et elle
 * aurait survécu au floutage du texte sans qu'un seul test bronche : on aurait
 * eu une adresse « masquée » qui se lisait en s'arrêtant dessus. Le garde
 * regarde donc les ATTRIBUTS autant que le texte.
 *
 * ── Ce que ce garde ne prétend pas ────────────────────────────────────────
 *
 * Il lit du TEXTE, pas un arbre syntaxique. Il reconnaît une expression
 * d'adresse à son NOM (`email`, `courriel`) et suit les renommages locaux
 * (`const accountLabel = user.primaryEmailAddress.emailAddress`) jusqu'à point
 * fixe. Une adresse qui voyagerait sous un nom qui ne dit rien — `const x =
 * compte.email` — passerait au travers, comme passerait une adresse arrivée
 * d'un champ nommé autrement par le serveur. C'est un fil-piège contre la
 * pente naturelle, pas une preuve d'absence.
 *
 * Il ne juge pas non plus l'apparence du masquage : que le flou soit lisible,
 * que le clic révèle vraiment, c'est le travail des tests du composant.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { racineDuDepot } from "./racineDuDepot.ts";

/**
 * LE TERRITOIRE — toute l'app web, pas les deux dossiers qui ont mordu.
 *
 * Les deux fuites vivaient dans `settings` et `chat`. Restreindre le garde à
 * ces deux dossiers aurait enseigné où poser la troisième : une règle qui ne
 * couvre que les endroits déjà cassés n'apprend pas la rigueur, elle apprend
 * la frontière. Le balayage de tout `apps/web/src` coûte quelques
 * millisecondes et ne laisse pas de porte.
 */
const DOSSIER_GARDE = "apps/web/src";

/** Le composant qui EST le remède — ce qu'on lui confie est masqué par construction. */
const COMPOSANT_DE_MASQUAGE = "RedactedSensitiveText";

/**
 * L'échappatoire, et elle doit rester CHÈRE à écrire.
 *
 * Une adresse volontairement en clair — il en existe une, la confirmation
 * d'identité pendant le raccordement du terminal — porte ce marqueur dans le
 * commentaire qui la précède, avec sa raison. Le mot est long exprès : on ne
 * le tape pas par réflexe, et il se relit en `git grep`.
 */
const MARQUEUR_ASSUME = "courriel-en-clair-assume:";

/**
 * Les noms qui contiennent « email » sans JAMAIS porter d'adresse.
 *
 * `hasAuthenticatedEmail` est un booléen : il dit qu'une adresse existe, il ne
 * la transporte pas. Sans cette exclusion, le garde accuserait le `{cond ? …}`
 * qui s'en sert — et l'accusation serait si visiblement fausse qu'on
 * apprendrait à ignorer ce garde, ce qui est pire que de ne pas l'avoir.
 */
const PREFIXES_BOOLEENS = /^(?:has|is|should|can|are|was|were|will|does|est|sont)[A-Z]/;

/** Un jeton qui porte une adresse — par son nom, et sans être un booléen. */
function estJetonCourriel(jeton: string): boolean {
  if (!/email|courriel/i.test(jeton)) return false;
  return !PREFIXES_BOOLEENS.test(jeton);
}

const jetons = (texte: string): ReadonlyArray<string> => texte.match(/[A-Za-z_$][\w$]*/g) ?? [];

/**
 * Les noms LOCAUX qui portent une adresse, renommages compris.
 *
 * Le cas réel qui l'a rendu nécessaire vit dans `ConnectCliAuthSurface` :
 *
 *     const accountLabel = user?.primaryEmailAddress?.emailAddress ?? …;
 *
 * Après cette ligne, `accountLabel` EST une adresse, et plus rien dans son nom
 * ne le dit. Un garde qui ne lirait que les noms parlants serait borgne
 * exactement là où l'adresse a changé de vêtement — et c'est précisément ce
 * qui arrive quand on écrit un libellé.
 *
 * On itère jusqu'à point fixe : `a = email`, puis `b = a`, puis `c = b`. Le
 * nombre de tours est borné par le nombre de déclarations, donc ça termine.
 */
function identifiantsCourriel(contenu: string): ReadonlySet<string> {
  const declarations: Array<{ nom: string; valeur: string }> = [];
  const motif = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g;
  for (let m = motif.exec(contenu); m !== null; m = motif.exec(contenu)) {
    const nom = m[1] ?? "";
    const valeur = m[2] ?? "";
    if (nom.length === 0 || PREFIXES_BOOLEENS.test(nom)) continue;
    declarations.push({ nom, valeur });
  }

  const alias = new Set<string>();
  for (let tour = 0; tour <= declarations.length; tour += 1) {
    let ajout = false;
    for (const { nom, valeur } of declarations) {
      if (alias.has(nom)) continue;
      const porte = jetons(valeur).some((jeton) => estJetonCourriel(jeton) || alias.has(jeton));
      if (!porte) continue;
      alias.add(nom);
      ajout = true;
    }
    if (!ajout) break;
  }
  return alias;
}

/** L'expression transporte-t-elle une adresse ? */
function estExpressionCourriel(texte: string, alias: ReadonlySet<string>): boolean {
  return jetons(texte).some((jeton) => estJetonCourriel(jeton) || alias.has(jeton));
}

/**
 * Un groupe d'accolades ÉQUILIBRÉ, chaînes comprises.
 *
 * Deux pièges, tous deux vus dans ce dépôt (`reglagesVivants.chaine.test.ts`
 * les a payés avant nous) :
 *
 *   1. couper au premier `}` rendrait `onClick={() => patch({ a: 1 })}` comme
 *      `() => patch({ a: 1` — ni vide ni complet, donc mal jugé ;
 *   2. une apostrophe de texte anglais — « couldn't » — prise pour une
 *      ouverture de chaîne avale le reste du fichier et rend le lecteur
 *      BORGNE, sans un seul rouge. Un guillemet précédé d'une lettre est dans
 *      un mot, jamais une ouverture.
 *
 * Effet de bord utile : dans un gabarit `` `… ${x}` ``, les accolades du
 * `${}` sont en mode chaîne, donc ignorées du comptage — ce qui est juste,
 * elles ne ferment pas le groupe.
 */
function groupeAccolades(texte: string, debut: number): { valeur: string; fin: number } | null {
  let profondeur = 0;
  let guillemet: string | null = null;

  for (let i = debut; i < texte.length; i += 1) {
    const c = texte[i];
    if (guillemet !== null) {
      if (c === guillemet && texte[i - 1] !== "\\") guillemet = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const precedent = texte[i - 1] ?? "";
      if (/[A-Za-zÀ-ÿ0-9]/.test(precedent)) continue;
      guillemet = c;
      continue;
    }
    if (c === "{") profondeur += 1;
    else if (c === "}") {
      profondeur -= 1;
      if (profondeur === 0) return { valeur: texte.slice(debut + 1, i), fin: i + 1 };
    }
  }
  return null;
}

interface Balise {
  readonly nom: string;
  readonly ligne: number;
  readonly texte: string;
  readonly fin: number;
}

/** Toutes les balises OUVRANTES, avec leur texte entier et leur fin. */
function balisesOuvrantes(contenu: string): ReadonlyArray<Balise> {
  const trouvees: Balise[] = [];
  let depuis = 0;

  for (;;) {
    const debut = contenu.indexOf("<", depuis);
    if (debut === -1) break;

    const nom = /^<([A-Za-z][\w.]*)/.exec(contenu.slice(debut, debut + 80))?.[1];
    if (nom === undefined) {
      // `</div>`, `<=`, `a < b` — rien qui ouvre une balise.
      depuis = debut + 1;
      continue;
    }

    // ⚠️ UN GÉNÉRIQUE N'EST PAS UNE BALISE. `Record<CompteDuRond…>`,
    // `ReadonlyArray<ServerProviderModel>`, `useState<string>` ont exactement
    // la forme d'une ouverture de balise. Sans cette garde, le lecteur prenait
    // le `>` du générique pour la fin d'une balise et lisait le bloc SUIVANT —
    // un corps de fonction, un littéral de type — comme s'il s'agissait
    // d'enfants JSX. Mesuré : 4 accusations grotesques sur 11, du genre
    // « texte de <string> ». Une accusation manifestement fausse est plus
    // coûteuse qu'un silence : elle apprend à ignorer le garde.
    //
    // Le discriminant est le caractère qui PRÉCÈDE : un générique suit
    // toujours un nom (`Record<`), une balise suit une ouverture ou un blanc.
    const avant = contenu[debut - 1] ?? " ";
    if (/[\w$.\])]/.test(avant)) {
      depuis = debut + 1;
      continue;
    }

    let profondeur = 0;
    let guillemet: string | null = null;
    let fin = -1;

    for (let i = debut + 1; i < contenu.length; i += 1) {
      const c = contenu[i];
      if (guillemet !== null) {
        if (c === guillemet && contenu[i - 1] !== "\\") guillemet = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") {
        const precedent = contenu[i - 1] ?? "";
        if (/[A-Za-zÀ-ÿ0-9]/.test(precedent)) continue;
        guillemet = c;
        continue;
      }
      if (c === "{") profondeur += 1;
      else if (c === "}") profondeur -= 1;
      // ⚠️ `=>` contient un `>` : sans la garde sur le caractère précédent, la
      // balise se fermerait au milieu du premier gestionnaire.
      else if (c === ">" && profondeur === 0 && contenu[i - 1] !== "=") {
        fin = i + 1;
        break;
      }
    }
    if (fin === -1) break;

    trouvees.push({ nom, ligne: ligneDe(contenu, debut), texte: contenu.slice(debut, fin), fin });
    depuis = fin;
  }

  return trouvees;
}

/** Les attributs `nom={…}` d'une balise, valeurs équilibrées. */
function attributs(texteBalise: string): ReadonlyArray<{ nom: string; valeur: string }> {
  const trouves: Array<{ nom: string; valeur: string }> = [];
  const motif = /([A-Za-z_$][\w$-]*)=\{/g;

  for (let m = motif.exec(texteBalise); m !== null; m = motif.exec(texteBalise)) {
    const nom = m[1] ?? "";
    const groupe = groupeAccolades(texteBalise, m.index + nom.length + 1);
    if (groupe === null) break;
    trouves.push({ nom, valeur: groupe.valeur });
    motif.lastIndex = groupe.fin;
  }

  return trouves;
}

/**
 * Les expressions ENFANTS qui suivent une balise ouvrante — `<span>{x}</span>`.
 *
 * On s'arrête à la balise suivante : ce qui est plus loin appartient à un
 * autre parent, et sera lu quand ce sera son tour.
 *
 * ⚠️ On ÉCARTE les groupes qui contiennent eux-mêmes du JSX. Un
 * `{liste.map((c) => <Bloc key={c.email} />)}` transporte bien une adresse,
 * mais la juger ICI désignerait le bloc entier — quarante lignes, sans dire où
 * est la fuite — et compterait DEUX FOIS ce que le lecteur de balises trouve
 * déjà à l'intérieur, précisément situé. Ce qui est imbriqué est lu pour
 * lui-même ; ce niveau-ci ne juge que son propre texte.
 */
function enfants(contenu: string, finBalise: number): ReadonlyArray<{ valeur: string; a: number }> {
  const prochaine = contenu.indexOf("<", finBalise);
  const borne = prochaine === -1 ? contenu.length : prochaine;
  const trouves: Array<{ valeur: string; a: number }> = [];

  let i = finBalise;
  for (;;) {
    const ouvre = contenu.indexOf("{", i);
    if (ouvre === -1 || ouvre >= borne) break;
    const groupe = groupeAccolades(contenu, ouvre);
    if (groupe === null) break;
    // Un COMMENTAIRE JSX ne descend pas dans le DOM. Sans cette ligne, le
    // garde s'auto-accusait : le marqueur d'exception contient le mot
    // « courriel », donc le commentaire qui EXCUSE une adresse se faisait
    // dénoncer comme une adresse — et à sa propre ligne, où aucun marqueur ne
    // le précède encore. Une exception impossible à écrire n'est pas une
    // exception.
    const nu = groupe.valeur.trim();
    if (!nu.includes("<") && !nu.startsWith("/*")) {
      trouves.push({ valeur: groupe.valeur, a: ouvre });
    }
    i = groupe.fin;
  }

  return trouves;
}

function ligneDe(contenu: string, decalage: number): number {
  let ligne = 1;
  for (let i = 0; i < decalage && i < contenu.length; i += 1) {
    if (contenu[i] === "\n") ligne += 1;
  }
  return ligne;
}

/**
 * Pourquoi une adresse trouvée à l'écran est malgré tout acceptable.
 *
 * `clef` : une `key` React ne descend JAMAIS dans le DOM — c'est une
 * correction de la règle, pas une échappatoire, donc elle ne coûte pas de
 * marqueur. `masque` : l'expression est confiée au composant de masquage.
 */
type Exemption = "clef" | "masque" | null;

interface Trouvaille {
  readonly ligne: number;
  readonly forme: string;
  readonly extrait: string;
  readonly exemption: Exemption;
}

function trouvailles(contenu: string): ReadonlyArray<Trouvaille> {
  const alias = identifiantsCourriel(contenu);
  const trouvees: Trouvaille[] = [];

  for (const balise of balisesOuvrantes(contenu)) {
    for (const attribut of attributs(balise.texte)) {
      if (!estExpressionCourriel(attribut.valeur, alias)) continue;
      const exemption: Exemption =
        attribut.nom === "key" ? "clef" : balise.nom === COMPOSANT_DE_MASQUAGE ? "masque" : null;
      trouvees.push({
        ligne: balise.ligne,
        forme: `<${balise.nom} ${attribut.nom}={…}>`,
        extrait: attribut.valeur.replace(/\s+/g, " ").trim().slice(0, 70),
        exemption,
      });
    }

    for (const enfant of enfants(contenu, balise.fin)) {
      if (!estExpressionCourriel(enfant.valeur, alias)) continue;
      trouvees.push({
        ligne: ligneDe(contenu, enfant.a),
        forme: `texte de <${balise.nom}>`,
        extrait: enfant.valeur.replace(/\s+/g, " ").trim().slice(0, 70),
        exemption: null,
      });
    }
  }

  return trouvees;
}

/**
 * Le marqueur vit DANS LE COMMENTAIRE ATTACHÉ à la ligne.
 *
 * On remonte tant qu'on est dans le bloc de commentaire qui précède
 * immédiatement — lignes de commentaire, lignes vides — et on s'arrête à la
 * première ligne de CODE. Une exception reste ainsi collée à ce qu'elle
 * excuse : un marqueur perdu quarante lignes plus haut ne couvre rien.
 */
// Piège hérité de `reglagesVivants.chaine.test.ts` : dans un commentaire JSX
// `{/* … */}`, les lignes INTÉRIEURES sont du texte nu — ni `//`, ni `*`.
// Un détecteur qui reconnaît les commentaires ligne par ligne s'arrête donc à
// la première, et une exception parfaitement documentée passe pour un oubli.
// On suit le BLOC, pas la ligne.
function estAssume(lignes: ReadonlyArray<string>, ligne: number): boolean {
  let dansBloc = false;

  for (let index = ligne - 2; index >= 0; index -= 1) {
    const texte = (lignes[index] ?? "").trim();
    if (texte.includes(MARQUEUR_ASSUME)) return true;

    if (texte.endsWith("*/}") || texte.endsWith("*/")) {
      dansBloc = true;
      continue;
    }
    if (dansBloc) {
      if (texte.startsWith("{/*") || texte.startsWith("/*")) return false;
      continue;
    }

    if (texte.length === 0) continue;
    if (texte.startsWith("//")) continue;
    return false;
  }

  return false;
}

function fichiersTsx(racine: string): ReadonlyArray<string> {
  const sortie: string[] = [];

  const descendre = (dossier: string) => {
    for (const entree of NodeFS.readdirSync(dossier, { withFileTypes: true })) {
      const chemin = NodePath.join(dossier, entree.name);
      if (entree.isDirectory()) {
        if (entree.name === "node_modules" || entree.name.startsWith(".")) continue;
        descendre(chemin);
        continue;
      }
      if (!entree.name.endsWith(".tsx")) continue;
      if (entree.name.includes(".test.") || entree.name.includes(".browser.")) continue;
      sortie.push(chemin);
    }
  };

  descendre(NodePath.join(racine, DOSSIER_GARDE));
  return sortie;
}

describe("une adresse n'arrive jamais nue à l'écran", () => {
  const racine = racineDuDepot();
  const fichiers = fichiersTsx(racine);

  it("il y a bien des fichiers à inspecter", () => {
    // Sans ce plancher, tout ce qui suit passerait sur une liste vide — un
    // vert qui ne prouve rien, et qui se cite quand même.
    expect(
      fichiers.length,
      `Aucun composant trouvé sous ${DOSSIER_GARDE} — ce garde regarde-t-il au bon endroit ?`,
    ).toBeGreaterThan(100);
  });

  it("le lecteur TROUVE vraiment les expressions d'adresse", () => {
    // LE MODE DE PANNE LE PLUS VICIEUX D'UN FIL-PIÈGE : un analyseur qui ne
    // reconnaît plus rien. Tout devient vert, et le vert se cite. On exige
    // donc un plancher — mesuré le 03/08 : 8 expressions d'adresse en
    // position JSX dans `apps/web/src`.
    const vues = fichiers.flatMap((chemin) => trouvailles(NodeFS.readFileSync(chemin, "utf8")));

    expect(
      vues.length,
      `Le lecteur ne voit plus que ${vues.length} expression(s) d'adresse — il en existait 8 ` +
        `le 03/08. S'il en reste si peu, c'est l'ANALYSEUR qui est cassé, pas le code : ` +
        `ce garde passerait au vert sans avoir rien jugé.`,
    ).toBeGreaterThanOrEqual(6);

    // Et les deux exemptions doivent être EXERCÉES. Si plus rien ne tombe
    // dans « masque », c'est que le remède a disparu des écrans ; si plus
    // rien ne tombe dans « clef », c'est que le lecteur ne voit plus les
    // attributs. Dans les deux cas le garde est devenu décoratif.
    expect(
      vues.filter((t) => t.exemption === "masque").length,
      `Plus aucune adresse n'est confiée à ${COMPOSANT_DE_MASQUAGE} — le remède a-t-il disparu ?`,
    ).toBeGreaterThanOrEqual(3);
    expect(
      vues.filter((t) => t.exemption === "clef").length,
      `Le lecteur ne voit plus aucune adresse en « key » — lit-il encore les attributs ?`,
    ).toBeGreaterThanOrEqual(2);
  });

  it("le lecteur reconnaît les DEUX formes de fuite, et pas le remède", () => {
    // La panne réduite à sa plus petite forme. Sans ce test, l'analyseur
    // pourrait se casser en silence et le garde resterait vert : c'est la
    // contre-épreuve qui rend le plancher ci-dessus crédible.
    const nu = ["<span>", "  {compte.email}", "</span>"].join("\n");
    expect(trouvailles(nu).filter((t) => t.exemption === null)).toHaveLength(1);

    // L'infobulle native — la fuite qui aurait survécu au floutage du texte.
    const infobulle = `<span title={compte.email}>x</span>`;
    expect(trouvailles(infobulle).filter((t) => t.exemption === null)).toHaveLength(1);

    // L'adresse qui a changé de nom en route : le cas de ConnectCliAuthSurface.
    const renomme = [
      "const accountLabel = user?.primaryEmailAddress?.emailAddress ?? null;",
      "<Message description={`connect it as ${accountLabel}.`} />",
    ].join("\n");
    expect(trouvailles(renomme).filter((t) => t.exemption === null)).toHaveLength(1);

    // Le REMÈDE ne doit pas être accusé, sinon on apprend à ignorer le garde.
    const masque = `<${COMPOSANT_DE_MASQUAGE} value={compte.email} ariaLabel={t("a")} />`;
    expect(trouvailles(masque).filter((t) => t.exemption === null)).toHaveLength(0);

    // Une `key` ne descend jamais dans le DOM.
    const clef = "<Bloc key={`${compte.label}-${compte.email}`} compte={c} />";
    expect(trouvailles(clef).filter((t) => t.exemption === null)).toHaveLength(0);

    // Un booléen n'est pas une adresse : il dit qu'elle existe, il ne la
    // transporte pas. La forme est NUE exprès — sans JSX imbriqué — pour
    // éprouver la règle des noms, et pas seulement celle de l'imbrication.
    const booleen = "<div>{hasAuthenticatedEmail}</div>";
    expect(trouvailles(booleen).filter((t) => t.exemption === null)).toHaveLength(0);

    // Un COMMENTAIRE JSX ne s'affiche pas — et celui-ci porte le marqueur,
    // donc le mot « courriel ». Sans la garde, le garde s'auto-accusait.
    const commentaire = `<Coque>{/* ${MARQUEUR_ASSUME} l'adresse est ici volontaire */}</Coque>`;
    expect(trouvailles(commentaire)).toHaveLength(0);

    // Et un GÉNÉRIQUE n'est pas une balise : sans cette garde, le lecteur
    // prenait le corps de fonction qui suit pour des enfants JSX.
    const generique = [
      "const T: Record<CompteDuRond, string> = {",
      "  valeur: compte.email,",
      "};",
    ].join("\n");
    expect(trouvailles(generique)).toHaveLength(0);
  });

  it("aucune adresse ne s'affiche EN CLAIR", () => {
    const nues: string[] = [];

    for (const chemin of fichiers) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const trouvaille of trouvailles(contenu)) {
        if (trouvaille.exemption !== null) continue;
        if (estAssume(lignes, trouvaille.ligne)) continue;
        nues.push(
          `${chemin.slice(racine.length + 1)}:${trouvaille.ligne} → ` +
            `${trouvaille.forme} ${trouvaille.extrait}`,
        );
      }
    }

    expect(
      nues,
      nues.length === 0
        ? ""
        : `Ces adresses arrivent NUES à l'écran :\n${nues.join("\n")}\n\n` +
            `Une adresse est un identifiant personnel, et les écrans où celle-ci ` +
            `apparaît sont ceux qu'on capture et qu'on partage le plus. Enveloppe-la ` +
            `dans « ${COMPOSANT_DE_MASQUAGE} » — le patron est déjà utilisé dans ` +
            `settings/ProviderInstanceCard.tsx, settings/TableauLocalSettings.tsx et ` +
            `chat/ContextWindowMeter.tsx :\n\n` +
            `    <${COMPOSANT_DE_MASQUAGE}\n` +
            `      value={compte.email}\n` +
            `      ariaLabel={t("courriel.basculer")}\n` +
            `      revealTooltip={t("courriel.reveler")}\n` +
            `      hideTooltip={t("courriel.masquer")}\n` +
            `    />\n\n` +
            `Et surtout : PAS de « title={…} » à côté — l'infobulle native rendrait ` +
            `l'adresse entière au survol, par-dessus le flou.\n` +
            `Si l'affichage en clair est vraiment voulu, écris ` +
            `« ${MARQUEUR_ASSUME} <raison> » dans le commentaire juste au-dessus.`,
    ).toEqual([]);
  });
});
