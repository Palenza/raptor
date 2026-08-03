// @effect-diagnostics nodeBuiltinImport:off - Ce garde LIT la source du panneau pour vérifier que le dernier maillon tient.
import type { ServerProvider } from "@t3tools/contracts";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { racineDuDepot } from "../../racineDuDepot";

import { BandeDeRotation } from "./BandeDeRotation";

/*
 * La preuve que la réponse ARRIVE à l'écran.
 *
 * `rotationPossible.logic.test.ts` prouve la décision ; celui-ci prouve
 * qu'elle est montrée. Un module qui sait dire « ta rotation ne peut pas
 * fonctionner » et que personne ne rend laisse exactement le trou qu'il
 * était censé boucher.
 */

const compte = (driver: string, instanceId: string): ServerProvider =>
  ({ driver, instanceId, enabled: true }) as unknown as ServerProvider;

describe("la bande de rotation arrive à l'écran", () => {
  it("un seul compte : l'écran DIT que la rotation ne fonctionnera pas", () => {
    const html = renderToStaticMarkup(<BandeDeRotation providers={[compte("claudeAgent", "a")]} />);
    expect(html).toContain("Rotation inactive");
    expect(html).toContain("SAME provider");
  });

  it("deux comptes du même fournisseur : l'écran l'annonce", () => {
    const html = renderToStaticMarkup(
      <BandeDeRotation providers={[compte("claudeAgent", "a"), compte("claudeAgent", "b")]} />,
    );
    expect(html).toContain("Rotation active");
    expect(html).toContain("2 accounts");
  });

  it("deux fournisseurs à un compte chacun : toujours INACTIVE", () => {
    // Le cas qui rendrait un simple comptage faux — et c'est celui d'un
    // utilisateur qui a « deux comptes » et croit être couvert.
    const html = renderToStaticMarkup(
      <BandeDeRotation providers={[compte("claudeAgent", "a"), compte("codex", "b")]} />,
    );
    expect(html).toContain("Rotation inactive");
  });

  it("le nom lisible du pilote remplace la clé technique quand on le fournit", () => {
    const html = renderToStaticMarkup(
      <BandeDeRotation
        providers={[compte("claudeAgent", "a")]}
        nomDuPilote={(driver) => (driver === "claudeAgent" ? "Claude" : undefined)}
      />,
    );
    expect(html).toContain("Claude");
    expect(html).not.toContain("claudeAgent");
  });

  it("aucun compte : rien du tout", () => {
    expect(renderToStaticMarkup(<BandeDeRotation providers={[]} />)).toBe("");
  });

  it("le panneau Fournisseurs la rend VRAIMENT", () => {
    // Le maillon qu'aucun test de composant n'attrape : le JSX peut être
    // retiré du panneau sans que rien d'autre ne bouge.
    const source = NodeFS.readFileSync(
      NodePath.join(racineDuDepot(), "apps/web/src/components/settings/SettingsPanels.tsx"),
      "utf-8",
    );
    expect(source).toContain("<BandeDeRotation");
    expect(source).toContain("providers={serverProviders}");
  });
});
