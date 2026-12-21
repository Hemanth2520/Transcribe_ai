import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
function run(command, args) {
  const child = spawnSync(command, args, { stdio: "inherit" });
  if (child.error) console.error(child.error.message);
  return child.status ?? 1;
}
const python =
  process.platform === "win32"
    ? ".venv/Scripts/python.exe"
    : ".venv/bin/python";
const nodeStatus = run(process.execPath, [
  "--test",
  ...readdirSync(".").filter((x) => /^test_.*\.mjs$/.test(x)),
]);
const pyStatus = run(
  process.env.PYTHON || (existsSync(python) ? python : "python"),
  ["-m", "unittest"],
);
process.exitCode = nodeStatus || pyStatus;
