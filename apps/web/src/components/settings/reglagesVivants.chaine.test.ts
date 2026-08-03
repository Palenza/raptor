// @effect-diagnostics nodeBuiltinImport:off - Ce garde LIT les sources des panneaux de réglages : il lui faut le disque brut, pas une couche Effect.
/**
 * UN RÉGLAGE QUI S'AFFICHE EST UN RÉGLAGE QUI AGIT.
 *
 * Demande fondateur du 02/08 : « chaque toggle, chaque option cliquée doit
 * être effectivement activée ou désactivée ou implémentée — pas du
 * cosmétique ».
 *
 * Le cas qui a motivé ce garde vivait dans `SourceControlSettings.tsx` :
 *
 *     <Switch checked={enabled} disabled aria-label={`${item.label} availability`} />
 *
 * Il ne réglait rien. Il RAPPORTAIT une disponibilité, en empruntant la forme
 * d'un contrôle. C'est la pire sorte de mensonge d'interface, parce qu'il est
 * silencieux : rien ne casse, aucun test ne rougit, et l'utilisateur clique
 * sur un objet qui a promis un geste inexistant. Sur un écran de RÉGLAGES, la
 * promesse est d'autant plus crédible que tout autour est vrai.
 *
 * Ce test refuse donc tout interrupteur sans gestionnaire. Un état qui doit
 * seulement se LIRE se dessine autrement — une pastille, un badge, une phrase.
 *
 * ── Ce que ce garde ne prétend pas ───────────────────────────────────────
 *
 * Il vérifie qu'un gestionnaire EXISTE, pas qu'il écrit quelque chose d'utile.
 * Un `onCheckedChange={() => {}}` passerait. C'est un fil-piège contre
 * l'oubli, pas une preuve de câblage — celle-là se fait par les tests de
 * chaque panneau.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { racineDuDepot } from "../../racineDuDepot.ts";

/**
 * LE TERRITOIRE DU GARDE — deux dossiers, pas un.
 *
 * Un réglage ne vit pas seulement dans la page Réglages. Le menu de contrôles
 * du composer porte le mode d'exécution, l'effort, le modèle : ce sont des
 * réglages au sens plein, et ce sont même ceux qu'on touche le plus souvent
 * puisqu'ils sont à portée de pouce pendant le travail.
 *
 * Les laisser hors du garde, c'était laisser une porte ouverte : la règle
 * n'aurait pas enseigné la rigueur, elle aurait enseigné où poser le contrôle
 * cosmétique pour qu'il passe. Mesuré le 03/08 avant d'élargir : 6 contrôles
 * dans `chat`, tous déjà câblés — donc l'élargissement ne répare rien. Il
 * ferme la porte.
 */
const DOSSIERS_GARDES = [
  "apps/web/src/components/settings",
  "apps/web/src/components/chat",
] as const;

/** Le dossier des PANNEAUX, seul concerné par les règles propres à la page. */
const DOSSIER_REGLAGES = DOSSIERS_GARDES[0];

/**
 * L'échappatoire, et elle doit rester CHÈRE à écrire.
 *
 * Un interrupteur volontairement inerte — s'il en existe un jour un bon
 * exemple — porte ce marqueur sur la même ligne ou juste au-dessus, avec sa
 * raison. Le mot est long exprès : on ne le tape pas par réflexe.
 */
const MARQUEUR_ASSUME = "reglage-inerte-assume:";

function fichiersDuDossier(racine: string, dossier: string): string[] {
  const chemin = NodePath.join(racine, dossier);
  return NodeFS.readdirSync(chemin)
    .filter((nom) => nom.endsWith(".tsx") && !nom.includes(".test.") && !nom.includes(".browser."))
    .map((nom) => NodePath.join(chemin, nom));
}

/** Les panneaux de la page Réglages — pour les règles qui ne valent que là. */
function fichiersDeReglages(racine: string): string[] {
  return fichiersDuDossier(racine, DOSSIER_REGLAGES);
}

/** Tout le territoire : partout où un contrôle promet un geste. */
function fichiersGardes(racine: string): string[] {
  return DOSSIERS_GARDES.flatMap((dossier) => fichiersDuDossier(racine, dossier));
}

