// Controlled provider transport; never loaded by the normal application launcher.
import { appendFileSync } from "node:fs";
process.env.RAVENLAND_CONTROLLED_PROVIDER = "1";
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
    c = JSON.parse(body.messages.at(-1).content),
    refs = c.references ?? [],
    custom = refs.find((r) => r.overrideApplicable),
    original = refs.find((r) => r.sourceType === "pdf");
  const text = custom
    ? "The coppermoon announcement is an approved campaign house rule for pushing a roll. Source: " +
      custom.title +
      "; " +
      custom.sourceReference +
      "."
    : original
      ? "Cold recovery requires actual warmth before recovery. Source: " +
        original.title +
        ", physical PDF p. " +
        original.page +
        "."
      : "No reliable indexed evidence was supplied; an official ruling is not established.";
  appendFileSync(
    process.env.RAVENLAND_LIBRARY_MODEL_LOG,
    JSON.stringify({
      input: c.input,
      references: refs.map((r) => ({
        documentId: r.documentId,
        chunkId: r.chunkId,
        page: r.page,
        sourceType: r.sourceType,
        overrideApplicable: r.overrideApplicable,
      })),
      hasColdEvidence: refs.some(
        (r) => /cold/i.test(r.text) && /warm/i.test(r.text),
      ),
      privateMaterial: JSON.stringify(refs).includes(
        "HIDDEN_RECOVERY_GM_MARKER",
      ),
      contextBytes: Buffer.byteLength(JSON.stringify(c)),
    }) + "\n",
  );
  return new Response(
    JSON.stringify({
      id: "controlled-library",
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
        "x-request-id": "req_controlled_library",
      },
    },
  );
};
