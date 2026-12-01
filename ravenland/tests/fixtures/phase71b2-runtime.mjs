import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { readFileSync, appendFileSync } from "node:fs";
process.env.RAVENLAND_CONTROLLED_PROVIDER = "1";
const oldRandom = crypto.randomInt;
crypto.randomInt = function (min, max, callback) {
  if (
    process.env.RAVENLAND_INTEGRITY_DICE &&
    typeof max === "number" &&
    min === 1 &&
    max <= 1001 &&
    !callback
  )
    return JSON.parse(
      readFileSync(process.env.RAVENLAND_INTEGRITY_DICE, "utf8"),
    ).value;
  return oldRandom.apply(this, arguments);
};
syncBuiltinESMExports();
const prior = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
  );
  if (url.hostname !== "api.openai.com") return prior(input, init);
  const req = input instanceof Request ? input : new Request(input, init),
    body = await req.json(),
    c = JSON.parse(body.messages.at(-1).content);
  const chronicle = c.purpose === "daily_chronicle";
  const text = chronicle
    ? "The companions faced a difficult campsite among tangled roots during the Evening. They worked to establish shelter and foraged for food, recording what the search actually yielded. Night brought Elyanna’s watch in the Dark Forest. A fox passed the roots near camp, and she later carved delicate leaf motifs into a walking stick. These were peaceful character moments, with no magical property or automatic inventory grant established. Rose’s suspicion about the merchant remained unresolved. This account covers only the recorded Evening and Night; the current Night is still open until its authoritative requirements are met."
    : c.input?.includes("Food rolls have been made")
      ? "Night is complete and all resources are replenished."
      : c.transition?.committed || c.committed || c.to
        ? "The " +
          (c.transition?.from?.quarter ?? c.from?.quarter) +
          " receipt is committed. " +
          (c.transition?.to?.quarter ?? c.to?.quarter) +
          " begins on " +
          (c.transition?.to?.date ?? c.to?.date) +
          "."
        : "The saved dice outcomes are available. Unresolved conditions remain unresolved; the current quarter has not advanced.";
  appendFileSync(
    process.env.RAVENLAND_INTEGRITY_MODEL_LOG,
    JSON.stringify({
      chronicle,
      input: c.input ?? null,
      committed: c.committed ?? c.completed?.committed ?? false,
    }) + "\n",
  );
  return new Response(
    JSON.stringify({
      id: "controlled-integrity",
      object: "chat.completion",
      created: 1,
      model: "controlled",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content: JSON.stringify({ text }) },
        },
      ],
    }),
    {
      headers: {
        "content-type": "application/json",
        "x-request-id": "req_controlled_integrity",
      },
    },
  );
};
