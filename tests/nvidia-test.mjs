// Opt-in live NVIDIA checks. Login uses the demo, all CRM records and writes are simulated.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const test = fileURLToPath(new URL("./agent-test.mjs", import.meta.url));
for (const options of [["--journey"], ["--bolt"], ["--super-vl"]]) {
  execFileSync(process.execPath, [test, "--live", ...options], {
    stdio: "inherit",
  });
}
