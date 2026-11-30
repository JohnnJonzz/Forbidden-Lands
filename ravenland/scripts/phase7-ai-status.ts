import { loadEnvConfig } from "@next/env";
import { sharedAIConfiguration } from "../src/server/gameplay/shared-provider";
loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
console.log(
  JSON.stringify(
    {
      configuration: sharedAIConfiguration(),
      credentialsValidated: false,
      providerRequestMade: false,
      instructions:
        "This command makes no API call. Keep OPENAI_API_KEY in the server environment or ravenland/.env.local, set RAVENLAND_AI_MODE=openai, and restart. A successful shared GM request validates credentials and records safe diagnostics.",
    },
    null,
    2,
  ),
);
