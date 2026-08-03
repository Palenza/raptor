import { useAuth, useClerk, useUser } from "@clerk/react";
import { CheckIcon, LogInIcon, SettingsIcon, UserRoundIcon } from "lucide-react";
import { useCallback, type ReactNode } from "react";

import { APP_BUILD_VERSION, APP_DISPLAY_NAME } from "../../branding";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import { isElectron } from "../../env";
import {
  ETIQUETTE_DE_LANGUE,
  LANGUES_CHOISISSABLES,
  t,
  useLangueStore,
  type LangueChoisie,
} from "../../langue";
import { cn, isMacPlatform } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import { T3ConnectSidebarAvatar } from "../clerk/T3ConnectSidebarSignIn";
import { useT3ConnectAuthPrompt } from "../clerk/useT3ConnectAuthPrompt";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { getDesktopUpdateReleaseUrl } from "../desktopUpdate.logic";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useBasculeDuRail } from "./useBasculeDuRail";

/**
 * LE PIED DU RAIL — identique dans les DEUX états de la barre.
 *
 * Le compte à gauche, la molette à droite. Que la colonne montre les projets
 * ou les réglages, cette ligne ne bouge pas : c'est elle qui fait lire la
 * bascule comme un CHANGEMENT DE CONTENU plutôt que comme un départ vers
 * ailleurs. Un pied qui se réorganiserait en même temps que le contenu
 * donnerait exactement la sensation inverse.
 *
 * ── Ce que ce menu NE contient PAS, et pourquoi ───────────────────────────
 *
 * La référence porte « Obtenir de l'aide », « Voir tous les forfaits ». Rien
 * de tel n'existe chez Raptor : pas de site d'aide, pas de forfait à vendre.
 * Les fabriquer donnerait des liens morts sous des intitulés crédibles — un
 * menu qui promet trois portes dont deux ne s'ouvrent pas. Ce qui reste est
 * ce qui MARCHE, et les notes de version pointent le build exact qui tourne.
 */

/**
 * Le raccourci de réglages, dit seulement là où il EXISTE.
 *
 * `CmdOrCtrl+,` vit dans le menu applicatif d'Electron
 * (`DesktopApplicationMenu.ts`). Sur le web, aucun menu ne le pose : l'annoncer
 * quand même promettrait une touche qui ne fait rien.
 */
function raccourciDesReglages(): string | null {
  if (!isElectron) return null;
  return isMacPlatform(navigator.platform) ? "⌘," : "Ctrl+,";
}

function MoletteDesReglages() {
  const { enReglages, basculer } = useBasculeDuRail();
  const raccourci = raccourciDesReglages();

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            // UN INTERRUPTEUR, PAS UN LIEN : le même bouton ouvre les réglages
            // et en ressort, donc il porte son ÉTAT plutôt qu'une destination.
            aria-pressed={enReglages}
            aria-label="Settings"
            className={cn(
              "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-sidebar-muted-foreground outline-hidden ring-ring transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2",
              enReglages && "bg-sidebar-row-hover text-sidebar-foreground",
            )}
            onClick={basculer}
          >
            <SettingsIcon className="size-4" />
          </button>
        }
      />
      <TooltipPopup side="top">Settings{raccourci === null ? "" : ` (${raccourci})`}</TooltipPopup>
    </Tooltip>
  );
}

/**
 * Les langues, DANS leur propre langue, sur le réglage QUI EXISTE DÉJÀ.
 *
 * `useLangueStore` est la seule source de la langue de Raptor : l'écran
 * General l'écrit, ce menu l'écrit, et ils montrent donc toujours la même
 * chose. Un second magasin « langue du menu » aurait divergé au premier
 * changement fait de l'autre côté — deux vérités pour un état, la classe de
 * bug la plus coûteuse à débusquer parce qu'aucun des deux écrans n'a tort.
 *
 * La liste n'est pas décorative non plus : `LANGUES_CHOISISSABLES` ne contient
 * que les langues qu'on sait RELIRE. En ajouter une sans relecteur remplirait
 * le menu de choix qui rendent un écran mi-traduit.
 */
