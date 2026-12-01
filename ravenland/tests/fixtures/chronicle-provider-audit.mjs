// Transparent audit for authorized live acceptance. It calls the original transport unchanged.
// No request bodies, source passages, credentials or response prose are logged.
import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
const prior = globalThis.fetch,
  hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
let calls = 0;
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
    body = await req.clone().json(),
    c = JSON.parse(body.messages.at(-1).content);
  if (c.purpose !== "daily_chronicle")
    throw Error("This acceptance authorizes only a Chronicle request.");
  if (++calls > 1) throw Error("One-call acceptance limit reached.");
  const response = await prior(input, init);
  let text;
  try {
    text = JSON.parse(
      (await response.clone().json()).choices?.[0]?.message?.content ?? "{}",
    ).text;
  } catch {}
  const saved =
    JSON.stringify(c.messages) +
    " " +
    JSON.stringify(c.journal) +
    " " +
    JSON.stringify(c.completions) +
    " " +
    JSON.stringify(c.activities);
  appendFileSync(
    process.env.RAVENLAND_CHRONICLE_AUDIT_LOG,
    JSON.stringify({
      origin: url.origin,
      status: response.status,
      model: body.model,
      providerRequestId: response.headers.get("x-request-id"),
      contextHash: hash(c),
      returnedTextHash: typeof text === "string" ? hash(text) : null,
      selectedDate: c.selectedDate,
      quarters: c.quarters,
      counts: {
        messages: c.messages.length,
        journal: c.journal.length,
        completions: c.completions.length,
      },
      coverage: {
        camp: /camp|shelter/i.test(saved),
        forage: /forag|vegetab/i.test(saved),
        watch: /watch/i.test(saved),
        fox: /fox/i.test(saved),
        leaves: /leaf|leaves/i.test(saved),
      },
    }) + "\n",
  );
  return response;
};
