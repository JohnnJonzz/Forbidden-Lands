import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { inventory } from "../src/server/library-recovery/discovery";
import {
  previewRecovery,
  importRecovery,
  verifyRecovery,
  type RecoveryPlan,
} from "../src/server/library-recovery/recovery";
async function main() {
  const [mode, ...args] = process.argv.slice(2),
    values = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith("--")) throw Error("Use named options.");
    if (["--activate-house-rules", "--quiesced"].includes(args[i]))
      values.set(args[i], "true");
    else {
      if (!args[i + 1] || args[i + 1].startsWith("--"))
        throw Error("Missing value for " + args[i]);
      values.set(args[i], args[++i]);
    }
  }
  const required = (name: string) => {
    const v = values.get(name);
    if (!v) throw Error("Required " + name);
    return v;
  };
  if (values.has("--output") && existsSync(resolve(required("--output"))))
    throw Error(
      "Choose a new report filename; existing reports are never overwritten.",
    );
  let result: unknown;
  if (mode === "inventory") result = inventory(required("--root"));
  else if (mode === "preview")
    result = previewRecovery({
      database: required("--database"),
      sourcebooks: required("--sourcebooks"),
      sourceCampaign: required("--source-campaign"),
      directory: required("--directory"),
      activateHouseRules: values.has("--activate-house-rules"),
    });
  else if (mode === "import") {
    if (!values.has("--quiesced"))
      throw Error(
        "Stop all source and destination writers and supply --quiesced.",
      );
    result = await importRecovery(
      JSON.parse(readFileSync(required("--plan"), "utf8")) as RecoveryPlan,
      required("--confirm"),
      required("--backup"),
    );
  } else if (mode === "verify")
    result = verifyRecovery(required("--directory"));
  else
    throw Error(
      "Use inventory --root <folder>, preview --database <legacy.sqlite> --sourcebooks <folder> --source-campaign <id> --directory <new-profile>, import --plan <preview.json> --confirm <reviewHash> --backup <verified-backup> --quiesced, or verify --directory <profile>. Add --output <new-report.json> to write UTF-8 JSON.",
    );
  const json = JSON.stringify(result, null, 2) + "\n";
  if (values.has("--output")) {
    writeFileSync(resolve(required("--output")), json, {
      flag: "wx",
      mode: 0o600,
    });
    console.log("Report written to " + resolve(required("--output")));
  } else console.log(json);
}
void main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
