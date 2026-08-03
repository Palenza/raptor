import { describe, expect, it } from "vite-plus/test";

import type { ThreadContextBreakdown } from "@t3tools/contracts";

import {
  cleDeGroupe,
  cleDePoste,
  presenterVentilation,
  segmentsDeBarre,
} from "./ventilationContexte.logic";

/**
 * Les chiffres de ce fichier viennent d'un relevé RÉEL (03/08) : une fenêtre
 * de 1,0 M où les messages pèsent 940,4 k. C'est ce relevé qui a montré que la
 * somme des postes chargés vaut la fenêtre entière — « espace libre » compris.
 * Un jeu de nombres inventés aurait laissé passer le choix de dénominateur.
 */
const RELEVE_REEL: ThreadContextBreakdown = {
  postes: [
    { nom: "Messages", jetons: 940_400 },
    { nom: "Memory files", jetons: 15_600 },
    { nom: "System tools", jetons: 13_300 },
    { nom: "Skills", jetons: 9_900 },
    { nom: "MCP tools", jetons: 8_800 },
    { nom: "System prompt", jetons: 6_900 },
    { nom: "Custom agents", jetons: 3_200 },
    { nom: "Free space", jetons: 1_800 },
    { nom: "MCP tools (deferred)", jetons: 165_300, differe: true },
    { nom: "System tools (deferred)", jetons: 13_300, differe: true },
  ],
  groupes: [
    // Regroupés PAR SERVEUR : c'est un serveur qu'on débranche, pas un outil.
    {
      nom: "mcp",
      jetons: 174_200,
      nombre: 326,
      entrees: [
        { nom: "vercel", jetons: 120_000, nombre: 220 },
        { nom: "firecrawl", jetons: 54_200, nombre: 106 },
      ],
    },
    {
      nom: "memoire",
      jetons: 15_600,
      nombre: 2,
      entrees: [
        { nom: "Palenza/CLAUDE.md", jetons: 12_000 },
        { nom: "memory/MEMORY.md", jetons: 3_600 },
      ],
    },
    {
      nom: "agents",
      jetons: 3_200,
      nombre: 20,
      entrees: [
        { nom: "vigie-infra", jetons: 264 },
        { nom: "chercheur-gratuit", jetons: 236 },
      ],
    },
  ],
};

