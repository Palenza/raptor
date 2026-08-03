import { describe, expect, it } from "vite-plus/test";

import {
  changedFileName,
  selectChangedFilePreview,
  shouldAutoExpandChangedFiles,
  summarizeChangedFileScopes,
} from "./changedFilesPresentation";

describe("changed-files presentation", () => {
  it("auto-expands only small, low-churn latest changes", () => {
    const smallFiles = [
      { path: "src/a.ts", kind: "modified", additions: 80, deletions: 20 },
      { path: "src/b.ts", kind: "modified", additions: 60, deletions: 20 },
    ];

    expect(shouldAutoExpandChangedFiles(smallFiles, true)).toBe(true);
    expect(shouldAutoExpandChangedFiles(smallFiles, false)).toBe(false);
    expect(
      shouldAutoExpandChangedFiles(
        [{ path: "src/a.ts", kind: "modified", additions: 201, deletions: 0 }],
        true,
      ),
    ).toBe(false);
    expect(
      shouldAutoExpandChangedFiles(
        Array.from({ length: 6 }, (_, index) => ({
          path: `src/${index}.ts`,
          kind: "modified",
          additions: 1,
          deletions: 0,
        })),
        true,
      ),
    ).toBe(false);
  });

  it("summarizes the most prominent top-level scopes", () => {
    const files = [
      { path: "apps/web/src/App.tsx", kind: "modified", additions: 1, deletions: 0 },
      { path: "README.md", kind: "modified", additions: 1, deletions: 0 },
      { path: "apps/server/src/index.ts", kind: "modified", additions: 1, deletions: 0 },
      { path: "packages/shared/src/git.ts", kind: "modified", additions: 1, deletions: 0 },
      { path: "apps\\mobile\\App.tsx", kind: "modified", additions: 1, deletions: 0 },
    ];

    expect(summarizeChangedFileScopes(files)).toEqual([
      { label: "apps", fileCount: 3 },
      { label: "root", fileCount: 1 },
      { label: "packages", fileCount: 1 },
    ]);
  });

  it("previews files across different scopes before filling from one scope", () => {
    const files = [
      { path: "apps/web/src/App.tsx", kind: "modified", additions: 1, deletions: 0 },
      { path: "apps/web/src/App.test.tsx", kind: "modified", additions: 1, deletions: 0 },
      { path: "packages/shared/src/git.ts", kind: "modified", additions: 1, deletions: 0 },
      { path: "README.md", kind: "modified", additions: 1, deletions: 0 },
    ];

    expect(selectChangedFilePreview(files).map((file) => file.path)).toEqual([
      "apps/web/src/App.tsx",
      "packages/shared/src/git.ts",
      "README.md",
    ]);
    expect(changedFileName("apps\\web\\src\\App.tsx")).toBe("App.tsx");
  });
});

/**
 * LE RÉGLAGE COURT-CIRCUITE L'HEURISTIQUE — dans les deux sens.
 *
 * Sans ces tests, on pourrait ajouter le paramètre et ne jamais le lire : la
 * fonction rendrait le bon résultat par l'heuristique, le réglage n'agirait
 * sur rien, et rien ne rougirait. C'est exactement la forme de maquillage que
 * ce chantier combat.
 *
 * Les deux cas sont donc pris À CONTRE-COURANT de l'heuristique : « always »
 * sur un cas qu'elle refuserait, « never » sur un cas qu'elle accepterait.
 * Un code qui ignore le réglage échoue forcément sur l'un des deux.
 */
describe("le dépliage des fichiers modifiés se règle", () => {
  // La même forme que le luminaire du test d'origine, plus haut : `kind`, pas
  // `status`. Un luminaire inventé aurait testé une autre forme que celle qui
  // circule vraiment.
  const gros = Array.from({ length: 40 }, (_, i) => ({
    path: `src/f${i}.ts`,
    kind: "modified",
    additions: 100,
    deletions: 100,
  }));
  const petit = [{ path: "src/a.ts", kind: "modified", additions: 1, deletions: 0 }];

  it("« always » ouvre même ce que l'heuristique refuserait", () => {
    // 40 fichiers, 8 000 lignes, et même pas le dernier tour : l'heuristique
    // dit non trois fois. Le réglage dit oui.
    expect(shouldAutoExpandChangedFiles(gros, false, "always")).toBe(true);
  });

  it("« never » ferme même ce que l'heuristique ouvrirait", () => {
    // Un fichier, une ligne, dernier tour : l'heuristique dit oui. Le réglage
    // dit non.
    expect(shouldAutoExpandChangedFiles(petit, true, "never")).toBe(false);
  });

  it("« auto » garde EXACTEMENT le comportement d'avant le réglage", () => {
    // Le défaut ne change rien pour personne — c'est la condition pour qu'un
    // ajout de réglage ne soit pas un changement de comportement déguisé.
    expect(shouldAutoExpandChangedFiles(petit, true, "auto")).toBe(true);
    expect(shouldAutoExpandChangedFiles(gros, true, "auto")).toBe(false);
    expect(shouldAutoExpandChangedFiles(petit, false, "auto")).toBe(false);
    // Et l'appel SANS réglage rend la même chose que « auto ».
    expect(shouldAutoExpandChangedFiles(petit, true)).toBe(true);
  });
});
