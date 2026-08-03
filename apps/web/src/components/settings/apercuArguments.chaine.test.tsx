// @effect-diagnostics nodeBuiltinImport:off - Ce garde LIT la source du formulaire pour vérifier que le dernier maillon tient : il lui faut le disque brut.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { racineDuDepot } from "../../racineDuDepot";

import { ApercuDArguments } from "./ApercuDArguments";
import { deriveProviderSettingsFields } from "./ProviderSettingsForm";
import { PROVIDER_CLIENT_DEFINITION_BY_VALUE } from "./providerDriverMeta";
import { ProviderDriverKind } from "@t3tools/contracts";

/*
 * LA CHAÎNE ENTIÈRE, DU SCHÉMA À L'ÉCRAN.
 *
 * `apercuArguments.test.ts` prouve les décisions ; celui-ci prouve qu'elles
 * arrivent devant les yeux. Trois maillons, et casser N'IMPORTE LEQUEL doit
 * faire rougir quelque chose :
 *
 *   1. le SCHÉMA porte l'annotation d'aperçu sur le champ d'arguments ;
 *   2. la DÉRIVATION la transporte jusqu'au modèle de champ ;
 *   3. le FORMULAIRE la rend.
 *
 * La leçon qui a coûté deux sabotages ce matin : un module pur bien testé
 * dont personne n'affiche la sortie est exactement le cosmétique qu'on
 * chasse — le calcul est juste, et l'utilisateur ne voit rien.
 */

function champDArguments(pilote: "codex" | "claudeAgent") {
  const definition = PROVIDER_CLIENT_DEFINITION_BY_VALUE[ProviderDriverKind.make(pilote)];
  if (definition === undefined) throw new Error(`Pilote ${pilote} introuvable.`);
  const champ = deriveProviderSettingsFields(definition).find((f) => f.key === "launchArgs");
  if (champ === undefined) throw new Error(`launchArgs absent du pilote ${pilote}.`);
  return champ;
}

describe("maillon 1+2 — le schéma déclare l'aperçu, la dérivation le transporte", () => {
  it("Codex lit ses arguments VERBATIM, et le déclare", () => {
    // `codexAppServerArgs` place les jetons tels quels après « app-server ».
    const champ = champDArguments("codex");
    expect(champ.apercu).toBe("jetons");
    expect(champ.apercuCommande).toEqual(["codex", "app-server"]);
  });

  it("Claude ne garde QUE les drapeaux, et le déclare", () => {
    // `ClaudeAdapter.ts:3613` : `parseCliArgs(launchArgs).flags`. Le même
    // intitulé que Codex, un destin différent — c'est précisément pour ça que
    // le mode est déclaré par champ et pas devine par le composant.
    const champ = champDArguments("claudeAgent");
    expect(champ.apercu).toBe("drapeaux");
    expect(champ.apercuCommande).toEqual(["claude"]);
  });

  it("les deux champs d'arguments du dépôt sont couverts — aucun oublié", () => {
    // Un fournisseur qui gagnerait un champ d'arguments sans aperçu ferait
    // tomber ce test : c'est le fil-piège contre l'ajout distrait.
    const sansApercu = (["codex", "claudeAgent", "cursor", "grok", "opencode"] as const)
      .map((pilote) => PROVIDER_CLIENT_DEFINITION_BY_VALUE[ProviderDriverKind.make(pilote)])
      .filter((definition) => definition !== undefined)
      .flatMap((definition) =>
        deriveProviderSettingsFields(definition)
          .filter((champ) => /args|arguments/i.test(champ.key))
          .filter((champ) => champ.apercu === undefined)
          .map((champ) => `${definition.value}.${champ.key}`),
      );
    expect(sansApercu).toEqual([]);
  });
});

describe("maillon 3 — l'aperçu arrive à l'écran", () => {
  it("montre la ligne COMPLÈTE, commande comprise", () => {
    const html = renderToStaticMarkup(
      <ApercuDArguments saisie="--chrome" mode="jetons" commande={["codex", "app-server"]} />,
    );
    expect(html).toContain("codex app-server --chrome");
  });

  it("nomme le guillemet ouvert au lieu de l'avaler", () => {
    const html = renderToStaticMarkup(
      <ApercuDArguments saisie={'--effort "high'} mode="jetons" commande={["codex"]} />,
    );
    expect(html).toContain("resté ouvert");
  });

  it("en mode drapeaux, dit ce qui est JETÉ", () => {
    const html = renderToStaticMarkup(
      <ApercuDArguments saisie="--a 1 perdu" mode="drapeaux" commande={["claude"]} />,
    );
    expect(html).toContain("perdu");
    expect(html).toContain("ne sera pas transmis");
  });

  it("ne dessine rien quand le champ est vide — pas de bruit permanent", () => {
    expect(
      renderToStaticMarkup(<ApercuDArguments saisie="   " mode="jetons" commande={["codex"]} />),
    ).toBe("");
  });

  it("le formulaire rend l'aperçu ET lui passe le mode du champ", () => {
    // Le maillon qu'aucun test de composant n'attrape : le JSX peut être
    // retiré du formulaire sans que rien d'autre ne bouge.
    const source = NodeFS.readFileSync(
      NodePath.join(racineDuDepot(), "apps/web/src/components/settings/ProviderSettingsForm.tsx"),
      "utf-8",
    );
    expect(source).toContain("<ApercuDArguments");
    expect(source).toContain("mode={field.apercu}");
    // Et la commande doit passer par `commandeReelle` : sans elle, l'aperçu
    // afficherait « codex » à qui lance un binaire d'un autre chemin.
    expect(source).toContain("commandeReelle(");
  });
});

describe("la commande affichée cède au binaire configuré", () => {
  it("un chemin de binaire personnalisé remplace le mot par défaut", () => {
    const source = NodeFS.readFileSync(
      NodePath.join(racineDuDepot(), "apps/web/src/components/settings/ProviderSettingsForm.tsx"),
      "utf-8",
    );
    // La fonction existe et lit bien `binaryPath` — un aperçu qui affiche une
    // autre commande que celle lancée aurait l'autorité d'une preuve sans en
    // être une.
    expect(source).toContain('readProviderConfigString(config, "binaryPath")');
  });
});
