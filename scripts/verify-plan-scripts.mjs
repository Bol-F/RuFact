// Runs the real Lua scripts of the paid plans in fakeredis, a substitute database: no real Redis, no Telegram.
//
//   npm run test:plan-scripts
//
// The unit tests replace the database, so only this check notices a mistake inside the scripts. It needs uv, like the ML
// tests; its first run downloads the substitute database in the locked version.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PLAN_APPROVE_SCRIPT, PLAN_GRANT_SCRIPT, PLAN_REFUND_SCRIPT } from "#src/modules/billing/infrastructure/plans-store.ts";

const result = spawnSync("uv", ["run", "--locked", "--script", "scripts/verify-plan-lua.py"], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  input: JSON.stringify({ approve: PLAN_APPROVE_SCRIPT, grant: PLAN_GRANT_SCRIPT, refund: PLAN_REFUND_SCRIPT }),
  stdio: ["pipe", "inherit", "inherit"],
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
