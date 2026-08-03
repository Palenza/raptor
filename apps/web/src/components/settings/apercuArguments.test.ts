import { describe, expect, it } from "vite-plus/test";

import { apercuDesArguments, apercuDesDrapeaux, ligneLancee } from "./apercuArguments";

describe("apercuDesArguments", () => {
  it("rend les jetons exacts que le CLI recevra", () => {
    expect(apercuDesArguments("--chrome").jetons).toEqual(["--chrome"]);
    expect(apercuDesArguments("--effort high --chrome").jetons).toEqual([
      "--effort",
      "high",
      "--chrome",
    ]);
  });

  it("garde ensemble ce qui est entre guillemets", () => {
    // Le cas qui justifie un aperçu : à l'œil nu, on ne sait pas si les
    // guillemets sont respectés ou si l'espace coupe.
    expect(apercuDesArguments('--message "deux mots"').jetons).toEqual(["--message", "deux mots"]);
    expect(apercuDesArguments("--message 'deux mots'").jetons).toEqual(["--message", "deux mots"]);
  });

  it("une ligne vide ne produit aucun argument, sans alerte", () => {
    expect(apercuDesArguments("")).toEqual({ jetons: [], alerte: null });
    expect(apercuDesArguments("   ")).toEqual({ jetons: [], alerte: null });
  });

  it("NOMME le guillemet resté ouvert au lieu de l'avaler", () => {
    // La mine mesurée le 03/08 : `--effort "high` rend `["--effort","high"]`,
    // identique à une ligne sans guillemet du tout. Le découpage ne change
    // pas — c'est le silence qu'on refuse.
    const apercu = apercuDesArguments('--effort "high');
    expect(apercu.jetons).toEqual(["--effort", "high"]);
    expect(apercu.alerte).not.toBeNull();
    expect(apercu.alerte).toContain('guillemet double (")');
  });

  it("nomme aussi l'apostrophe, et la distingue du guillemet double", () => {
    const apercu = apercuDesArguments("--model 'sonnet");
    expect(apercu.alerte).toContain("apostrophe (')");
    expect(apercu.alerte).not.toContain("guillemet double");
  });

  it("dit la CONSÉQUENCE, pas seulement le symptôme", () => {
    // Nos messages sont lus par quelqu'un qui doit pouvoir agir. « Guillemet
    // ouvert » ne dit ni ce qui se passe, ni quoi faire.
    const alerte = apercuDesArguments('--a "b').alerte ?? "";
    expect(alerte).toContain("un seul argument");
    expect(alerte.toLowerCase()).toMatch(/ferme|retire/);
  });

  it("le guillemet ouvert absorbe VRAIMENT la suite — la preuve du danger", () => {
    // Deux options tapées après le guillemet ouvert n'en font plus qu'une.
    // C'est ce que l'alerte annonce ; ce test vérifie que l'annonce est vraie.
    expect(apercuDesArguments('--a "b --c --d').jetons).toEqual(["--a", "b --c --d"]);
  });

  it("une ligne refermée ne déclenche aucune alerte", () => {
    expect(apercuDesArguments('--a "b" --c').alerte).toBeNull();
    expect(apercuDesArguments("--a 'b' --c").alerte).toBeNull();
  });
});

describe("ligneLancee", () => {
  it("montre la commande ET les arguments — la moitié ne suffit pas", () => {
    expect(ligneLancee(["codex", "app-server"], ["--chrome"])).toBe("codex app-server --chrome");
  });

  it("re-cite ce qui a besoin de l'être pour être retapé à l'identique", () => {
    expect(ligneLancee(["claude"], ["--message", "deux mots"])).toBe(
      'claude --message "deux mots"',
    );
  });

  it("un argument VIDE reste visible — sinon on en compte un de moins", () => {
    expect(ligneLancee(["claude"], ["--message", ""])).toBe('claude --message ""');
  });

  it("échappe un guillemet contenu dans un argument", () => {
    expect(ligneLancee(["claude"], ['a"b'])).toBe('claude "a\\"b"');
  });

  it("sans argument, la ligne est la commande seule", () => {
    expect(ligneLancee(["codex", "app-server"], [])).toBe("codex app-server");
  });
});

describe("apercuDesDrapeaux", () => {
  it("rend les drapeaux qui survivent, avec leur valeur", () => {
    expect(apercuDesDrapeaux("--chrome").drapeaux).toEqual([{ nom: "chrome", valeur: null }]);
    expect(apercuDesDrapeaux("--effort high").drapeaux).toEqual([
      { nom: "effort", valeur: "high" },
    ]);
  });

  it("MONTRE que le mot suivant est avalé comme valeur — le piège le plus discret", () => {
    // « --chrome truc » : on croit poser un drapeau booléen puis un mot. On
    // pose une option qui a mangé le mot. Aucune alerte ici — l'aperçu EST la
    // réponse, et une alerte mordrait aussi « --effort high », qui est sain.
    const apercu = apercuDesDrapeaux("--chrome truc");
    expect(apercu.drapeaux).toEqual([{ nom: "chrome", valeur: "truc" }]);
    expect(apercu.alertes).toEqual([]);
  });

  it("nomme les positionnels JETÉS", () => {
    const apercu = apercuDesDrapeaux("--a 1 pos1 --b 2 pos2");
    expect(apercu.drapeaux).toEqual([
      { nom: "a", valeur: "1" },
      { nom: "b", valeur: "2" },
    ]);
    expect(apercu.alertes.join(" ")).toContain("pos1");
    expect(apercu.alertes.join(" ")).toContain("pos2");
    expect(apercu.alertes.join(" ")).toContain("ne seront pas transmis");
  });

  it("nomme le drapeau ÉCRASÉ par sa répétition", () => {
    const apercu = apercuDesDrapeaux("--config a --config b");
    expect(apercu.drapeaux).toEqual([{ nom: "config", valeur: "b" }]);
    expect(apercu.alertes.join(" ")).toContain("--config");
    expect(apercu.alertes.join(" ")).toContain("DERNIÈRE");
  });

  it("compte la répétition écrite en « --clé=valeur » aussi", () => {
    // Deux écritures du même drapeau se ressemblent peu à l'œil ; l'écrasement
    // est le même.
    expect(apercuDesDrapeaux("--config=a --config b").alertes.join(" ")).toContain("--config");
  });

  it("une ligne saine ne produit AUCUNE alerte", () => {
    expect(apercuDesDrapeaux("--chrome --effort high").alertes).toEqual([]);
    expect(apercuDesDrapeaux("").alertes).toEqual([]);
  });

  it("hérite de l'alerte du guillemet ouvert", () => {
    expect(apercuDesDrapeaux('--a "b').alertes.join(" ")).toContain("resté ouvert");
  });

  it("accorde ses phrases au singulier comme au pluriel", () => {
    expect(apercuDesDrapeaux("--a 1 seul").alertes.join(" ")).toContain("ne sera pas transmis");
    expect(apercuDesDrapeaux("--a 1 un deux").alertes.join(" ")).toContain(
      "ne seront pas transmis",
    );
  });
});
