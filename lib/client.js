/**
 * dsh-restart-button — client half.
 *
 * A prebuilt `dsh.client` bundle: it registers one row into the sidebar's
 * `sidebar.footer.action` list slot (the menu strip at the bottom of the left
 * column, next to Settings) and posts to the host route that restarts DSH.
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
						disabled: busy,
						onClick: close,
					}, t("cancel")),
					React.createElement(Button, {
						variant: "primary",
						disabled: busy,
						onClick: restart,
					}, busy ? t("busy") : t("confirm"))),
			}, error === null ? null : React.createElement("div", { className: "dshrb-error" }, error)) : null;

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
		return module.exports;
	},
});
