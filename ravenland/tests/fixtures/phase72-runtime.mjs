// Controlled SDK transport. This file is never loaded by the normal launcher.
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { appendFileSync } from "node:fs";
process.env.RAVENLAND_CONTROLLED_PROVIDER = "1";
const random = crypto.randomInt;
crypto.randomInt = function (min, max, cb) {
  return min === 1 && typeof max === "number" && !cb
    ? 2
    : random.apply(this, arguments);
};
syncBuiltinESMExports();
const prior = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const u = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
  );
  if (u.hostname !== "api.openai.com") return prior(input, init);
  const req = input instanceof Request ? input : new Request(input, init),
    body = await req.json(),
    c = JSON.parse(body.messages.at(-1).content);
  const investigate = /investigat|search.*hut/i.test(c.input ?? "");
  const interpret = /interpret.*saved/i.test(c.input ?? "");
  const recall = /what happened/i.test(c.input ?? "");
  let text = recall
    ? "You discovered a raven-marked stone at the hut. The party is still at " +
      c.clock.hex +
      "; it is " +
      c.clock.quarter +
      "."
    : interpret
      ? "The saved Scouting result records " +
        (c.history?.at(-1)?.result.successes ?? 0) +
        " successes. The hut is quiet; a raven-marked stone rests beneath the lintel. This discovery grants no item or bonus."
      : investigate
        ? "The hut’s door hangs open. Elyanna can examine the dark interior: make a Scouting roll to notice anything concealed."
        : "Pine scent hangs over the trail at " +
          c.clock.hex +
          ". It is " +
          c.clock.quarter +
          " on " +
          c.clock.date +
          ". A small abandoned hut stands beside the path.";
  const reply = {
    text,
    ...(!investigate && !interpret && !recall && c.availableImages?.length
      ? { imageId: c.availableImages[0].id }
      : {}),
    ...(investigate
      ? {
          rolls: [
            {
              characterId: c.party.find((p) => p.name === "Elyanna").id,
              skill: "Scouting",
              label: "Search the hut",
            },
          ],
        }
      : {}),
    ...(interpret
      ? {
          knowledge: {
            memories: [
              {
                title: "The raven-marked stone",
                summary:
                  "A raven-marked stone was discovered at the abandoned hut.",
                category: "Discovery",
                knowledgeKind: "fact",
                importance: 4,
                characterIds: [],
                npcIds: [],
                significance: "discovery",
                evidence: {
                  source: "reply",
                  excerpt: "a raven-marked stone rests beneath the lintel.",
                },
              },
            ],
          },
        }
      : {}),
  };
  appendFileSync(
    process.env.RAVENLAND_SIMPLE_MODEL_LOG,
    JSON.stringify({
      input: c.input,
      clock: c.clock,
      history: c.history?.length,
      sourceExcerpts: c.references?.length,
      simpleMode: c.simpleMode,
      memories: c.memories?.length,
      canonical: c.canon?.length,
    }) + "\n",
  );
  return new Response(
    JSON.stringify({
      id: "controlled-simple",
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
    }),
    {
      headers: {
        "content-type": "application/json",
        "x-request-id": "req_controlled_simple",
      },
    },
  );
};
