import {
  type ApprovalRequestId,
  type KeybindingCommand,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  type ProviderApprovalDecision,
  type ResolvedKeybindingsConfig,
} from "@t3tools/contracts";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { memo, useState } from "react";
import { shortcutLabelForCommand } from "../../keybindings";
import { Button } from "../ui/button";
import { Group, GroupSeparator } from "../ui/group";
import { Input } from "../ui/input";

/**
 * What a keystroke in the decline field means.
 *
 * Submitting an empty field is deliberately the same thing as a bare Decline
 * click: a blank line must not invent words the user never typed.
 */
export type DeclineDraftAction =
  | { readonly kind: "submit"; readonly decisionMessage?: string }
  | { readonly kind: "dismiss" }
  | { readonly kind: "ignore" };

export function declineDraftKeyAction(
  event: { readonly key: string; readonly isComposing: boolean },
  draft: string,
): DeclineDraftAction {
  // An IME confirming a candidate sends Enter too. Submitting there would
  // decline on the first accented character someone types.
  if (event.isComposing) return { kind: "ignore" };
  if (event.key === "Escape") return { kind: "dismiss" };
  if (event.key !== "Enter") return { kind: "ignore" };
  const message = draft.trim();
  return message.length === 0 ? { kind: "submit" } : { kind: "submit", decisionMessage: message };
}

interface ComposerPendingApprovalActionsProps {
  requestId: ApprovalRequestId;
  isResponding: boolean;
  keybindings: ResolvedKeybindingsConfig;
  onRespondToApproval: (
    requestId: ApprovalRequestId,
    decision: ProviderApprovalDecision,
    decisionMessage?: string,
  ) => Promise<unknown>;
}

/**
 * Le badge dit le raccourci RÉEL, pas « 1 » écrit en dur : les touches sont
 * remappables depuis les réglages, et une pastille qui ment sur ce qu'elle
 * fait est pire que pas de pastille. Rien à afficher quand la commande n'est
 * liée à aucune touche.
 *
 * `aria-hidden` : c'est un rappel visuel. Sans lui, le nom accessible du bouton
 * deviendrait « Approve once 1 ».
 */
function BadgeRaccourci({
  keybindings,
  command,
}: {
  keybindings: ResolvedKeybindingsConfig;
  command: KeybindingCommand;
}) {
  // Le contexte d'une approbation en cours — sinon la clause `when` du
  // raccourci ne passe pas et on n'afficherait jamais rien.
  const label = shortcutLabelForCommand(keybindings, command, {
    context: { pendingApproval: true, terminalFocus: false },
  });
  if (!label) return null;

  return (
    <kbd
      aria-hidden="true"
      className="ml-1.5 font-sans text-[11px] leading-none tabular-nums opacity-55"
    >
      {label}
    </kbd>
  );
}

/**
 * The approval bar: four decisions, each reachable by key, and a refusal that
 * can carry a reason.
 *
 * Declining used to be mute, so telling the agent "no, do X instead" meant
 * refusing first and then steering — two gestures, with a turn spent on the
 * agent's own guess in between. The chevron opens one line of text that
 * travels with the refusal itself.
 */
export const ComposerPendingApprovalActions = memo(function ComposerPendingApprovalActions({
  requestId,
  isResponding,
  keybindings,
  onRespondToApproval,
}: ComposerPendingApprovalActionsProps) {
  const [messageOpen, setMessageOpen] = useState(false);
  const [draft, setDraft] = useState("");

  const closeMessage = () => {
    setMessageOpen(false);
    setDraft("");
  };

  const decline = (decisionMessage?: string) => {
    closeMessage();
    void onRespondToApproval(requestId, "decline", decisionMessage);
  };

  const declineSplitButton = (
    <Group aria-label="Decline">
      <Button
        size="sm"
        variant="destructive-outline"
        disabled={isResponding}
        onClick={() => {
          if (!messageOpen) return decline();
          const message = draft.trim();
          decline(message.length === 0 ? undefined : message);
        }}
      >
        Decline
        {/* Champ OUVERT = le focus est dans un texte, et les raccourcis
            d'approbation se taisent alors PAR CONCEPTION (on ne vole jamais une
            frappe). Un badge visible à ce moment promettrait une touche qui
            écrirait « 3 » dans le champ au lieu de refuser — exactement la
            pastille menteuse contre laquelle BadgeRaccourci existe. */}
        {messageOpen ? null : (
          <BadgeRaccourci keybindings={keybindings} command="approval.decline" />
        )}
      </Button>
      <GroupSeparator />
      <Button
        aria-expanded={messageOpen}
        aria-label={messageOpen ? "Decline without a message" : "Decline with a message"}
        size="icon-sm"
        variant="destructive-outline"
        disabled={isResponding}
        onClick={() => (messageOpen ? closeMessage() : setMessageOpen(true))}
      >
        {messageOpen ? (
          <ChevronUpIcon aria-hidden="true" />
        ) : (
          <ChevronDownIcon aria-hidden="true" />
        )}
      </Button>
    </Group>
  );

  // Open, the bar is one job: say why. The accept buttons would only invite a
  // misclick on a decision the user has already made.
  if (messageOpen) {
    return (
      <>
        <Input
          aria-label="Reason for declining"
          autoFocus
          className="w-auto min-w-0 flex-1"
          disabled={isResponding}
          maxLength={PROVIDER_SEND_TURN_MAX_INPUT_CHARS}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            const action = declineDraftKeyAction(
              { key: event.key, isComposing: event.nativeEvent.isComposing },
              draft,
            );
            if (action.kind === "ignore") return;
            event.preventDefault();
            if (action.kind === "dismiss") return closeMessage();
            decline(action.decisionMessage);
          }}
          placeholder="Tell the agent what to do instead"
          size="sm"
          value={draft}
        />
        {declineSplitButton}
      </>
    );
  }

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        disabled={isResponding}
        onClick={() => void onRespondToApproval(requestId, "cancel")}
      >
        Cancel turn
        <BadgeRaccourci keybindings={keybindings} command="approval.cancel" />
      </Button>
      {declineSplitButton}
      <Button
        size="sm"
        variant="outline"
        disabled={isResponding}
        onClick={() => void onRespondToApproval(requestId, "acceptForSession")}
      >
        Always allow this session
        <BadgeRaccourci keybindings={keybindings} command="approval.approveForSession" />
      </Button>
      <Button
        size="sm"
        variant="default"
        disabled={isResponding}
        onClick={() => void onRespondToApproval(requestId, "accept")}
      >
        Approve once
        <BadgeRaccourci keybindings={keybindings} command="approval.approveOnce" />
      </Button>
    </>
  );
});
