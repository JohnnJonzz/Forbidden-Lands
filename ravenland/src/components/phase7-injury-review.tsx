"use client";
import { useEffect, useState, useRef } from "react";
import type { gameplayView } from "@/server/gameplay/service";
export function Phase7InjuryReview({
  view,
  characterId,
  injuryId,
  onClose,
  onSaved,
}: {
  view: ReturnType<typeof gameplayView>;
  characterId: string;
  injuryId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [preview, setPreview] = useState<{
      hash: string;
      revision: number;
      injury: {
        name: string;
        sustainedDate: string;
        sustainedQuarter: string;
        duration: string;
        unit: string;
      };
      warning: string;
    } | null>(null),
    [reason, setReason] = useState("Accidental entry"),
    [notes, setNotes] = useState(""),
    [operation, setOperation] = useState("correct"),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState("");
  const envelope = {
    campaignId: view.campaignId,
    actorId: view.actorId,
    characterId,
    injuryId,
    runId: view.run!.id,
    revision: view.campaignRevision,
  };
  async function send(body: object) {
    const r = await fetch("/api/gameplay/injuries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...envelope,
          operationId: crypto.randomUUID(),
          ...body,
          ...(preview ? { revision: preview.revision } : {}),
        }),
      }),
      v = await r.json();
    if (!r.ok) throw Error(v.error);
    return v;
  }
  useEffect(() => {
    void send({
      operation: "preview",
      reason: "Review the selected injury record.",
    })
      .then(setPreview)
      .catch((e) => setError(e.message));
  }, [injuryId]);
  return (
    <dialog
      ref={dialog}
      className="portrait-dialog"
      aria-label="Correct or void injury"
    >
      <h2>Correct / Void Injury</h2>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>{preview.warning}</p>
          <label>
            Operation
            <select
              aria-label="Operation"
              value={operation}
              onChange={(e) => setOperation(e.target.value)}
            >
              <option value="correct">Correct metadata</option>
              <option value="void">Void injury</option>
              <option value="heal">Confirm calendar-due healing</option>
            </select>
          </label>
          {operation === "correct" &&
            (
              [
                "name",
                "sustainedDate",
                "sustainedQuarter",
                "duration",
                "unit",
              ] as const
            ).map((k) => (
              <label key={k}>
                {k}
                <input
                  aria-label={"Correct injury " + k}
                  value={preview.injury[k]}
                  onChange={(e) =>
                    setPreview({
                      ...preview,
                      injury: { ...preview.injury, [k]: e.target.value },
                    })
                  }
                />
              </label>
            ))}
          <label>
            Reason
            <select
              aria-label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            >
              {[
                "Accidental entry",
                "Duplicate record",
                "Incorrect rules interpretation",
                "Incorrect date",
                "Incorrect duration",
                "Authorized Table GM correction",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Review notes
            <input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />{" "}
            I reviewed this injury and authorize only this correction.
          </label>
          <button
            className="quiet-button"
            disabled={!confirmed}
            onClick={() =>
              void send({
                operation,
                previewHash: preview.hash,
                reason: reason + " — " + notes,
                ...(operation === "correct"
                  ? {
                      patch: Object.fromEntries(
                        [
                          "name",
                          "sustainedDate",
                          "sustainedQuarter",
                          "duration",
                          "unit",
                        ].map((k) => [
                          k,
                          preview.injury[k as keyof typeof preview.injury],
                        ]),
                      ),
                    }
                  : {}),
              })
                .then(onSaved)
                .catch((e) => setError(e.message))
            }
          >
            Confirm injury {operation}
          </button>
        </>
      )}
      <button className="quiet-button" onClick={onClose}>
        Cancel
      </button>
    </dialog>
  );
}
