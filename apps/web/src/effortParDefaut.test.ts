// @effect-diagnostics nodeBuiltinImport:off - Le garde de câblage LIT les sources : disque brut, pas de couche Effect.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";
import type {
  ModelSelection,
  ProviderOptionDescriptor,
  ServerProviderModel,
} from "@t3tools/contracts";
import { ProviderInstanceId } from "@t3tools/contracts";

import {
  EFFORT_REPORTE,
  descripteurDEffort,
  libelleDuNiveau,
  niveauxDEffortDeclares,
  selectionAvecEffortParDefaut,
} from "./effortParDefaut";
import { racineDuDepot } from "./racineDuDepot";

const EFFORT: ProviderOptionDescriptor = {
  id: "reasoningEffort",
  label: "Reasoning",
  type: "select",
  options: [
    { id: "low", label: "Low" },
    { id: "medium", label: "Medium", isDefault: true },
    { id: "high", label: "High" },
  ],
};

const FENETRE: ProviderOptionDescriptor = {
  id: "contextWindow",
  label: "Context Window",
  type: "select",
  options: [
    { id: "200k", label: "200k" },
    { id: "1m", label: "1M", isDefault: true },
  ],
};

const RAPIDE: ProviderOptionDescriptor = {
  id: "fastMode",
  label: "Fast Mode",
  type: "boolean",
  currentValue: false,
};

function modele(
  slug: string,
  descripteurs: ReadonlyArray<ProviderOptionDescriptor>,
): ServerProviderModel {
  return { slug, name: slug, isCustom: false, capabilities: { optionDescriptors: descripteurs } };
}

function selection(options?: ModelSelection["options"]): ModelSelection {
  return {
    instanceId: ProviderInstanceId.make("codex"),
    model: "gpt-5.6",
    ...(options ? { options } : {}),
  };
}

describe("quel descripteur porte l'effort", () => {
  it("le PREMIER select — la même définition que le composeur", () => {
    // `TraitsPicker` prend `selectDescriptors[0]` comme valeur de tête de son
    // étiquette. Si ce module choisissait autrement, le réglage piloterait
    // une option que l'utilisateur ne voit PAS écrite dans le composeur.
    expect(descripteurDEffort([EFFORT, FENETRE])?.id).toBe("reasoningEffort");
  });

  it("un booléen en tête ne le masque pas", () => {
    expect(descripteurDEffort([RAPIDE, EFFORT])?.id).toBe("reasoningEffort");
  });

  it("aucun select — le modèle n'a pas d'effort réglable", () => {
    expect(descripteurDEffort([RAPIDE])).toBe(null);
    expect(descripteurDEffort([])).toBe(null);
    expect(descripteurDEffort(undefined)).toBe(null);
  });
});

describe("les niveaux proposés viennent des modèles INSTALLÉS", () => {
  it("l'union des niveaux déclarés, sans doublon, dans l'ordre du catalogue", () => {
    const autre: ProviderOptionDescriptor = {
      id: "effort",
      label: "Reasoning",
      type: "select",
      options: [
        { id: "medium", label: "Moyen" },
        { id: "max", label: "Max" },
      ],
    };

    expect(niveauxDEffortDeclares([modele("a", [EFFORT, FENETRE]), modele("b", [autre])])).toEqual([
      { id: "low", label: "Low" },
      // Le libellé de la PREMIÈRE apparition gagne : « Moyen » ne remplace
      // pas « Medium », sinon la liste changerait d'aspect selon l'ordre
      // d'installation des fournisseurs.
      { id: "medium", label: "Medium" },
      { id: "high", label: "High" },
      { id: "max", label: "Max" },
    ]);
  });

  it("aucun modèle installé ⇒ aucune promesse", () => {
    expect(niveauxDEffortDeclares([])).toEqual([]);
    // Un modèle sans réglage d'effort n'ajoute rien non plus.
    expect(niveauxDEffortDeclares([modele("a", [RAPIDE])])).toEqual([]);
  });

  it("la seconde liste de fenêtre de contexte ne se fait pas passer pour de l'effort", () => {
    // Le piège : `contextWindow` est AUSSI un select. Ne prendre que le
    // premier de chaque modèle est ce qui empêche « 200k » et « 1M » de
    // devenir des niveaux d'effort proposés à l'utilisateur.
    const niveaux = niveauxDEffortDeclares([modele("a", [EFFORT, FENETRE])]);
    expect(niveaux.map((niveau) => niveau.id)).not.toContain("1m");
  });
});

describe("le libellé d'un niveau", () => {
  const niveaux = niveauxDEffortDeclares([modele("a", [EFFORT])]);

  it("celui que le modèle écrit", () => {
    expect(libelleDuNiveau(niveaux, "high")).toBe("High");
  });

  it("« ne touche à rien » n'a pas de libellé de niveau", () => {
    expect(libelleDuNiveau(niveaux, EFFORT_REPORTE)).toBe(null);
  });

  it("un niveau enregistré que plus aucun modèle n'offre reste LISIBLE", () => {
    // Il ne s'appliquera pas (cf. plus bas), mais l'écran doit dire ce qui est
    // enregistré plutôt qu'un blanc : « ultra » vaut mieux que rien.
    expect(libelleDuNiveau(niveaux, "ultra")).toBe("ultra");
  });
});

