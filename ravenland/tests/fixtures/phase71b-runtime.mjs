// Disposable browser SDK transport only. No paid provider call is made.
import { appendFileSync } from "node:fs";
const prior = globalThis.fetch;
const story =
  "The party meets Tovin near Dunscar. Tovin claims he saw the missing caravan go north. Rose suspects he is lying. The party finds a brass caravan seal beside the ruined tower.";
const memory = (title, summary, kind) => ({
  title,
  summary,
  category: "NPC",
  knowledgeKind: kind,
  importance: 4,
  characterIds: [],
  npcIds: ["Tovin"],
  significance: "clue",
  evidence: {
    source: "reply",
    excerpt: "Tovin claims he saw the missing caravan go north.",
  },
});
globalThis.fetch = async (input, init) => {
  const href =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (new URL(href).hostname !== "api.openai.com") return prior(input, init);
  const request = input instanceof Request ? input : new Request(input, init),
    body = await request.json(),
    c = JSON.parse(body.messages.at(-1).content);
  let reply;
  if (/introduce.*merchant/i.test(c.input)) {
    reply = {
      text: story,
      knowledge: {
        memories: [
          memory(
            "Tovin and the caravan",
            "Tovin claims he saw the missing caravan go north.",
            "claim",
          ),
          memory(
            "Rose suspects Tovin",
            "Rose suspects Tovin is lying.",
            "belief",
          ),
          {
            ...memory(
              "Brass caravan seal",
              "The party found a brass caravan seal beside the ruined tower.",
              "fact",
            ),
            category: "Discovery",
          },
        ],
        journal: {
          title: "Tovin near Dunscar",
          text: story,
          visibility: "Party Known",
          npcIds: ["Tovin"],
          decisions: [],
          discoveries: ["Brass caravan seal"],
          objectives: ["Find the missing caravan"],
          significance: "clue",
          evidence: {
            source: "reply",
            excerpt:
              "The party finds a brass caravan seal beside the ruined tower.",
          },
        },
        situation: {
          scene: "The party has met the merchant Tovin near Dunscar.",
          objective: "Find the missing caravan",
          npcs: ["Tovin"],
          threats: [],
          decisions: ["Whether to trust Tovin"],
          discoveries: ["Brass caravan seal"],
        },
      },
    };
  } else if (/fox/i.test(c.input)) {
    reply = {
      text: "A fox slips past the camp and disappears between the firs.",
      knowledge: {
        memories: [],
        situation: {
          scene: "A fox has just passed the camp.",
          objective: "Keep watch",
          npcs: [],
          threats: [],
          decisions: [],
          discoveries: [],
        },
      },
    };
  } else if (/remember.*merchant|remember.*Tovin/i.test(c.input)) {
    const raw = JSON.stringify(c);
    if (raw.includes("HIDDEN-BANDIT") || raw.includes("HIDDEN-JOURNAL"))
      throw Error("Private knowledge reached shared provider context");
    if (
      !c.memories?.some((m) => m.knowledgeKind === "claim") ||
      !c.memories?.some((m) => m.knowledgeKind === "belief") ||
      !c.memories?.some((m) => /brass caravan seal/i.test(m.summary))
    )
      throw Error("Required older typed memories missing");
    reply = {
      text: "Near Dunscar, Tovin claimed he saw the missing caravan heading north. That remains his claim, not a verified route. Rose suspected he was lying, and the party found a brass caravan seal beside the ruined tower. The mystery is still unresolved.",
    };
  } else
    reply = {
      text: "The firelight moves quietly over the ordinary stones. Nothing changes beyond the passing shadows.",
    };
  appendFileSync(
    process.env.RAVENLAND_KNOWLEDGE_MODEL_LOG,
    JSON.stringify({
      bytes: Buffer.byteLength(JSON.stringify(c)),
      recall: /remember/i.test(c.input),
      hasClaim: c.memories?.some((m) => m.knowledgeKind === "claim") ?? false,
      hasBelief: c.memories?.some((m) => m.knowledgeKind === "belief") ?? false,
      secretLeak: JSON.stringify(c).includes("HIDDEN-"),
      priorStoryInRecent:
        c.conversation?.some((m) => m.text === story) ?? false,
    }) + "\n",
  );
  return new Response(
    JSON.stringify({
      id: "controlled-knowledge",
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
        "x-request-id": "req_controlled_knowledge",
      },
    },
  );
};
