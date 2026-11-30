// Test-only OpenAI transport. Never sends test credentials or private excerpts externally.
import "./phase7c-runtime.mjs";
import { appendFileSync } from "node:fs";
const prior = globalThis.fetch;
globalThis.fetch = async function (input, init) {
  const href =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (!/api\.openai\.com/.test(href)) return prior(input, init);
  const request = input instanceof Request ? input : new Request(input, init),
    body = await request.json();
  const context = JSON.parse(body.messages.at(-1).content);
  const roll = context.selectedRolls?.find((r) => r.characterId === "nerys");
  const reply = roll
    ? {
        text: `Elyanna distinguishes movement beyond the firelight using ${roll.result.successes} saved successes. The sleepers remain undisturbed.`,
      }
    : {
        text: "At Night in Dark Forest, V09, Elyanna listens beyond the campfire. Elyanna, roll Scouting on your sheet.",
        rolls: [
          {
            characterId: "nerys",
            skill: "Scouting",
            label: "Listen beyond the camp",
          },
        ],
      };
  appendFileSync(
    process.env.RAVENLAND_TEST_MODEL_LOG,
    JSON.stringify({
      bytes: Buffer.byteLength(JSON.stringify(context)),
      hasScene: context.clock?.hex === "V09",
      hasSheet: context.party?.some((c) => c.id === "nerys"),
      hasSavedRoll: !!roll,
    }) + "\n",
  );
  return new Response(
    JSON.stringify({
      id: "controlled-gm",
      object: "chat.completion",
      created: 1,
      model: "controlled",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(reply) },
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { headers: { "content-type": "application/json" } },
  );
};
