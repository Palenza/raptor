import { describe, expect, it } from "vite-plus/test";
import {
  EventId,
  REASONING_ACTIVITY_KIND,
  type OrchestrationThreadActivity,
} from "@t3tools/contracts";
import {
  deriveWorkLogEntries,
  workEntryIndicatesToolNeutralStatus,
  type WorkLogEntry,
} from "../../session-logic";
import {
  formatWorkingStatusLabel,
  LIBELLE_ACTIVITE_MAX,
  resolveLibelleActivite,
  toolWorkEntryHeading,
} from "./activiteEnCours";

const TOUR = "turn-1" as never;
const AUTRE_TOUR = "turn-0" as never;

function entree(overrides: Partial<WorkLogEntry> & { id: string }): WorkLogEntry {
  return {
    createdAt: "2026-01-01T00:00:00Z",
    turnId: TOUR,
    label: "Ran command",
    tone: "tool",
    ...overrides,
  };
}

function raisonnement(texte: string, overrides: Partial<WorkLogEntry> = {}): WorkLogEntry {
  return entree({
    id: "reasoning-1",
    label: "Thought for 3s",
    tone: "thinking",
    detail: texte,
    sourceActivityKind: REASONING_ACTIVITY_KIND,
    ...overrides,
  });
}

function resoudre(entries: readonly WorkLogEntry[], settled = false): string | null {
  return resolveLibelleActivite({ entries, settled, activeTurnId: TOUR });
}

describe("resolveLibelleActivite — raisonnement", () => {
  it("prend le gras de tête comme titre", () => {
    expect(resoudre([raisonnement("**Reading the config**\n\nI need to open t3.json.")])).toBe(
      "Reading the config",
    );
  });

  it("prend la première ligne non vide quand il n'y a pas de gras", () => {
    expect(resoudre([raisonnement("\n\n  Checking the failing test  \nthen fixing it")])).toBe(
      "Checking the failing test",
    );
  });

  it("ignore un gras de milieu de phrase", () => {
    expect(resoudre([raisonnement("I should **not** touch the golden")])).toBe(
      "I should not touch the golden",
    );
  });

  it("ne recycle pas le résumé de durée quand le raisonnement est vide", () => {
    // `label` vaut « Thought for 3s » : une durée, pas une activité.
    expect(resoudre([raisonnement("   \n  ")])).toBeNull();
  });

  it("retombe sur l'outil précédent quand le raisonnement est vide", () => {
    expect(
      resoudre([entree({ id: "w1", toolTitle: "Read Sidebar.logic.ts" }), raisonnement("  ")]),
    ).toBe("Read Sidebar.logic.ts");
  });
});

describe("resolveLibelleActivite — outil", () => {
  it("réutilise le heading du fil : toolTitle prime sur label", () => {
    const entry = entree({ id: "w1", label: "Bash", toolTitle: "npm test complete" });
    expect(resoudre([entry])).toBe(toolWorkEntryHeading(entry));
    expect(resoudre([entry])).toBe("Npm test");
  });

  it("prend la DERNIÈRE entrée du tour actif", () => {
    expect(
      resoudre([
        entree({ id: "w1", toolTitle: "Read Sidebar.logic.ts" }),
        entree({ id: "w2", toolTitle: "Edit index.css" }),
      ]),
    ).toBe("Edit index.css");
  });

  it("remonte d'un cran quand la dernière entrée n'a aucun libellé", () => {
    expect(
      resoudre([
        entree({ id: "w1", toolTitle: "Read Sidebar.logic.ts" }),
        entree({ id: "w2", label: "   " }),
      ]),
    ).toBe("Read Sidebar.logic.ts");
  });
});

describe("resolveLibelleActivite — jamais de libellé périmé", () => {
  it("rend null quand le tour est réglé", () => {
    expect(resoudre([entree({ id: "w1", toolTitle: "Read Sidebar.logic.ts" })], true)).toBeNull();
  });

  it("rend null sans tour actif", () => {
    expect(
      resolveLibelleActivite({
        entries: [entree({ id: "w1", toolTitle: "Read Sidebar.logic.ts" })],
        settled: false,
        activeTurnId: null,
      }),
    ).toBeNull();
  });

  it("ignore les entrées d'un autre tour", () => {
    expect(
      resoudre([entree({ id: "w1", turnId: AUTRE_TOUR, toolTitle: "Read Sidebar.logic.ts" })]),
    ).toBeNull();
  });

  it("rend null sans aucune entrée", () => {
    expect(resoudre([])).toBeNull();
  });
});

describe("resolveLibelleActivite — longueur", () => {
  it("borne le libellé et le marque comme tronqué", () => {
    const libelle = resoudre([
      raisonnement(`**${"Reprising the entire orchestration pipeline ".repeat(4)}**`),
    ]);
    expect(libelle).not.toBeNull();
    expect(libelle!.length).toBeLessThanOrEqual(LIBELLE_ACTIVITE_MAX);
    expect(libelle!.endsWith("…")).toBe(true);
  });

  it("laisse un libellé court intact", () => {
    expect(resoudre([raisonnement("**Reading the config**")])).toBe("Reading the config");
  });
});

/**
 * LE CHEMIN RÉEL — activités brutes du serveur, converties par la fonction que
 * l'écran appelle. Une logique juste sur des entrées fabriquées à la main peut
 * rester muette sur la vraie matière : c'est ce trou-là qu'on ferme ici.
 */
function activite(
  surcharge: Partial<Omit<OrchestrationThreadActivity, "id">> & { readonly id: string },
): OrchestrationThreadActivity {
  const { id, ...reste } = surcharge;
  return {
    createdAt: "2026-08-03T00:00:01.000Z",
    kind: "tool.updated",
    summary: "Tool",
    tone: "info",
    turnId: TOUR,
    payload: null,
    ...reste,
    id: EventId.make(id),
  };
}

describe("de l'activité brute au libellé", () => {
  it("nomme la réflexion en cours", () => {
    const entries = deriveWorkLogEntries([
      activite({
        id: "evt-pensee#reasoning",
        kind: REASONING_ACTIVITY_KIND,
        summary: "Thinking",
        payload: { detail: "**Reading the config**\n\nJe relis t3.json." },
      }),
    ]);
    expect(resolveLibelleActivite({ entries, settled: false, activeTurnId: TOUR })).toBe(
      "Reading the config",
    );
  });

  it("nomme l'outil EN VOL, celui que le fil ne montre pas encore", () => {
    const entries = deriveWorkLogEntries([
      activite({
        id: "evt-outil",
        summary: "Read",
        payload: {
          title: "Read Sidebar.logic.ts",
          status: "inProgress",
          itemType: "mcp_tool_call",
        },
      }),
    ]);
    // Un outil sans issue connue est « neutre » : le fil l'écarte de ses
    // lignes. La ligne d'état, elle, n'a que lui à montrer.
    expect(entries.every((entry) => workEntryIndicatesToolNeutralStatus(entry))).toBe(true);
    expect(resolveLibelleActivite({ entries, settled: false, activeTurnId: TOUR })).toBe(
      "Read Sidebar.logic.ts",
    );
  });
});

describe("formatWorkingStatusLabel", () => {
  it("colle le libellé derrière Working", () => {
    expect(formatWorkingStatusLabel("Reading the config")).toBe("Working · Reading the config");
  });

  it("retombe sur Working nu", () => {
    expect(formatWorkingStatusLabel(null)).toBe("Working");
    expect(formatWorkingStatusLabel("")).toBe("Working");
  });
});
