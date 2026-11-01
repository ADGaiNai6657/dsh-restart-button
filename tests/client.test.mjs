// Load the built client bundle in a fake module table and run apply(), then
// render the sidebar row with stub React primitives.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const bundleUrl = new URL("../lib/client.js", import.meta.url);
const source = readFileSync(bundleUrl, "utf8");

const React = {
	Fragment: Symbol("Fragment"),
	createElement(type, props, ...children) {
		return { type, props: props || {}, children };
	},
	useState(initial) {
		return [typeof initial === "function" ? initial() : initial, () => {}];
	},
	useEffect() {},
	useRef(value) {
		return { current: value };
	},
};
const primitives = {
	Modal: Symbol("Modal"),
	Button: Symbol("Button"),
	IconRefreshOutlineRegular: Symbol("Icon"),
};

let registration;
const window = { __ModuleLoader__: { load: (value) => { registration = value; } } };
const document = {
	head: { appendChild() {} },
	querySelector() { return null; },
	createElement() { return { dataset: {}, textContent: "" }; },
};
vm.runInNewContext(source, { window, document, console, setTimeout, clearTimeout });

if (registration === undefined) throw new Error("bundle did not register with __ModuleLoader__");
if (registration.id !== "dsh-restart-button") throw new Error(`unexpected id ${registration.id}`);

const require = (name) => {
	if (name === "react") return React;
	if (name === "@deepseek-ai/dsh-client-ui-primitives") return primitives;
	throw new Error(`unexpected require ${name}`);
};
const clientExports = registration.factory(require);
if (typeof clientExports.apply !== "function") throw new Error("missing apply export");
if (!Array.isArray(clientExports.inject)) throw new Error("missing inject export");

let registered;
let injectedSlot;
let dictionary;
const ctx = {
	effect(run) { run(); },
	locale: {
		register(namespace, value) {
			dictionary = { namespace, value };
			return () => {};
		},
	},
	slots: {
		inject(name, run) { injectedSlot = name; run(); },
		register(options, component) { registered = { options, component }; return () => {}; },
	},
	get() { return undefined; },
};
clientExports.apply(ctx);

if (injectedSlot !== "sidebar.footer.action") throw new Error(`unexpected slot ${injectedSlot}`);
if (registered.options.id !== "dsh-restart-button") throw new Error("row id not registered");
if (dictionary.namespace !== "restart-button") throw new Error("dictionary namespace differs");
const zhKeys = Object.keys(dictionary.value.zh).sort();
const enKeys = Object.keys(dictionary.value.en).sort();
if (zhKeys.join() !== enKeys.join()) throw new Error("zh/en dictionaries differ");

const wide = registered.component({ wide: true, t: (key) => `T:${key}` });
if (wide.type !== "div" || wide.props.className !== "dshrb-layer") throw new Error("wide row shape differs");
const trigger = wide.children[0];
if (trigger.type !== "button") throw new Error("trigger is not a button");
if (trigger.props["aria-label"] !== "T:label") throw new Error("trigger is not localized");
if (typeof trigger.props.onClick !== "function") throw new Error("trigger has no click handler");

const collapsed = registered.component({ wide: false, t: (key) => key });
if (collapsed.props.className !== "dshrb-layer dshrb-rail") throw new Error("collapsed row shape differs");

console.log(JSON.stringify({
	ok: true,
	id: registration.id,
	slot: injectedSlot,
	options: registered.options,
	triggerLabel: trigger.props["aria-label"],
	dictionaries: { zh: zhKeys.length, en: enKeys.length },
}, null, 2));