/**
 * Les balises ouvrantes d'un composant, avec leur ligne et leur texte ENTIER.
 *
 * ⚠️ Le piège qui rendait la première version fausse : `=>` contient un `>`.
 * Chercher naïvement le premier `>` tronque la balise au milieu du premier
 * gestionnaire — donc un `onValueChange={(v) => …}` disparaît de la fenêtre
 * examinée, et le contrôle est déclaré inerte alors qu'il est câblé. Ça
 * passait par chance sur les interrupteurs, dont le nom d'attribut précède la
 * flèche.
 *
 * On suit donc la PROFONDEUR d'accolades : la balise se ferme au premier `>`
 * rencontré à la profondeur zéro, hors chaîne de caractères.
 */
function balises(contenu: string, nom: string): ReadonlyArray<{ ligne: number; texte: string }> {
  const trouves: Array<{ ligne: number; texte: string }> = [];
  let depuis = 0;

  for (;;) {
    const debut = contenu.indexOf(`<${nom}`, depuis);
    if (debut === -1) break;

    // `<Select` ne doit pas attraper `<SelectTrigger` : le caractère qui suit
    // le nom doit être un blanc, un `>` ou un `/`.
    const suivant = contenu[debut + nom.length + 1] ?? "";
    if (/[A-Za-z0-9]/.test(suivant)) {
      depuis = debut + nom.length + 1;
      continue;
    }

    let profondeur = 0;
    let guillemet: string | null = null;
    let fin = -1;

    for (let i = debut + 1; i < contenu.length; i += 1) {
      const c = contenu[i];
      if (guillemet) {
        if (c === guillemet && contenu[i - 1] !== "\\") guillemet = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") {
        // ⚠️ Deuxième piège, celui qui rendait ce lecteur BORGNE : une
        // apostrophe de texte anglais — « WSL backend couldn't start » — était
        // prise pour une ouverture de chaîne. Elle ne se refermait qu'à
        // l'apostrophe suivante, des milliers de caractères plus loin, et tout
        // le reste du fichier disparaissait de l'analyse. Mesuré le 02/08 :
        // 33 lignes de réglage lues sur 48, et le même trou sur les
        // interrupteurs et les listes.
        //
        // Un guillemet précédé d'une LETTRE n'ouvre jamais une chaîne — il est
        // dans un mot. Une chaîne s'ouvre après `=`, `(`, `,`, un blanc.
        const precedent = contenu[i - 1] ?? "";
        if (/[A-Za-zÀ-ÿ0-9]/.test(precedent)) continue;
        guillemet = c;
        continue;
      }
      if (c === "{") profondeur += 1;
      else if (c === "}") profondeur -= 1;
      else if (c === ">" && profondeur === 0) {
        fin = i + 1;
        break;
      }
    }
    if (fin === -1) break;

    trouves.push({
      ligne: contenu.slice(0, debut).split("\n").length,
      texte: contenu.slice(debut, fin),
    });
    depuis = fin;
  }

  return trouves;
}

const interrupteurs = (contenu: string) => balises(contenu, "Switch");

/**
 * Le marqueur doit vivre DANS LE COMMENTAIRE ATTACHÉ au contrôle.
 *
 * Première version : « sur la ligne ou celle d'avant ». Trop étroit — une
 * exception qui mérite d'être écrite mérite d'être EXPLIQUÉE, donc elle tient
 * rarement en une ligne. Et trop large serait pire : un marqueur perdu
 * quarante lignes plus haut couvrirait un contrôle sans rapport.
 *
 * On remonte donc tant qu'on est dans le bloc de commentaire qui précède
 * immédiatement — lignes de commentaire ou lignes vides — et on s'arrête à la
 * première ligne de code. L'exception reste collée à ce qu'elle excuse.
 */