describe("la ventilation du contexte", () => {
  it("rend les parts du relevé réel au dixième près", () => {
    const vue = presenterVentilation(RELEVE_REEL);
    expect(vue).not.toBeNull();
    const part = (cle: string) => vue?.postes.find((poste) => poste.cle === cle)?.part ?? null;

    // 940 400 / 999 900 = 94,05 % — le nombre lu à l'écran de Claude Code.
    expect(part("Messages")).toBeCloseTo(94.0, 1);
    expect(part("Memory files")).toBeCloseTo(1.6, 1);
    expect(part("Free space")).toBeCloseTo(0.2, 1);
  });

  it("exclut le différé du total — sinon toutes les parts s'écrasent", () => {
    const vue = presenterVentilation(RELEVE_REEL);
    // 178 600 jetons différés existent ; aucun n'entre dans le dénominateur.
    expect(vue?.total).toBe(999_900);
  });

  it("un poste différé n'a pas de part — `null`, jamais zéro", () => {
    const vue = presenterVentilation(RELEVE_REEL);
    const differe = vue?.postes.find((poste) => poste.cle === "MCP tools (deferred)");
    expect(differe?.differe).toBe(true);
    expect(differe?.part).toBeNull();
  });

  it("range le plus lourd d'abord, et le différé en dernier quoi qu'il pèse", () => {
    const vue = presenterVentilation(RELEVE_REEL);
    const noms = vue?.postes.map((poste) => poste.cle) ?? [];
    expect(noms[0]).toBe("Messages");
    // 165 300 est le 2e poids du relevé : s'il remontait, c'est que le tri
    // regarde le poids avant l'état de chargement.
    expect(noms.at(-2)).toBe("MCP tools (deferred)");
    expect(noms.at(-1)).toBe("System tools (deferred)");
  });

  it("les segments de barre somment 100 % — le différé n'y entre pas", () => {
    const segments = segmentsDeBarre(presenterVentilation(RELEVE_REEL));
    expect(segments).toHaveLength(8);
    const somme = segments.reduce((total, segment) => total + segment.largeur, 0);
    expect(somme).toBeCloseTo(100, 6);
  });

  it("les rangs des postes chargés sont contigus depuis zéro", () => {
    const vue = presenterVentilation(RELEVE_REEL);
    const rangs = (vue?.postes ?? []).filter((poste) => !poste.differe).map((poste) => poste.rang);
    expect(rangs).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("se tait plutôt que de rendre une part infinie quand tout est différé", () => {
    const vue = presenterVentilation({
      postes: [{ nom: "MCP tools (deferred)", jetons: 165_300, differe: true }],
      groupes: [],
    });
    expect(vue?.total).toBe(0);
    expect(vue?.postes[0]?.part).toBeNull();
    expect(segmentsDeBarre(vue)).toEqual([]);
  });

  it("ignore les postes à zéro jeton plutôt que de meubler la liste", () => {
    const vue = presenterVentilation({
      postes: [
        { nom: "Messages", jetons: 100 },
        { nom: "Skills", jetons: 0 },
      ],
      groupes: [],
    });
    expect(vue?.postes.map((poste) => poste.cle)).toEqual(["Messages"]);
    expect(vue?.postes[0]?.part).toBeCloseTo(100, 6);
  });

  it("range les groupes par poids et garde leur compte", () => {
    const vue = presenterVentilation(RELEVE_REEL);
    expect(vue?.groupes.map((groupe) => [groupe.cle, groupe.nombre])).toEqual([
      ["mcp", 326],
      ["memoire", 2],
      ["agents", 20],
    ]);
  });

  it("rend `null` sur l'absence comme sur le vide — l'écran n'affiche alors rien", () => {
    expect(presenterVentilation(null)).toBeNull();
    expect(presenterVentilation(undefined)).toBeNull();
    expect(presenterVentilation({ postes: [], groupes: [] })).toBeNull();
  });
});

describe("l'invariant qui donne son sens au dénominateur", () => {
  /**
   * Relevé BRUT du moteur, 04/08 — `getContextUsage()` sur une session nue :
   *
   *   categories : Skills 2064 · Free space 997936
   *   somme des postes chargés = 1 000 000 · maxTokens = 1 000 000
   *
   * C'est CE relevé qui autorise à présenter les parts comme des parts de la
   * FENÊTRE : les postes chargés la partitionnent, « espace libre » compris.
   * Sans lui, on ne saurait dire que d'une part du total ventilé — vrai, mais
   * beaucoup moins utile. Le jour où ce test rougit, ce n'est pas le calcul
   * qui a bougé : c'est le moteur qui a cessé de partitionner, et la phrase
   * qu'on écrit à côté des pourcentages est devenue fausse.
   */
  it("les postes chargés partitionnent la fenêtre entière", () => {
    const MAX_TOKENS = 1_000_000;
    const vue = presenterVentilation({
      postes: [
        { nom: "Skills", jetons: 2_064 },
        { nom: "Free space", jetons: 997_936 },
      ],
      groupes: [],
    });
    expect(vue?.total).toBe(MAX_TOKENS);
    const somme = (vue?.postes ?? []).reduce((t, poste) => t + (poste.part ?? 0), 0);
    expect(somme).toBeCloseTo(100, 6);
  });

  it("un groupe sans poids ne s'affiche pas — mesuré à 4 outils MCP à 0 jeton", () => {
    // Le même relevé rendait `mcpTools` à 4 entrées pesant 0. Une ligne
    // « Outils MCP · 0 · 4 » n'apprend rien et fait douter du reste.
    const vue = presenterVentilation({
      postes: [{ nom: "Skills", jetons: 2_064 }],
      groupes: [{ nom: "mcp", jetons: 0, nombre: 4, entrees: [] }],
    });
    expect(vue?.groupes).toEqual([]);
  });
});

describe("les libellés de la ventilation", () => {
  it("traduit CHAQUE poste du relevé réel — un trou ici, c'est de l'anglais à l'écran", () => {
    const sansLibelle = RELEVE_REEL.postes
      .map((poste) => poste.nom)
      .filter((nom) => cleDePoste(nom) === null);
    expect(sansLibelle).toEqual([]);
  });

  it("traduit chaque groupe que l'adaptateur émet", () => {
    // Ces quatre clés sont écrites en dur dans `claudeContextBreakdown`
    // (ClaudeAdapter). Elles traversent deux paquets : rien d'autre que ce
    // test ne les rapproche.
    for (const cle of ["mcp", "memoire", "agents", "competences"]) {
      expect(cleDeGroupe(cle), `groupe « ${cle} » sans libellé`).not.toBeNull();
    }
  });

  it("ne reconnaît pas un poste inconnu — l'écran rendra son nom brut", () => {
    expect(cleDePoste("Quelque chose que le moteur inventera")).toBeNull();
  });

  it("reconnaît malgré la casse et les espaces — le moteur n'est pas notre code", () => {
    expect(cleDePoste("  MEMORY FILES ")).toBe("contexte.poste.memoire");
  });
});