function SousMenuDeLangue() {
  const langue = useLangueStore((etat) => etat.langue);
  const setLangue = useLangueStore((etat) => etat.setLangue);

  return (
    <MenuSub>
      <MenuSubTrigger>{t("langue.titre")}</MenuSubTrigger>
      <MenuSubPopup className="min-w-44">
        <MenuRadioGroup
          value={langue}
          onValueChange={(valeur) => {
            if (typeof valeur !== "string") return;
            if (!LANGUES_CHOISISSABLES.includes(valeur as LangueChoisie)) return;
            setLangue(valeur as LangueChoisie);
            // Même geste que l'écran General, et pour la même raison : `t()`
            // lit l'état sans s'abonner, donc la fenêtre se recharge pour
            // appliquer. C'est le modèle VS Code.
            window.location.reload();
          }}
        >
          {LANGUES_CHOISISSABLES.map((valeur) => (
            <MenuRadioItem key={valeur} value={valeur} className="px-2">
              <span className="flex min-w-0 items-center gap-2">
                {/* La coche marque l'ACTIVE. `MenuRadioItem` ne teinte que le
                    fond, ce qui devient illisible dès qu'une autre ligne est
                    survolée — deux lignes teintées, aucune qui dise laquelle
                    est choisie. */}
                <CheckIcon
                  className={cn("size-4 shrink-0", valeur === langue ? "opacity-100" : "opacity-0")}
                />
                <span className="truncate">{ETIQUETTE_DE_LANGUE[valeur]}</span>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuSubPopup>
    </MenuSub>
  );
}

/** Les notes de version du build EXACT qui tourne — pas une page inventée. */
function LigneDesNotesDeVersion() {
  const url = getDesktopUpdateReleaseUrl(APP_BUILD_VERSION);
  if (url === null) return null;

  return (
    <MenuItem
      onClick={() =>
        void readLocalApi()
          ?.shell.openExternal(url)
          .catch(() => undefined)
      }
    >
      Release notes for v{APP_BUILD_VERSION}
    </MenuItem>
  );
}

/**
 * L'adresse du compte, en tête du menu — et MASQUÉE.
 *
 * Elle se lit ici et NULLE PART ailleurs : elle ne traverse aucune propriété
 * de composant, ce qui garantit qu'il n'existe qu'un seul endroit où elle
 * pourrait fuir. Ce pied part dans chaque capture d'écran et chaque partage
 * de fenêtre ; un clic la révèle quand on en a besoin.
 */
function EnTeteDuCompte() {
  const { user } = useUser();
  const adresse = user?.primaryEmailAddress?.emailAddress ?? null;
  if (adresse === null) return null;

  return (
    <>
      <div className="px-2 py-1.5">
        <RedactedSensitiveText
          value={adresse}
          ariaLabel={t("courriel.basculer")}
          revealTooltip={t("courriel.reveler")}
          hideTooltip={t("courriel.masquer")}
        />
      </div>
      <MenuSeparator />
    </>
  );
}

function LigneDuCompte({
  nom,
  avatar,
  enTete,
  connecter,
  deconnecter,
}: {
  readonly nom: string;
  /**
   * LA VIGNETTE, en tant que NŒUD et pas en tant qu'URL.
   *
   * Quand un compte est raccordé, c'est le `UserButton` de Clerk qu'on pose
   * ici : lui seul porte la page « Mobile clients », qui n'était atteignable
   * que par cet avatar. La remplacer par une image aurait fermé cette page
   * sans que rien ne le dise — la régression typique d'un pied qu'on redessine.
   */
  readonly avatar: ReactNode;
  readonly enTete?: ReactNode;
  readonly connecter?: () => void;
  readonly deconnecter?: () => void;
}) {
  const { ouvrirLesReglages } = useBasculeDuRail();
  const raccourci = raccourciDesReglages();

  return (
    // `min-h-8` et pas `h-8` : la vignette de Clerk fait 36 px avec sa marge
    // interne, et une hauteur figée la rognerait. La ligne s'ajuste.
    <div className="flex min-h-8 min-w-0 flex-1 items-center gap-1">
      {avatar}
      <Menu>
        <MenuTrigger
          className="flex h-8 min-w-0 flex-1 cursor-pointer items-center rounded-lg px-1.5 text-left outline-hidden ring-ring transition-colors hover:bg-sidebar-row-hover focus-visible:ring-2 data-popup-open:bg-sidebar-row-hover"
          aria-label="Account menu"
        >
          <span className="min-w-0 flex-1 truncate text-sm text-sidebar-foreground">{nom}</span>
        </MenuTrigger>
        <MenuPopup align="start" className="min-w-56" side="top">
          {enTete}
          {/* LA PORTE D'ENTRÉE, quand on est déconnecté.
            Elle vivait dans le pied de la nav des réglages, qui n'existe plus.
            La laisser tomber aurait fermé le seul chemin de connexion visible
            depuis la barre — un cul-de-sac silencieux pour qui se déconnecte. */}
          {connecter === undefined ? null : (
            <>
              <MenuItem onClick={connecter}>
                <LogInIcon />
                Sign in to T3 Connect
              </MenuItem>
              <MenuSeparator />
            </>
          )}
          <MenuItem onClick={ouvrirLesReglages}>
            Settings
            {raccourci === null ? null : <MenuShortcut>{raccourci}</MenuShortcut>}
          </MenuItem>
          <SousMenuDeLangue />
          <MenuSeparator />
          <LigneDesNotesDeVersion />
          {deconnecter === undefined ? null : (
            <>
              <MenuSeparator />
              <MenuItem variant="destructive" onClick={deconnecter}>
                Sign out
              </MenuItem>
            </>
          )}
        </MenuPopup>
      </Menu>
    </div>
  );
}

/** La pastille neutre : aucun compte, donc aucune identité à montrer. */
function VignetteNeutre() {
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-sidebar-control-surface text-sidebar-muted-foreground">
      <UserRoundIcon className="size-3.5" />
    </span>
  );
}

/**
 * Le compte quand il n'y en a PAS — Raptor tourne en local.
 *
 * La ligne reste, sous le nom de l'app plutôt que sous un nom d'utilisateur
 * inventé, et le menu perd ce qui n'existe pas : ni adresse, ni déconnexion.
 * Ce qu'il garde — réglages, langue, notes de version — vaut sans compte.
 */
function CompteLocal() {
  return <LigneDuCompte nom={APP_DISPLAY_NAME} avatar={<VignetteNeutre />} />;
}

/**
 * Le compte quand T3 Connect est configuré.
 *
 * Séparé de son appelant parce que les hooks Clerk exigent leur fournisseur :
 * les appeler sans lui jette. Même découpage que `T3ConnectSidebarSignIn`.
 */
function CompteRaccorde() {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  const seDeconnecter = useCallback(() => {
    void clerk.signOut();
  }, [clerk]);

  // Tant que Clerk n'a pas répondu, on ne montre NI un nom NI une invitation à
  // se connecter : les deux seraient faux la moitié du temps, et l'invitation
  // clignoterait sous les yeux de quelqu'un de déjà connecté.
  if (!isLoaded) return <CompteLocal />;

  if (!isSignedIn || user === null || user === undefined) {
    return (
      <LigneDuCompte
        nom={APP_DISPLAY_NAME}
        avatar={<VignetteNeutre />}
        connecter={openAuthPrompt}
      />
    );
  }

  return (
    <LigneDuCompte
      nom={user.fullName ?? user.username ?? APP_DISPLAY_NAME}
      avatar={<T3ConnectSidebarAvatar />}
      enTete={<EnTeteDuCompte />}
      deconnecter={seDeconnecter}
    />
  );
}

export function PiedDuCompte() {
  return (
    <div className="flex items-center gap-1">
      {hasCloudPublicConfig() ? <CompteRaccorde /> : <CompteLocal />}
      <MoletteDesReglages />
    </div>
  );
}
