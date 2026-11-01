/**
 * Detached relaunch helper for dsh-restart-button.
 *
 * The plugin runs inside the desktop host child process, which cannot ask the
 * Electron main process to quit (that IPC channel only accepts a fixed message
 * set), so the restart is performed from outside both processes:
 *
 *   1. `startRelaunch` spawns a detached Node helper (same Electron executable
 *      in `ELECTRON_RUN_AS_NODE` mode) so it outlives this host;
 *   2. the helper waits for the route's HTTP response to flush, terminates the
 *      main process, waits for this host to finish its parent-disconnected
 *      teardown, then starts the application executable again.
 *
 * Everything here is plain Node so the helper needs no DSH runtime.
 */

import { spawn } from "node:child_process";
import { dirname } from "node:path";

/**
 * Source of the detached helper process.
 * @param restart - executable path plus the main and host process ids.
 * @returns the script passed to `-e`.
 */
export function relaunchScript(restart) {
	return `
const { spawn } = require("node:child_process");
const { dirname } = require("node:path");
const executable = ${JSON.stringify(restart.executable)};
const mainPid = ${String(restart.mainPid)};
const hostPid = ${String(restart.hostPid)};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
(() => {
  // Let the route's HTTP response reach the page before the shell disappears.
  sleep(900).then(() => {
    try {
      process.kill(mainPid);
    } catch {
      /* already gone */
    }
    const waitForMain = (attempt) => {
      if (alive(mainPid) && attempt < 120) {
        sleep(100).then(() => waitForMain(attempt + 1));
        return;
      }
      // This host exits on its own once the main process disconnects; give it
      // time to tear running tasks down before a second instance starts.
      const waitForHost = (hostAttempt) => {
        if (alive(hostPid) && hostAttempt < 150) {
          sleep(100).then(() => waitForHost(hostAttempt + 1));
          return;
        }
        sleep(900).then(() => {
          if (alive(mainPid)) {
            try {
              process.kill(mainPid, "SIGKILL");
            } catch {
              /* already gone */
            }
            sleep(500).then(launch);
            return;
          }
          launch();
        });
      };
      waitForHost(0);
    };
    waitForMain(0);
  });
  const launch = () => {
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    delete environment.DSH_DESKTOP_NODE_EXECUTABLE;
    spawn(executable, [], {
      cwd: dirname(executable),
      detached: true,
      stdio: "ignore",
      env: environment,
      windowsHide: false,
    }).unref();
  };
})();
`;
}

/**
 * Start the detached helper.
 * @param restart - executable path plus the main and host process ids.
 * @param spawnImpl - spawn implementation (injectable for tests).
 * @returns the (unref'ed) helper child.
 */
export function startRelaunch(restart, spawnImpl = spawn) {
	const child = spawnImpl(process.execPath, ["-e", relaunchScript(restart)], {
		env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
		detached: true,
		stdio: "ignore",
		windowsHide: true,
	});
	if (typeof child.unref === "function") child.unref();
	return child;
}
