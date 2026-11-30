// Test-only transport: controlled responses OR an explicitly authorized live pass-through.
// Audits booleans, sizes and hashes; never records credentials, passages or full transcripts.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const realFetch = globalThis.fetch;
const controlled = process.env.RAVENLAND_NARRATION_CONTROLLED === "true";
if (
  !controlled &&
  process.env.RAVENLAND_LIVE_NARRATION_AUTHORIZED !== "two-development-calls"
)
  throw Error(
    "Live narration requires explicit authorization for two development calls.",
  );
let count = existsSync(process.env.RAVENLAND_NARRATION_CALL_LOG)
  ? readFileSync(process.env.RAVENLAND_NARRATION_CALL_LOG, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean).length
  : 0;
let previousReplyHash = null;
const inputs = [
  "Describe the Dark Forest around our camp. Elyanna stands watch while the others sleep. Continue the scene naturally.",
  "Elyanna studies the shapes within the firelight. Describe what she can see without leaving her post.",
];
globalThis.fetch = async function (input, init) {
  const href =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (new URL(href).hostname !== "api.openai.com")
    return realFetch(input, init);
  if (++count > 2) throw Error("Two-call narration acceptance limit reached.");
  const request = input instanceof Request ? input : new Request(input, init),
    body = await request.clone().json(),
    context = JSON.parse(body.messages.at(-1).content);
  let response;
  if (controlled) {
    const text =
      count === 1
        ? "The Dark Forest crowds close around V09. Firelight catches on black fir needles while the fire sinks into red embers. Elyanna stands watch beside her sleeping companions; beyond the light, a branch creaks in the wind. Nothing demands a roll merely to take in the night."
        : "Still beside the embers, Elyanna studies the shapes she can already see. Firelight flickers across the nearest fir trunk, and its roots curl like dark fingers across the path. The creaking branch sways again above the firelight; her companions continue sleeping.";
    response = new Response(
      JSON.stringify({
        id: "controlled-narration",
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
          "x-request-id": "req_controlled_scene_" + count,
        },
      },
    );
  } else response = await realFetch(request);
  let replyText = "";
  try {
    const result = await response.clone().json();
    replyText =
      JSON.parse(result.choices?.[0]?.message?.content ?? "{}").text ?? "";
  } catch {}
  appendFileSync(
    process.env.RAVENLAND_NARRATION_CALL_LOG,
    JSON.stringify({
      controlled,
      number: count,
      httpStatus: response.status,
      providerRequestId: response.headers.get("x-request-id"),
      exactPlayerMessage: context.input === inputs[count - 1],
      currentLocation:
        context.clock?.hex === "V09" && context.clock?.quarter === "Night",
      currentSheet: context.party?.some((c) => c.name === "Elyanna"),
      priorNarration:
        count === 1 ||
        context.conversation?.some(
          (m) =>
            m.role === "gm" &&
            createHash("sha256").update(m.text).digest("hex") ===
              previousReplyHash,
        ),
      sourceExcerpts: context.references?.length ?? 0,
      contextBytes: Buffer.byteLength(JSON.stringify(context)),
      replyLength: replyText.length,
      replyHash: createHash("sha256").update(replyText).digest("hex"),
    }) + "\n",
  );
  previousReplyHash = createHash("sha256").update(replyText).digest("hex");
  return response;
};
