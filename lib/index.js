/**
 * dsh-restart-button — host half.
 *
 * Exposes one loopback-only route the sidebar button calls. Clicking it makes
 * the desktop shell quit and start again; the mechanics live in
 * `./relaunch.js`, because the plugin cannot ask the Electron main process to
 * quit through the host IPC channel (it accepts a fixed message set).
 *
 * There is no restart in `dsh web` (a terminal process of unknown provenance),
 * so non-desktop hosts answer 409 and the button explains what to do.
 */

import { existsSync } from "node:fs";
import { startRelaunch } from "./relaunch.js";

/** Exact route the client button posts to. */
const ROUTE = "/dsh-restart/restart";

/** Loader identity for this plugin. */
export const name = "dsh-restart-button";

/** The route table is the only service this half needs. */
export const inject = ["webServer"];

/** Whether `http://<authority>` names a loopback host (no DNS look-alikes). */
function isLoopback(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[/u, "").replace(/\]/u, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1") return true;
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host);
  if (match === null) return false;
  if (Number(match[1]) !== 127) return false;
  return [match[2], match[3], match[4]].every((part) => Number(part) <= 255);
}

/**
 * Reject a request that did not come from this machine's own DSH page.
 * @param ctx - host context (for the optional connection fence).
 * @param req - incoming request.
 * @returns an HTTP status to answer with, or null to proceed.
 */
function rejection(ctx, req) {
  try {
    const headers = (req && req.headers) || {};
    let authority;
    try {
      authority = new URL(`http://${String(headers.host || "")}`);
    } catch {
      return 403;
    }
    if (!isLoopback(authority.hostname)) return 403;
    if (String(headers["sec-fetch-site"] || "").toLowerCase() === "cross-site") return 403;
    const origin = headers.origin;
    if (typeof origin === "string" && origin !== "" && origin !== "null") {
      let parsed;
      try {
        parsed = new URL(origin);
      } catch {
        return 403;
      }
      if (parsed.host.toLowerCase() !== authority.host.toLowerCase()) return 403;
    }
    // Delegate to the host fence when it exists (it also checks page auth);
    // a fence that throws must fail closed.
    let connection;
    try {
      connection = typeof ctx.get === "function" ? ctx.get("connection") : undefined;
    } catch {
      connection = undefined;
    }
    if (connection !== undefined && connection !== null && typeof connection.requestRejection === "function") {
      let code;
      try {
        code = connection.requestRejection(req);
      } catch {
        return 403;
      }
      if (code !== undefined && code !== null && code !== false) return typeof code === "number" ? code : 403;
    }
    return null;
  } catch {
    return 403;
  }
}

/** Answer with JSON and never throw into the route table. */
function reply(res, status, body) {
  try {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(body));
  } catch {
    /* the socket is already gone */
  }
}

/**
 * Decide whether this process can restart the application.
 *
 * Electron's Node mode alone is not enough: the bundled `dsh` CLI also runs in
 * that mode, and terminating *its* parent would kill the user's shell. The
 * desktop shell is the only launcher that gives the host an IPC channel (it
 * tracks `ready` / `shutdown` on it), so requiring a live IPC parent is what
 * tells the application apart from a terminal command.
 * @returns the plan, or the reason it cannot.
 */
function plan() {
  const executable = process.execPath;
  const desktop = process.versions !== undefined
    && process.versions.electron !== undefined
    && process.env.ELECTRON_RUN_AS_NODE === "1"
    && typeof process.send === "function"
    && process.connected === true;
  if (!desktop) {
    return {
      error: "当前 DSH 不是桌面客户端进程，无法自动重启。请在终端里重启 dsh web 或 dsh。",
    };
  }
  if (typeof executable !== "string" || executable === "" || !existsSync(executable)) {
    return { error: `找不到 DSH 可执行文件：${String(executable)}` };
  }
  const mainPid = process.ppid;
  if (!Number.isInteger(mainPid) || mainPid <= 0) {
    return { error: "无法确定 DSH 主进程 PID，重启已取消。" };
  }
  return { executable, mainPid, hostPid: process.pid };
}

/**
 * Host plugin body: the loopback restart route.
 * @param ctx - host context with `webServer` available.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: "exact",
    path: ROUTE,
    handler: async (req, res) => {
      const denied = rejection(ctx, req);
      if (denied !== null) {
        reply(res, denied, { ok: false, error: "forbidden" });
        return;
      }
      if (String((req && req.method) || "GET").toUpperCase() !== "POST") {
        reply(res, 405, { ok: false, error: "method not allowed" });
        return;
      }
      const restart = plan();
      if (restart.error !== undefined) {
        reply(res, 409, { ok: false, error: restart.error });
        return;
      }
      try {
        startRelaunch(restart);
      } catch (error) {
        reply(res, 500, {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
        return;
      }
      ctx.logger?.info?.(`restart button: relaunching pid ${String(restart.mainPid)} via ${restart.executable}`);
      reply(res, 200, { ok: true, pid: restart.mainPid });
    },
  }), "dsh-restart-button: restart route");
}
