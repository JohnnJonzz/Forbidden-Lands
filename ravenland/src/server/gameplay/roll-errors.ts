import { ZodError } from "zod";
export class RollError extends Error {
  constructor(
    public code: string,
    message: string,
    public nextAction: string,
    public retryable = false,
  ) {
    super(message);
  }
}
export function rollFailure(error: unknown) {
  if (error instanceof RollError)
    return {
      code: error.code,
      error: error.message,
      nextAction: error.nextAction,
      retryable: error.retryable,
    };
  const message =
    error instanceof Error ? error.message : "Dice operation failed";
  const known: [RegExp, string, string][] = [
    [
      /revision changed|outdated|pool changed|modifiers or source evidence changed/i,
      "stale_request",
      "Recheck sheet and sources, then stage the current linked procedure.",
    ],
    [
      /record actual|missing.*Endurance/i,
      "missing_character_value",
      "Open the character sheet, record the named value, then Recheck sheet and sources.",
    ],
    [
      /source|Handbook|evidence|house rule/i,
      "source_review",
      "Restore the applicable original Handbook or review the identified scoped rule, then Recheck.",
    ],
    [
      /wrong.*pool|wrong dice|modifi/i,
      "pool_mismatch",
      "Stage the verified linked pool or ask the actual Table GM to authorize a scoped modifier.",
    ],
    [
      /already.*used|another procedure/i,
      "roll_already_used",
      "Select a fresh compatible result; existing bindings remain preserved.",
    ],
    [
      /wrong activity|timing|test run|stale|current.*activity|session changed/i,
      "stale_activity",
      "Refresh the current activity and test run; do not repeat old dice.",
    ],
    [
      /not awaiting|pending decision|No verified expression|parent/i,
      "procedure_not_ready",
      "Resolve the displayed decision or recheck the follow-up before rolling.",
    ],
    [
      /authorized|authority|owning|access|Table GM/i,
      "not_authorized",
      "Use the owning player or the actual Table GM for this operation.",
    ],
    [
      /Push.*legal|unsaved/i,
      "push_not_legal",
      "Inspect the saved result and its current Push decision.",
    ],
  ];
  if (error instanceof ZodError)
    return {
      code: "invalid_roll_command",
      error: "The roll command is incomplete or invalid.",
      nextAction: "Refresh and stage the linked procedure again.",
      retryable: false,
    };
  for (const [pattern, code, nextAction] of known)
    if (pattern.test(message))
      return { code, error: message, nextAction, retryable: false };
  console.error(
    "Phase 7 dice persistence failure",
    error instanceof Error ? error.name : "UnknownError",
  );
  return {
    code: "roll_persistence_failed",
    error: "The dice operation could not be confirmed.",
    nextAction:
      "Retry the same operation to check its saved receipt before generating another roll.",
    retryable: true,
  };
}
