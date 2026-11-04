// Load the built client bundle in a fake module table and run apply(), then
// render the sidebar row with stub React primitives. The keyboard half is
// driven directly: the bundle exports `keyAction` and `bindDialogKeys`, which
// is what the dialog effect wires to the page window at runtime.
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

// ── keyboard mapping ────────────────────────────────────────────────────────
// `keyAction` must read every dialect of Enter and Space the desktop platforms
// emit, and must refuse keys that belong to a text field or an IME.
const { keyAction, bindDialogKeys } = clientExports;
if (typeof keyAction !== "function") throw new Error("missing keyAction export");
if (typeof bindDialogKeys !== "function") throw new Error("missing bindDialogKeys export");

const keyCases = [
	[{ key: "Enter" }, "confirm"],
	[{ key: "NumpadEnter" }, "confirm"],
	[{ key: "Enter", code: "NumpadEnter" }, "confirm"],
	[{ code: "Enter" }, "confirm"],
	[{ keyCode: 13 }, "confirm"],
	[{ key: " " }, "cancel"],
	[{ key: "Spacebar" }, "cancel"],
	[{ code: "Space" }, "cancel"],
	[{ keyCode: 32 }, "cancel"],
	[{ key: "Enter", isComposing: true }, null],
	[{ keyCode: 229, key: "Enter" }, null],
	[{ key: "Enter", target: { tagName: "INPUT" } }, null],
	[{ key: " ", target: { tagName: "textarea" } }, null],
	[{ key: " ", target: { tagName: "SELECT" } }, null],
	[{ key: " ", target: { tagName: "DIV", isContentEditable: true } }, null],
	[{ key: " ", target: { tagName: "DIV" } }, "cancel"],
	[{ key: "Escape" }, null],
	[{ key: "a" }, null],
	[{}, null],
	[null, null],
	[undefined, null],
];
for (const [event, expected] of keyCases) {
	const actual = keyAction(event);
	if (actual !== expected) {
		throw new Error(`keyAction(${JSON.stringify(event)}) -> ${String(actual)}, expected ${String(expected)}`);
	}
}

// ── window wiring ───────────────────────────────────────────────────────────
const listeners = new Map();
const view = {
	addEventListener(type, handler, capture) {
		listeners.set(type, { handler, capture });
	},
	removeEventListener(type, handler, capture) {
		const current = listeners.get(type);
		if (current !== undefined && current.handler === handler && current.capture === capture) listeners.delete(type);
	},
};

const calls = [];
const unbind = bindDialogKeys(view, {
	confirm() { calls.push("confirm"); },
	cancel() { calls.push("cancel"); },
});

if (listeners.get("keydown")?.capture !== true) throw new Error("keydown listener is not capturing");
if (listeners.get("keyup")?.capture !== true) throw new Error("keyup listener is not capturing");
if (listeners.size !== 2) throw new Error("unexpected listener set");

const press = (type, event) => {
	const entry = listeners.get(type);
	if (entry === undefined) throw new Error(`no ${type} listener bound`);
	const payload = {
		preventDefault() { payload.defaultPrevented = true; },
		stopPropagation() { payload.propagationStopped = true; },
		...event,
	};
	entry.handler(payload);
	return payload;
};

const enter = press("keydown", { key: "Enter" });
if (enter.defaultPrevented !== true) throw new Error("Enter was not claimed");
if (enter.propagationStopped !== true) throw new Error("Enter reached the shell");
if (calls.join() !== "confirm") throw new Error(`Enter -> ${calls.join()}`);

const space = press("keydown", { key: " " });
if (space.defaultPrevented !== true) throw new Error("Space was not claimed");
if (calls.join() !== "confirm,cancel") throw new Error(`Space -> ${calls.join()}`);

const spaceUp = press("keyup", { key: " " });
if (spaceUp.defaultPrevented !== true) throw new Error("Space keyup was not claimed");

const typed = press("keydown", { key: "Enter", target: { tagName: "INPUT" } });
if (typed.defaultPrevented === true) throw new Error("Enter inside a text field was claimed");
if (calls.join() !== "confirm,cancel") throw new Error("text-field Enter fired an action");

const composing = press("keydown", { key: " ", isComposing: true });
if (composing.defaultPrevented === true) throw new Error("composing Space was claimed");

const repeat = press("keydown", { key: "Enter", repeat: true });
if (repeat.defaultPrevented !== true) throw new Error("repeated Enter was not claimed");
if (calls.join() !== "confirm,cancel") throw new Error("repeated Enter fired a second action");

unbind();
if (listeners.size !== 0) throw new Error("unbind left listeners behind");

// ── rendered row ────────────────────────────────────────────────────────────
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
	keys: {
		confirm: ["Enter", "NumpadEnter", "keyCode 13"],
		cancel: [" ", "Spacebar", "Space", "keyCode 32"],
		ignored: ["ime composing", "text fields", "repeat", "other keys"],
	},
}, null, 2));
