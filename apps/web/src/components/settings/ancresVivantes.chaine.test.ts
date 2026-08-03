// @effect-diagnostics nodeBuiltinImport:off - Ce garde LIT les sources des panneaux : disque brut, pas de couche Effect.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { describe, expect, it } from "vite-plus/test";

import { SETTINGS_SEARCH_ITEMS, type SettingsSearchItem } from "./settingsSearch";

/**
 * CHAQUE ANCRE PROMISE PAR LA RECHERCHE EXISTE VRAIMENT.
 *
 * ── Ce qui l'a fait naître (03/08) ────────────────────────────────────────
 *
 * Le catalogue déclarait une entrée « Sidebar v2 » avec l'ancre `sidebar-v2`,
 * et « Auto-settle inactive threads » la prenait pour `targetId`. Or AUCUN
 * élément ne portait cet id : le seul `sidebar-v2` du dépôt était un
 * `data-testid` dans un composant sans rapport. Chercher « auto-settle »
 * naviguait donc vers une ancre morte — la page s'ouvrait au mauvais endroit,
 * en silence, sans un seul rouge.
 *
 * Le test de recherche existant vérifie l'unicité des ids et la validité des
 * chemins. Il ne pouvait pas voir ça : il ne regarde QUE le catalogue, jamais
 * ce que les panneaux rendent. Un catalogue cohérent avec lui-même peut
 * décrire un monde qui n'existe pas.
 *
 * ── Ce qu'il vérifie ─────────────────────────────────────────────────────
 *
 * Pour chaque entrée : son `id` est effectivement CONSOMMÉ par un panneau —
 * via `searchableSetting("<id>")`, le seul chemin qui pose l'ancre dans le
 * DOM — ou porté à la main par un `id="<id>"`. Idem pour chaque `targetId`,
 * qui est en plus le repli d'une entrée dont l'ancre propre peut ne pas être
 * rendue : lui doit donc exister à coup sûr.
 */

const RACINE = NodePath.resolve(
  NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)),
  "../../..",
);

/** Le texte de TOUT ce qui rend des réglages — panneaux + layout + sidebar. */
function sourcesDesPanneaux(): string {
  const dossiers = [
    NodePath.join(RACINE, "src/components/settings"),
    NodePath.join(RACINE, "src/components/sidebar"),
  ];
  const morceaux: string[] = [];
  for (const dossier of dossiers) {
    if (!NodeFS.existsSync(dossier)) continue;
    for (const nom of NodeFS.readdirSync(dossier)) {
      if (!/\.tsx?$/.test(nom) || /\.test\./.test(nom)) continue;
      morceaux.push(NodeFS.readFileSync(NodePath.join(dossier, nom), "utf8"));
    }
  }
  return morceaux.join("\n");
}

describe("les ancres de la recherche mènent quelque part", () => {
  const source = sourcesDesPanneaux();

  it("le lecteur voit vraiment les panneaux — sinon il verdirait à vide", () => {
    // Plancher : sans lui, un dossier renommé rendrait « toutes les ancres
    // valides » sur une chaîne vide. Mesuré le 03/08 : plus de 300 Ko.
    expect(source.length).toBeGreaterThan(50_000);
    expect(source).toContain("searchableSetting(");
  });

  it("aucune entrée ne promet une ancre que personne ne rend", () => {
    const orphelines = SETTINGS_SEARCH_ITEMS.filter(
      (item) =>
        !source.includes(`searchableSetting("${item.id}")`) && !source.includes(`id="${item.id}"`),
    ).map((item) => `${item.id} (« ${item.title} », ${item.to})`);

    expect(
      orphelines,
      orphelines.length === 0
        ? ""
        : `Ces entrées de recherche pointent une ancre INEXISTANTE — la page s'ouvrira ` +
            `au mauvais endroit, en silence :\n${orphelines.join("\n")}\n\n` +
            `Soit le panneau rend \`{...searchableSetting("<id>")}\`, soit l'entrée sort du catalogue.`,
    ).toEqual([]);
  });

  it("aucun targetId de repli ne pointe dans le vide", () => {
    // Le catalogue est figé en littéraux (`as const satisfies …`), donc son
    // type est l'UNION des formes exactes de chaque entrée : lire `.targetId`
    // dessus ne compile pas, puisque la plupart des membres n'ont pas ce champ.
    // On le relit à travers l'interface qu'il satisfait — le `satisfies`
    // garantit que la conversion est sûre, et le garde retrouve la vue qu'il
    // lui faut.
    const catalogue: ReadonlyArray<SettingsSearchItem> = SETTINGS_SEARCH_ITEMS;
    const morts = catalogue
      .filter((item) => item.targetId != null)
      .filter(
        (item) =>
          !source.includes(`searchableSetting("${item.targetId}")`) &&
          !source.includes(`id="${item.targetId}"`),
      )
      .map((item) => `${item.id} → targetId « ${item.targetId} »`);

    expect(
      morts,
      morts.length === 0
        ? ""
        : `Un targetId est le REPLI d'une entrée dont l'ancre propre peut ne pas être ` +
            `rendue : s'il n'existe pas non plus, il ne reste RIEN.\n${morts.join("\n")}`,
    ).toEqual([]);
  });
});
