import {
  type ApprovalRequestId,
  type KeybindingCommand,
  type ProviderApprovalDecision,
  type ResolvedKeybindingsConfig,
} from "@t3tools/contracts";
import { memo } from "react";
import { shortcutLabelForCommand } from "../../keybindings";
import { Button } from "../ui/button";

interface ComposerPendingApprovalActionsProps {
  requestId: ApprovalRequestId;
  isResponding: boolean;
  keybindings: ResolvedKeybindingsConfig;
  onRespondToApproval: (
    requestId: ApprovalRequestId,
    decision: ProviderApprovalDecision,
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

export const ComposerPendingApprovalActions = memo(function ComposerPendingApprovalActions({
  requestId,
  isResponding,
  keybindings,
  onRespondToApproval,
}: ComposerPendingApprovalActionsProps) {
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
      <Button
        size="sm"
        variant="destructive-outline"
        disabled={isResponding}
        onClick={() => void onRespondToApproval(requestId, "decline")}
      >
        Decline
        <BadgeRaccourci keybindings={keybindings} command="approval.decline" />
      </Button>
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
