// Mount the host route on a mock server, then drive the fence and the
// non-desktop answer through the real handler.
const plugin = await import(new URL("../lib/index.js", import.meta.url).href);

if (plugin.name !== "dsh-restart-button") throw new Error("unexpected plugin name");
if (!Array.isArray(plugin.inject) || plugin.inject[0] !== "webServer") throw new Error("host inject is not webServer");

let route;
const ctx = {
	effect(run) {
		const dispose = run();
		if (typeof dispose !== "function") throw new Error("route effect returned no disposer");
	},
	logger: { info() {} },
	get(name) {
		if (name === "connection") return { requestRejection: () => null };
		return undefined;
	},
	webServer: {
		register(value) {
			route = value;
			return () => {};
		},
	},
};
plugin.apply(ctx);

if (route === undefined || route.kind !== "exact" || route.path !== "/dsh-restart/restart") {
	throw new Error(`unexpected route ${JSON.stringify(route)}`);
}

const call = async (options) => {
	const state = { status: 0, body: "" };
	const res = {
		set statusCode(value) { state.status = value; },
		get statusCode() { return state.status; },
		setHeader() {},
		end(chunk) { state.body = String(chunk || ""); },
	};
	await route.handler({ method: options.method, headers: options.headers }, res);
	return { status: state.status, body: JSON.parse(state.body || "null") };
};

const loopback = { host: "127.0.0.1:50268", origin: "http://127.0.0.1:50268", "sec-fetch-site": "same-origin" };

const wrongMethod = await call({ method: "GET", headers: loopback });
if (wrongMethod.status !== 405) throw new Error(`GET answered ${wrongMethod.status}`);

const notDesktop = await call({ method: "POST", headers: loopback });
if (notDesktop.status !== 409 || notDesktop.body.ok !== false) throw new Error(`POST answered ${notDesktop.status} ${JSON.stringify(notDesktop.body)}`);

const foreignHost = await call({ method: "POST", headers: { host: "evil.example", origin: "http://evil.example" } });
if (foreignHost.status !== 403) throw new Error(`foreign Host answered ${foreignHost.status}`);

const crossSite = await call({ method: "POST", headers: { ...loopback, "sec-fetch-site": "cross-site" } });
if (crossSite.status !== 403) throw new Error(`cross-site answered ${crossSite.status}`);

const foreignOrigin = await call({ method: "POST", headers: { ...loopback, origin: "http://127.0.0.1:9999" } });
if (foreignOrigin.status !== 403) throw new Error(`foreign Origin answered ${foreignOrigin.status}`);

console.log(JSON.stringify({
	ok: true,
	route: route.path,
	wrongMethod: wrongMethod.status,
	notDesktop: { status: notDesktop.status, error: notDesktop.body.error },
	foreignHost: foreignHost.status,
	crossSite: crossSite.status,
	foreignOrigin: foreignOrigin.status,
}, null, 2));
