import { ApprovalRequestId, type ResolvedKeybindingsConfig } from "@t3tools/contracts";
import { renderToStaticMarkup } from "react-dom/server";

const EMPTY_KEYBINDINGS: ResolvedKeybindingsConfig = [];
import { describe, expect, it, vi } from "vite-plus/test";

import {
  ComposerPendingApprovalActions,
  declineDraftKeyAction,
} from "./ComposerPendingApprovalActions";

describe("declineDraftKeyAction", () => {
  it("sends the trimmed draft on Enter", () => {
    expect(
      declineDraftKeyAction({ key: "Enter", isComposing: false }, "  read the file instead  "),
    ).toEqual({ kind: "submit", decisionMessage: "read the file instead" });
  });

  it("submits a blank draft with no message, so a bare decline stays bare", () => {
    expect(declineDraftKeyAction({ key: "Enter", isComposing: false }, "   ")).toEqual({
      kind: "submit",
    });
  });

  it("ignores the Enter that confirms an IME candidate", () => {
    expect(declineDraftKeyAction({ key: "Enter", isComposing: true }, "réponse")).toEqual({
      kind: "ignore",
    });
  });

  it("dismisses on Escape and ignores every other key", () => {
    expect(declineDraftKeyAction({ key: "Escape", isComposing: false }, "half typed")).toEqual({
      kind: "dismiss",
    });
    expect(declineDraftKeyAction({ key: "a", isComposing: false }, "half typed")).toEqual({
      kind: "ignore",
    });
  });
});

describe("ComposerPendingApprovalActions", () => {
  it("offers the message field behind a chevron without hiding the plain decline", () => {
    const markup = renderToStaticMarkup(
      <ComposerPendingApprovalActions
        requestId={ApprovalRequestId.make("approval-1")}
        isResponding={false}
        keybindings={EMPTY_KEYBINDINGS}
        onRespondToApproval={vi.fn()}
      />,
    );

    expect(markup).toContain("Decline");
    expect(markup).toContain('aria-label="Decline with a message"');
    expect(markup).toContain('aria-expanded="false"');
    // Closed, the field does not exist: declining stays one click.
    expect(markup).not.toContain('aria-label="Reason for declining"');
    expect(markup).toContain("Approve once");
  });
});
