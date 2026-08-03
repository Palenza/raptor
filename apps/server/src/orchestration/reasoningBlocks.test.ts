import { describe, expect, it } from "vite-plus/test";

import {
  appendReasoningDelta,
  dureeDeReflexion,
  markReasoningFlushed,
  MAX_REASONING_CHARS,
  openReasoningBlock,
  REASONING_ACTIVITY_KIND,
  REASONING_FLUSH_CHARS,
  reasoningActivity,
  reasoningActivityId,
  REASONING_SUMMARY,
  resumeDeReflexion,
  shouldFlushReasoning,
  type ReasoningBlock,
} from "./reasoningBlocks.ts";

const INSTANT_DU_BLOC = "2026-08-02T10:00:00.000Z";

const bloc = (surcharge: Partial<ReasoningBlock> = {}): ReasoningBlock => ({
  ...openReasoningBlock({
    openingEventId: "evt-42",
    createdAt: "2026-08-02T10:00:00.000Z",
    sequence: 7,
  }),
  ...surcharge,
});

describe("les blocs de réflexion", () => {
  it("accumule les deltas dans l'ordre où ils arrivent", () => {
    let etat = bloc();
    for (const morceau of ["Je ", "cherche ", "la cause."]) {
      etat = appendReasoningDelta(etat, morceau);
    }
    expect(etat.text).toBe("Je cherche la cause.");
    expect(etat.truncated).toBe(false);
  });

  it("ignore un delta vide sans rien changer", () => {
    const avant = appendReasoningDelta(bloc(), "abc");
    expect(appendReasoningDelta(avant, "")).toBe(avant);
  });

  it("émet dès le PREMIER caractère, sinon une réflexion courte n'apparaîtrait jamais", () => {
    // Le cas qui motive la règle : une pensée plus courte que le seuil. Sans
    // cette sortie anticipée, elle resterait invisible jusqu'à la fermeture.
    const court = appendReasoningDelta(bloc(), "Court.");
    expect(court.text.length).toBeLessThan(REASONING_FLUSH_CHARS);
    expect(shouldFlushReasoning(court)).toBe(true);
  });

  it("n'émet rien tant qu'il n'y a pas un seul caractère", () => {
    expect(shouldFlushReasoning(bloc())).toBe(false);
  });

  it("ne ré-émet qu'une fois le seuil franchi", () => {
    const premier = markReasoningFlushed(appendReasoningDelta(bloc(), "a".repeat(10)));
    expect(shouldFlushReasoning(premier)).toBe(false);

    const presque = appendReasoningDelta(premier, "b".repeat(REASONING_FLUSH_CHARS - 1));
    expect(shouldFlushReasoning(presque)).toBe(false);

    const franchi = appendReasoningDelta(presque, "b");
    expect(shouldFlushReasoning(franchi)).toBe(true);
  });

  describe("le plafond, qui doit se VOIR", () => {
    it("garde le début, coupe la fin, et compte ce qu'il a refusé", () => {
      const plein = appendReasoningDelta(bloc(), "x".repeat(MAX_REASONING_CHARS - 5));
      const deborde = appendReasoningDelta(plein, "y".repeat(25));

      expect(deborde.text.length).toBe(MAX_REASONING_CHARS);
      // Le début est intact : c'est là que le modèle pose son raisonnement.
      expect(deborde.text.startsWith("x")).toBe(true);
      expect(deborde.text.endsWith("yyyyy")).toBe(true);
      expect(deborde.truncated).toBe(true);
      expect(deborde.droppedChars).toBe(20);
    });

    it("continue de compter les caractères refusés une fois plein", () => {
      const plein = appendReasoningDelta(bloc(), "x".repeat(MAX_REASONING_CHARS));
      const encore = appendReasoningDelta(appendReasoningDelta(plein, "abc"), "de");

      expect(encore.text.length).toBe(MAX_REASONING_CHARS);
      expect(encore.droppedChars).toBe(5);
    });

    it("dit sa limite ET la demande dans la charge — un agent doit pouvoir réparer", () => {
      const deborde = appendReasoningDelta(
        appendReasoningDelta(bloc(), "x".repeat(MAX_REASONING_CHARS)),
        "y".repeat(12),
      );
      const charge = reasoningActivity({
        turnId: null,
        block: deborde,
        maintenant: INSTANT_DU_BLOC,
      }).payload as Record<string, unknown>;

      expect(charge.truncated).toBe(true);
      expect(charge.limit).toBe(MAX_REASONING_CHARS);
      expect(charge.droppedChars).toBe(12);
    });

    it("ne parle pas de troncature quand il n'y en a pas", () => {
      const charge = reasoningActivity({
        turnId: null,
        block: appendReasoningDelta(bloc(), "court"),
        maintenant: INSTANT_DU_BLOC,
      }).payload as Record<string, unknown>;

      expect(charge.truncated).toBeUndefined();
      expect(charge.limit).toBeUndefined();
      expect(charge.charCount).toBe(5);
    });
  });

  describe("l'identité de l'activité", () => {
    it("garde le MÊME id d'un flux au suivant — c'est ce qui fait le streaming", () => {
      // Ré-émettre le même id REMPLACE l'activité au lieu de l'empiler
      // (projector.ts filtre sur l'id avant d'ajouter). Si cet id bougeait, le
      // fil se remplirait d'une ligne par flux.
      const debut = appendReasoningDelta(bloc(), "Je ");
      const suite = appendReasoningDelta(markReasoningFlushed(debut), "cherche.");

      const a = reasoningActivity({ turnId: null, block: debut, maintenant: INSTANT_DU_BLOC });
      const b = reasoningActivity({ turnId: null, block: suite, maintenant: INSTANT_DU_BLOC });

      expect(a.id).toBe(b.id);
      expect(b.payload).toMatchObject({ detail: "Je cherche." });
    });

    it("se range là où la PENSÉE a commencé, pas par ordre alphabétique", () => {
      // La morsure du 02/08 : personne n'écrit `sessionSequence` dans ce dépôt,
      // donc l'ordre retombe sur createdAt puis sur l'ID. Un id inventé
      // (« reasoning:… ») se rangeait alphabétiquement parmi les ids
      // d'événements, et une pensée sautait par-dessus l'outil qu'elle suivait.
      // Hériter de l'id du premier delta remet la ligne à sa place.
      const avant = reasoningActivityId("evt-100");
      const outil = "evt-200";
      const apres = reasoningActivityId("evt-300");

      expect([apres, outil, avant].toSorted()).toEqual([avant, outil, apres]);
    });

    it("donne des id DIFFÉRENTS à deux blocs ouverts sur des événements différents", () => {
      expect(reasoningActivityId("evt-1")).not.toBe(reasoningActivityId("evt-2"));
    });

    it("fige createdAt et sequence, sinon la ligne saute à chaque flux", () => {
      // L'ordre se joue sur sequence puis createdAt. Les rafraîchir à chaque
      // ré-émission ferait redescendre la réflexion sous des outils déjà
      // affichés — elle doublerait le travail qu'elle a précédé.
      const debut = appendReasoningDelta(bloc(), "a");
      const plusTard = appendReasoningDelta(markReasoningFlushed(debut), "b".repeat(200));

      const a = reasoningActivity({ turnId: null, block: debut, maintenant: INSTANT_DU_BLOC });
      const b = reasoningActivity({ turnId: null, block: plusTard, maintenant: INSTANT_DU_BLOC });

      expect(b.createdAt).toBe(a.createdAt);
      expect(b.sequence).toBe(a.sequence);
    });

    it("omet sequence quand le flux n'en fournit pas, plutôt que d'en inventer un", () => {
      // Une activité SANS sequence se trie avant toutes celles qui en ont. Un
      // faux numéro la placerait au mauvais endroit ; un zéro serait un chiffre
      // inventé.
      const sansNumero = openReasoningBlock({
        openingEventId: "evt-42",
        createdAt: "2026-08-02T10:00:00.000Z",
        sequence: undefined,
      });
      const activite = reasoningActivity({
        turnId: null,
        block: appendReasoningDelta(sansNumero, "a"),
        maintenant: INSTANT_DU_BLOC,
      });

      expect(activite.sequence).toBeUndefined();
    });

    it("porte le ton info et le kind qui sert au rendu — jamais le ton thinking", () => {
      // « thinking » est DÉJÀ le ton des sous-agents (task.progress) côté client
      // et il pilote l'icône bot. Le réutiliser confondrait « le modèle pense »
      // et « un sous-agent travaille ».
      const activite = reasoningActivity({
        turnId: null,
        block: appendReasoningDelta(bloc(), "a"),
        maintenant: INSTANT_DU_BLOC,
      });

      expect(activite.tone).toBe("info");
      expect(activite.kind).toBe(REASONING_ACTIVITY_KIND);
    });
  });
  /**
   * LA DURÉE — ce qui manquait pour juger l'effort qu'on paie.
   *
   * « Thinking » seul ne distingue pas une pensée de deux secondes d'une de
   * quarante. Ces tests sont la seule chose qui empêche la durée de
   * redisparaître : le libellé pourrait redevenir une constante sans qu'un
   * seul autre test ne rougisse.
   */
  describe("la durée d'une réflexion", () => {
    /**
     * Un instant, à N secondes du début. Construit par CHAÎNE, sans `Date` :
     * le dépôt interdit `new Date()` (les dates passent par `DateTime`
     * d'Effect), et un test qui lit à voix haute — « 10:03:05 » — vaut mieux
     * qu'une arithmétique de millisecondes qu'il faut dérouler dans sa tête.
     */
    const T = (secondes: number) => {
      const mm = String(Math.floor(secondes / 60)).padStart(2, "0");
      const ss = String(secondes % 60).padStart(2, "0");
      return `2026-08-02T10:${mm}:${ss}.000Z`;
    };

    it("se TAIT sous le seuil — une durée qui clignote est du bruit", () => {
      expect(dureeDeReflexion({ debut: T(0), maintenant: T(0) })).toBe(null);
      expect(dureeDeReflexion({ debut: T(0), maintenant: T(1) })).toBe(null);
      // Le libellé reste alors exactement celui d'avant : aucun bruit ajouté
      // sur les pensées courtes, qui sont la majorité.
      expect(resumeDeReflexion({ debut: T(0), maintenant: T(1) })).toBe(REASONING_SUMMARY);
    });

    it("s'écrit en secondes, puis en minutes", () => {
      expect(dureeDeReflexion({ debut: T(0), maintenant: T(2) })).toBe("2s");
      expect(dureeDeReflexion({ debut: T(0), maintenant: T(39) })).toBe("39s");
      expect(dureeDeReflexion({ debut: T(0), maintenant: T(59) })).toBe("59s");
      // « 3m » et non « 3m 0s » : le zéro ne dit rien.
      expect(dureeDeReflexion({ debut: T(0), maintenant: T(180) })).toBe("3m");
      expect(dureeDeReflexion({ debut: T(0), maintenant: T(185) })).toBe("3m 5s");
    });

    it("le libellé porte la durée quand elle vaut d'être dite", () => {
      // LE CAS DE LA PLAINTE : deux secondes contre quarante, enfin lisibles.
      expect(resumeDeReflexion({ debut: T(0), maintenant: T(2) })).toBe("Thinking · 2s");
      expect(resumeDeReflexion({ debut: T(0), maintenant: T(40) })).toBe("Thinking · 40s");
    });

    it("ne rend JAMAIS « NaN » ni une durée négative", () => {
      // Un horodatage illisible ou un flux rejoué dans le désordre. Ce n'est
      // pas de la défense décorative : « Thinking · NaNs » à l'écran est pire
      // que pas de durée du tout, et c'est exactement ce qu'un `Date.parse`
      // non gardé produit.
      expect(dureeDeReflexion({ debut: "pas une date", maintenant: T(10) })).toBe(null);
      expect(dureeDeReflexion({ debut: T(0), maintenant: "pas une date" })).toBe(null);
      expect(dureeDeReflexion({ debut: T(10), maintenant: T(0) })).toBe(null);
      expect(resumeDeReflexion({ debut: T(10), maintenant: T(0) })).toBe(REASONING_SUMMARY);
    });

    it("l'activité émise PORTE la durée — pas seulement la fonction pure", () => {
      // Sans ce test, on pourrait calculer la durée parfaitement et ne jamais
      // la brancher sur le libellé envoyé au client. C'est le maillon que le
      // sabotage vise.
      const activite = reasoningActivity({
        turnId: null,
        block: bloc({ createdAt: T(0) }),
        maintenant: T(12),
      });
      expect(activite.summary).toBe("Thinking · 12s");
    });
  });
});