describe("l'application à un fil neuf", () => {
  it("« ne touche à rien » n'écrit RIEN — le comportement d'aujourd'hui, intact", () => {
    expect(
      selectionAvecEffortParDefaut({
        selection: selection(),
        descripteurs: [EFFORT],
        defaut: EFFORT_REPORTE,
      }),
    ).toBe(null);
  });

  it("pose l'effort demandé quand le modèle le déclare", () => {
    expect(
      selectionAvecEffortParDefaut({
        selection: selection(),
        descripteurs: [EFFORT],
        defaut: "high",
      }),
    ).toEqual({
      instanceId: "codex",
      model: "gpt-5.6",
      options: [{ id: "reasoningEffort", value: "high" }],
    });
  });

  it("préserve les autres options — il gouverne l'effort, rien d'autre", () => {
    const resultat = selectionAvecEffortParDefaut({
      selection: selection([
        { id: "contextWindow", value: "1m" },
        { id: "reasoningEffort", value: "low" },
      ]),
      descripteurs: [EFFORT, FENETRE],
      defaut: "high",
    });

    expect(resultat?.options).toEqual([
      { id: "contextWindow", value: "1m" },
      { id: "reasoningEffort", value: "high" },
    ]);
  });

  it("REFUSE un niveau que le modèle n'offre pas", () => {
    // Le cas qui compte : le réglage dit « ultra », le modèle installé ne
    // connaît que low/medium/high. Envoyer « ultra » quand même serait
    // inventer une capacité — le fil partirait sur une valeur que le
    // fournisseur rejette ou ignore, sans que personne le voie.
    expect(
      selectionAvecEffortParDefaut({
        selection: selection(),
        descripteurs: [EFFORT],
        defaut: "ultra",
      }),
    ).toBe(null);
  });

  it("n'écrit pas quand l'effort demandé est déjà en place", () => {
    // Le défaut déclaré du modèle compte comme « déjà en place » : sans ça,
    // chaque fil neuf réécrirait son brouillon pour rien.
    expect(
      selectionAvecEffortParDefaut({
        selection: selection(),
        descripteurs: [EFFORT],
        defaut: "medium",
      }),
    ).toBe(null);
    expect(
      selectionAvecEffortParDefaut({
        selection: selection([{ id: "reasoningEffort", value: "high" }]),
        descripteurs: [{ ...EFFORT, currentValue: "high" }],
        defaut: "high",
      }),
    ).toBe(null);
  });

  it("sans sélection ni descripteur d'effort, il n'y a rien à écrire", () => {
    expect(
      selectionAvecEffortParDefaut({ selection: null, descripteurs: [EFFORT], defaut: "high" }),
    ).toBe(null);
    expect(
      selectionAvecEffortParDefaut({
        selection: selection(),
        descripteurs: [RAPIDE],
        defaut: "high",
      }),
    ).toBe(null);
  });
});

describe("le réglage est BRANCHÉ, pas seulement écrit", () => {
  // Le mode de panne visé : la page rend un beau sélecteur, la valeur
  // s'enregistre… et personne ne l'applique. `reglagesConsommes.test.ts`
  // exige un lecteur hors des réglages ; ce garde-ci exige que ce lecteur
  // soit LE bon — le créateur de fils — et qu'il passe par cette fonction.
  const source = NodeFS.readFileSync(
    NodePath.join(racineDuDepot(), "apps/web/src/hooks/useHandleNewThread.ts"),
    "utf8",
  );

  it("le créateur de fils lit le réglage et appelle l'applicateur", () => {
    expect(source).toContain("defaultReasoningEffort");
    expect(source).toContain("selectionAvecEffortParDefaut");
  });

  it("le réglage figure dans les dépendances du rappel mémoïsé", () => {
    // `react-hooks/exhaustive-deps` est désactivé dans ce dépôt
    // (vite.config.ts). Un réglage absent des dépendances reste donc figé sur
    // sa valeur d'ouverture : l'utilisateur choisit « Max », et les fils
    // neufs continuent de partir sur l'ancienne valeur jusqu'au prochain
    // changement de projet. Aucun rouge, aucun symptôme — sauf celui-ci.
    const deps = source.slice(source.lastIndexOf("\n    ["), source.lastIndexOf("\n    ],"));
    expect(
      deps.length,
      "Le tableau de dépendances du useCallback n'a pas été retrouvé — " +
        "ce test passerait au vert sans avoir rien lu.",
    ).toBeGreaterThan(40);
    expect(deps).toContain("defaultReasoningEffort");
    expect(deps).toContain("defaultRuntimeMode");
  });
});