function estAssume(lignes: ReadonlyArray<string>, ligne: number): boolean {
  // Piège trouvé en écrivant ce garde : dans un commentaire JSX
  // `{/* … */}`, les lignes INTÉRIEURES sont du texte nu — ni `//`, ni `*`.
  // Un détecteur qui reconnaît les commentaires ligne par ligne s'arrête donc
  // à la première, et une exception parfaitement documentée passe pour un
  // oubli. On suit le BLOC, pas la ligne.
  let dansBloc = false;

  for (let index = ligne - 2; index >= 0; index -= 1) {
    const texte = (lignes[index] ?? "").trim();

    if (texte.includes(MARQUEUR_ASSUME)) return true;

    // On remonte : on rencontre donc la FIN du bloc avant son début.
    if (texte.endsWith("*/}") || texte.endsWith("*/")) {
      dansBloc = true;
      continue;
    }
    if (dansBloc) {
      // Le début du bloc ferme la fenêtre : au-delà, le commentaire ne parle
      // plus de ce contrôle-ci.
      if (texte.startsWith("{/*") || texte.startsWith("/*")) return false;
      continue;
    }

    if (texte.length === 0) continue;
    if (texte.startsWith("//")) continue;
    // Une ligne de code au-dessus : il n'y a pas de commentaire attaché.
    return false;
  }

  return false;
}

/**
 * La valeur d'un attribut JSX, accolades équilibrées.
 *
 * Un gestionnaire contient presque toujours des accolades — objet passé au
 * patch, corps de fonction, littéral de gabarit. Couper au premier `}` rend
 * donc une valeur tronquée, et une valeur tronquée se juge mal : `onChange={(v)
 * => patch({ a: v })}` deviendrait `(v) => patch({ a: v` — ni vide ni complet.
 * On suit la profondeur, comme `balises` suit la sienne.
 */
function valeurAttribut(texte: string, nom: string): string | null {
  const debut = texte.indexOf(`${nom}={`);
  if (debut === -1) return null;

  let profondeur = 0;
  for (let i = debut + nom.length + 1; i < texte.length; i += 1) {
    const c = texte[i];
    if (c === "{") profondeur += 1;
    else if (c === "}") {
      profondeur -= 1;
      if (profondeur === 0) return texte.slice(debut + nom.length + 2, i);
    }
  }
  return null;
}

/**
 * Un gestionnaire qui ne fait RIEN — le trou que ce fichier s'avouait laisser
 * ouvert depuis le 02/08 : « il vérifie qu'un gestionnaire EXISTE, pas qu'il
 * écrit quelque chose d'utile. Un `onCheckedChange={() => {}}` passerait. »
 *
 * C'est la forme la plus coûteuse du mensonge d'interface, PIRE que l'absence
 * de gestionnaire : l'interrupteur bascule sous le doigt, l'état visuel
 * change, et rien n'est écrit. L'utilisateur repart convaincu d'avoir réglé
 * quelque chose. Un contrôle sans gestionnaire, au moins, ne bouge pas.
 *
 * On ne cherche pas à juger si le corps est UTILE — c'est indécidable ici, et
 * c'est le travail des tests de chaque panneau. On refuse seulement le vide
 * littéral : corps sans instruction, ou renvoi d'un néant.
 */
function estInerte(valeur: string): boolean {
  const v = valeur.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const compact = v.replace(/\s+/g, "");
  if (compact.length === 0) return true;
  // `() => {}`, `(x) => {}`, `async () => {}` — corps vide.
  if (/^(?:async)?\(?[\w,\s]*\)?=>\{\}$/.test(compact)) return true;
  // `() => undefined`, `() => null`, `() => void 0`.
  if (/^(?:async)?\(?[\w,\s]*\)?=>(?:undefined|null|void0)$/.test(compact)) return true;
  // Les noms consacrés du rien.
  if (/^(?:noop|noOp|undefined|null)$/.test(compact)) return true;
  return false;
}

