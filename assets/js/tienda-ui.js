/* Tienda Solidaria · kit de formularios compartido (tienda pública y administración).
 * Catálogos estructurados (países ISO 3166-1, monedas ISO 4217, tallas, colores), selector con búsqueda accesible,
 * teléfono internacional (libphonenumber-js, E.164), correo y porcentajes. Solo presenta y valida en el navegador:
 * la base de datos sigue aplicando sus propias reglas. */
(function () {
  "use strict";
  const T = window.McpTienda;
  const el = T.el;
  const LP = () => window.libphonenumber || null;
  let uid = 0; const nextId = (p) => `${p}-${++uid}`;

  // ---------------- catálogos ----------------
  const NO_ISO = new Set(["AC", "TA", "XK"]); // regiones telefónicas que no son países ISO 3166-1
  const flag = (cc) => String(cc || "").toUpperCase().replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)));
  let paisesCache = null;
  function paises() {
    if (paisesCache) return paisesCache;
    const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["es"], { type: "region" }) : null;
    const lp = LP();
    const codes = lp ? lp.getCountries().filter((c) => !NO_ISO.has(c)) : ["DO", "HT", "LU", "FR", "PT", "ES", "US"];
    paisesCache = codes.map((code) => ({ code, name: (names && names.of(code)) || code, flag: flag(code), dial: lp ? `+${lp.getCountryCallingCode(code)}` : "" }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
    return paisesCache;
  }
  const pais = (code) => paises().find((p) => p.code === String(code || "").toUpperCase()) || null;
  const paisTexto = (code) => { const p = pais(code); return p ? `${p.flag} ${p.name}` : (code ? String(code) : "Sin país registrado"); };

  // Monedas: catálogo ISO 4217 de referencia. Solo son seleccionables las que admiten las reglas actuales (una moneda operativa).
  const MONEDAS_SOPORTADAS = ["DOP", "EUR"];
  const SIMBOLO = { DOP: "RD$", EUR: "€", USD: "US$", HTG: "G", GBP: "£", CHF: "CHF", CAD: "CA$", MXN: "MX$", COP: "COL$", ARS: "AR$", CLP: "CLP$", PEN: "S/", BRL: "R$", JPY: "¥", CNY: "CN¥", XOF: "F CFA" };
  function monedas() {
    const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["es"], { type: "currency" }) : null;
    const nombre = (c) => { const n = names && names.of(c); return n ? n.charAt(0).toUpperCase() + n.slice(1) : c; };
    return Object.keys(SIMBOLO).map((code) => ({ code, name: nombre(code), symbol: SIMBOLO[code], supported: MONEDAS_SOPORTADAS.includes(code) }))
      .sort((a, b) => Number(b.supported) - Number(a.supported) || a.code.localeCompare(b.code));
  }

  // Tallas por tipo de producto. Las tallas históricas que no estén aquí se conservan y se muestran como «existentes».
  const SISTEMAS_TALLA = {
    ropa: { label: "Ropa", tallas: ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"] },
    ninos: { label: "Ropa infantil", tallas: ["2", "4", "6", "8", "10", "12", "14", "16"] },
    calzado: { label: "Calzado (EU)", tallas: ["35", "36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46"] },
    calzado_us: { label: "Calzado (US)", tallas: ["5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10", "10.5", "11", "12", "13"] },
    unica: { label: "Talla única", tallas: ["Única"] },
  };
  function sistemaDe(tallas) {
    const set = tallas.filter(Boolean);
    if (!set.length) return "";
    let best = "", score = 0;
    Object.entries(SISTEMAS_TALLA).forEach(([k, s]) => { const n = set.filter((t) => s.tallas.includes(t)).length; if (n > score) { best = k; score = n; } });
    return best || "ropa";
  }
  const COLORES = [
    ["Blanco", "#ffffff"], ["Negro", "#1d1d1f"], ["Gris", "#8e8e93"], ["Beige", "#e8dcc4"], ["Natural", "#efe6d6"], ["Marrón", "#7b4a2b"],
    ["Azul marino", "#1c3460"], ["Azul", "#2f6fd1"], ["Celeste", "#8cc4ee"], ["Turquesa", "#2bb3b1"], ["Verde", "#2e8b57"], ["Verde oliva", "#6b7a3a"],
    ["Amarillo", "#f2c94c"], ["Naranja", "#f08a24"], ["Rojo", "#d23b32"], ["Vino", "#7d2635"], ["Rosa", "#f3a6c0"], ["Salmón", "#f0a08f"],
    ["Morado", "#7a4fb3"], ["Lila", "#c7a8e8"], ["Dorado", "#c9a24a"], ["Plateado", "#c0c4ca"], ["Multicolor", "conic-gradient(#d23b32,#f2c94c,#2e8b57,#2f6fd1,#7a4fb3,#d23b32)"],
  ];
  const colorHex = (nombre) => { const c = COLORES.find(([n]) => n.toLowerCase() === String(nombre || "").trim().toLowerCase()); return c ? c[1] : null; };
  function swatch(nombre, size) {
    const v = colorHex(nombre);
    return el("span", { class: `ui-swatch${v ? "" : " unknown"}`, "aria-hidden": "true", style: `${size ? `width:${size}px;height:${size}px;` : ""}${v ? `background:${v}` : ""}` });
  }

  // ---------------- validaciones ----------------
  const EMAIL_RE = /^[^\s@"(),:;<>[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
  function normalizarEmail(v) { return String(v || "").replace(/\s+/g, ""); }
  function errorEmail(v, required) {
    const e = normalizarEmail(v);
    if (!e) return required ? "Este campo es obligatorio." : "";
    if (e.length > 200 || !EMAIL_RE.test(e) || e.includes("..")) return "Introduce una dirección de correo electrónico válida.";
    return "";
  }
  /** Analiza un teléfono. Devuelve { empty, valid, e164, international, country, error }. */
  function analizarTelefono(texto, paisPorDefecto) {
    const raw = String(texto || "").trim();
    if (!raw) return { empty: true, valid: false, e164: "", international: "", country: "", error: "" };
    const lp = LP();
    if (!lp) { const d = raw.replace(/\D/g, ""); const ok = d.length >= 7 && d.length <= 15; return { empty: false, valid: ok, e164: ok ? `+${d}` : "", international: raw, country: "", error: ok ? "" : "Revisa el número de teléfono." }; }
    let n = null;
    try { n = lp.parsePhoneNumber(raw.replace(/^00/, "+"), paisPorDefecto || undefined); } catch (_) { n = null; }
    if (!n) return { empty: false, valid: false, e164: "", international: raw, country: "", error: "El número no se reconoce. Elige el país e introduce el número sin el prefijo." };
    if (!n.isValid()) {
      const len = lp.validatePhoneNumberLength ? lp.validatePhoneNumberLength(raw.replace(/^00/, "+"), paisPorDefecto || undefined) : null;
      const msg = len === "TOO_SHORT" ? "Faltan dígitos para un número de este país." : len === "TOO_LONG" ? "Sobran dígitos para un número de este país." : "Este número no es válido para el país seleccionado.";
      return { empty: false, valid: false, e164: "", international: raw, country: n.country || "", error: msg };
    }
    return { empty: false, valid: true, e164: n.number, international: n.formatInternational(), country: n.country || paisPorDefecto || "", error: "" };
  }
  const formatoTelefono = (texto) => { const r = analizarTelefono(texto); return r.valid ? r.international : String(texto || ""); };

  // ---------------- campo de formulario ----------------
  /** Campo con etiqueta siempre visible, marca de obligatorio/opcional, ayuda y error junto al control. */
  function campo(label, control, { hint, required, optional, full } = {}) {
    const id = control.id || nextId("f"); const target = control.input || (control.matches && control.matches("input,select,textarea") ? control : control.querySelector && control.querySelector("input,select,textarea,[role=combobox]"));
    if (target && !target.id) target.id = id;
    const err = el("p", { class: "ui-field-error", role: "alert", hidden: true, id: `${target ? target.id : id}-err` });
    const hintNode = hint ? el("p", { class: "ui-field-hint", id: `${target ? target.id : id}-hint`, text: hint }) : null;
    if (target) target.setAttribute("aria-describedby", [hintNode && hintNode.id, err.id].filter(Boolean).join(" "));
    // Ancho según el contenido: cifras cortas (%, importes, horas, fechas) compactas; selectores y correo, medianos.
    const tam = control.classList && control.classList.contains("ui-affix") ? " compacta"
      : target && target.matches && target.matches("input[type=number]") ? " compacta"
      : full || (target && target.matches && target.matches("textarea")) ? ""
      : target && target.matches && target.matches("select") ? " ajustada"   // desplegable nativo: ancho de su opción más larga
      : " mediana";   // texto de una línea, correo, teléfono, selectores y país: mismo ancho en toda la rejilla
    const node = el("div", { class: `ui-field${full ? " full" : ""}${tam}` }, [
      el("label", { class: "ui-label", for: target ? target.id : null }, [label, required ? el("span", { class: "ui-req", "aria-hidden": "true", text: " *" }) : null, optional ? el("span", { class: "ui-opt", text: " (opcional)" }) : null]),
      control, hintNode, err]);
    node.setError = (m) => { err.textContent = m || ""; err.hidden = !m; node.classList.toggle("invalid", !!m); if (target) target.setAttribute("aria-invalid", m ? "true" : "false"); };
    // Al corregir, el error se retira mientras se escribe (no al salir del campo: evita saltos de diseño bajo el puntero).
    const limpiar = () => { if (node.classList.contains("invalid")) node.setError(""); };
    control.addEventListener("input", limpiar); control.addEventListener("change", limpiar);
    return node;
  }
  // Coherencia por rejilla: si se mezclan campos compactos con campos normales, todos toman el mismo ancho.
  function igualarAnchos(hijos) {
    const campos = hijos.filter((h) => h && h.classList && h.classList.contains("ui-field") && !h.classList.contains("full"));
    if (campos.some((h) => !h.classList.contains("compacta")) && campos.length > 1) campos.forEach((h) => { ["compacta", "ajustada"].forEach((k) => { if (h.classList.contains(k)) { h.classList.remove(k); h.classList.add("mediana"); } }); });
    return hijos;
  }
  function seccion(titulo, hijos, desc) { return el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: titulo }), desc ? el("p", { class: "ui-section-desc", text: desc }) : null, el("div", { class: "ui-grid" }, igualarAnchos(hijos))]); }

  // ---------------- selector con búsqueda (combobox ARIA) ----------------
  /** options: [{ value, label, sub, leading (texto/emoji), disabled, note }]. Devuelve un nodo con .value, .onChange y .disabled. */
  function combobox({ options, value, placeholder, ariaLabel, searchable = true, emptyText = "Sin resultados", onChange }) {
    const id = nextId("cb");
    const root = el("div", { class: "ui-combo" });
    const btn = el("button", { type: "button", class: "ui-combo-btn", role: "combobox", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-controls": `${id}-list`, "aria-label": ariaLabel || placeholder || "Seleccionar", id });
    const pop = el("div", { class: "ui-combo-pop", hidden: true });
    const search = searchable ? el("input", { type: "search", class: "ui-combo-search", placeholder: "Buscar…", "aria-label": "Buscar", autocomplete: "off", spellcheck: "false" }) : null;
    const list = el("ul", { class: "ui-combo-list", role: "listbox", id: `${id}-list`, "aria-label": ariaLabel || "Opciones" });
    if (search) pop.appendChild(search); pop.appendChild(list); root.append(btn, pop);
    let current = value == null ? "" : String(value); let active = -1; let shown = [];
    const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const labelOf = (o) => (o ? [o.leading, o.label].filter(Boolean).join("  ") : "");
    function paint() {
      const o = options.find((x) => String(x.value) === current);
      btn.replaceChildren(el("span", { class: o ? "ui-combo-val" : "ui-combo-ph", text: o ? labelOf(o) : (placeholder || "Seleccionar…") }), el("span", { class: "ui-combo-chev", "aria-hidden": "true" }));
    }
    function drawList() {
      const q = search ? norm(search.value) : "";
      shown = options.filter((o) => !q || norm(`${o.label} ${o.sub || ""} ${o.value}`).includes(q));
      list.replaceChildren(...(shown.length ? shown.map((o, i) => el("li", { role: "option", id: `${id}-o${i}`, class: `ui-combo-opt${i === active ? " active" : ""}`, "aria-selected": String(String(o.value) === current), "aria-disabled": o.disabled ? "true" : null,
        onmousedown: (e) => e.preventDefault(), onclick: () => pick(o) }, [o.leading ? el("span", { class: "ui-combo-lead", text: o.leading }) : null, el("span", { class: "ui-combo-txt" }, [el("span", { text: o.label }), o.sub ? el("small", { text: o.sub }) : null]),
        o.note ? el("span", { class: "ui-combo-note", text: o.note }) : (String(o.value) === current ? el("span", { class: "ui-combo-check", "aria-hidden": "true", text: "✓" }) : null)])) : [el("li", { class: "ui-combo-empty", text: emptyText })]));
      btn.setAttribute("aria-activedescendant", active >= 0 ? `${id}-o${active}` : "");
      const a = list.querySelector(".active"); if (a) a.scrollIntoView({ block: "nearest" });
    }
    function open() { if (btn.disabled) return; pop.hidden = false; btn.setAttribute("aria-expanded", "true"); active = Math.max(0, options.findIndex((o) => String(o.value) === current)); if (search) { search.value = ""; search.focus(); } drawList(); document.addEventListener("mousedown", outside, true); }
    function close(focus) { pop.hidden = true; btn.setAttribute("aria-expanded", "false"); document.removeEventListener("mousedown", outside, true); if (focus) btn.focus(); }
    const outside = (e) => { if (!root.contains(e.target)) close(false); };
    function pick(o) { if (!o || o.disabled) return; current = String(o.value); paint(); close(true); if (root.onChange) root.onChange(current); root.dispatchEvent(new Event("change", { bubbles: true })); }
    function key(e) {
      if (pop.hidden) { if (["ArrowDown", "Enter", " "].includes(e.key)) { e.preventDefault(); open(); } return; }
      if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); drawList(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); drawList(); }
      else if (e.key === "Enter") { e.preventDefault(); pick(shown[active]); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === "Tab") close(false);
    }
    btn.addEventListener("click", () => (pop.hidden ? open() : close(true)));
    btn.addEventListener("keydown", key); if (search) { search.addEventListener("keydown", key); search.addEventListener("input", () => { active = 0; drawList(); }); }
    Object.defineProperty(root, "value", { get: () => current, set: (v) => { current = v == null ? "" : String(v); paint(); } });
    Object.defineProperty(root, "disabled", { get: () => btn.disabled, set: (v) => { btn.disabled = !!v; } });
    root.onChange = onChange || null; root.focusControl = () => btn.focus();
    paint();
    return root;
  }
  const comboPais = (value, opts = {}) => combobox({ ariaLabel: "País", placeholder: opts.placeholder || "Elige un país", value, onChange: opts.onChange,
    options: [...(opts.allowEmpty ? [{ value: "", label: "Sin país registrado", leading: "—" }] : []), ...paises().map((p) => ({ value: p.code, label: p.name, sub: p.code, leading: p.flag }))] });
  const comboMoneda = (value, opts = {}) => combobox({ ariaLabel: opts.ariaLabel || "Moneda", value, searchable: true, onChange: opts.onChange,
    options: monedas().map((m) => ({ value: m.code, label: `${m.code} — ${m.name}`, sub: m.symbol, leading: m.symbol, disabled: !m.supported && m.code !== value, note: m.supported ? "" : "No disponible" })) });

  // ---------------- teléfono internacional ----------------
  /** Prefijo por país + número; formatea mientras se escribe y devuelve E.164. El país solo sugiere el prefijo: se admite un
   *  número de otro país escribiéndolo con «+». */
  function telefono({ value, pais: paisInicial, required, ariaLabel } = {}) {
    const inicial = analizarTelefono(value, paisInicial || "DO");
    let cc = (inicial.country || paisInicial || "DO").toUpperCase();
    const wrap = el("div", { class: "ui-phone" });
    const prefijo = combobox({ ariaLabel: "Prefijo telefónico del país", value: cc, options: paises().filter((p) => p.dial).map((p) => ({ value: p.code, label: `${p.name} ${p.dial}`, leading: p.flag, sub: p.code })), onChange: (v) => { cc = v; reformat(); } });
    prefijo.classList.add("ui-phone-cc");
    const nationalOf = (r) => { const lp = LP(); if (!r.valid || !lp) return value || ""; try { return lp.parsePhoneNumber(r.e164).formatNational(); } catch (_) { return value || ""; } };
    const input = el("input", { type: "tel", inputmode: "tel", autocomplete: "tel", maxlength: "24", "aria-label": ariaLabel || "Número de teléfono", value: inicial.valid ? nationalOf(inicial) : (value || "") });
    if (required) input.required = true;
    const dial = () => (pais(cc) || {}).dial || "";
    // Texto pálido: un ejemplo con el formato del país elegido (si no lo conocemos, «Número de teléfono»).
    const EJ = { DO: "809 555 1234", US: "(201) 555-0123", PR: "(787) 555-0123", ES: "612 34 56 78", LU: "628 123 456", FR: "06 12 34 56 78", MX: "55 1234 5678", CO: "321 1234567", VE: "412-1234567", HT: "34 10 1234" };
    const ejemplo = () => { input.placeholder = EJ[cc] || "Número de teléfono"; };
    ejemplo();
    const shortLabel = () => { const p = pais(cc); prefijo.querySelector(".ui-combo-val, .ui-combo-ph").textContent = p ? `${p.flag} ${p.dial}` : "+"; };
    function reformat() {
      ejemplo();
      const lp = LP(); const v = input.value;
      if (lp && v && !v.startsWith("+")) { try { input.value = new lp.AsYouType(cc).input(v.replace(/[^\d]/g, "")); } catch (_) { /* sin cambios */ } }
      shortLabel();
    }
    input.addEventListener("input", (e) => { if (e.inputType && e.inputType.startsWith("delete")) return; reformat(); });
    wrap.append(prefijo, input); shortLabel();
    wrap.analizar = () => { const v = input.value.trim(); return analizarTelefono(v.startsWith("+") ? v : (v ? `${dial()} ${v}` : ""), cc); };
    wrap.pais = () => cc;                                   // país elegido (para mensajes de ayuda)
    wrap.input = input; wrap.id = ""; input.id = nextId("tel");
    return wrap;
  }

  // ---------------- porcentaje ----------------
  function porcentaje({ value, min = 0, max = 100, step = "0.01", ariaLabel } = {}) {
    const input = el("input", { type: "number", inputmode: "decimal", min: String(min), max: String(max), step, value: value ?? "", "aria-label": ariaLabel || null });
    const wrap = el("div", { class: "ui-affix" }, [input, el("span", { class: "ui-suffix", "aria-hidden": "true", text: "%" })]);
    wrap.input = input; return wrap;
  }
  function importe({ value, simbolo, ariaLabel } = {}) {
    const input = el("input", { type: "number", inputmode: "decimal", min: "0", step: "0.01", value: value ?? "", "aria-label": ariaLabel || null });
    const wrap = el("div", { class: "ui-affix pre" }, [el("span", { class: "ui-prefix", "aria-hidden": "true", text: simbolo || "RD$" }), input]);
    wrap.input = input; return wrap;
  }
  const pct = (n) => `${Number(n).toLocaleString("es-DO", { maximumFractionDigits: 2 })} %`;

  // ---------------- control segmentado y fichas ----------------
  function segmentado(opciones, value, onChange, ariaLabel) {
    const root = el("div", { class: "ui-seg", role: "radiogroup", "aria-label": ariaLabel || null });
    let cur = value;
    const draw = () => root.replaceChildren(...opciones.map(([v, t]) => el("button", { type: "button", role: "radio", "aria-checked": String(v === cur), class: "ui-seg-btn", text: t,
      onclick: () => { if (v === cur) return; cur = v; draw(); onChange(v); } })));
    draw(); Object.defineProperty(root, "value", { get: () => cur }); return root;
  }
  /** Fichas de selección múltiple. items: [{ value, label, lead (nodo), locked (no se puede quitar), title }] */
  function fichas(items, seleccion, onToggle, ariaLabel) {
    return el("div", { class: "ui-chips", role: "group", "aria-label": ariaLabel || null }, items.map((it) => {
      const on = seleccion.includes(it.value);
      return el("button", { type: "button", class: `ui-chip${on ? " on" : ""}${it.extra ? " extra" : ""}`, "aria-pressed": String(on), title: it.title || null, disabled: on && it.locked ? true : null,
        onclick: () => onToggle(it.value) }, [it.lead || null, el("span", { text: it.label }), on ? el("span", { class: "ui-chip-x", "aria-hidden": "true", text: "✓" }) : null]);
    }));
  }

  // ---------------- diálogos: hoja modal accesible y confirmación (administración y Mi Tienda Solidaria) ----------------
  function openModal(title, content, { wide, onClose } = {}) {
    const root = document.getElementById("modalRoot");
    // onClose se avisa UNA vez, cierre como se cierre (botón, ×, clic fuera): un diálogo abierto dentro de run() que se cerrara
    // sin responder dejaba la pantalla «ocupada» e ignoraba en silencio todas las acciones siguientes.
    let closed = false;
    // Mientras haya una hoja abierta, el fondo queda inerte (teclado y lectores de pantalla solo ven el diálogo).
    const fondo = [document.querySelector("main"), document.querySelector("header.t-header")].filter(Boolean);
    const previo = document.activeElement;
    const close = () => { if (closed) return; closed = true; document.removeEventListener("keydown", alEscape); overlay.remove(); if (!root.children.length) { document.body.style.overflow = ""; fondo.forEach((n) => { n.inert = false; }); if (previo && previo.focus && document.contains(previo)) previo.focus(); } if (onClose) onClose(); };
    const overlay = el("div", { class: "t-overlay", onclick: (e) => { if (e.target === overlay) close(); } }, [
      el("div", { class: `t-sheet${wide ? " ta-sheet" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title }, [
        el("button", { class: "t-close", type: "button", "aria-label": "Cerrar", text: "×", onclick: close }),
        el("h2", { class: "ta-h", text: title }), el("div", { class: "ta-sheet-body" }, [content])]),
    ]);
    root.appendChild(overlay); document.body.style.overflow = "hidden"; fondo.forEach((n) => { n.inert = true; });
    const alEscape = (e) => { if (e.key === "Escape" && !e.defaultPrevented && overlay === root.lastElementChild) { e.preventDefault(); close(); } };
    document.addEventListener("keydown", alEscape);
    const primero = overlay.querySelector(".ta-sheet-body input:not([type=hidden]):not([disabled]), .ta-sheet-body textarea, .ta-sheet-body button.ui-combo-btn");
    if (primero && window.matchMedia && window.matchMedia("(pointer: fine)").matches) primero.focus({ preventScroll: true });   // en táctil no se abre el teclado solo
    else { const hoja = overlay.querySelector(".t-sheet"); hoja.setAttribute("tabindex", "-1"); hoja.focus({ preventScroll: true }); }
    return { close, overlay };
  }
  /** Confirmación de acciones sensibles, con campos opcionales. Devuelve null si se cancela. */
  function ask({ title, text, note, confirmLabel, cancelLabel = "Cancelar", danger, fields = [], validate: validateExtra }) {
    return new Promise((resolve) => {
      const inputs = fields.map((f) => {
        const input = f.type === "textarea" ? el("textarea", { rows: "3", maxlength: f.max || 300 })
          : f.type === "select" ? el("select", {}, (f.options || []).map(([v, t]) => el("option", { value: v, text: t })))
          : f.type === "file" ? el("input", { type: "file", accept: f.accept || "" })
          : el("input", { type: f.type || "text", maxlength: f.max || 300, value: f.value || "", step: f.step || null, min: f.min || null, inputmode: f.type === "email" ? "email" : f.type === "number" ? "decimal" : null, autocapitalize: f.type === "email" ? "off" : null, spellcheck: f.type === "email" ? "false" : null });
        if (f.type === "select" || f.type === "textarea") input.value = f.value || (f.type === "select" && f.options && f.options[0] ? f.options[0][0] : "");
        if (f.type === "checkbox") { input.checked = !!f.checked; return { f, input, node: el("label", { class: "ta-check" }, [input, f.label]) }; }
        return { f, input, node: el("label", { class: "ta-field" }, [f.label, input, f.hint ? el("span", { class: "muted", style: "font-weight:400", text: f.hint }) : null]) };
      });
      const err = el("p", { class: "t-error", hidden: true, role: "alert" });
      const ok = el("button", { class: `ta-btn${danger ? " danger" : ""}`, type: "button", text: confirmLabel || "Confirmar" });
      const cancel = el("button", { class: "ta-btn ghost", type: "button", text: cancelLabel });   // «Volver» cuando la acción misma es «Cancelar …»
      let answer = null;
      const nota = note ? el("aside", { class: `ta-dialog-note${note.tone ? ` ${note.tone}` : ""}`, "aria-label": note.title || "Información" }, [
        el("span", { class: "ta-dialog-note-icon", "aria-hidden": "true", text: note.icon || "i" }),
        el("div", { class: "ta-dialog-note-copy" }, [note.title ? el("strong", { class: "ta-dialog-note-title", text: note.title }) : null,
          note.body ? el("p", { class: "ta-dialog-note-body", text: note.body }) : null,
          note.items && note.items.length ? el("dl", { class: "ta-dialog-note-facts" }, note.items.flatMap(([label, value]) => [el("dt", { text: label }), el("dd", { text: value })])) : null])
      ]) : text ? el("aside", { class: "ta-dialog-note", "aria-label": "Información" }, [el("span", { class: "ta-dialog-note-icon", "aria-hidden": "true", text: "i" }), el("p", { class: "ta-dialog-note-body", text })]) : null;
      const m = openModal(title, el("div", { class: "t-form" }, [nota, ...inputs.map((i) => i.node), err, el("div", { class: "ta-dialog-actions" }, [cancel, ok])]), { onClose: () => resolve(answer) });
      cancel.addEventListener("click", () => m.close());
      ok.addEventListener("click", () => {
        const values = {}; let bad = "";
        inputs.forEach(({ f, input }) => { const v = f.type === "checkbox" ? input.checked : f.type === "file" ? (input.files && input.files[0]) || null : input.value.trim(); if (f.required && !v) bad = `${f.label}: campo obligatorio.`; values[f.key] = v; });
        const extra = !bad && validateExtra ? validateExtra(values) : ""; if (extra) bad = extra;
        if (bad) { err.textContent = bad; err.hidden = false; return; }
        answer = values; m.close();
      });
    });
  }

  // ---------------- editores compartidos de artículo (administración y Mi Tienda Solidaria) ----------------
  /** Inventario único o por talla y color (selectores estructurados, sin texto libre). model: { usa, variantes: [{ id, talla, color, cantidad, reservada }] }. */
  function editorInventario(model, { readOnly } = {}) {
    const varBox = el("div", {});
    const sel = { tallas: [...new Set(model.variantes.map((v) => v.talla).filter(Boolean))], colores: [...new Set(model.variantes.map((v) => v.color).filter(Boolean))] };
    sel.sistema = sistemaDe(sel.tallas) || "ropa";
    const key = (t, c) => `${t}|${c}`;
    const bloqueadas = () => model.variantes.filter((v) => v.reservada > 0);
    function regenerar() {
      const ts = sel.tallas.length ? sel.tallas : [""]; const cs = sel.colores.length ? sel.colores : [""];
      const combos = []; ts.forEach((t) => cs.forEach((c) => { if (t || c) combos.push(key(t, c)); }));
      const prev = new Map(model.variantes.map((v) => [key(v.talla, v.color), v]));
      const next = combos.map((k) => prev.get(k) || { id: null, talla: k.split("|")[0], color: k.split("|")[1], cantidad: 0, reservada: 0 });
      bloqueadas().forEach((v) => { if (!combos.includes(key(v.talla, v.color))) next.push(v); });
      model.variantes = next.length ? next : [{ id: null, talla: "", color: "", cantidad: 0, reservada: 0 }];
    }
    function drawVariants() {
      varBox.replaceChildren();
      const modo = segmentado([["unico", "Inventario único"], ["variantes", "Por talla y color"]], model.usa ? "variantes" : "unico", (v) => {
        model.usa = v === "variantes";
        if (!model.usa) { const first = model.variantes.find((x) => !x.talla && !x.color) || model.variantes[0]; model.variantes = [{ ...first, talla: "", color: "" }, ...bloqueadas().filter((x) => x !== first)]; }
        else regenerar();
        drawVariants();
      }, "Tipo de inventario");
      varBox.appendChild(el("div", { style: "margin-bottom:16px" }, [modo]));
      if (readOnly) modo.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      if (!model.usa) {
        const v = model.variantes[0];
        const qty = el("input", { type: "number", min: "0", step: "1", inputmode: "numeric", value: v.cantidad, oninput: (e) => { v.cantidad = e.target.value; } });
        varBox.appendChild(el("div", { class: "ui-grid" }, [campo("Cantidad disponible", qty, { hint: v.reservada ? `${v.reservada} unidades reservadas por pedidos sin pagar.` : "Unidades en existencia." })]));
        return;
      }
      const usadas = new Set(bloqueadas().flatMap((v) => [`t:${v.talla}`, `c:${v.color}`]));
      const sistema = SISTEMAS_TALLA[sel.sistema];
      const sistemaSel = el("select", { "aria-label": "Tipo de talla" }, [...Object.entries(SISTEMAS_TALLA).map(([k, x]) => el("option", { value: k, text: x.label })), el("option", { value: "ninguna", text: "Sin talla (solo color)" })]);
      sistemaSel.value = sel.tallas.length ? sel.sistema : (sel.sistema === "ninguna" ? "ninguna" : sel.sistema);
      sistemaSel.addEventListener("change", () => { sel.sistema = sistemaSel.value; if (sel.sistema === "ninguna") sel.tallas = sel.tallas.filter((t) => usadas.has(`t:${t}`)); regenerar(); drawVariants(); });
      const extrasT = sel.tallas.filter((t) => !(sistema && sistema.tallas.includes(t)));
      const tallaItems = sel.sistema === "ninguna" ? extrasT.map((t) => ({ value: t, label: t, extra: true, locked: usadas.has(`t:${t}`) }))
        : [...sistema.tallas.map((t) => ({ value: t, label: t, locked: usadas.has(`t:${t}`), title: usadas.has(`t:${t}`) ? "Tiene unidades reservadas" : null })), ...extrasT.map((t) => ({ value: t, label: t, extra: true, locked: usadas.has(`t:${t}`), title: "Talla existente (se conserva)" }))];
      const toggle = (list) => (v) => { const i = sel[list].indexOf(v); if (i >= 0) sel[list].splice(i, 1); else sel[list].push(v); if (list === "tallas" && sistema) sel.tallas.sort((x, y) => (sistema.tallas.indexOf(x) + 1 || 99) - (sistema.tallas.indexOf(y) + 1 || 99)); regenerar(); drawVariants(); };
      const extrasC = sel.colores.filter((c) => !colorHex(c));
      const colorItems = [...COLORES.map(([n]) => ({ value: n, label: n, lead: swatch(n), locked: usadas.has(`c:${n}`) })), ...extrasC.map((c) => ({ value: c, label: c, lead: swatch(c), extra: true, locked: usadas.has(`c:${c}`), title: "Color existente (se conserva)" }))];
      varBox.appendChild(el("div", { class: "ui-grid" }, [campo("Tipo de talla", sistemaSel)]));
      if (tallaItems.length) varBox.appendChild(el("div", { class: "ui-field", style: "margin-top:16px" }, [el("span", { class: "ui-label", text: "Tallas disponibles" }), fichas(tallaItems, sel.tallas, toggle("tallas"), "Tallas"),
        extrasT.length ? el("p", { class: "ui-field-hint", text: "Las tallas con borde discontinuo ya existían y se conservan." }) : null]));
      varBox.appendChild(el("div", { class: "ui-field", style: "margin-top:16px" }, [el("span", { class: "ui-label", text: "Colores disponibles" }), fichas(colorItems, sel.colores, toggle("colores"), "Colores")]));
      const combos = model.variantes.filter((v) => v.talla || v.color);
      varBox.appendChild(el("div", { style: "margin-top:16px" }, combos.length ? [el("table", { class: "ta-matrix" }, [el("thead", {}, [el("tr", {}, [el("th", { text: "Combinación" }), el("th", { text: "Reservadas", class: "num" }), el("th", { text: "Existencias" })])]),
        el("tbody", {}, combos.map((v) => el("tr", {}, [el("td", {}, [el("span", { class: "combo" }, [v.color ? swatch(v.color) : null, [v.talla && `Talla ${v.talla}`, v.color].filter(Boolean).join(" · ")])]),
          el("td", { class: "num", text: v.reservada ? String(v.reservada) : "—" }),
          el("td", {}, [el("input", { type: "number", min: String(v.reservada || 0), step: "1", inputmode: "numeric", value: v.cantidad, "aria-label": `Existencias de ${[v.talla, v.color].filter(Boolean).join(" ")}`, oninput: (e) => { v.cantidad = e.target.value; } })])])))])]
        : [el("p", { class: "ui-field-hint", text: "Elige al menos una talla o un color para definir las combinaciones." })]));
    }

    return { nodo: varBox, draw: drawVariants };
  }
  /** Imágenes del artículo (JPG/PNG/WebP ≤ 10 MB, máx. 10, principal y orden). model: { imagenes: [{ id, url, file, preview, principal }] }. */
  function editorImagenes(model, { readOnly, onError, inputId = "imgFiles" } = {}) {
    const imgBox = el("div", {});
    function drawImages() {
      imgBox.replaceChildren();
      const grid = el("div", { class: "ta-img-list" });
      model.imagenes.forEach((im, i) => {
        grid.appendChild(el("div", { class: `ta-img${im.principal ? " main" : ""}` }, [
          el("img", { src: im.preview || im.url, alt: `Imagen ${i + 1}` }), im.principal ? el("span", { class: "star", text: "Principal" }) : null,
          readOnly ? null : el("div", { class: "tools" }, [
            el("button", { type: "button", "aria-label": "Hacer principal", title: "Hacer principal", text: "★", onclick: () => { model.imagenes.forEach((x) => { x.principal = x === im; }); drawImages(); } }),
            el("button", { type: "button", "aria-label": "Mover antes", title: "Mover antes", text: "←", disabled: i === 0, onclick: () => { model.imagenes.splice(i - 1, 0, model.imagenes.splice(i, 1)[0]); drawImages(); } }),
            el("button", { type: "button", "aria-label": "Mover después", title: "Mover después", text: "→", disabled: i === model.imagenes.length - 1, onclick: () => { model.imagenes.splice(i + 1, 0, model.imagenes.splice(i, 1)[0]); drawImages(); } }),
            el("button", { type: "button", "aria-label": "Eliminar imagen", title: "Eliminar", text: "✕", onclick: () => { model.imagenes.splice(i, 1); if (model.imagenes.length && !model.imagenes.some((x) => x.principal)) model.imagenes[0].principal = true; drawImages(); } })]),
        ]));
      });
      if (!readOnly && model.imagenes.length < 10) {
        const file = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp", multiple: true, class: "sr-only", id: inputId, onchange: (e) => {
          const files = Array.from(e.target.files || []); e.target.value = ""; const problems = [];
          files.forEach((fl) => {
            if (!/^image\/(jpeg|png|webp)$/.test(fl.type)) return problems.push(`«${fl.name}»: solo se admiten JPG, PNG o WebP.`);
            if (fl.size > 10 * 1024 * 1024) return problems.push(`«${fl.name}»: supera los 10 MB.`);
            if (model.imagenes.length >= 10) return problems.push("Máximo 10 imágenes por artículo.");
            model.imagenes.push({ id: null, file: fl, preview: URL.createObjectURL(fl), principal: !model.imagenes.length });
          });
          drawImages(); if (problems.length && onError) onError([...new Set(problems)].join(" "));
        } });
        grid.appendChild(el("label", { class: "ta-add-img", for: inputId }, ["+ Añadir imágenes", file]));
      }
      imgBox.appendChild(grid);
      imgBox.appendChild(el("p", { class: "ui-field-hint", style: "margin-top:8px", text: `${model.imagenes.length} de 10 imágenes · JPG, PNG o WebP de hasta 10 MB · al menos 1 para publicar.` }));
    }

    return { nodo: imgBox, draw: drawImages };
  }

  window.McpTiendaUI = { paises, pais, paisTexto, flag, monedas, MONEDAS_SOPORTADAS, SISTEMAS_TALLA, sistemaDe, COLORES, colorHex, swatch,
    normalizarEmail, errorEmail, analizarTelefono, formatoTelefono, campo, seccion, combobox, comboPais, comboMoneda, telefono, porcentaje, importe, pct, segmentado, fichas, openModal, ask, editorInventario, editorImagenes };
})();
