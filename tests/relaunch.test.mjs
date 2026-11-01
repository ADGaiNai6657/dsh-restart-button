// End-to-end simulation of the relaunch helper with stand-in processes:
//   fake "main" (parent) -> fake "host" (child that exits when its parent dies)
// The real generated helper script is executed, with only the final
// `spawn(executable, [])` replaced by a marker writer.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { relaunchScript } from "../lib/relaunch.js";

const nodeExecutable = process.execPath;
const workdir = mkdtempSync(join(tmpdir(), "dsh-restart-sim-"));
const markerPath = join(workdir, "relaunched.txt");
const hostPidPath = join(workdir, "host.pid");
const relaunchMarker = join(workdir, "relaunch.js");
writeFileSync(relaunchMarker, `require("node:fs").writeFileSync(${JSON.stringify(markerPath)}, String(Date.now()));\n`);

const mainScript = `
const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const hostScript = 'const ppid = process.ppid; setInterval(() => { try { process.kill(ppid, 0); } catch { process.exit(0); } }, 100);';
const host = spawn(process.execPath, ["-e", hostScript], { stdio: "ignore" });
writeFileSync(${JSON.stringify(hostPidPath)}, String(host.pid));
setInterval(() => {}, 1000);
`;
const main = spawn(nodeExecutable, ["-e", mainScript], { stdio: "ignore" });
await new Promise((resolve) => setTimeout(resolve, 1200));

if (!existsSync(hostPidPath)) throw new Error("fake main did not report its host child");
const mainPid = main.pid;
const hostPid = Number(readFileSync(hostPidPath, "utf8").trim());
if (!Number.isInteger(hostPid) || hostPid <= 0) throw new Error("fake host pid is invalid");

const alive = (pid) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
if (!alive(mainPid) || !alive(hostPid)) throw new Error("stand-in processes are not running");

const script = relaunchScript({ executable: nodeExecutable, mainPid, hostPid });
const patched = script.replace(
	"spawn(executable, [], {",
	`spawn(executable, [${JSON.stringify(relaunchMarker)}], {`,
);
if (patched === script) throw new Error("could not patch the relaunch spawn call");

const started = Date.now();
const helper = spawn(nodeExecutable, ["-e", patched], { stdio: "ignore", detached: true });
helper.unref();

const deadline = Date.now() + 20000;
while (Date.now() < deadline && !existsSync(markerPath)) {
	await new Promise((resolve) => setTimeout(resolve, 100));
}

const relaunched = existsSync(markerPath);
const elapsedMs = Date.now() - started;
const mainGone = !alive(mainPid);
const hostGone = !alive(hostPid);
main.unref();

if (!relaunched) throw new Error("helper never relaunched the executable");
if (!mainGone) throw new Error("helper did not terminate the main process");
if (!hostGone) throw new Error("the stand-in host outlived the helper");

console.log(JSON.stringify({
	ok: true,
	elapsedMs,
	relaunched,
	mainTerminated: mainGone,
	hostExited: hostGone,
}, null, 2));