describe("les réglages agissent, ils ne décorent pas", () => {
  const racine = racineDuDepot();
  const fichiers = fichiersDeReglages(racine);
  // Le territoire ÉLARGI, pour les règles qui valent partout où un contrôle
  // promet un geste. Les règles propres à la PAGE Réglages (description
  // obligatoire, bornes des nombres) gardent `fichiers`.
  const partout = fichiersGardes(racine);

  it("il y a bien des panneaux à inspecter", () => {
    // Sans ce garde, les tests suivants passeraient sur une liste vide — un
    // vert qui ne prouve rien, et qui se cite quand même.
    expect(
      fichiers.length,
      `Aucun panneau trouvé dans ${DOSSIER_REGLAGES} — ce test regarde-t-il au bon endroit ?`,
    ).toBeGreaterThan(5);
  });

  it("le lecteur de balises TROUVE vraiment les contrôles", () => {
    // Le mode de panne le plus vicieux d'un fil-piège : un analyseur qui ne
    // reconnaît plus rien. Tout devient vert, et le vert se cite. On exige
    // donc un plancher — mesuré le 02/08 : 27 interrupteurs, 18 listes.
    let vusInterrupteurs = 0;
    let vusListes = 0;
    for (const chemin of fichiers) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      vusInterrupteurs += interrupteurs(contenu).length;
      vusListes += balises(contenu, "Select").length;
    }

    expect(
      vusInterrupteurs,
      `Le lecteur ne voit plus que ${vusInterrupteurs} interrupteur(s) — il en existait 27. ` +
        `S'il en reste si peu, c'est l'ANALYSEUR qui est cassé, pas le code.`,
    ).toBeGreaterThanOrEqual(20);
    expect(
      vusListes,
      `Le lecteur ne voit plus que ${vusListes} liste(s) — il en existait 18.`,
    ).toBeGreaterThanOrEqual(12);

    // Et il ne doit pas confondre `<Select` avec `<SelectTrigger` : sinon le
    // compte gonfle et la vérification porte sur des balises sans état.
    const unExemple = NodeFS.readFileSync(
      NodePath.join(racine, DOSSIER_REGLAGES, "SettingsPanels.tsx"),
      "utf8",
    );
    for (const { texte } of balises(unExemple, "Select")) {
      // Le caractère qui suit le nom ne doit pas être alphanumérique — sinon
      // c'est `<SelectTrigger` ou `<SelectItem`, pas la racine.
      const apresLeNom = texte.charAt("<Select".length);
      expect(/[A-Za-z0-9]/.test(apresLeNom), `balise mal reconnue : ${texte.slice(0, 40)}`).toBe(
        false,
      );
    }
  });

  it("une apostrophe de texte n'aveugle plus le lecteur", () => {
    // La panne, réduite à sa plus petite forme. Sans ce test, la réparation
    // n'est qu'une ligne de code qu'un futur nettoyage supprimera comme
    // « défensive » — et le lecteur redeviendra borgne sans un seul rouge.
    // L'apostrophe doit être DANS la fenêtre de la balise — c'est la forme
    // réelle du cas qui mordait (`ConnectionsSettings.tsx`, « WSL backend »,
    // dont le message d'erreur vit dans l'attribut `status`). Placée APRÈS la
    // balise fermée, elle ne reproduit rien : ma première version du piège
    // passait au vert avec le lecteur cassé.
    const piege = [
      `<SettingsRow`,
      `  title="A"`,
      `  description="a"`,
      `  status={<span>WSL backend couldn't start</span>}`,
      `/>`,
      `<SettingsRow title="B" description="b" />`,
    ].join("\n");

    expect(balises(piege, "SettingsRow")).toHaveLength(2);
  });

  it("aucun réglage ne se présente sous un intitulé NU", () => {
    // Volé à Cursor : chez eux, chaque réglage porte sous son nom une phrase
    // qui dit ce qu'il fait. Ici c'est déjà vrai — `SettingsRow` EXIGE une
    // `description`, et les 50 lignes en ont une. Ce garde ne répare donc
    // rien : c'est un fil-piège posé AU-DELÀ de là où passe tout ce qui est
    // sain, pour que seul le cassé le touche.
    //
    // Il a quand même servi tout de suite : en le branchant, il a lu 33
    // lignes là où il en existe 48, et c'est ce qui a fait découvrir
    // l'apostrophe qui aveuglait le lecteur (voir `balises`).
    //
    // Le trou que le type laisse ouvert : `description=""` type-vérifie. Un
    // intitulé nu passerait alors sans un rouge, et le réglage redeviendrait
    // une case à cocher dont personne ne sait ce qu'elle fait.
    const nus: string[] = [];
    let vues = 0;

    for (const chemin of fichiers) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      for (const { ligne, texte } of balises(contenu, "SettingsRow")) {
        vues += 1;
        const vide = /description=(?:""|\{""\}|\{`\s*`\}|\{null\}|\{undefined\})/.test(texte);
        if (!vide && /description=/.test(texte)) continue;
        nus.push(`${chemin.slice(racine.length + 1)}:${ligne}`);
      }
    }

    expect(
      vues,
      `Le lecteur ne voit plus que ${vues} ligne(s) de réglage — il en existait 48 ` +
        `(mesuré le 02/08, après réparation du lecteur borgne). ` +
        `S'il en reste si peu, c'est l'ANALYSEUR qui est cassé, pas le code.`,
    ).toBeGreaterThanOrEqual(35);

    expect(
      nus,
      nus.length === 0
        ? ""
        : `Ces réglages n'expliquent pas ce qu'ils font :\n${nus.join("\n")}\n\n` +
            `Un intitulé seul oblige à essayer pour comprendre — et sur un réglage, ` +
            `essayer coûte un aller-retour dont on ne voit pas toujours l'effet.`,
    ).toEqual([]);
  });

  it("aucun interrupteur n'est purement décoratif", () => {
    const morts: string[] = [];

    for (const chemin of partout) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const { ligne, texte } of interrupteurs(contenu)) {
        if (texte.includes("onCheckedChange")) continue;
        if (estAssume(lignes, ligne)) continue;
        morts.push(
          `${chemin.slice(racine.length + 1)}:${ligne} → ${texte.replace(/\s+/g, " ").slice(0, 90)}`,
        );
      }
    }

    expect(
      morts,
      morts.length === 0
        ? ""
        : `Ces interrupteurs n'ont AUCUN gestionnaire — ils promettent un geste qui ` +
            `n'existe pas :\n${morts.join("\n")}\n\n` +
            `Un état qui se lit seulement se dessine autrement : une pastille avec son ` +
            `libellé, un badge, une phrase. Voir SourceControlSettings.logic.ts, où un ` +
            `interrupteur mort a été remplacé par un état NOMMÉ.\n` +
            `Si l'inertie est vraiment voulue, écris « ${MARQUEUR_ASSUME} <raison> » sur ` +
            `la ligne ou juste au-dessus.`,
    ).toEqual([]);
  });

  it("aucune liste déroulante n'est purement décorative", () => {
    // Même règle, surface plus large : 18 listes contre 27 interrupteurs, et
    // ce sont elles qui portent les choix de modèle, de canal, de thème.
    // Une liste qui s'ouvre, propose, et ne retient rien est le mensonge le
    // plus coûteux de l'écran — l'utilisateur croit avoir choisi.
    const mortes: string[] = [];

    for (const chemin of partout) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const { ligne, texte } of balises(contenu, "Select")) {
        if (texte.includes("onValueChange")) continue;
        if (estAssume(lignes, ligne)) continue;
        mortes.push(
          `${chemin.slice(racine.length + 1)}:${ligne} → ${texte.replace(/\s+/g, " ").slice(0, 90)}`,
        );
      }
    }

    expect(
      mortes,
      mortes.length === 0
        ? ""
        : `Ces listes déroulantes ne retiennent RIEN de ce qu'on y choisit :\n` +
            `${mortes.join("\n")}\n\n` +
            `Si la liste ne sert qu'à montrer une valeur, ce n'est pas une liste : ` +
            `c'est du texte. Sinon, câble « onValueChange ».`,
    ).toEqual([]);
  });

  it("aucun bouton d'info n'ignore le clic", () => {
    // Un `<button>` rendu par un `TooltipTrigger` s'ouvre au SURVOL et reste
    // muet au clic. Au doigt — et pour quiconque clique avant de survoler —
    // l'affordance est morte : l'objet a la forme d'un bouton et n'en fait
    // pas le travail.
    //
    // Quatre de ces boutons vivaient dans les réglages le 02/08. Le remède
    // existait déjà dans le même dossier : `Popover` + `openOnHover`, qui
    // répond aux DEUX gestes.
    const muets: string[] = [];

    for (const chemin of fichiers) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const { ligne, texte } of balises(contenu, "TooltipTrigger")) {
        const rendUnBouton = texte.includes("<button") || texte.includes("<Button");
        if (!rendUnBouton) continue;
        if (texte.includes("onClick")) continue;

        // DEUX EXCEPTIONS QUI NE SONT PAS DES ÉCHAPPATOIRES, mais des cas où
        // la règle avait tort. Trouvées en l'écrivant, sur des cas réels.
        //
        // 1. Un bouton `disabled` ne PEUT pas être cliqué : lui reprocher de
        //    n'avoir pas de gestionnaire n'a pas de sens. C'est même le bon
        //    patron — le verrou plus l'infobulle qui dit pourquoi.
        if (/\sdisabled(\s|\/>|>|=)/.test(texte)) continue;
        //
        // 2. Un autre déclencheur peut FOURNIR le clic. `DialogTrigger`,
        //    `PopoverTrigger`, `MenuTrigger`… enveloppent le bouton et
        //    ouvrent au clic. Le geste marche ; c'est le détecteur qui ne le
        //    voyait pas.
        if (/<(Dialog|AlertDialog|Popover|Menu|Sheet|Drawer)Trigger\b/.test(texte)) continue;

        if (estAssume(lignes, ligne)) continue;
        muets.push(`${chemin.slice(racine.length + 1)}:${ligne}`);
      }
    }

    expect(
      muets,
      muets.length === 0
        ? ""
        : `Ces boutons s'ouvrent au survol et ignorent le clic :\n${muets.join("\n")}\n\n` +
            `Remplace le Tooltip par un Popover avec « openOnHover » — le patron est déjà ` +
            `utilisé dans ce dossier (ConnectionsSettings, ProviderInstanceCard). Un bouton ` +
            `qui ne répond pas au clic n'est pas un bouton.`,
    ).toEqual([]);
  });

  it("aucun interrupteur n'est désactivé en dur", () => {
    // `disabled` sans condition, c'est un contrôle qui ne s'allumera JAMAIS.
    // `disabled={x}` est légitime — c'est un état, pas une condamnation.
    const condamnes: string[] = [];

    for (const chemin of fichiers) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const { ligne, texte } of interrupteurs(contenu)) {
        const enDur = /\sdisabled(\s|\/>|>)/.test(texte);
        if (!enDur) continue;
        if (estAssume(lignes, ligne)) continue;
        condamnes.push(`${chemin.slice(racine.length + 1)}:${ligne}`);
      }
    }

    expect(
      condamnes,
      condamnes.length === 0
        ? ""
        : `Ces interrupteurs sont désactivés en DUR — ils ne s'allumeront jamais :\n` +
            `${condamnes.join("\n")}\n\n` +
            `Un « disabled » conditionnel (disabled={x}) est légitime : c'est un état. ` +
            `Un « disabled » nu est une décoration.`,
    ).toEqual([]);
  });

  it("aucun champ de saisie n'avale ce qu'on y tape", () => {
    // Même règle que les interrupteurs et les listes, sur la troisième forme
    // de contrôle. 22 champs vivaient dans ce dossier le 03/08 sans qu'aucun
    // garde ne les regarde.
    const avales: string[] = [];
    let vus = 0;

    for (const chemin of fichiers) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const { ligne, texte } of balises(contenu, "Input")) {
        vus += 1;
        // `onBlur` compte : un champ de nombre qui ne valide qu'à la sortie
        // est un choix légitime — il évite de rejeter « 1 » pendant qu'on
        // tape « 12 ».
        if (/on(Change|Blur|ValueChange|Input)=/.test(texte)) continue;
        if (estAssume(lignes, ligne)) continue;
        avales.push(`${chemin.slice(racine.length + 1)}:${ligne}`);
      }
    }

    expect(
      vus,
      `Le lecteur ne voit plus que ${vus} champ(s) de saisie — il en existait 22 le 03/08.`,
    ).toBeGreaterThanOrEqual(15);

    expect(
      avales,
      avales.length === 0
        ? ""
        : `Ces champs acceptent la frappe et n'en font RIEN :\n${avales.join("\n")}`,
    ).toEqual([]);
  });

  it("les TROIS autres formes de contrôle agissent aussi", () => {
    // Le garde couvrait Switch, Select et Input. Restaient Checkbox,
    // RadioGroup et Textarea — sept contrôles que rien ne regardait. Une
    // règle qui ne couvre que trois formes sur six apprend surtout à
    // contourner : il suffit de choisir la quatrième.
    const AUTRES = {
      Checkbox: /on(CheckedChange|Change)=/,
      RadioGroup: /on(ValueChange|Change)=/,
      Textarea: /on(Change|Blur|Input)=/,
    } as const;

    const morts: string[] = [];
    let vus = 0;

    for (const chemin of partout) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const [nom, motif] of Object.entries(AUTRES)) {
        for (const { ligne, texte } of balises(contenu, nom)) {
          vus += 1;
          if (motif.test(texte)) continue;
          // UNE EXCEPTION QUI N'EN EST PAS UNE : `readOnly` dit déjà que le
          // champ n'attend rien. Trouvée sur un cas réel — l'URL d'appairage
          // de `ConnectionsSettings`, qu'on sélectionne pour la copier. Lui
          // reprocher l'absence de gestionnaire n'aurait aucun sens ; c'est
          // même le bon patron, comme le `disabled` des boutons plus bas.
          if (/\sreadOnly(\s|\/>|>|=)/.test(texte)) continue;
          if (estAssume(lignes, ligne)) continue;
          morts.push(`${chemin.slice(racine.length + 1)}:${ligne} → <${nom}>`);
        }
      }
    }

    expect(
      vus,
      `Le lecteur ne voit plus que ${vus} contrôle(s) — il en existait 7 le 03/08.`,
    ).toBeGreaterThanOrEqual(5);

    expect(
      morts,
      morts.length === 0
        ? ""
        : `Ces contrôles n'ont aucun gestionnaire :\n${morts.join("\n")}\n\n` +
            `Si le champ ne sert qu'à MONTRER, marque-le « readOnly » — le garde le ` +
            `comprend, et le lecteur aussi.`,
    ).toEqual([]);
  });

  it("aucun nombre n'est saisissable SANS BORNES", () => {
    // LA RÈGLE LA PLUS PROCHE DE LA LOI DU PROJET : « une limite sans mesure
    // est une mine ». Un champ `type="number"` sans `max` accepte 999 999 —
    // le navigateur ne bronche pas, et la seule barrière est une validation
    // invisible qui refuse en silence. C'est le cas trouvé le 03/08 dans
    // `VoiceSettingsPanel` : plancher présent, plafond nulle part.
    //
    // La borne n'est pas là pour brider : c'est un FIL-PIÈGE, posé au-delà de
    // tout usage sain. Ce qu'elle garantit, c'est qu'un nombre atteignable se
    // VOIT — le champ affiche ses bornes, la flèche s'arrête, et personne ne
    // découvre la limite en se faisant refuser sans explication.
    const sansBornes: string[] = [];
    let numeriques = 0;

    for (const chemin of fichiers) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const { ligne, texte } of balises(contenu, "Input")) {
        if (!/type="number"/.test(texte)) continue;
        numeriques += 1;
        const manque = [
          ...(/\bmin=/.test(texte) ? [] : ["min"]),
          ...(/\bmax=/.test(texte) ? [] : ["max"]),
        ];
        if (manque.length === 0) continue;
        if (estAssume(lignes, ligne)) continue;
        sansBornes.push(
          `${chemin.slice(racine.length + 1)}:${ligne} → il manque ${manque.join(" et ")}`,
        );
      }
    }

    expect(
      numeriques,
      `Le lecteur ne voit plus aucun champ numérique — il en existait 3 le 03/08. ` +
        `Un zéro ici rendrait ce test vert sans avoir rien jugé.`,
    ).toBeGreaterThanOrEqual(2);

    expect(
      sansBornes,
      sansBornes.length === 0
        ? ""
        : `Ces nombres se saisissent sans bornes visibles :\n${sansBornes.join("\n")}\n\n` +
            `Pose les deux, larges — un fil-piège, pas un carcan. Sans elles, la ` +
            `seule limite est une validation qui refuse en silence, et l'utilisateur ` +
            `ne sait ni pourquoi ni où elle est.`,
    ).toEqual([]);
  });

  it("le lecteur d'attributs sait vraiment lire un gestionnaire", () => {
    // Même précaution que partout ailleurs ici : un extracteur cassé rendrait
    // `null` sur tout, `estInerte` ne serait jamais appelé, et le test suivant
    // passerait au vert en n'ayant rien lu. On éprouve donc l'outil AVANT de
    // s'en servir — sur les deux formes qui l'auraient cassé naïvement.
    expect(
      valeurAttribut(`<Switch onCheckedChange={(v) => patch({ a: v })} />`, "onCheckedChange"),
    ).toBe("(v) => patch({ a: v })");
    expect(valeurAttribut(`<Switch checked={x} />`, "onCheckedChange")).toBe(null);

    // Et le juge lui-même, sur les formes du vide et sur une vraie.
    expect(estInerte("() => {}")).toBe(true);
    expect(estInerte("(v) => {}")).toBe(true);
    expect(estInerte("() => {/* plus tard */}")).toBe(true);
    expect(estInerte("() => undefined")).toBe(true);
    expect(estInerte("noop")).toBe(true);
    expect(estInerte("(v) => patch({ a: v })")).toBe(false);
    expect(estInerte("setEnabled")).toBe(false);
  });

  it("aucun gestionnaire ne fait SEMBLANT d'agir", () => {
    // LE TROU QUE CE FICHIER S'AVOUAIT LAISSER OUVERT, refermé.
    //
    // Mesuré avant d'écrire cette règle : zéro gestionnaire vide dans le
    // dossier. Ce n'est donc pas une réparation, c'est un FIL-PIÈGE — posé
    // au-delà de là où passe tout ce qui est sain, pour que seul le cassé le
    // touche. Le sain ne sentira jamais qu'il existe.
    //
    // Pourquoi il vaut d'être posé : un `onCheckedChange={() => {}}` est PIRE
    // qu'un interrupteur sans gestionnaire. Celui-là ne bouge pas ; celui-ci
    // bascule, change d'état à l'écran, et n'écrit rien. C'est exactement la
    // classe « vert-menteur », transposée à l'interface.
    const menteurs: string[] = [];
    let lus = 0;

    for (const chemin of partout) {
      const contenu = NodeFS.readFileSync(chemin, "utf8");
      const lignes = contenu.split("\n");
      for (const nom of ["Switch", "Select"] as const) {
        const attribut = nom === "Switch" ? "onCheckedChange" : "onValueChange";
        for (const { ligne, texte } of balises(contenu, nom)) {
          const valeur = valeurAttribut(texte, attribut);
          if (valeur === null) continue; // absence : déjà jugée plus haut.
          lus += 1;
          if (!estInerte(valeur)) continue;
          if (estAssume(lignes, ligne)) continue;
          menteurs.push(
            `${chemin.slice(racine.length + 1)}:${ligne} → ${attribut}={${valeur.replace(/\s+/g, " ").slice(0, 60)}}`,
          );
        }
      }
    }

    expect(
      lus,
      `Le lecteur n'a extrait que ${lus} gestionnaire(s) — il en existait 38 le 03/08. ` +
        `S'il en reste si peu, c'est l'EXTRACTEUR qui est cassé, pas le code : ` +
        `ce test passerait au vert sans avoir rien jugé.`,
    ).toBeGreaterThanOrEqual(25);

    expect(
      menteurs,
      menteurs.length === 0
        ? ""
        : `Ces contrôles BASCULENT sous le doigt et n'écrivent rien :\n${menteurs.join("\n")}\n\n` +
            `C'est pire qu'un contrôle mort : l'état visuel change, donc l'utilisateur ` +
            `repart convaincu d'avoir réglé quelque chose. Câble le gestionnaire, ou ` +
            `dessine l'état autrement (pastille, badge, phrase).\n` +
            `Si le vide est vraiment voulu, écris « ${MARQUEUR_ASSUME} <raison> » au-dessus.`,
    ).toEqual([]);
  });
});
