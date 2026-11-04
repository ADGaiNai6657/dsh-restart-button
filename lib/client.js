/**
 * dsh-restart-button — client half.
 *
 * A prebuilt `dsh.client` bundle: it registers one row into the sidebar's
 * `sidebar.footer.action` list slot (the menu strip at the bottom of the left
 * column, next to Settings) and posts to the host route that restarts DSH.
 *
 * The dialog is keyboard-driven end to end. A page shortcut opens it —
 * ⌥⌘R (Option+Command+R) on macOS, Ctrl+Alt+R elsewhere — and once it is up,
 * Enter restarts and Space cancels (Windows reports `NumpadEnter` /
 * `Spacebar` on some builds, both are accepted). Every key is claimed in the
 * window capture phase with its default action suppressed, so a focused footer
 * button cannot fire twice and the shell's own Enter/Space shortcuts never see
 * the keystroke.
 *
 * The open shortcut is page-level, not an OS-global hotkey: a plugin runs in
 * the renderer and has no main-process channel to register one.
 *
 * Written in the shipped bundle format: a classic script that registers a
 * factory with the page's module table, so the row is materialized and mounted
 * by the same cordis loader that mounts the built-in panels.
 */
window.__ModuleLoader__.load({
	id: "dsh-restart-button",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const React = require("react");
		let primitives = {};
		try {
			primitives = require("@deepseek-ai/dsh-client-ui-primitives") || {};
		} catch {
			primitives = {};
		}

		/** Dictionary namespace owned by this plugin. */
		const NS = "restart-button";
		/** Host route registered by the plugin's host half. */
		const ENDPOINT = "/dsh-restart/restart";
		/** How long the dialog waits for the app to disappear before saying so. */
		const STALL_MS = 10000;

		/** Simplified Chinese dictionary (the key-set source of truth). */
		const zh = {
			"label": "重启 DSH",
			"title": "重启 DSH",
			"description": "将关闭 DSH 窗口并重新启动。正在进行中的任务会被中断。",
			"confirm": "立即重启",
			"cancel": "取消",
			"busy": "正在重启…",
			"busyTitle": "正在重启 DSH",
			"stalled": "重启似乎没有生效。请手动关闭 DSH，再重新打开。",
		};

		/** English dictionary, complete against the zh key set. */
		const en = {
			"label": "Restart DSH",
			"title": "Restart DSH",
			"description": "DSH will close and start again. Tasks still running will be interrupted.",
			"confirm": "Restart now",
			"cancel": "Cancel",
			"busy": "Restarting…",
			"busyTitle": "Restarting DSH",
			"stalled": "The restart did not happen. Close DSH yourself and open it again.",
		};

		const CSS = [
			".dshrb-layer{display:flex;align-items:center;width:100%;flex:none;margin:8px 0 0}",
			".dshrb-rail{width:36px;height:36px;margin:0}",
			".dshrb-button{display:inline-flex;align-items:center;gap:8px;width:calc(100% + 4px);height:42px;margin:0 -2px;padding:0 10px 0 8px;border:none;border-radius:12px;background:0 0;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;cursor:pointer;overflow:hidden;text-align:left}",
			".dshrb-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}",
			".dshrb-button:disabled{opacity:.55;cursor:default}",
			".dshrb-rail .dshrb-button{justify-content:center;width:36px;height:36px;margin:0;padding:0;border-radius:50%}",
			".dshrb-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
			".dshrb-error{margin-top:10px;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary,#d93f3f);word-break:break-word}",
		].join("");

		/** Insert this plugin's stylesheet once per page. */
		function ensureStyle() {
			try {
				if (typeof document === "undefined") return;
				if (document.querySelector("style[data-dsh-restart-button]") !== null) return;
				const tag = document.createElement("style");
				tag.dataset.dshRestartButton = "";
				tag.textContent = CSS;
				document.head.appendChild(tag);
			} catch {
				/* styling is cosmetic */
			}
		}

		/** Localized text, with the Chinese dictionary as the fallback seat. */
		function text(key) {
			return zh[key] !== undefined ? zh[key] : key;
		}

		/**
		 * Whether a keystroke belongs to a text field and must be left alone.
		 * A dialog is not a form today, but an IME candidate or a future input
		 * inside it would otherwise swallow Enter mid-composition.
		 * @param target - the event target.
		 * @returns true when the target edits text.
		 */
		function editsText(target) {
			if (target === null || typeof target !== "object") return false;
			const tag = String(target.tagName === undefined ? "" : target.tagName).toUpperCase();
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
			return target.isContentEditable === true;
		}

		/**
		 * Map one keystroke to a dialog action.
		 *
		 * `key` is the modern field; `code` and the legacy numeric `keyCode`
		 * cover builds that report only those (Windows Edge/IE report
		 * `"Spacebar"`, some layouts report `"NumpadEnter"`). Composition is
		 * checked first so an IME never triggers a restart.
		 * @param event - a KeyboardEvent (or a plain object in tests).
		 * @returns "confirm", "cancel", or null to ignore.
		 */
		function keyAction(event) {
			if (event === null || typeof event !== "object") return null;
			if (event.isComposing === true || event.keyCode === 229) return null;
			if (editsText(event.target)) return null;
			const key = typeof event.key === "string" ? event.key : "";
			const code = typeof event.code === "string" ? event.code : "";
			if (key === "Enter" || key === "NumpadEnter" || code === "Enter" || code === "NumpadEnter" || event.keyCode === 13) return "confirm";
			if (key === " " || key === "Spacebar" || code === "Space" || event.keyCode === 32) return "cancel";
			return null;
		}

		/**
		 * Claim Enter/Space while the dialog is open.
		 *
		 * Both listeners run in the capture phase on `view` (the page window), so
		 * they win over the shell's own handlers and over a focused footer
		 * button's default activation. `preventDefault` on keydown suppresses
		 * that activation; the keyup pass repeats the guard because Space
		 * activates buttons on keyup in some engines.
		 * @param view - the window (anything with add/removeEventListener).
		 * @param handlers - what Enter and Space mean while the dialog is open.
		 * @returns an unbind function for the effect cleanup.
		 */
		function bindDialogKeys(view, handlers) {
			const onKeyDown = (event) => {
				const action = keyAction(event);
				if (action === null) return;
				if (typeof event.preventDefault === "function") event.preventDefault();
				if (typeof event.stopPropagation === "function") event.stopPropagation();
				if (event.repeat === true) return;
				if (action === "confirm") handlers.confirm();
				else handlers.cancel();
			};
			const onKeyUp = (event) => {
				if (keyAction(event) !== "cancel") return;
				if (typeof event.preventDefault === "function") event.preventDefault();
				if (typeof event.stopPropagation === "function") event.stopPropagation();
			};
			view.addEventListener("keydown", onKeyDown, true);
			view.addEventListener("keyup", onKeyUp, true);
			return () => {
				view.removeEventListener("keydown", onKeyDown, true);
				view.removeEventListener("keyup", onKeyUp, true);
			};
		}

		/**
		 * Whether a keystroke asks for the dialog to open.
		 *
		 * macOS: ⌥⌘R (Option+Command+R). Windows/Linux: Ctrl+Alt+R. `code`
		 * carries the answer on both — macOS reports `key: "®"` for Option+R,
		 * and the `key` fallback covers synthetic events. AltGr on Windows
		 * layouts is Ctrl+Alt with the `AltGraph` modifier, so it is excluded
		 * before the combo is matched.
		 * @param event - a KeyboardEvent (or a plain object in tests).
		 * @returns true when the application shortcut was pressed.
		 */
		function isOpenShortcut(event) {
			if (event === null || typeof event !== "object") return false;
			if (event.isComposing === true || event.keyCode === 229) return false;
			if (typeof event.getModifierState === "function" && event.getModifierState("AltGraph") === true) return false;
			const key = typeof event.key === "string" ? event.key : "";
			const code = typeof event.code === "string" ? event.code : "";
			if (code !== "KeyR" && key.toLowerCase() !== "r") return false;
			if (event.shiftKey === true) return false;
			const mac = event.metaKey === true && event.altKey === true;
			const other = event.ctrlKey === true && event.altKey === true;
			return mac || other;
		}

		/**
		 * Wire the open shortcut for as long as the row is mounted.
		 *
		 * The page shortcut, not an OS-global hotkey: plugins run inside the
		 * renderer and have no main-process channel to register one. The
		 * capture phase makes it win over the shell's own key bindings; the
		 * keyup is irrelevant here because nothing activates on release.
		 * @param view - the window (anything with add/removeEventListener).
		 * @param open - called once per press, repeats filtered out.
		 * @returns an unbind function for the effect cleanup.
		 */
		function bindOpenShortcut(view, open) {
			const onKeyDown = (event) => {
				if (!isOpenShortcut(event)) return;
				if (typeof event.preventDefault === "function") event.preventDefault();
				if (typeof event.stopPropagation === "function") event.stopPropagation();
				if (event.repeat === true) return;
				open();
			};
			view.addEventListener("keydown", onKeyDown, true);
			return () => view.removeEventListener("keydown", onKeyDown, true);
		}

		/**
		 * The sidebar row: one button that opens the confirmation dialog.
		 * @param props - slot props: the shell's `wide` flag plus the locale seat.
		 * @returns the row element.
		 */
		function RestartButton(props) {
			const wide = props.wide === true;
			const t = typeof props.t === "function" ? props.t : text;
			const [open, setOpen] = React.useState(false);
			const [busy, setBusy] = React.useState(false);
			const [error, setError] = React.useState(null);
			const timer = React.useRef(null);

			React.useEffect(() => () => {
				if (timer.current !== null) {
					clearTimeout(timer.current);
					timer.current = null;
				}
			}, []);

			const close = () => {
				if (busy) return;
				setOpen(false);
				setError(null);
			};

			const restart = () => {
				if (busy) return;
				setBusy(true);
				setError(null);
				if (timer.current !== null) clearTimeout(timer.current);
				timer.current = setTimeout(() => {
					timer.current = null;
					setBusy(false);
					setError(t("stalled"));
				}, STALL_MS);
				fetch(ENDPOINT, {
					method: "POST",
					credentials: "same-origin",
					headers: { "content-type": "application/json" },
					body: "{}",
				}).then((response) => response.json().catch(() => null).then((payload) => {
					if (!response.ok || payload === null || payload.ok !== true) {
						const detail = payload !== null && typeof payload.error === "string" ? payload.error : ("HTTP " + String(response.status));
						throw new Error(detail);
					}
				})).catch((failure) => {
					if (timer.current !== null) {
						clearTimeout(timer.current);
						timer.current = null;
					}
					setBusy(false);
					setError(failure !== null && typeof failure === "object" && typeof failure.message === "string" ? failure.message : String(failure));
				});
			};

			const Modal = primitives.Modal;
			const Button = primitives.Button;
			const Icon = primitives.IconRefreshOutlineRegular;

			// Claim Enter/Space only while the dialog is on screen. No dependency
			// list: handlers close over this render's state, and rebinding a pair
			// of listeners per render is cheaper than a stale `busy` guard.
			React.useEffect(() => {
				if (!open) return undefined;
				if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
				return bindDialogKeys(window, {
					confirm: () => {
						if (!busy) restart();
					},
					cancel: () => {
						if (!busy) close();
					},
				});
			});

			const activate = () => {
				if (busy) return;
				if (Modal === undefined || Button === undefined) {
					// Without the dialog primitive, keep a native gate instead of
					// killing the app on a stray click.
					if (typeof window !== "undefined" && typeof window.confirm === "function") {
						if (window.confirm(t("description"))) restart();
						return;
					}
					restart();
					return;
				}
				setOpen(true);
			};

			// The page-level open shortcut (⌥⌘R / Ctrl+Alt+R) stays armed for as
			// long as the row is mounted — including while the composer is focused,
			// which is where the caret usually sits. No dependency list, for the
			// same reason as the dialog keys below.
			React.useEffect(() => {
				if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
				return bindOpenShortcut(window, () => {
					if (busy || open) return;
					activate();
				});
			});

			const trigger = React.createElement("button", {
				type: "button",
				className: "dshrb-button",
				"aria-label": t("label"),
				"aria-haspopup": "dialog",
				title: t("label"),
				disabled: busy,
				onClick: activate,
			},
			Icon === undefined ? null : React.createElement(Icon, { size: wide ? 16 : 18 }),
			wide ? React.createElement("span", { className: "dshrb-label" }, busy ? t("busy") : t("label")) : null);

			const dialog = (open && Modal !== undefined) ? React.createElement(Modal, {
				open: true,
				title: busy ? t("busyTitle") : t("title"),
				description: t("description"),
				closeLabel: t("cancel"),
				onClose: close,
				footer: React.createElement(React.Fragment, null,
					React.createElement(Button, {
						variant: "outline",
						"data-modal-autofocus": true,
						"aria-keyshortcuts": "Space",
						disabled: busy,
						onClick: close,
					}, t("cancel")),
					React.createElement(Button, {
						variant: "primary",
						"aria-keyshortcuts": "Enter",
						disabled: busy,
						onClick: restart,
					}, busy ? t("busy") : t("confirm"))),
			},
			error === null ? null : React.createElement("div", { className: "dshrb-error" }, error)) : null;

			return React.createElement("div", {
				className: wide ? "dshrb-layer" : "dshrb-layer dshrb-rail",
			}, trigger, dialog);
		}

		/** Client services the row needs. */
		const inject = ["slots", "locale"];

		/**
		 * Client plugin body: dictionaries plus the sidebar row.
		 * @param ctx - client root context.
		 */
		function apply(ctx) {
			ensureStyle();
			ctx.effect(() => ctx.locale.register(NS, { zh: zh, en: en }), "dsh-restart-button: dictionaries");
			ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
				name: "sidebar.footer.action",
				id: "dsh-restart-button",
				order: 40,
				locale: NS,
			}, RestartButton));
		}

		exports.apply = apply;
		exports.inject = inject;
		/* Keyboard plumbing is exported for the test harness only; the loader
		 * reads `apply` and `inject` and ignores everything else. */
		exports.keyAction = keyAction;
		exports.bindDialogKeys = bindDialogKeys;
		exports.isOpenShortcut = isOpenShortcut;
		exports.bindOpenShortcut = bindOpenShortcut;
		return module.exports;
	},
});
