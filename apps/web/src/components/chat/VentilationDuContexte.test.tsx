import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { ContenuDeGroupe, VentilationDuContexte } from "./ContextWindowMeter";
import { presenterVentilation } from "./ventilationContexte.logic";

/**
 * CE QUE LE PANNEAU MONTRE VRAIMENT.
 *
 * Le module de calcul est déjà couvert ; ce fichier couvre l'autre moitié —
 * qu'un nombre juste arrive bien SOUS LES YEUX. Un panneau peut calculer
 * parfaitement et n'afficher que sa barre : les tests de logique seraient
 * verts, l'écran vide, et rien ne le dirait.
 */

const VUE = presenterVentilation({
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
  ],
  groupes: [
    {
      nom: "mcp",
      jetons: 174_200,
      nombre: 326,
      entrees: [
        { nom: "vercel", jetons: 120_000, nombre: 220 },
        { nom: "firecrawl", jetons: 54_200, nombre: 106 },
      ],
      ecartees: 3,
    },
  ],
});

function rendu(): string {
  if (!VUE) throw new Error("la ventilation d'essai est vide — le test ne prouverait rien");
  return renderToStaticMarkup(<VentilationDuContexte ventilation={VUE} />);
}

describe("le panneau de ventilation", () => {
  it("nomme chaque poste — en anglais par défaut, la langue étant « système »", () => {
    const markup = rendu();
    for (const nom of ["Messages", "Memory files", "System tools", "Free space"]) {
      expect(markup, `poste « ${nom} » absent de l'écran`).toContain(nom);
    }
  });

  it("écrit le poids ET la part de chaque poste", () => {
    const markup = rendu();
    expect(markup).toContain("940k");
    expect(markup).toContain("94.0%");
    // 15 600 / 999 900 — le poste le plus petit compte autant que le plus gros.
    expect(markup).toContain("1.6%");
  });

  it("montre le DÉNOMINATEUR à côté des parts", () => {
    // Sans lui, « 94 % » est un pourcentage de rien de nommé. C'est la ligne
    // qui empêche la mine le jour où le moteur cesse d'émettre « espace libre ».
    // 999 900 jetons ventilés, au format de Raptor : « 1000k ».
    expect(rendu()).toContain(">1000k<");
  });

  it("rend un TIRET pour le différé, jamais « 0.0% »", () => {
    const markup = rendu();
    expect(markup).toContain("MCP tools (deferred)");
    expect(markup).toContain("—");
    expect(markup).not.toContain("0.0%");
  });

  it("la barre porte un segment par poste chargé, et aucun pour le différé", () => {
    const segments = rendu().match(/style="width:[^"]+"/g) ?? [];
    expect(segments).toHaveLength(8);
  });

  it("le groupe affiche son COMPTE, pas une part", () => {
    const markup = rendu();
    expect(markup).toContain("174k");
    expect(markup).toContain("326");
  });

  it("le groupe est REPLIÉ au départ — son détail n'est pas dans le markup", () => {
    const markup = rendu();
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).not.toContain("vercel");
    expect(markup).not.toContain("firecrawl");
  });

  it("ouvert, il rend ses serveurs, leur nombre d'outils, et ce qui a été écarté", () => {
    const groupe = VUE?.groupes[0];
    if (!groupe) throw new Error("le groupe d'essai a disparu — le test ne prouverait rien");
    const markup = renderToStaticMarkup(<ContenuDeGroupe groupe={groupe} />);
    expect(markup).toContain("vercel");
    expect(markup).toContain("120k");
    // « ×220 » : un serveur AGRÈGE des outils, donc son compte veut dire
    // quelque chose. Un agent n'est que lui-même et n'en porte pas.
    expect(markup).toContain("×220");
    // La troncature se DIT — une liste coupée en silence se lit complète.
    expect(markup).toContain("3");
    expect(markup).toContain("not shown");
  });
});
