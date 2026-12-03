/* Tienda Solidaria · administración (artículos, órdenes, finanzas y configuración).
 * Esta pantalla solo adapta lo que se ve: cada regla y permiso lo valida la base de datos. */
(function () {
  "use strict";
  const S = window.McpSupabase;
  const T = window.McpTienda;
  const el = T.el;
  const $ = (id) => document.getElementById(id);
  const client = () => S.getSupabaseBrowserClient();

  const state = { uid: null, superAdmin: false, perms: new Set(), tab: "", config: null, categorias: [], articulos: [], vendedores: [], fin: { superadministrador: false, explicitos: [] }, busy: false, turno: 0 };
  // RC8.1: las seis claves financieras nunca se heredan por ser superadministrador: solo las que el servidor devuelve como
  // concedidas explícitamente por OTRA persona (rol o excepción). Sin intervención excepcional. La base de datos lo exige; aquí solo se presenta.
  const FIN_KEYS = new Set(["store_orders.confirm_payment", "store_finance.refund", "store_finance.prepare", "store_finance.settle", "store_finance.receipts", "store_finance.export"]);
  const can = (module, action) => { const k = `${module}.${action}`; return state.perms.has(k) || (state.superAdmin && !FIN_KEYS.has(k)); };
  const finCan = (accion) => state.fin.explicitos.includes(accion);
  const excFields = () => [];
  const excArg = () => null;
  // DEC-2: quien preparó (o reenvió) una liquidación no puede validarla ni cerrarla; quien registra o propone no valida.
  const soyOtraPersona = (...ids) => !!state.uid && ids.every((x) => !x || x !== state.uid);
  const money = (n) => T.money(n, state.config || {});
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "—");

  function toast(message) { const n = $("toast"); n.textContent = message; n.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { n.hidden = true; }, 3200); }
  const fail = (e) => toast((e && e.message) || "No se pudo completar la acción.");
  async function run(fn) { // evita dobles clics y muestra los errores de la base de datos tal cual
    if (state.busy) return; state.busy = true;
    try { return await fn(); } catch (e) { fail(e); } finally { state.busy = false; }
  }
  async function must(promise) { const { data, error } = await promise; if (error) throw new Error(error.message); return data; }
  // RC7 (DEC-4): pide a la Edge Function que envíe los avisos ya registrados por la base (a vendedores). Nunca bloquea la acción.
  async function procesarAvisos() {
    try {
      const { data: sess } = await client().auth.getSession();
      if (!sess || !sess.session) return;
      await fetch(`${S.SUPABASE_URL}/functions/v1/send-store-notifications`, { method: "POST", headers: { "Content-Type": "application/json", apikey: S.SUPABASE_ANON_KEY, Authorization: `Bearer ${sess.session.access_token}` }, body: JSON.stringify({ pendientes: true }) });
    } catch (_) { /* sin red o sin función: los avisos quedan pendientes y se envían en el siguiente procesamiento */ }
  }

  // ---------- diálogos ----------
  function openModal(title, content, { wide, onClose } = {}) {
    const root = $("modalRoot");
    // onClose se avisa UNA vez, cierre como se cierre (botón, ×, clic fuera): un diálogo abierto dentro de run() que se cerrara
    // sin responder dejaba la pantalla «ocupada» e ignoraba en silencio todas las acciones siguientes.
    let closed = false;
    const close = () => { if (closed) return; closed = true; overlay.remove(); if (!root.children.length) document.body.style.overflow = ""; if (onClose) onClose(); };
    const overlay = el("div", { class: "t-overlay", onclick: (e) => { if (e.target === overlay) close(); } }, [
      el("div", { class: `t-sheet${wide ? " ta-sheet" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title }, [
        el("button", { class: "t-close", type: "button", "aria-label": "Cerrar", text: "×", onclick: close }),
        el("h2", { class: "ta-h", style: "margin-top:0", text: title }), content]),
    ]);
    root.appendChild(overlay); document.body.style.overflow = "hidden";
    return { close, overlay };
  }
  /** Confirmación de acciones sensibles, con campos opcionales. Devuelve null si se cancela. */
  function ask({ title, text, confirmLabel, danger, fields = [], validate: validateExtra }) {
    return new Promise((resolve) => {
      const inputs = fields.map((f) => {
        const input = f.type === "textarea" ? el("textarea", { rows: "3", maxlength: f.max || 300 })
          : f.type === "select" ? el("select", {}, (f.options || []).map(([v, t]) => el("option", { value: v, text: t })))
          : f.type === "file" ? el("input", { type: "file", accept: f.accept || "" })
          : el("input", { type: f.type || "text", maxlength: f.max || 300, value: f.value || "", step: f.step || null, min: f.min || null });
        if (f.type === "select" || f.type === "textarea") input.value = f.value || (f.type === "select" && f.options && f.options[0] ? f.options[0][0] : "");
        if (f.type === "checkbox") { input.checked = !!f.checked; return { f, input, node: el("label", { class: "ta-check" }, [input, f.label]) }; }
        return { f, input, node: el("label", { class: "ta-field" }, [f.label, input, f.hint ? el("span", { class: "muted", style: "font-weight:400", text: f.hint }) : null]) };
      });
      const err = el("p", { class: "t-error", hidden: true, role: "alert" });
      const ok = el("button", { class: `ta-btn${danger ? " danger" : ""}`, type: "button", text: confirmLabel || "Confirmar" });
      const cancel = el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar" });
      let answer = null;
      const m = openModal(title, el("div", { class: "t-form" }, [text ? el("p", { class: "muted", text }) : null, ...inputs.map((i) => i.node), err, el("div", { class: "ta-dialog-actions" }, [cancel, ok])]), { onClose: () => resolve(answer) });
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

  // ---------- acceso ----------
  async function loadAccess() {
    const { data: userData } = await client().auth.getUser();
    const uid = userData && userData.user && userData.user.id;
    if (!uid) return false;
    const role = await must(client().from("user_roles").select("is_super_admin,is_revoked").eq("user_id", uid).maybeSingle());
    if (!role || role.is_revoked) return false;
    state.uid = uid;
    state.superAdmin = !!role.is_super_admin;
    state.perms = new Set();
    // También para el superadministrador: el servidor devuelve las claves financieras solo si tiene autorización vigente.
    (await must(client().rpc("admin_current_module_permissions"))).filter((r) => r.allowed).forEach((r) => state.perms.add(r.permission_key));
    state.fin = { superadministrador: state.superAdmin, explicitos: [] };
    try { const f = await must(client().rpc("tienda_mis_permisos_financieros")); if (f) state.fin = { superadministrador: !!f.superadministrador, explicitos: f.explicitos || [] }; }
    catch (_) { /* sin la función (base anterior a RC6): ninguna acción financiera nueva */ }
    return true;
  }
  function tabsAllowed() {
    return [
      can("store_articles", "view") && ["articulos", "Artículos"],
      can("store_orders", "view") && ["ordenes", "Órdenes"],
      (can("store_vendors", "view") || can("store_vendors", "manage")) && ["vendedores", "Vendedores"],
      (can("store_finance", "view") || can("store_finance", "contributions") || can("store_finance", "prepare") || can("store_finance", "settle")) && ["finanzas", "Aportes y reportes"],
      (can("store_orders", "view") || can("store_finance", "view")) && ["avisos", "Avisos"],
      (can("store_settings", "params") || can("store_settings", "recipients")) && ["config", "Configuración"],
    ].filter(Boolean);
  }
  async function loadShared() {
    state.config = (await must(client().from("tienda_config").select("*").maybeSingle())) || {};
    state.categorias = (await must(client().from("tienda_categorias").select("*").order("orden").order("nombre"))) || [];
    await loadVendedores();
  }
  async function loadVendedores() {
    state.vendedores = [];
    if (!(can("store_articles", "view") || can("store_vendors", "view") || can("store_vendors", "manage"))) return;
    try { state.vendedores = (await must(client().rpc("tienda_vendedores_opciones"))) || []; } catch (_) { state.vendedores = []; }
  }
  const vendedorNombre = (id) => { const v = state.vendedores.find((x) => x.id === id); return v ? v.nombre : ""; };
  function showTabs() {
    const tabs = tabsAllowed();
    const nav = $("tabs"); nav.replaceChildren();
    tabs.forEach(([key, label]) => nav.appendChild(el("button", { class: "ta-tab", type: "button", role: "tab", "aria-selected": String(state.tab === key), text: label, onclick: () => selectTab(key) })));
  }
  function selectTab(key) { state.tab = key; showTabs(); const render = { articulos: renderArticulos, ordenes: renderOrdenes, vendedores: renderVendedores, finanzas: renderFinanzas, avisos: renderAvisos, config: renderConfig }[key]; $("panel").replaceChildren(el("p", { class: "muted", text: "Cargando…" })); Promise.resolve().then(render).catch(fail); }

  // ---------- campos reutilizables ----------
  // Turno de pintado: cada render toma un turno; si al terminar ya empezó otro (cambio de pestaña o recarga más reciente), no
  // pinta. Antes, un informe lento que terminaba tras pasar a «Órdenes» sobrescribía esa pestaña con datos de otra (RC6).
  const pintar = (turno, ...nodos) => { if (turno !== state.turno) return false; $("panel").replaceChildren(...nodos); return true; };
  function field(label, input, hint) { return el("label", { class: "ta-field" }, [label, input, hint ? el("span", { class: "muted", style: "font-weight:400", text: hint }) : null]); }
  function pill(text, cls) { return el("span", { class: `pill ${cls || ""}`, text }); }
  const ESTADO_ART = { borrador: ["Borrador", "warn"], publicado: ["Publicado", "ok"], agotado: ["Agotado", "bad"], desactivado: ["Desactivado", ""] };
  const ESTADO_ORD = { recibida: ["Recibida", "info"], en_proceso: ["En proceso", "warn"], completada: ["Completada", "ok"], entregada: ["Entregada", "ok"], cancelada: ["Cancelada", "bad"], expirada: ["Expirada", "bad"] };
  const ESTADO_PAGO = { pendiente: ["Pago pendiente", "warn"], parcial: ["Pago parcial", "warn"], pagado: ["Pagado", "ok"], reembolsado_parcial: ["Reembolso parcial", "warn"], reembolsado: ["Reembolsado", "bad"] };
  // Tiempo restante de una reserva (la fecha la calcula el servidor; aquí solo se presenta).
  function restante(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    if (!(ms > 0)) return "vencida";
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h >= 48 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h ${m} min`;
  }
  const badge = (map, key) => { const [t, c] = map[key] || [key, ""]; return pill(t, c); };

  // ====================================================================================
  // ARTÍCULOS
  // ====================================================================================
  async function renderArticulos() {
    const turno = ++state.turno;
    const rows = await must(client().from("tienda_articulos").select("*, tienda_variantes(id,talla,color,cantidad,reservada), tienda_imagenes(id,url,orden,principal)").order("created_at", { ascending: false }));
    state.articulos = rows || [];
    const q = el("input", { type: "search", class: "grow", placeholder: "Buscar por nombre o SKU…", "aria-label": "Buscar artículos" });
    const est = el("select", { "aria-label": "Estado" }, [el("option", { value: "", text: "Todos los estados" }), ...Object.entries(ESTADO_ART).map(([k, [t]]) => el("option", { value: k, text: t }))]);
    const list = el("div", { class: "ta-list" });
    const draw = () => {
      const text = q.value.trim().toLowerCase();
      list.replaceChildren();
      const items = state.articulos.filter((a) => (!est.value || a.estado === est.value) && (!text || a.nombre.toLowerCase().includes(text) || a.sku.toLowerCase().includes(text)));
      if (!items.length) list.appendChild(el("div", { class: "t-empty" }, [el("h2", { text: state.articulos.length ? "Sin resultados" : "Aún no hay artículos" }), el("p", { text: state.articulos.length ? "Cambia los filtros." : "Crea el primero con «Nuevo artículo»." })]));
      items.forEach((a) => {
        const imgs = (a.tienda_imagenes || []).slice().sort((x, y) => Number(y.principal) - Number(x.principal) || x.orden - y.orden);
        const stock = (a.tienda_variantes || []).reduce((s, v) => s + v.cantidad, 0); const reserved = (a.tienda_variantes || []).reduce((s, v) => s + v.reservada, 0);
        const acts = [];
        if (can("store_articles", "edit") || can("store_articles", "view")) acts.push(el("button", { class: "ta-btn small ghost", type: "button", text: can("store_articles", "edit") ? "Editar" : "Ver", onclick: () => openArticleEditor(a) }));
        if (can("store_articles", "publish") && ["borrador", "publicado", "agotado"].includes(a.estado)) {
          const live = a.estado !== "borrador";
          acts.push(el("button", { class: "ta-btn small soft", type: "button", text: live ? "Retirar" : "Publicar", onclick: () => run(() => setArticleState(a, live ? "borrador" : "publicado")) }));
        }
        if (can("store_articles", "delete") && a.estado !== "desactivado") acts.push(el("button", { class: "ta-btn small ghost", type: "button", text: "Desactivar", onclick: () => run(() => setArticleState(a, "desactivado", true)) }));
        if (can("store_articles", "delete") && a.estado === "desactivado") acts.push(el("button", { class: "ta-btn small ghost", type: "button", text: "Reactivar", onclick: () => run(() => setArticleState(a, "borrador")) }));
        list.appendChild(el("div", { class: "ta-row" }, [
          imgs[0] ? el("img", { class: "thumb", src: imgs[0].url, alt: "" }) : el("div", { class: "thumb" }),
          el("div", {}, [el("h3", { text: a.nombre }), el("small", { text: `${a.sku} · ${money(a.precio)} · aporte ${Number(a.aporte_pct)}% · ${a.vendedor_id ? (vendedorNombre(a.vendedor_id) || "vendedor asignado") : "sin vendedor"}` }),
            el("small", { text: `Existencias ${stock}${reserved ? ` (${reserved} reservadas)` : ""} · ${imgs.length} ${imgs.length === 1 ? "imagen" : "imágenes"}` }), badge(ESTADO_ART, a.estado)]),
          el("div", { class: "acts" }, acts),
        ]));
      });
    };
    q.addEventListener("input", draw); est.addEventListener("change", draw);
    // §8: artículos anteriores a RC6 sin vendedor → revisión y asignación con motivo (no se publican sin vendedor activo).
    const sinVendedor = state.articulos.filter((a) => !a.vendedor_id).length;
    const aviso = sinVendedor ? el("div", { class: "ta-bar ta-alert", role: "status" }, [el("span", { text: `${sinVendedor} ${sinVendedor === 1 ? "artículo no tiene" : "artículos no tienen"} vendedor asignado: no pueden publicarse hasta asignarlo.` }),
      can("store_articles", "edit") ? el("button", { class: "ta-btn small soft", type: "button", text: "Revisar y asignar", onclick: () => run(openSinVendedor) }) : null]) : null;
    pintar(turno, aviso || "", el("div", { class: "ta-bar" }, [q, est, can("store_articles", "create") ? el("button", { class: "ta-btn", type: "button", text: "Nuevo artículo", onclick: () => openArticleEditor(null) }) : null]), list);
    draw();
  }

  async function openSinVendedor() {
    const rows = await must(client().rpc("tienda_articulos_sin_vendedor"));
    const activos = state.vendedores.filter((v) => v.activo);
    const list = el("div", { class: "ta-list" });
    if (!rows.length) list.appendChild(el("p", { class: "muted", text: "Todos los artículos tienen vendedor." }));
    let dlg;
    rows.forEach((a) => list.appendChild(el("div", { class: "ta-row" }, [el("div", {}), el("div", {}, [el("h3", { text: a.nombre }), el("small", { text: `${a.sku} · ${(ESTADO_ART[a.estado] || [a.estado])[0]} · ${a.ventas} ${Number(a.ventas) === 1 ? "venta" : "ventas"} registradas` })]),
      el("div", { class: "acts" }, [el("button", { class: "ta-btn small", type: "button", text: "Asignar", disabled: !activos.length, onclick: () => run(async () => {
        const r = await ask({ title: `Asignar vendedor · ${a.nombre}`, text: "La asignación queda auditada. Las ventas anteriores conservan su registro histórico.", confirmLabel: "Asignar",
          fields: [{ key: "v", label: "Vendedor", type: "select", options: activos.map((v) => [v.id, `${v.nombre} (${v.codigo})`]) }, { key: "motivo", label: "Motivo", type: "textarea", required: true }] });
        if (!r) return;
        await must(client().rpc("tienda_asignar_vendedor_articulo", { p_articulo: a.id, p_vendedor: r.v, p_motivo: r.motivo }));
        dlg.close(); await renderArticulos(); toast("Vendedor asignado");
      }) })])])));
    dlg = openModal("Artículos sin vendedor", el("div", {}, [activos.length ? null : el("p", { class: "t-error", text: "No hay vendedores activos: crea o activa uno en la pestaña Vendedores." }), list]), { wide: true });
  }

  async function setArticleState(a, estado, confirmFirst) {
    if (confirmFirst) {
      const r = await ask({ title: "Desactivar artículo", text: `«${a.nombre}» dejará de mostrarse en la tienda. Las órdenes anteriores se conservan.`, confirmLabel: "Desactivar", danger: true });
      if (!r) return;
    }
    await must(client().from("tienda_articulos").update({ estado }).eq("id", a.id));
    await renderArticulos(); toast("Artículo actualizado");
  }

  function openArticleEditor(article) {
    const isNew = !article;
    const readOnly = !isNew && !can("store_articles", "edit");
    const a = article || { id: (crypto.randomUUID ? crypto.randomUUID() : null), estado: "borrador", itbis_pct: state.config.itbis_pct_default ?? 18, descuento_pct: 0, aporte_pct: 10, usa_variantes: false, tienda_variantes: [], tienda_imagenes: [] };
    const model = {
      variantes: (a.tienda_variantes || []).map((v) => ({ ...v })),
      imagenes: (a.tienda_imagenes || []).slice().sort((x, y) => x.orden - y.orden).map((i) => ({ ...i })),
      usa: !!a.usa_variantes,
    };
    if (!model.variantes.length) model.variantes.push({ id: null, talla: "", color: "", cantidad: 0, reservada: 0 });
    const f = {
      nombre: el("input", { type: "text", maxlength: "160", value: a.nombre || "" }), sku: el("input", { type: "text", maxlength: "60", value: a.sku || "" }),
      descripcion: el("textarea", { maxlength: "4000", rows: "4" }), categoria: el("select", {}, [el("option", { value: "", text: "Selecciona…" }), ...state.categorias.filter((c) => c.activa || c.id === a.categoria_id).map((c) => el("option", { value: c.id, text: c.nombre }))]),
      precio: el("input", { type: "number", min: "0", step: "0.01", inputmode: "decimal", value: a.precio ?? "" }), descuento: el("input", { type: "number", min: "0", max: "100", step: "0.01", value: a.descuento_pct ?? 0 }),
      itbis: el("input", { type: "number", min: "0", max: "100", step: "0.01", value: a.itbis_pct ?? 18 }), aporte: el("input", { type: "number", min: "0.01", max: "100", step: "0.01", value: a.aporte_pct ?? "" }),
      vendedor: el("select", {}, [el("option", { value: "", text: "Selecciona…" }), ...state.vendedores.filter((v) => v.activo || v.id === a.vendedor_id).map((v) => el("option", { value: v.id, text: `${v.nombre} (${v.codigo})${v.activo ? "" : " · inactivo"}` }))]),
    };
    f.vendedor.value = a.vendedor_id || "";
    f.descripcion.value = a.descripcion || ""; f.categoria.value = a.categoria_id || "";
    const usa = el("input", { type: "checkbox" }); usa.checked = model.usa;
    const varBox = el("div", {}); const imgBox = el("div", {}); const err = el("p", { class: "t-error", role: "alert", hidden: true });

    function drawVariants() {
      varBox.replaceChildren();
      if (!model.usa) {
        const v = model.variantes[0];
        const qty = el("input", { type: "number", min: "0", step: "1", value: v.cantidad, oninput: (e) => { v.cantidad = e.target.value; } });
        varBox.appendChild(el("div", { class: "ta-grid2" }, [field("Cantidad disponible", qty), v.reservada ? el("p", { class: "muted", text: `${v.reservada} reservadas por órdenes sin pagar.` }) : null]));
        return;
      }
      model.variantes.forEach((v, i) => {
        varBox.appendChild(el("div", { class: "ta-var" }, [
          field("Talla", el("input", { type: "text", maxlength: "30", value: v.talla, oninput: (e) => { v.talla = e.target.value; } })),
          field("Color", el("input", { type: "text", maxlength: "40", value: v.color, oninput: (e) => { v.color = e.target.value; } })),
          field("Cantidad", el("input", { type: "number", min: "0", step: "1", value: v.cantidad, oninput: (e) => { v.cantidad = e.target.value; } })),
          el("span", { class: "muted", text: v.reservada ? `${v.reservada} reserv.` : "" }),
          el("button", { class: "ta-btn small ghost", type: "button", "aria-label": "Quitar variante", text: "×", disabled: model.variantes.length <= 1 || v.reservada > 0, onclick: () => { model.variantes.splice(i, 1); drawVariants(); } }),
        ]));
      });
      varBox.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "+ Agregar variante", onclick: () => { model.variantes.push({ id: null, talla: "", color: "", cantidad: 0, reservada: 0 }); drawVariants(); } }));
    }
    usa.addEventListener("change", () => {
      model.usa = usa.checked;
      if (!model.usa) { const first = model.variantes[0]; first.talla = ""; first.color = ""; model.variantes = [first, ...model.variantes.slice(1).filter((v) => v.id && v.reservada > 0)]; }
      drawVariants();
    });

    function drawImages() {
      imgBox.replaceChildren();
      const grid = el("div", { class: "ta-img-list" });
      model.imagenes.forEach((im, i) => {
        grid.appendChild(el("div", { class: `ta-img${im.principal ? " main" : ""}` }, [
          el("img", { src: im.preview || im.url, alt: `Imagen ${i + 1}` }), im.principal ? el("span", { class: "star", text: "Principal" }) : null,
          readOnly ? null : el("div", { class: "tools" }, [
            el("button", { type: "button", "aria-label": "Hacer principal", title: "Principal", text: "★", onclick: () => { model.imagenes.forEach((x) => { x.principal = x === im; }); drawImages(); } }),
            el("button", { type: "button", "aria-label": "Mover antes", text: "←", disabled: i === 0, onclick: () => { model.imagenes.splice(i - 1, 0, model.imagenes.splice(i, 1)[0]); drawImages(); } }),
            el("button", { type: "button", "aria-label": "Mover después", text: "→", disabled: i === model.imagenes.length - 1, onclick: () => { model.imagenes.splice(i + 1, 0, model.imagenes.splice(i, 1)[0]); drawImages(); } }),
            el("button", { type: "button", "aria-label": "Eliminar imagen", text: "🗑", onclick: () => { model.imagenes.splice(i, 1); if (model.imagenes.length && !model.imagenes.some((x) => x.principal)) model.imagenes[0].principal = true; drawImages(); } })]),
        ]));
      });
      imgBox.appendChild(grid);
      imgBox.appendChild(el("p", { class: "muted", text: `${model.imagenes.length} de 10 imágenes. Se necesita al menos 1 para publicar.` }));
      if (!readOnly) {
        const file = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp", multiple: true, class: "sr-only", id: "imgFiles", onchange: (e) => {
          const files = Array.from(e.target.files || []); e.target.value = ""; const problems = [];
          files.forEach((fl) => {
            if (!/^image\/(jpeg|png|webp)$/.test(fl.type)) return problems.push(`«${fl.name}»: solo se admiten JPG, PNG o WebP.`);
            if (fl.size > 10 * 1024 * 1024) return problems.push(`«${fl.name}»: supera los 10 MB.`);
            if (model.imagenes.length >= 10) return problems.push("Máximo 10 imágenes por artículo.");
            model.imagenes.push({ id: null, file: fl, preview: URL.createObjectURL(fl), principal: !model.imagenes.length });
          });
          drawImages(); if (problems.length) { err.textContent = [...new Set(problems)].join(" "); err.hidden = false; }
        } });
        imgBox.appendChild(el("label", { class: "ta-btn small soft", for: "imgFiles", style: "display:inline-flex;align-items:center;cursor:pointer" }, ["+ Agregar imágenes"]));
        imgBox.appendChild(file);
      }
    }

    const save = el("button", { class: "ta-btn", type: "button", text: isNew ? "Crear artículo" : "Guardar cambios" });
    const dlg = openModal(isNew ? "Nuevo artículo" : (readOnly ? "Artículo" : "Editar artículo"), el("div", { class: "t-form" }, [
      el("div", { class: "ta-grid2" }, [field("Nombre", f.nombre), field("Código SKU (único)", f.sku)]),
      field("Descripción", f.descripcion), el("div", { class: "ta-grid2" }, [field("Categoría", f.categoria), field("Vendedor", f.vendedor, "Obligatorio para publicar: cada artículo pertenece a un vendedor activo.")]),
      el("div", { class: "ta-grid2" }, [field(`Precio unitario (${(state.config && state.config.moneda) || "DOP"}, sin ITBIS)`, f.precio), field("Descuento (%)", f.descuento), field("ITBIS (%)", f.itbis), field("Aporte a la comunidad (%) — obligatorio", f.aporte, "Mayor que 0 y hasta 100.")]),
      el("h3", { text: "Imágenes" }), imgBox,
      el("h3", { text: "Inventario" }), el("label", { class: "ta-check" }, [usa, "Tiene tallas o colores (el inventario se lleva por combinación)"]), varBox,
      !isNew ? el("p", { class: "muted" }, ["Estado: ", badge(ESTADO_ART, a.estado), " (se cambia con Publicar/Retirar/Desactivar en la lista)."]) : el("p", { class: "muted", text: "Se guarda como borrador. Publícalo desde la lista cuando esté listo." }),
      err, readOnly ? null : el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar", onclick: () => dlg.close() }), save]),
    ]), { wide: true });
    if (readOnly) dlg.overlay.querySelectorAll("input,select,textarea").forEach((n) => { n.disabled = true; });
    drawVariants(); drawImages();

    save.addEventListener("click", () => run(async () => {
      err.hidden = true;
      const problems = validateArticle(f, model);
      if (problems.length) { err.textContent = problems.join(" "); err.hidden = false; return; }
      save.disabled = true; save.textContent = "Guardando…";
      try { await persistArticle(a, isNew, f, model); dlg.close(); await renderArticulos(); toast(isNew ? "Artículo creado" : "Cambios guardados"); }
      catch (e) { err.textContent = e.message; err.hidden = false; save.disabled = false; save.textContent = isNew ? "Crear artículo" : "Guardar cambios"; }
    }));
  }

  function validateArticle(f, model) {
    const p = []; const num = (v) => (v === "" ? NaN : Number(v));
    if (!f.nombre.value.trim()) p.push("El nombre es obligatorio.");
    if (!f.descripcion.value.trim()) p.push("La descripción es obligatoria.");
    if (!f.sku.value.trim()) p.push("El SKU es obligatorio.");
    if (!f.categoria.value) p.push("Elige una categoría.");
    if (!f.vendedor.value) p.push("Elige el vendedor del artículo.");
    if (!(num(f.precio.value) >= 0)) p.push("El precio debe ser un número igual o mayor que 0.");
    const d = num(f.descuento.value), i = num(f.itbis.value), ap = num(f.aporte.value);
    if (!(d >= 0 && d <= 100)) p.push("El descuento debe estar entre 0 y 100.");
    if (!(i >= 0 && i <= 100)) p.push("El ITBIS debe estar entre 0 y 100.");
    if (!(ap > 0 && ap <= 100)) p.push("El aporte debe ser mayor que 0 y no exceder 100.");
    const seen = new Set();
    model.variantes.forEach((v) => {
      const q = Number(v.cantidad); if (!Number.isInteger(q) || q < 0) p.push("Las cantidades deben ser enteros de 0 o más.");
      if (model.usa && !v.talla.trim() && !v.color.trim()) p.push("Cada variante necesita talla o color.");
      const key = `${v.talla.trim().toLowerCase()}|${v.color.trim().toLowerCase()}`; if (seen.has(key)) p.push("Hay variantes repetidas (misma talla y color)."); seen.add(key);
      if (v.reservada > q) p.push("No puedes bajar la cantidad por debajo de lo reservado.");
    });
    if (model.imagenes.length > 10) p.push("Máximo 10 imágenes.");
    return [...new Set(p)];
  }

  // Archivos de Storage: solo se tocan los de la carpeta tienda/ del bucket de imágenes y siempre "a mejor esfuerzo".
  const storagePath = (url) => { const m = String(url || "").match(/\/object\/public\/mcp930-images\/(tienda\/.+)$/); return m ? decodeURIComponent(m[1]) : null; };
  async function removeStorageFiles(urls) {
    const paths = urls.map(storagePath).filter(Boolean); if (!paths.length) return;
    try { await client().storage.from("mcp930-images").remove(paths); } catch (e) { console.warn("No se pudieron borrar archivos huérfanos", e); }
  }

  async function persistArticle(a, isNew, f, model) {
    const subidas = [], guardadas = new Set();
    try { await persistArticleSteps(a, isNew, f, model, subidas, guardadas); }
    catch (e) {
      // Si algo falla, las imágenes ya subidas que no llegaron a la base de datos quedarían huérfanas: se borran.
      await removeStorageFiles(subidas.filter((u) => !guardadas.has(u)));
      throw e;
    }
    // Con todo guardado, las imágenes que la persona quitó también dejan de ocupar espacio.
    const keepAfter = new Set(model.imagenes.filter((i) => i.id).map((i) => i.id));
    await removeStorageFiles((a.tienda_imagenes || []).filter((old) => !keepAfter.has(old.id)).map((old) => old.url));
  }

  async function persistArticleSteps(a, isNew, f, model, subidas, guardadas) {
    const c = client();
    // 1) Subir imágenes nuevas (optimizadas para móvil por el helper existente).
    for (const im of model.imagenes) { if (im.file) { im.url = await S.uploadImageToSupabaseBucket(im.file, "mcp930-images", "tienda"); subidas.push(im.url); } }
    const fields = { sku: f.sku.value.trim(), nombre: f.nombre.value.trim(), descripcion: f.descripcion.value.trim(), categoria_id: f.categoria.value,
      precio: Number(f.precio.value), descuento_pct: Number(f.descuento.value), itbis_pct: Number(f.itbis.value), aporte_pct: Number(f.aporte.value), usa_variantes: model.usa,
      vendedor_id: f.vendedor.value || null };
    // 2) Artículo.
    if (isNew) await must(c.from("tienda_articulos").insert({ id: a.id, ...fields, estado: "borrador" }));
    else await must(c.from("tienda_articulos").update(fields).eq("id", a.id));
    // 3) Variantes: borrar las quitadas, actualizar las existentes e insertar las nuevas.
    const keep = new Set(model.variantes.filter((v) => v.id).map((v) => v.id));
    for (const old of a.tienda_variantes || []) if (!keep.has(old.id)) await must(c.from("tienda_variantes").delete().eq("id", old.id));
    for (const v of model.variantes) {
      const row = { talla: model.usa ? v.talla.trim() : "", color: model.usa ? v.color.trim() : "", cantidad: Number(v.cantidad) };
      if (v.id) await must(c.from("tienda_variantes").update(row).eq("id", v.id));
      else await must(c.from("tienda_variantes").insert({ articulo_id: a.id, ...row }));
    }
    // 4) Imágenes: quitar, insertar, reordenar y fijar la principal.
    const keepImg = new Set(model.imagenes.filter((i) => i.id).map((i) => i.id));
    for (const old of a.tienda_imagenes || []) if (!keepImg.has(old.id)) await must(c.from("tienda_imagenes").delete().eq("id", old.id));
    await must(c.from("tienda_imagenes").update({ principal: false }).eq("articulo_id", a.id));
    for (let i = 0; i < model.imagenes.length; i++) {
      const im = model.imagenes[i]; const row = { orden: i, principal: !!im.principal };
      if (im.id) await must(c.from("tienda_imagenes").update(row).eq("id", im.id));
      else { await must(c.from("tienda_imagenes").insert({ articulo_id: a.id, url: im.url, ...row })); guardadas.add(im.url); }
    }
  }

  // ====================================================================================
  // ÓRDENES
  // ====================================================================================
  async function renderOrdenes() {
    const turno = ++state.turno;
    const q = el("input", { type: "search", class: "grow", placeholder: "Buscar por número, nombre o teléfono…", "aria-label": "Buscar órdenes" });
    const est = el("select", { "aria-label": "Estado" }, [el("option", { value: "", text: "Todos los estados" }), ...Object.entries(ESTADO_ORD).map(([k, [t]]) => el("option", { value: k, text: t }))]);
    const pago = el("select", { "aria-label": "Pago" }, [el("option", { value: "", text: "Todos los pagos" }), ...Object.entries(ESTADO_PAGO).map(([k, [t]]) => el("option", { value: k, text: t }))]);
    const desde = el("input", { type: "date", "aria-label": "Desde" }), hasta = el("input", { type: "date", "aria-label": "Hasta" });
    const list = el("div", { class: "ta-list" });
    const load = async () => {
      let query = client().from("tienda_ordenes").select("id,numero,nombre,apellido,telefono,whatsapp,email,estado,estado_pago,total,aporte_total,created_at,reserva_vence_at,expirada_at,tienda_orden_lineas(nombre,cantidad),tienda_orden_vendedores(vendedor_nombre)").order("created_at", { ascending: false }).limit(200);
      if (desde.value) query = query.gte("created_at", new Date(`${desde.value}T00:00:00`).toISOString());
      if (hasta.value) query = query.lte("created_at", new Date(`${hasta.value}T23:59:59.999`).toISOString());
      if (est.value) query = query.eq("estado", est.value);
      if (pago.value) query = query.eq("estado_pago", pago.value);
      const text = q.value.trim().replace(/[%,()]/g, "");
      if (text) query = query.or(`numero.ilike.%${text}%,nombre.ilike.%${text}%,apellido.ilike.%${text}%,telefono.ilike.%${text}%`);
      const rows = await must(query);
      list.replaceChildren();
      if (!rows.length) list.appendChild(el("div", { class: "t-empty" }, [el("h2", { text: "Sin órdenes" }), el("p", { text: "No hay órdenes con esos filtros." })]));
      rows.forEach((o) => list.appendChild(el("div", { class: "ta-row" }, [
        el("div", { class: "thumb", style: "display:grid;place-items:center;font-weight:700", text: "#" }),
        el("div", {}, [el("h3", { text: o.numero }), el("small", { text: `${o.nombre} ${o.apellido} · ${o.telefono}${o.whatsapp ? " · WhatsApp" : ""}${o.email ? ` · ${o.email}` : ""}` }), el("small", { text: (o.tienda_orden_lineas || []).map((l) => `${l.cantidad}× ${l.nombre}`).join(", ") }),
          (o.tienda_orden_vendedores || []).length ? el("small", { text: `${(o.tienda_orden_vendedores || []).length > 1 ? `${o.tienda_orden_vendedores.length} vendedores: ` : "Vendedor: "}${o.tienda_orden_vendedores.map((x) => x.vendedor_nombre || "sin asignar").join(", ")}` }) : null, el("small", { text: `${fmtDate(o.created_at)} · ${money(o.total)} · aporte ${money(o.aporte_total)}` }),
          o.estado_pago === "pendiente" && ["recibida", "en_proceso"].includes(o.estado) && o.reserva_vence_at ? el("small", { class: "reserva", text: `Reserva vence ${fmtDate(o.reserva_vence_at)} · restan ${restante(o.reserva_vence_at)}` }) : null,
          o.estado === "expirada" && o.expirada_at ? el("small", { class: "reserva", text: `Expiró ${fmtDate(o.expirada_at)} · inventario liberado` }) : null,
          el("span", {}, [badge(ESTADO_ORD, o.estado), " ", badge(ESTADO_PAGO, o.estado_pago)])]),
        el("div", { class: "acts" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Ver detalle", onclick: () => run(() => openOrder(o.id, load)) })]),
      ])));
    };
    let timer; q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => run(load), 300); });
    est.addEventListener("change", () => run(load)); pago.addEventListener("change", () => run(load)); desde.addEventListener("change", () => run(load)); hasta.addEventListener("change", () => run(load));
    const resumen = el("div", { class: "ta-bar reservas-resumen", "aria-live": "polite" });
    const loadResumen = async () => {
      const r = await must(client().rpc("tienda_reservas_resumen", { p_alerta_horas: 24 }));
      resumen.replaceChildren(pill(`Reservas activas: ${r.activas}`, "info"), pill(`Por vencer (24 h): ${r.proximas}`, r.proximas ? "warn" : ""), pill(`Vencidas sin liberar: ${r.vencidas_sin_liberar}`, r.vencidas_sin_liberar ? "bad" : ""), pill(`Expiradas: ${r.expiradas}`, ""), el("small", { class: "muted", text: `Plazo de reserva: ${r.reserva_horas} h` }));
    };
    const loadAll = async () => { await Promise.all([load(), loadResumen()]); };
    pintar(turno, resumen, el("div", { class: "ta-bar" }, [q, est, pago, field("Desde", desde), field("Hasta", hasta)]), list);
    await loadAll();
  }

  const digits = (s) => String(s || "").replace(/\D/g, "");

  async function openOrder(id, onChange) {
    const o = await must(client().rpc("tienda_orden_admin", { p_orden: id }));
    const notifs = await must(client().from("tienda_notificaciones").select("*").eq("orden_id", id).order("created_at"));
    const ops = o.operaciones || [];
    const c = o.comprador || {};
    const waUrl = c.whatsapp ? T.whatsappUrl(c.nombre, o.numero, c.telefono) : null;
    const contact = el("div", { class: "ta-contact" }, [
      el("p", {}, [`${c.nombre} ${c.apellido} · ${c.telefono}`, c.whatsapp ? " · tiene WhatsApp" : ""]),
      c.email ? el("p", {}, [el("a", { href: `mailto:${c.email}?subject=${encodeURIComponent(`Tu orden ${o.numero}`)}`, text: c.email })]) : el("p", { class: "muted", text: "No indicó correo." }),
      waUrl ? el("a", { class: "ta-btn small", href: waUrl, target: "_blank", rel: "noopener noreferrer", text: "Contactar por WhatsApp" }) : (c.whatsapp ? el("p", { class: "muted", text: "El teléfono no tiene un formato válido para WhatsApp." }) : null)]);
    const sums = el("p", { class: "muted", text: `Subtotal ${money(o.subtotal)} · Descuentos ${money(o.descuento_total)} · ITBIS ${money(o.itbis_total)} · Total ${money(o.total)} · Aporte ${money(o.aporte_total)}` });
    const actions = el("div", { class: "ta-dialog-actions", style: "flex-wrap:wrap" });
    let dlg;
    // F-RC4-2: el aviso sale cuando la lista ya está recargada; antes, un clic durante la recarga se descartaba sin respuesta.
    const after = async () => { dlg.close(); await onChange(); toast("Orden actualizada"); procesarAvisos(); };
    const reservaViva = o.estado_pago === "pendiente" && ["recibida", "en_proceso"].includes(o.estado);
    const button = (box, label, fn, cls) => box.appendChild(el("button", { class: `ta-btn small ${cls || "soft"}`, type: "button", text: label, onclick: () => run(async () => { const done = await fn(); if (done !== false) await after(); }) }));
    const act = (label, fn, cls) => button(actions, label, fn, cls);
    const call = (fn, args) => must(client().rpc(fn, args));
    const lineTable = (lineas, conAporte) => el("div", { style: "overflow-x:auto" }, [el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, ["Artículo", "Cant.", "P. unit.", "Desc.", "ITBIS", "Total", conAporte ? "Aporte" : null].filter(Boolean).map((h) => el("th", { text: h })))]),
      el("tbody", {}, lineas.map((l) => el("tr", {}, [
        el("td", { text: `${l.nombre}${l.talla ? ` · ${l.talla}` : ""}${l.color ? ` · ${l.color}` : ""}${Number(l.reemb_total) > 0 ? ` · reembolsado ${money(l.reemb_total)}${l.cantidad_reembolsada ? ` (${l.cantidad_reembolsada} u.)` : ""}` : ""}` }),
        el("td", { text: String(l.cantidad) }), el("td", { text: money(l.precio_unitario) }),
        el("td", { text: money(l.descuento) }), el("td", { text: money(l.itbis) }), el("td", { text: money(l.total) }), conAporte ? el("td", { text: money(l.aporte) }) : null])))])]);

    let body;
    if (!ops.length) {
      // Compatibilidad (base sin operaciones): acciones sobre la orden completa, como en RC5.
      const open = !["cancelada", "expirada"].includes(o.estado) && o.estado_pago !== "reembolsado";
      if (can("store_orders", "status") && o.estado === "recibida" && open) act("Marcar en proceso", () => call("tienda_cambiar_estado", { p_orden: id, p_estado: "en_proceso" }));
      if (can("store_orders", "confirm_payment") && o.estado_pago === "pendiente" && open) act("Confirmar pago", async () => {
        const r = await ask({ title: "Confirmar pago", text: `Se confirma que recibiste ${money(o.total)} de la orden ${o.numero}. El inventario reservado queda descontado.`, confirmLabel: "Confirmar pago", fields: [{ key: "ref", label: "Referencia del pago (opcional)", max: 200 }] });
        if (!r) return false; await call("tienda_confirmar_pago", { p_orden: id, p_referencia: r.ref || null });
      }, "");
      if (can("store_orders", "status") && ["recibida", "en_proceso"].includes(o.estado) && o.estado_pago === "pagado") act("Marcar completada", () => call("tienda_cambiar_estado", { p_orden: id, p_estado: "completada" }));
      if (can("store_orders", "deliver") && o.estado_pago === "pagado" && ["recibida", "en_proceso", "completada"].includes(o.estado)) act("Marcar entregada", async () => {
        const r = await ask({ title: "Marcar entregada", text: `La orden ${o.numero} pasará a «Entregada».`, confirmLabel: "Entregada" }); if (!r) return false; await call("tienda_entregar_orden", { p_orden: id });
      });
      if (can("store_orders", "cancel") && !["cancelada", "expirada"].includes(o.estado) && o.estado_pago === "pendiente") act("Cancelar orden", async () => {
        const r = await ask({ title: "Cancelar orden", text: "Se liberan las existencias reservadas. No se puede deshacer.", confirmLabel: "Cancelar orden", danger: true, fields: [{ key: "motivo", label: "Motivo", type: "textarea", required: true }] });
        if (!r) return false; await call("tienda_cancelar_orden", { p_orden: id, p_motivo: r.motivo });
      }, "danger");
      if (finCan("refund") && o.estado_pago === "pagado") act("Reembolsar", async () => {
        const r = await ask({ title: "Reembolsar orden", text: "Reembolso total de lo pagado. Si su aporte ya se liquidó, queda un crédito a favor del vendedor.", confirmLabel: "Reembolsar", danger: true,
          fields: [{ key: "nota", label: "Nota del reembolso", type: "textarea", required: true }, { key: "reponer", type: "checkbox", label: "Devolver los artículos al inventario" }] });
        if (!r) return false; await call("tienda_reembolsar_orden", { p_orden: id, p_nota: r.nota, p_reponer_inventario: !!r.reponer });
      }, "danger");
      body = el("div", {}, [lineTable(o.lineas || [], true)]);
    } else {
      // RC6 (DR-47): cada vendedor es una operación con pago, entrega, cancelación y reembolso propios.
      const justs = await justificantesDe("reembolso_id", ops.flatMap((s) => (s.reembolsos || []).map((r) => r.id)));
      body = el("div", {}, ops.map((s) => opCard(o, s, (o.lineas || []).filter((l) => l.orden_vendedor_id === s.id), justs, { button, call, lineTable })));
    }
    if (can("store_orders", "status") && reservaViva && o.reserva_vence_at && new Date(o.reserva_vence_at) > new Date()) act("Prorrogar reserva", async () => {
      const nueva = (h) => fmtDate(new Date(new Date(o.reserva_vence_at).getTime() + h * 3600000).toISOString());
      const r = await ask({ title: "Prorrogar reserva", text: `Orden ${o.numero} · creada ${fmtDate(o.fecha)} · vence ${fmtDate(o.reserva_vence_at)} (restan ${restante(o.reserva_vence_at)}). La prórroga se suma al vencimiento actual (24 h → nuevo vencimiento ${nueva(24)}).`, confirmLabel: "Prorrogar",
        fields: [{ key: "horas", label: "Horas a añadir (1 a 720)", type: "number", required: true, value: "24" }, { key: "motivo", label: "Motivo de la prórroga", type: "textarea", required: true }] });
      if (!r) return false; await call("tienda_prorrogar_reserva", { p_orden: id, p_horas: Number(r.horas), p_motivo: r.motivo });
    });
    act("Descargar PDF", async () => { await T.downloadOrderPdf(o, state.config, { interno: true }); return false; }, "ghost");

    const nBox = el("div", {}, [el("h3", { text: "Notificaciones" }), notifs.length ? el("ul", { class: "muted" }, notifs.map((n) => el("li", { text: `${n.tipo === "comprador" ? "Comprador" : n.tipo === "vendedor" ? `Vendedor (${EVENTO[n.evento] || n.evento})` : "Administración"} · ${n.destinatario || "sin correo"} · ${{ pendiente: "pendiente", enviando: "enviando", enviada: "aceptada por Brevo", omitida: "omitida (contacto manual)", fallida: "fallida" }[n.estado]}${n.ultimo_error ? ` (${n.ultimo_error})` : ""}` }))) : el("p", { class: "muted", text: "Sin notificaciones registradas." }),
      // DR-30: «aceptada» no es «entregada». La entrega se confirma en los registros de Brevo (procedimiento operativo).
      notifs.some((n) => n.estado === "enviada") ? el("p", { class: "muted", text: "«Aceptada por Brevo» no confirma la entrega: compruébala en los registros de Brevo (Transactional → Logs)." }) : null]);
    if (can("store_orders", "status") && notifs.some((n) => n.estado === "fallida")) {
      nBox.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Reintentar envío", onclick: () => run(async () => {
        await must(client().rpc("tienda_reintentar_notificaciones", { p_orden: id }));
        const { data: sess } = await client().auth.getSession();
        const res = await fetch(`${S.SUPABASE_URL}/functions/v1/send-store-notifications`, { method: "POST", headers: { "Content-Type": "application/json", apikey: S.SUPABASE_ANON_KEY, Authorization: `Bearer ${sess.session.access_token}` }, body: JSON.stringify({ orden_id: id }) });
        if (!res.ok) throw new Error("No se pudo reenviar. Verifica la configuración de correo.");
        dlg.close(); await openOrder(id, onChange); toast("Reintento solicitado");
      }) }));
    }
    const reservaBox = (reservaViva && o.reserva_vence_at) || o.estado === "expirada" || (o.prorrogas || []).length ? el("div", { class: "ta-contact" }, [
      el("h3", { text: "Reserva de inventario" }),
      reservaViva && o.reserva_vence_at ? el("p", { text: `Creada ${fmtDate(o.fecha)} · vence ${fmtDate(o.reserva_vence_at)} · tiempo restante: ${restante(o.reserva_vence_at)}` }) : null,
      o.estado === "expirada" ? el("p", { text: `La reserva expiró el ${fmtDate(o.expirada_at)} y el inventario fue liberado. Si el comprador sigue interesado, debe generar una orden nueva.` }) : null,
      ...(o.prorrogas || []).map((p) => el("p", { class: "muted", text: `Prórroga ${fmtDate(p.fecha)}: ${fmtDate(p.anterior)} → ${fmtDate(p.nueva)} · ${p.motivo}` }))]) : null;
    dlg = openModal(`Orden ${o.numero}`, el("div", {}, [el("p", {}, [badge(ESTADO_ORD, o.estado), " ", badge(ESTADO_PAGO, o.estado_pago), ` · ${fmtDate(o.fecha)}`, ops.length > 1 ? ` · ${ops.length} vendedores` : ""]), contact, reservaBox,
      o.observaciones ? el("p", { class: "muted", text: `Observaciones: ${o.observaciones}` }) : null, body, sums, actions, nBox]), { wide: true });
  }

  // Una operación (vendedor) del pedido: estado, importes, aporte, liquidación, reembolsos y sus acciones.
  function opCard(o, s, lineas, justs, { button, call, lineTable }) {
    const acts = el("div", { class: "ta-dialog-actions", style: "flex-wrap:wrap;justify-content:flex-start" });
    const btn = (label, fn, cls) => button(acts, label, fn, cls);
    const viva = !["cancelada", "expirada"].includes(s.estado);
    const pagada = ["pagado", "reembolsado_parcial"].includes(s.estado_pago);
    const nombre = s.vendedor_nombre || "Sin vendedor (pedido anterior a RC6)";
    if (can("store_orders", "status") && s.estado === "recibida" && viva && s.estado_pago !== "reembolsado") btn("Marcar en proceso", () => call("tienda_op_cambiar_estado", { p_operacion: s.id, p_estado: "en_proceso" }));
    if (can("store_orders", "confirm_payment") && s.estado_pago === "pendiente" && viva) btn("Confirmar pago", async () => {
      const r = await ask({ title: "Confirmar pago", text: `Se confirma que ${nombre} recibió ${money(s.total)} (operación ${s.referencia}). El inventario reservado de esta operación queda descontado.`, confirmLabel: "Confirmar pago", fields: [{ key: "ref", label: "Referencia del pago (opcional)", max: 200 }] });
      if (!r) return false; await call("tienda_op_confirmar_pago", { p_operacion: s.id, p_referencia: r.ref || null });
    }, "");
    if (can("store_orders", "status") && ["recibida", "en_proceso"].includes(s.estado) && pagada) btn("Marcar completada", () => call("tienda_op_cambiar_estado", { p_operacion: s.id, p_estado: "completada" }));
    if (can("store_orders", "deliver") && pagada && ["recibida", "en_proceso", "completada"].includes(s.estado)) btn("Marcar entregada", async () => {
      const r = await ask({ title: "Marcar entregada", text: `La operación ${s.referencia} (${nombre}) pasará a «Entregada». Desde ese momento su aporte es exigible.`, confirmLabel: "Entregada" }); if (!r) return false;
      await call("tienda_op_entregar", { p_operacion: s.id });
    });
    if (can("store_orders", "cancel") && viva && s.estado_pago === "pendiente") btn("Cancelar operación", async () => {
      const r = await ask({ title: "Cancelar operación", text: `Se liberan las existencias reservadas de ${nombre}. Las demás operaciones del pedido no cambian. No se puede deshacer.`, confirmLabel: "Cancelar operación", danger: true, fields: [{ key: "motivo", label: "Motivo", type: "textarea", required: true }] });
      if (!r) return false; await call("tienda_op_cancelar", { p_operacion: s.id, p_motivo: r.motivo });
    }, "danger");
    if (finCan("refund") && pagada) btn("Reembolsar", () => openRefund(s, lineas), "danger");
    if (can("store_vendors", "manage") && s.legado && !s.vendedor_id && state.vendedores.length) btn("Asignar vendedor", async () => {
      const r = await ask({ title: `Asignar vendedor · ${s.referencia}`, text: "Pedido anterior a RC6: la clasificación es manual, queda auditada y no cambia importes.", confirmLabel: "Asignar",
        fields: [{ key: "v", label: "Vendedor", type: "select", options: state.vendedores.map((v) => [v.id, `${v.nombre} (${v.codigo})`]) }, { key: "motivo", label: "Motivo (mínimo 10 caracteres)", type: "textarea", required: true }] });
      if (!r) return false; await call("tienda_clasificar_operacion", { p_operacion: s.id, p_vendedor: r.v, p_motivo: r.motivo });
    });
    const liq = s.liquidacion ? `Liquidación ${s.liquidacion.numero} (${lbl(ESTADO_LIQ)(s.liquidacion.estado)})` : (s.liquidada_rc5 ? "Aporte entregado con el sistema anterior (RC5)" : "");
    // DEC-4: contacto MANUAL con el vendedor por WhatsApp (enlace wa.me, sin API ni envíos automáticos). Mensaje mínimo, sin importes.
    const telV = digits(s.vendedor_contacto && s.vendedor_contacto.telefono);
    const waV = telV.length >= 10 ? `https://wa.me/${telV}?text=${encodeURIComponent(`Hola, te escribimos de Mujeres con Propósito sobre la operación ${s.referencia} de la Tienda Solidaria.`)}` : null;
    if (waV) acts.appendChild(el("a", { class: "ta-btn small ghost", href: waV, target: "_blank", rel: "noopener noreferrer", text: "WhatsApp al vendedor" }));
    if (s.vendedor_contacto && !s.vendedor_contacto.tiene_email && s.vendedor_id) acts.appendChild(el("span", { class: "muted", text: "Este vendedor no tiene correo: no recibe avisos automáticos." }));
    const reembolsos = (s.reembolsos || []).map((r) => {
      const js = justs.filter((j) => j.reembolso_id === r.id);
      const box = el("li", {}, [`${r.fecha} · ${money(r.total)} · aporte ${money(r.aporte)}${r.aporte_ya_liquidado ? " (ya liquidado → crédito a favor del vendedor)" : ""} · ${r.motivo}`,
        ` · ${EJECUCION[r.estado_ejecucion] || (r.ejecutado_at ? "declarado ejecutado" : "pendiente de ejecutar por el vendedor")}${r.ejecutado_at ? ` (${r.ejecutado_referencia || "sin referencia"})` : ""}`, r.excepcional ? " · intervención excepcional (RC6)" : "",
        ...js.map((j) => el("button", { class: "ta-btn small ghost", type: "button", text: `Ver ${j.nombre_archivo}`, onclick: () => run(() => verJustificante(j.id)) }))]);
      // Como el resto de acciones de la operación: cierra el detalle, recarga y avisa (el detalle reabierto muestra el cambio).
      if (finCan("refund") && !r.ejecutado_at) button(box, "Marcar ejecutado", async () => {
        const x = await ask({ title: "Declarar reembolso ejecutado", text: "Registra la DECLARACIÓN de que el vendedor devolvió el dinero al comprador. El sistema no puede comprobar la transferencia: adjunta el justificante.", confirmLabel: "Registrar declaración", fields: [{ key: "ref", label: "Referencia del pago del reembolso", required: true, max: 300 }, ...excFields("refund")] });
        if (!x) return false; await call("tienda_reembolso_ejecutado", { p_reembolso: r.id, p_referencia: x.ref, p_excepcion: excArg(x) });
      });
      if (finCan("refund")) button(box, "Adjuntar justificante", () => subirJustificante("reembolso", r.id, "refund"));
      return box;
    });
    return el("section", { class: "ta-op", "aria-label": `Operación ${s.referencia}` }, [
      el("h3", { class: "ta-h" }, [nombre, el("small", { class: "muted", text: ` · ${s.referencia}` })]),
      el("p", {}, [badge(ESTADO_ORD, s.estado), " ", badge(ESTADO_PAGO, s.estado_pago), s.pago_referencia ? el("small", { class: "muted", text: ` · ref. ${s.pago_referencia}` }) : null]),
      lineTable(lineas, true),
      el("p", { class: "muted", text: `Total ${money(s.total)} · Aporte ${money(s.aporte)} · Exigible ${money(s.exigible || 0)}${liq ? ` · ${liq}` : ""}` }),
      reembolsos.length ? el("div", {}, [el("strong", { text: "Reembolsos" }), el("ul", { class: "muted" }, reembolsos)]) : null,
      acts]);
  }

  // Reembolso de una operación: total o por líneas (unidades o importe), con tratamiento de inventario (DR-46).
  function openRefund(s, lineas) {
    return new Promise((resolve) => {
      const TRAT = [["sin_devolucion", "Sin devolución de artículos"], ["devolucion_reponer", "Devuelto: reponer al inventario"], ["defectuoso", "Devuelto defectuoso (no se repone)"],
        ...(s.estado === "entregada" ? [] : [["cancelacion_previa", "Cancelación antes de la entrega (se repone)"]])];
      const opts = (list) => list.map(([v, t]) => el("option", { value: v, text: t }));
      const modo = el("select", { "aria-label": "Tipo de reembolso" }, opts([["lineas", "Por líneas (unidades o importe)"], ["total", "Total de lo pendiente de la operación"]]));
      const tratTotal = el("select", { "aria-label": "Inventario" }, opts(TRAT));
      const filas = lineas.map((l) => {
        const libres = l.cantidad - (l.cantidad_reembolsada || 0); const pendiente = Number(l.total) - Number(l.reemb_total || 0);
        const tipo = el("select", { "aria-label": `Reembolso de ${l.nombre}` }, opts([["", "No reembolsar"], ...(libres > 0 ? [["unidades", "Unidades"]] : []), ...(pendiente > 0 ? [["importe", "Importe"]] : [])]));
        const valor = el("input", { type: "number", min: "0", step: "1", "aria-label": `Cantidad o importe de ${l.nombre}`, disabled: true });
        const trat = el("select", { "aria-label": `Inventario de ${l.nombre}` }, opts(TRAT));
        tipo.addEventListener("change", () => { valor.disabled = !tipo.value; valor.step = tipo.value === "importe" ? "0.01" : "1"; valor.value = ""; });
        return { l, tipo, valor, trat, node: el("tr", {}, [el("td", { text: `${l.nombre}${l.talla ? ` · ${l.talla}` : ""}${l.color ? ` · ${l.color}` : ""}` }),
          el("td", { text: `${libres} de ${l.cantidad} u. · ${money(pendiente)} pendiente` }), el("td", {}, [tipo]), el("td", {}, [valor]), el("td", {}, [trat])]) };
      });
      const tabla = el("div", { style: "overflow-x:auto" }, [el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, ["Línea", "Disponible", "Reembolso", "Cantidad / importe", "Inventario"].map((h) => el("th", { text: h })))]), el("tbody", {}, filas.map((f) => f.node))])]);
      const totalBox = el("div", { hidden: true }, [field("Inventario", tratTotal)]);
      modo.addEventListener("change", () => { tabla.hidden = modo.value !== "lineas"; totalBox.hidden = modo.value !== "total"; });
      const motivo = el("textarea", { rows: "2", maxlength: "500" }); const ref = el("input", { type: "text", maxlength: "300" });
      const fecha = el("input", { type: "date", value: new Date().toISOString().slice(0, 10) });
      const exc = excFields("refund").length ? el("textarea", { rows: "2", maxlength: "500" }) : null;
      const err = el("p", { class: "t-error", role: "alert", hidden: true });
      const ok = el("button", { class: "ta-btn danger", type: "button", text: "Registrar reembolso" });
      const cancel = el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar" });
      const m = openModal(`Reembolso · ${s.referencia}`, el("div", { class: "t-form" }, [
        el("p", { class: "muted", text: "El importe se calcula en el servidor (fracción acumulada, 2 decimales). Si el aporte de la operación ya se liquidó, el ajuste queda como crédito a favor del vendedor y se compensa en sus próximas liquidaciones." }),
        field("Tipo", modo), tabla, totalBox, field("Motivo (mínimo 5 caracteres)", motivo), el("div", { class: "ta-grid2" }, [field("Referencia (opcional)", ref), field("Fecha del reembolso", fecha)]),
        exc ? field("Motivo de la intervención excepcional (superadministrador, mínimo 15 caracteres; queda auditado)", exc) : null,
        err, el("div", { class: "ta-dialog-actions" }, [cancel, ok])]), { wide: true, onClose: () => resolve(hecho) });
      let hecho = false;
      cancel.addEventListener("click", () => m.close());
      // Guardia propia: el diálogo se abre dentro de run() (ocupado mientras espera), así que aquí no puede usarse run().
      let enviando = false;
      ok.addEventListener("click", async () => {
        if (enviando) return; enviando = true; ok.disabled = true;
        try { await enviar(); } finally { enviando = false; ok.disabled = false; }
      });
      const enviar = async () => {
        err.hidden = true;
        const base = { p_operacion: s.id, p_motivo: motivo.value.trim(), p_referencia: ref.value.trim() || null, p_fecha: fecha.value || null, p_excepcion: exc ? exc.value.trim() : null };
        const problema = (t) => { err.textContent = t; err.hidden = false; };
        if (base.p_motivo.length < 5) return problema("Indica el motivo del reembolso (mínimo 5 caracteres).");
        try {
          if (modo.value === "total") await must(client().rpc("tienda_reembolsar_total", { ...base, p_tratamiento: tratTotal.value }));
          else {
            const p_lineas = filas.filter((f) => f.tipo.value).map((f) => {
              const v = Number(f.valor.value);
              return f.tipo.value === "unidades" ? { linea_id: f.l.id, cantidad: v, tratamiento: f.trat.value } : { linea_id: f.l.id, importe: v, tratamiento: f.trat.value };
            });
            if (!p_lineas.length) return problema("Elige al menos una línea a reembolsar.");
            if (p_lineas.some((x) => !((x.cantidad ?? x.importe) > 0))) return problema("Indica una cantidad o un importe mayor que 0 en cada línea elegida.");
            await must(client().rpc("tienda_reembolsar", { ...base, p_lineas }));
          }
        } catch (e) { return problema(e.message); }
        hecho = true; m.close();
      };
    });
  }

  // ---------- justificantes privados (DR-48): bucket privado, URL firmada de corta duración, todo auditado ----------
  async function justificantesDe(columna, ids) {
    if (!ids.length || !(can("store_finance", "receipts") || can("store_finance", "settle") || can("store_finance", "refund"))) return [];
    try { return (await must(client().from("tienda_justificantes").select("id,conciliacion_id,reembolso_id,nombre_archivo,mime,tamano,created_at").in(columna, ids))) || []; } catch (_) { return []; }
  }
  async function subirJustificante(tipo, padre, accion) {
    const r = await ask({ title: "Adjuntar justificante", text: "PDF, JPG, PNG o WebP de hasta 10 MB. Se guarda en almacenamiento privado; no se puede reemplazar ni borrar.", confirmLabel: "Adjuntar",
      fields: [{ key: "file", label: "Archivo", type: "file", accept: "application/pdf,image/jpeg,image/png,image/webp", required: true }, ...excFields(accion)],
      validate: (v) => (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(v.file.type) ? "Tipo de archivo no admitido (PDF, JPG, PNG o WebP)." : v.file.size > 10 * 1024 * 1024 ? "El archivo supera 10 MB." : v.file.size <= 0 ? "El archivo está vacío." : "") });
    if (!r) return false;
    const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[r.file.type];
    const uuid = crypto.randomUUID ? crypto.randomUUID() : "00000000-0000-4000-8000-000000000000".replace(/0/g, () => Math.floor(Math.random() * 16).toString(16));
    const ruta = `${{ conciliacion: "conciliaciones", reembolso: "reembolsos", regularizacion: "regularizaciones" }[tipo]}/${padre}/${uuid}.${ext}`;
    const { error } = await client().storage.from("tienda-justificantes").upload(ruta, r.file, { contentType: r.file.type, upsert: false });
    if (error) throw new Error(`No se pudo subir el archivo: ${error.message}`);
    await must(client().rpc("tienda_justificante_registrar", { p_tipo: tipo, p_padre: padre, p_ruta: ruta, p_nombre: r.file.name, p_excepcion: excArg(r) }));
    return true;
  }
  async function verJustificante(id) {
    const ruta = await must(client().rpc("tienda_justificante_acceso", { p_justificante: id }));
    const { data, error } = await client().storage.from("tienda-justificantes").createSignedUrl(ruta, 60);
    if (error || !data) throw new Error("No se pudo abrir el justificante.");
    const a = el("a", { href: data.signedUrl, target: "_blank", rel: "noopener noreferrer" }); document.body.appendChild(a); a.click(); a.remove();
  }

  // ====================================================================================
  // FINANZAS
  // ====================================================================================
  const finState = { desde: "", hasta: "", estado: "", pago: "", categoria: "", vendedor: "", tipo: "pedidos", liqVendedor: "" };
  function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("No se pudo cargar la librería de Excel.")); document.head.appendChild(s); }); }
  const stat = (label, value, hint) => el("div", { class: "ta-stat", title: hint || null }, [el("span", { text: label }), el("strong", { text: value })]);

  async function renderFinanzas() {
    const turno = ++state.turno;
    if (!pintar(turno)) return;
    const canView = can("store_finance", "view");
    const wrap = el("div", {});
    if (canView) {
      const inp = (key, type) => { const i = el("input", { type, value: finState[key] }); i.addEventListener("change", () => { finState[key] = i.value; }); return i; };
      const sel = (key, opts) => { const s = el("select", {}, opts.map(([v, t]) => el("option", { value: v, text: t }))); s.value = finState[key]; s.addEventListener("change", () => { finState[key] = s.value; }); return s; };
      const apply = el("button", { class: "ta-btn small", type: "button", text: "Aplicar", onclick: () => run(() => renderFinanzas()) });
      wrap.appendChild(el("div", { class: "ta-bar" }, [field("Desde", inp("desde", "date")), field("Hasta", inp("hasta", "date")),
        field("Estado", sel("estado", [["", "Todos"], ...Object.entries(ESTADO_ORD).map(([k, [t]]) => [k, t])])), field("Pago", sel("pago", [["", "Todos"], ...Object.entries(ESTADO_PAGO).map(([k, [t]]) => [k, t])])),
        field("Categoría", sel("categoria", [["", "Todas"], ...state.categorias.map((x) => [x.id, x.nombre])])),
        state.vendedores.length ? field("Vendedor", sel("vendedor", [["", "Todos"], ...state.vendedores.map((v) => [v.id, v.nombre])])) : null, apply]));
      const args = { p_desde: finState.desde || null, p_hasta: finState.hasta || null, p_estado: finState.estado || null, p_pago: finState.pago || null, p_articulo: null, p_categoria: finState.categoria || null, p_vendedor: finState.vendedor || null };
      const d = await must(client().rpc("tienda_dashboard", args)); const ap = d.aportes || {}; const op = d.operaciones || {};
      // RC8-01: los importes históricos conservan su moneda; si hubo un cambio de moneda, se avisa para no sumar monedas distintas.
      try {
        const mon = await must(client().rpc("tienda_monedas_resumen"));
        if ((mon.historicas || []).length > 1) wrap.appendChild(el("p", { class: "t-error", role: "note", text: `Hay pedidos en varias monedas (${mon.historicas.map((h) => `${h.moneda}: ${h.pedidos}`).join(", ")}). La tienda opera ahora en ${mon.activa}; filtra por fechas para no sumar importes de monedas distintas.` }));
      } catch (_) { /* sin permiso de consulta de moneda: sin aviso */ }
      const n = (v) => money(v || 0);
      wrap.appendChild(el("div", { class: "ta-cards" }, [
        stat("Órdenes", String(d.ordenes.total)), stat("Recibidas", String(d.ordenes.recibidas)), stat("En proceso", String(d.ordenes.en_proceso)), stat("Completadas", String(d.ordenes.completadas)), stat("Entregadas", String(d.ordenes.entregadas)), stat("Canceladas", String(d.ordenes.canceladas)),
        op.total !== undefined ? stat("Operaciones (por vendedor)", String(op.total)) : null, op.pagadas_sin_entregar !== undefined ? stat("Pagadas sin entregar", String(op.pagadas_sin_entregar)) : null,
        stat("Ventas pagadas", n(d.ventas_pagadas)), stat("Ventas pendientes de pago", n(d.ventas_pendientes_pago)), d.reembolsos !== undefined ? stat("Reembolsos", n(d.reembolsos)) : null, stat("Descuentos", n(d.total_descuentos)), stat("ITBIS", n(d.total_itbis))]));
      wrap.appendChild(el("h3", { text: "Aportes a la comunidad" }));
      // Ciclo del aporte (DR-45): estimado (sin pagar) → devengado (pagado) → exigible (pagado y entregado) → en liquidación → liquidado.
      wrap.appendChild(el("div", { class: "ta-cards" }, [
        stat("Aporte estimado (sin pagar)", n(ap.estimado)),
        ap.devengado !== undefined ? stat("Devengado (pagado, sin entregar)", n(ap.devengado), "Aún no exigible: falta la entrega.") : stat("Aporte confirmado (pagado)", n(ap.confirmado)),
        ap.exigible !== undefined ? stat("Exigible (pagado y entregado)", n(ap.exigible)) : null,
        ap.pendiente_liquidacion !== undefined ? stat("Pendiente de liquidar", n(ap.pendiente_liquidacion)) : stat("Aporte pendiente de entregar", n(ap.pendiente_entrega)),
        ap.en_liquidacion !== undefined ? stat("En liquidación (preparada)", n(ap.en_liquidacion)) : null,
        ap.liquidado !== undefined ? stat("Liquidado", n(ap.liquidado)) : stat("Aporte entregado", n(ap.entregado)),
        ap.liquidado_rc5 ? stat("Entregado con el sistema anterior", n(ap.liquidado_rc5)) : null,
        ap.sin_vendedor ? stat("Exigible sin vendedor asignado", n(ap.sin_vendedor), "Pedidos anteriores a RC6: asigna el vendedor desde el detalle del pedido.") : null,
        ap.saldo_favor_vendedores !== undefined ? stat("Saldo a favor de vendedores", n(ap.saldo_favor_vendedores), "Créditos por reembolsos de aportes ya liquidados; se compensan en sus próximas liquidaciones.") : stat("Ajustes por reembolso", n(ap.ajustes_por_reembolso)),
        ap.recibido !== undefined ? stat("Recibido (DOP)", n(ap.recibido)) : null,
        ap.diferencias_conciliacion ? stat("Diferencias de conciliación", n(ap.diferencias_conciliacion)) : null]));
      // Informes por tipo (DR-50).
      const tipoSel = el("select", { "aria-label": "Tipo de informe" }, Object.entries(INFORMES).map(([k, x]) => el("option", { value: k, text: x.titulo })));
      tipoSel.value = finState.tipo; tipoSel.addEventListener("change", () => { finState.tipo = tipoSel.value; run(() => renderFinanzas()); });
      const rows = await must(client().rpc("tienda_reporte", { ...args, p_para_exportar: false, p_tipo: finState.tipo }));
      const exp = el("div", { class: "ta-bar" }, [field("Informe", tipoSel)]);
      if (can("store_finance", "export")) {
        exp.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Exportar Excel", onclick: () => run(() => exportReport(args, "xlsx")) }));
        exp.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Exportar PDF", onclick: () => run(() => exportReport(args, "pdf")) }));
      }
      wrap.appendChild(el("h3", { text: INFORMES[finState.tipo].titulo })); wrap.appendChild(exp);
      wrap.appendChild(el("div", { style: "overflow-x:auto" }, [reportTable(finState.tipo, rows || [])]));
    }
    if (can("store_finance", "contributions") || canView || can("store_finance", "prepare") || can("store_finance", "settle")) wrap.appendChild(await settlementsBlock());
    pintar(turno, wrap);
  }

  // ---------- informes ----------
  const TIPO_APORTE = { estimado: "Estimado", confirmado: "Confirmado", entregado: "Entregado", "sin aporte": "Sin aporte" };
  const ESTADO_APORTE = { estimado: "Estimado", devengado: "Devengado", exigible: "Exigible", en_liquidacion: "En liquidación", liquidado: "Liquidado", liquidado_rc5: "Liquidado (anterior)", sin_aporte: "Sin aporte", "sin aporte": "Sin aporte", mixto: "Mixto" };
  // RC7 (DEC-2/DEC-3): ciclo de aprobación. «Borrador» no se guarda: es la selección previa a preparar.
  const ESTADO_LIQ = { preparada: ["Pendiente de validación", "warn"], devuelta: ["Devuelta para corrección", "bad"], validada: ["Validada · sin cobros", "info"],
    conciliada_parcial: ["Parcialmente conciliada", "warn"], confirmada: ["Conciliada y cerrada", "ok"], descartada: ["Descartada", ""] };
  const ESTADO_COBRO = { registrada: ["Pendiente de validación", "warn"], validada: ["Validado", "ok"], rechazada: ["Rechazado", "bad"], anulada: ["Anulado", ""] };
  const TIPO_REG = { diferencia: "Regularización de diferencia", credito_aplicado: "Aplicar crédito a favor del vendedor", exceso_devolucion: "Exceso devuelto al vendedor", exceso_credito: "Exceso como crédito a favor del vendedor" };
  const ESTADO_REG = { propuesta: ["Pendiente de aprobación", "warn"], aprobada: ["Aprobada", "ok"], rechazada: ["Rechazada", "bad"], anulada: ["Retirada", ""] };
  // DEC-4 / §14: el sistema no verifica transferencias externas; «ejecutado» es siempre una declaración.
  const EJECUCION = { pendiente_ejecucion: "pendiente de ejecutar por el vendedor", declarado_ejecutado_sin_evidencia: "declarado ejecutado, sin justificante (no verificado)",
    declarado_ejecutado_con_evidencia: "declarado ejecutado con justificante (no verificado por el sistema)" };
  const EVENTO = { orden_nueva: "Pedido nuevo", pedido_nuevo: "Pedido nuevo", pago_registrado: "Pago registrado", cancelacion: "Cancelación", expiracion: "Reserva vencida", prorroga: "Prórroga",
    reembolso: "Reembolso", liquidacion_validada: "Liquidación validada", aporte_recibido: "Aporte recibido", liquidacion_cerrada: "Liquidación cerrada", ajuste: "Ajuste" };
  const TIPO_AJUSTE = { reduccion_exigible: "Reducción del exigible", credito_vendedor: "Crédito a favor del vendedor" };
  // Columnas: [clave, título, tipo]. Tipos: t texto, m importe, d fecha, f fecha y hora, n número, b sí/no, x tasa, y función de etiqueta.
  const lbl = (map) => (v) => (Array.isArray(map[v]) ? map[v][0] : map[v]) || v;
  const INFORMES = {
    // RC7: sin teléfono del comprador (minimización: no se muestra en el informe y el servidor lo excluye de las exportaciones).
    pedidos: { titulo: "Pedidos", cols: [["numero", "Pedido", "t"], ["fecha", "Fecha", "f"], ["comprador", "Comprador", "t"], ["estado", "Estado", lbl(ESTADO_ORD)], ["estado_pago", "Pago", lbl(ESTADO_PAGO)],
      ["operaciones", "Vendedores", "n"], ["subtotal", "Subtotal", "m"], ["descuento", "Desc.", "m"], ["itbis", "ITBIS", "m"], ["total", "Total", "m"], ["reembolsado", "Reembolsado", "m"], ["aporte", "Aporte", "m"], ["aporte_tipo", "Tipo", lbl(TIPO_APORTE)], ["estado_aporte", "Estado del aporte", lbl(ESTADO_APORTE)]] },
    operaciones: { titulo: "Operaciones por vendedor", cols: [["referencia", "Operación", "t"], ["pedido", "Pedido", "t"], ["fecha", "Fecha", "f"], ["vendedor", "Vendedor", "t"], ["estado", "Estado", lbl(ESTADO_ORD)], ["estado_pago", "Pago", lbl(ESTADO_PAGO)],
      ["entregada_at", "Entregada", "f"], ["total", "Total", "m"], ["reembolsado", "Reembolsado", "m"], ["aporte", "Aporte", "m"], ["aporte_vivo", "Aporte vigente", "m"], ["estado_aporte", "Estado del aporte", lbl(ESTADO_APORTE)], ["liquidacion", "Liquidación", "t"]] },
    lineas: { titulo: "Líneas vendidas", cols: [["pedido", "Pedido", "t"], ["fecha", "Fecha", "f"], ["operacion", "Operación", "t"], ["vendedor", "Vendedor", "t"], ["sku", "SKU", "t"], ["articulo", "Artículo", "t"], ["categoria", "Categoría", "t"],
      ["cantidad", "Cant.", "n"], ["precio_unitario", "P. unit.", "m"], ["descuento", "Desc.", "m"], ["itbis", "ITBIS", "m"], ["total", "Total", "m"], ["aporte_pct", "Aporte %", "n"], ["aporte", "Aporte", "m"],
      ["cantidad_reembolsada", "Cant. reemb.", "n"], ["reembolsado", "Reembolsado", "m"], ["aporte_reembolsado", "Aporte reemb.", "m"], ["estado_aporte", "Estado del aporte", lbl(ESTADO_APORTE)]] },
    articulos: { titulo: "Por artículo", cols: [["sku", "SKU", "t"], ["articulo", "Artículo", "t"], ["vendedor", "Vendedor", "t"], ["unidades", "Unidades", "n"], ["unidades_reembolsadas", "Reembolsadas", "n"], ["venta_neta", "Venta neta", "m"], ["itbis", "ITBIS", "m"], ["total_pagado", "Total pagado", "m"], ["reembolsado", "Reembolsado", "m"], ["aporte", "Aporte", "m"]] },
    vendedores: { titulo: "Por vendedor (saldos)", cols: [["codigo", "Código", "t"], ["vendedor", "Vendedor", "t"], ["activo", "Activo", "b"], ["operaciones", "Operaciones", "n"], ["ventas_pagadas", "Ventas pagadas", "m"], ["reembolsos", "Reembolsos", "m"], ["aporte_exigible", "Aporte exigible", "m"],
      ["pendiente_liquidacion", "Pendiente de liquidar", "m"], ["liquidaciones_abiertas", "Liquidaciones abiertas", "n"], ["liquidado_neto", "Liquidado (neto)", "m"], ["recibido", "Recibido y validado", "m"], ["en_validacion", "Cobros en validación", "m"],
      ["saldo_pendiente", "Saldo pendiente", "m"], ["exceso_pendiente", "Exceso sin tratar", "m"], ["saldo_favor_vendedor", "Saldo a favor del vendedor", "m"]] },
    reembolsos: { titulo: "Reembolsos", cols: [["fecha", "Fecha", "d"], ["operacion", "Operación", "t"], ["vendedor", "Vendedor", "t"], ["tipo", "Tipo", "t"], ["motivo", "Motivo", "t"], ["referencia", "Referencia", "t"], ["total", "Total", "m"], ["itbis", "ITBIS", "m"], ["aporte", "Aporte", "m"],
      ["aporte_ya_liquidado", "Aporte ya liquidado", "b"], ["estado_ejecucion", "Ejecución (declarada)", lbl(EJECUCION)], ["excepcional", "Excepcional (RC6)", "b"]] },
    ajustes: { titulo: "Ajustes por vendedor", cols: [["fecha", "Fecha", "f"], ["vendedor", "Vendedor", "t"], ["operacion", "Operación", "t"], ["tipo", "Tipo", lbl(TIPO_AJUSTE)], ["importe", "Importe", "m"], ["aplicado", "Compensado", "m"], ["saldo", "Saldo", "m"], ["motivo", "Motivo", "t"]] },
    liquidaciones: { titulo: "Liquidaciones", cols: [["numero", "Número", "t"], ["vendedor", "Vendedor", "t"], ["estado", "Estado", lbl(ESTADO_LIQ)], ["periodo_desde", "Desde", "d"], ["periodo_hasta", "Hasta", "d"], ["preparada_at", "Preparada", "f"], ["fecha_confirmacion", "Confirmada", "d"],
      ["operaciones", "Operaciones", "n"], ["aporte_bruto", "Bruto", "m"], ["ajustes_aplicados", "Ajustes", "m"], ["aporte_neto", "Neto (esperado)", "m"], ["cobros_validados", "Cobros validados", "n"], ["recibido_dop", "Recibido y validado (DOP)", "m"],
      ["regularizado", "Regularizado", "m"], ["saldo_pendiente", "Saldo pendiente", "m"], ["exceso", "Exceso", "m"], ["exceso_pendiente", "Exceso sin tratar", "m"], ["diferencia", "Diferencia", "m"],
      ["preparada_por", "Preparó", "t"], ["validada_por", "Validó", "t"], ["confirmada_por", "Cerró", "t"], ["doble_validacion", "Doble validación", "b"], ["excepcional", "Excepcional (RC6)", "b"]] },
    conciliaciones: { titulo: "Conciliaciones", cols: [["fecha", "Fecha", "d"], ["liquidacion", "Liquidación", "t"], ["vendedor", "Vendedor", "t"], ["metodo", "Método", "t"], ["referencia_bancaria", "Referencia", "t"], ["moneda", "Moneda", "t"], ["importe_bruto", "Bruto", "n2"], ["comision", "Comisión", "n2"],
      ["comision_moneda", "Moneda comisión", "t"], ["importe_neto", "Neto", "n2"], ["tipo_cambio", "Tipo de cambio", "x"], ["equivalente_dop", "Equivalente DOP", "m"], ["comision_dop", "Comisión DOP", "m"], ["diferencia_cambio_dop", "Dif. cambio DOP", "m"], ["estado", "Estado", lbl(ESTADO_COBRO)], ["registrado_por", "Registró", "t"], ["validado_por", "Validó", "t"], ["justificantes", "Justificantes", "n"]] },
    regularizaciones: { titulo: "Regularizaciones", cols: [["fecha", "Fecha", "f"], ["liquidacion", "Liquidación", "t"], ["vendedor", "Vendedor", "t"], ["tipo", "Tipo", lbl(TIPO_REG)], ["importe", "Importe", "m"], ["motivo", "Motivo", "t"],
      ["estado", "Estado", lbl(ESTADO_REG)], ["propuesta_por", "Propuso", "t"], ["resuelta_por", "Resolvió", "t"], ["resuelta_at", "Resuelta", "f"], ["justificantes", "Justificantes", "n"]] },
  };
  const fmtCol = (kind, v) => {
    if (v === null || v === undefined || v === "") return "";
    if (typeof kind === "function") return kind(v);
    if (kind === "m") return money(v);
    if (kind === "n2") return Number(v).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (kind === "x") return Number(v).toLocaleString("es-DO", { maximumFractionDigits: 6 });
    if (kind === "f") return fmtDate(v);
    if (kind === "d") return String(v).slice(0, 10);
    if (kind === "b") return v ? "Sí" : "No";
    return String(v);
  };
  function reportTable(tipo, rows) {
    const cols = INFORMES[tipo].cols.filter((c) => !c[3]);
    return el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, cols.map((c) => el("th", { text: c[1] })))]),
      el("tbody", {}, rows.length ? rows.map((r) => el("tr", {}, cols.map(([k, , kind]) => el("td", { text: fmtCol(kind, r[k]) }))))
        : [el("tr", {}, [el("td", { colspan: String(cols.length), text: "Sin datos para estos filtros." })])])]);
  }
  /** Inyección de fórmulas (§24): un texto que empieza por = + - @ (o tabulador/retorno) se exporta precedido de un apóstrofo,
   *  para que Excel/LibreOffice lo traten siempre como texto y nunca lo evalúen. Los importes se exportan como números. */
  function celdaSegura(v) { const t = v == null ? "" : String(v); return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; }

  async function exportReport(args, kind) {
    // Pide de nuevo los datos como «exportación»: el servidor exige el permiso store_finance.export y lo audita.
    const tipo = finState.tipo; const def = INFORMES[tipo];
    const rows = await must(client().rpc("tienda_reporte", { ...args, p_para_exportar: true, p_tipo: tipo })) || [];
    const head = def.cols.map((c) => c[1]);
    const numeric = (kind) => ["m", "n", "n2", "x"].includes(kind);
    const body = rows.map((r) => def.cols.map(([k, , kind]) => (numeric(kind) ? (r[k] == null ? null : Number(r[k])) : celdaSegura(fmtCol(kind, r[k])))));
    const stamp = new Date().toISOString().slice(0, 10);
    const nombre = tipo === "pedidos" ? `tienda-solidaria-${stamp}` : `tienda-solidaria-${tipo}-${stamp}`;
    if (kind === "xlsx") {
      // Escritor .xlsx local y fijado (write-excel-file 4.1.1, MIT) en lugar de SheetJS desde CDN.
      if (!window.writeXlsxFile) await loadScript("assets/vendor/write-excel-file-4.1.1.min.js");
      const hdr = head.map((h) => ({ value: h, fontWeight: "bold" }));
      const data = [hdr, ...body.map((r) => r.map((v, i) => (numeric(def.cols[i][2]) ? (v == null ? null : { value: v, type: Number }) : { value: v, type: String })))];
      await window.writeXlsxFile(data, { sheet: def.titulo.slice(0, 31), columns: head.map(() => ({ width: 16 })) }).toFile(`${nombre}.xlsx`);
    } else {
      await T.loadPdfLibs(); const { jsPDF } = window.jspdf; const doc = new jsPDF({ orientation: "landscape" });
      doc.setFontSize(14); doc.text(`Tienda Solidaria · ${def.titulo}`, 14, 14); doc.setFontSize(9); doc.text(`Generado ${new Date().toLocaleString("es-DO")}`, 14, 20);
      doc.autoTable({ head: [head], body: body.map((r) => r.map((v, i) => (v == null ? "" : def.cols[i][2] === "m" ? money(v) : numeric(def.cols[i][2]) ? fmtCol(def.cols[i][2], v) : v))), startY: 25, styles: { fontSize: 6.5 }, headStyles: { fillColor: [166, 75, 67] } });
      doc.save(`${nombre}.pdf`);
    }
    toast("Exportación lista");
  }

  // ---------- liquidaciones por vendedor, conciliación y ajustes (DR-45..DR-49) ----------
  async function settlementsBlock() {
    const box = el("div", {}, [el("h3", { text: "Aportes exigibles pendientes de liquidar" }),
      el("p", { class: "muted", text: "Solo son exigibles las operaciones pagadas y entregadas. Cada vendedor se liquida por separado: se prepara, se concilia lo recibido con su justificante y se confirma." })]);
    const pend = await must(client().rpc("tienda_aportes_pendientes"));
    box.appendChild(pend.length ? el("div", { style: "overflow-x:auto" }, [el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, ["Operación", "Fecha", "Comprador", "Total", "Aporte exigible"].map((h) => el("th", { text: h })))]),
      el("tbody", {}, pend.map((r) => el("tr", {}, [r.numero, fmtDate(r.fecha), r.comprador, money(r.total), money(r.aporte)].map((t) => el("td", { text: t })))))])])
      : el("p", { class: "muted", text: "No hay aportes exigibles pendientes de liquidar." }));

    if (finCan("prepare") && state.vendedores.length) {
      const vSel = el("select", { "aria-label": "Vendedor a liquidar" }, [el("option", { value: "", text: "Elige un vendedor…" }), ...state.vendedores.map((v) => el("option", { value: v.id, text: `${v.nombre} (${v.codigo})` }))]);
      vSel.value = finState.liqVendedor;
      const prepBox = el("div", {});
      vSel.addEventListener("change", () => { finState.liqVendedor = vSel.value; run(() => drawPrep()); });
      const drawPrep = async () => {
        prepBox.replaceChildren();
        if (!vSel.value) return;
        const ops = await must(client().rpc("tienda_liquidables", { p_vendedor: vSel.value })) || [];
        if (!ops.length) { prepBox.appendChild(el("p", { class: "muted", text: "Este vendedor no tiene operaciones liquidables (pagadas, entregadas y sin liquidar)." })); return; }
        const checks = ops.map((r) => ({ r, input: el("input", { type: "checkbox", "aria-label": `Incluir ${r.referencia}` }) }));
        const sum = el("strong", { text: money(0) });
        const recompute = () => { sum.textContent = money(checks.filter((c) => c.input.checked).reduce((t, c) => t + Number(c.r.exigible), 0)); };
        checks.forEach((c) => c.input.addEventListener("change", recompute));
        const all = el("input", { type: "checkbox" }); all.addEventListener("change", () => { checks.forEach((c) => { c.input.checked = all.checked; }); recompute(); });
        prepBox.appendChild(el("div", { style: "overflow-x:auto" }, [el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, ["", "Operación", "Pedido", "Entregada", "Total", "Aporte exigible"].map((h) => el("th", { text: h })))]),
          el("tbody", {}, checks.map(({ r, input }) => el("tr", {}, [el("td", {}, [input]), el("td", { text: r.referencia }), el("td", { text: r.pedido }), el("td", { text: fmtDate(r.entregada_at) }), el("td", { text: money(r.total) }), el("td", { text: money(r.exigible) })])))])]));
        prepBox.appendChild(el("div", { class: "ta-bar" }, [el("label", { class: "ta-check" }, [all, "Seleccionar todas"]), el("span", {}, ["Aporte bruto seleccionado: ", sum]),
          el("button", { class: "ta-btn small", type: "button", text: "Preparar liquidación", onclick: () => run(async () => {
            const ids = checks.filter((c) => c.input.checked).map((c) => c.r.id);
            if (!ids.length) throw new Error("Selecciona al menos una operación.");
            const r = await ask({ title: "Preparar liquidación", text: `Se prepara la liquidación de ${ids.length} ${ids.length === 1 ? "operación" : "operaciones"}. Sin compensaciones automáticas: si el vendedor tiene crédito a favor, se aplica después con un ajuste autorizado. Nada se cobra ni se confirma todavía.`, confirmLabel: "Preparar",
              fields: [{ key: "desde", label: "Periodo desde (opcional)", type: "date" }, { key: "hasta", label: "Periodo hasta (opcional)", type: "date" }, { key: "notas", label: "Notas (opcional)", type: "textarea", max: 1000 }, ...excFields("prepare")] });
            if (!r) return;
            await must(client().rpc("tienda_liquidacion_preparar", { p_vendedor: vSel.value, p_operaciones: ids, p_desde: r.desde || null, p_hasta: r.hasta || null, p_notas: r.notas || null, p_excepcion: excArg(r) }));
            await renderFinanzas(); toast("Liquidación preparada: pendiente de validación por otra persona");
          }) })]));
      };
      box.appendChild(el("h3", { text: "Preparar liquidación por vendedor" }));
      box.appendChild(el("div", { class: "ta-bar" }, [field("Vendedor", vSel)])); box.appendChild(prepBox);
      if (vSel.value) await drawPrep();
    }

    // RC7: una sola consulta con saldo, cobros, regularizaciones y responsables (calculados en el servidor).
    const liqs = ((await must(client().rpc("tienda_liquidaciones_admin", { p_vendedor: null, p_incluir_cerradas: true }))) || []).slice(0, 50);
    box.appendChild(el("h3", { text: "Liquidaciones" }));
    box.appendChild(el("p", { class: "muted", text: "Doble validación: quien prepara una liquidación no puede validarla ni cerrarla; quien registra un cobro o propone una regularización no puede validarlos. Solo se cierra sin saldo pendiente ni exceso sin tratar." }));
    box.appendChild(liqs.length ? el("div", { class: "ta-list" }, liqs.map((l) => liqRow(l))) : el("p", { class: "muted", text: "Todavía no hay liquidaciones por vendedor." }));

    const ajs = await must(client().from("tienda_ajustes_vendedor").select("*, tienda_vendedores(nombre_comercial)").order("created_at", { ascending: false }).limit(50)) || [];
    if (ajs.length) {
      box.appendChild(el("h3", { text: "Ajustes por reembolso" }));
      box.appendChild(el("ul", { class: "muted" }, ajs.map((a) => el("li", { text: `${fmtDate(a.created_at)} · ${(a.tienda_vendedores && a.tienda_vendedores.nombre_comercial) || "Sin vendedor"} · ${TIPO_AJUSTE[a.tipo] || a.tipo} · ${money(a.importe)} · ${a.motivo}` }))));
    }
    // Historial anterior (RC5): se conserva sin cambios y solo se consulta.
    const [liq5, aj5] = await Promise.all([must(client().from("tienda_liquidaciones").select("*").order("fecha_entrega", { ascending: false }).limit(50)), must(client().from("tienda_ajustes").select("*").order("created_at", { ascending: false }).limit(50))]);
    if ((liq5 || []).length || (aj5 || []).length) {
      box.appendChild(el("h3", { text: "Historial anterior (antes de liquidar por vendedor)" }));
      if ((liq5 || []).length) box.appendChild(el("ul", { class: "muted" }, liq5.map((l) => el("li", { text: `Entrega ${l.fecha_entrega} · ${money(l.importe_total)}${l.referencia ? ` · ${l.referencia}` : ""}` }))));
      if ((aj5 || []).length) box.appendChild(el("ul", { class: "muted" }, aj5.map((a) => el("li", { text: `Ajuste ${fmtDate(a.created_at)} · ${money(a.importe)} · ${a.motivo}` }))));
    }
    return box;
  }

  function liqRow(l) {
    const s = l.saldo || {};
    const acts = el("div", { class: "acts" });
    const btn = (box, label, fn, cls) => box.appendChild(el("button", { class: `ta-btn small ${cls || "soft"}`, type: "button", text: label, onclick: () => run(fn) }));
    const reload = async (msg) => { await renderFinanzas(); toast(msg); procesarAvisos(); };
    const viva = ["validada", "conciliada_parcial"].includes(l.estado);
    const otra = soyOtraPersona(l.preparada_por, l.reenviada_por);
    const rpc = (fn, args) => must(client().rpc(fn, args));
    if (l.estado === "preparada" && finCan("settle") && otra) {
      btn(acts, "Validar", async () => {
        const r = await ask({ title: `Validar ${l.numero}`, text: `Compruebas las ${(l.operaciones || []).length} operaciones y el neto ${money(l.aporte_neto)} preparados por ${l.preparada_por_nombre || "otra persona"}. Después se registran los cobros.`, confirmLabel: "Validar" });
        if (!r) return; await rpc("tienda_liquidacion_validar", { p_liquidacion: l.id, p_aprobar: true, p_motivo: null }); await reload("Liquidación validada");
      }, "");
    }
    if ((l.estado === "preparada" || (l.estado === "validada" && !(l.cobros || []).some((c) => ["registrada", "validada"].includes(c.estado)))) && finCan("settle") && otra) {
      btn(acts, "Devolver para corrección", async () => {
        const r = await ask({ title: `Devolver ${l.numero}`, text: "Quien la preparó podrá reenviarla (si los importes siguen vigentes) o descartarla y preparar otra.", confirmLabel: "Devolver", danger: true,
          fields: [{ key: "motivo", label: "Qué hay que corregir (mínimo 10 caracteres)", type: "textarea", required: true }] });
        if (!r) return;
        if (l.estado === "preparada") await rpc("tienda_liquidacion_validar", { p_liquidacion: l.id, p_aprobar: false, p_motivo: r.motivo });
        else await rpc("tienda_liquidacion_devolver", { p_liquidacion: l.id, p_motivo: r.motivo });
        await reload("Liquidación devuelta");
      }, "ghost");
    }
    if (l.estado === "devuelta" && finCan("prepare")) btn(acts, "Reenviar a validación", async () => {
      const r = await ask({ title: `Reenviar ${l.numero}`, text: `Motivo de la devolución: ${l.devolucion_motivo || "—"}. Solo se reenvía si los aportes no cambiaron; si cambiaron, descártala y prepara una nueva.`, confirmLabel: "Reenviar",
        fields: [{ key: "notas", label: "Notas de la corrección (opcional)", type: "textarea", max: 1000 }] });
      if (!r) return; await rpc("tienda_liquidacion_reenviar", { p_liquidacion: l.id, p_notas: r.notas || null }); await reload("Liquidación reenviada a validación");
    });
    if (viva && (finCan("prepare") || finCan("settle"))) {
      btn(acts, "Registrar cobro", async () => { if (await openConciliacion(l)) await reload("Cobro registrado: adjunta su justificante y pide su validación"); });
      btn(acts, "Proponer regularización", async () => { if (await openRegularizacion(l)) await reload("Regularización propuesta: adjunta la evidencia"); }, "ghost");
    }
    if (viva && finCan("settle") && otra) btn(acts, "Cerrar liquidación", async () => {
      const r = await ask({ title: `Cerrar ${l.numero}`, text: `Esperado ${money(s.esperado)} · validado ${money(s.validado)} · regularizado ${money(s.regularizado)} · pendiente ${money(s.pendiente)}${Number(s.exceso) > 0 ? ` · exceso ${money(s.exceso)} (tratado ${money(s.exceso_tratado)})` : ""}. Una vez cerrada no se modifica.`, confirmLabel: "Cerrar liquidación",
        fields: [{ key: "fecha", label: "Fecha de cierre", type: "date", value: new Date().toISOString().slice(0, 10), required: true }] });
      if (!r) return; await rpc("tienda_liquidacion_confirmar", { p_liquidacion: l.id, p_fecha: r.fecha, p_excepcion: null }); await reload("Liquidación cerrada");
    }, "");
    if (["preparada", "devuelta", "validada"].includes(l.estado) && finCan("prepare")) btn(acts, "Descartar", async () => {
      const r = await ask({ title: `Descartar ${l.numero}`, text: "Las operaciones vuelven a estar pendientes de liquidar y los créditos compensados recuperan su saldo. Queda auditado.", confirmLabel: "Descartar", danger: true,
        fields: [{ key: "motivo", label: "Motivo", type: "textarea", required: true }] });
      if (!r) return; await rpc("tienda_liquidacion_descartar", { p_liquidacion: l.id, p_motivo: r.motivo, p_excepcion: null }); await reload("Liquidación descartada");
    }, "ghost");
    if (l.estado === "preparada" && !otra) acts.appendChild(el("span", { class: "muted", text: "La preparaste tú: debe validarla otra persona." }));

    const verJ = (js) => js.map((j) => el("button", { class: "ta-btn small ghost", type: "button", text: `Ver ${j.nombre}`, onclick: () => run(() => verJustificante(j.id)) }));
    const cobros = (l.cobros || []).map((c) => {
      const li = el("li", {}, [`${c.fecha} · ${c.metodo}${c.referencia_bancaria ? ` · ${c.referencia_bancaria}` : ""} · ${Number(c.importe_bruto).toLocaleString("es-DO", { minimumFractionDigits: 2 })} ${c.moneda}`,
        Number(c.comision) > 0 ? ` (comisión ${Number(c.comision).toLocaleString("es-DO", { minimumFractionDigits: 2 })} ${c.comision_moneda})` : "",
        c.moneda !== "DOP" ? ` · TC ${Number(c.tipo_cambio)} → ${money(c.equivalente_dop)}` : "", " ", badge(ESTADO_COBRO, c.estado),
        ` · registró ${c.registrado_por_nombre || "—"}${c.validada_por_nombre ? ` · validó ${c.validada_por_nombre}` : ""}`,
        c.rechazo_motivo ? ` · rechazo: ${c.rechazo_motivo}` : "", c.anulacion_motivo ? ` · anulación: ${c.anulacion_motivo}` : "",
        (c.justificantes || []).length ? "" : (c.estado === "registrada" ? " · sin justificante" : ""), ...verJ(c.justificantes || [])]);
      if (c.estado === "registrada" && viva && (finCan("prepare") || finCan("settle"))) btn(li, "Adjuntar justificante", async () => { if (await subirJustificante("conciliacion", c.id, "settle")) await reload("Justificante adjuntado"); });
      if (c.estado === "registrada" && viva && finCan("settle") && soyOtraPersona(c.created_by)) {
        btn(li, "Validar cobro", async () => { await rpc("tienda_cobro_validar", { p_cobro: c.id, p_aprobar: true, p_motivo: null }); await reload("Cobro validado"); }, "");
        btn(li, "Rechazar", async () => {
          const r = await ask({ title: "Rechazar cobro", text: "Quien lo registró podrá registrarlo de nuevo con los datos correctos.", confirmLabel: "Rechazar", danger: true, fields: [{ key: "motivo", label: "Motivo (mínimo 10 caracteres)", type: "textarea", required: true }] });
          if (!r) return; await rpc("tienda_cobro_validar", { p_cobro: c.id, p_aprobar: false, p_motivo: r.motivo }); await reload("Cobro rechazado");
        }, "ghost");
      }
      if (viva && ((c.estado === "registrada" && (finCan("settle") || (!soyOtraPersona(c.created_by) && finCan("prepare")))) || (c.estado === "validada" && finCan("settle")))) btn(li, "Anular", async () => {
        const r = await ask({ title: "Anular cobro", text: "Solo antes del cierre. El cobro queda anulado con su motivo (no se borra) y el saldo se recalcula.", confirmLabel: "Anular", danger: true, fields: [{ key: "motivo", label: "Motivo", type: "textarea", required: true }] });
        if (!r) return; await rpc("tienda_conciliacion_anular", { p_conciliacion: c.id, p_motivo: r.motivo, p_excepcion: null }); await reload("Cobro anulado");
      }, "ghost");
      return li;
    });
    const regs = (l.regularizaciones || []).map((g) => {
      const li = el("li", {}, [`${TIPO_REG[g.tipo] || g.tipo} · ${money(g.importe)} · ${g.motivo} `, badge(ESTADO_REG, g.estado), ` · propuso ${g.propuesta_por_nombre || "—"}${g.resuelta_por_nombre ? ` · resolvió ${g.resuelta_por_nombre}` : ""}`,
        (g.justificantes || []).length ? "" : (g.estado === "propuesta" ? " · sin evidencia" : ""), ...verJ(g.justificantes || [])]);
      if (g.estado === "propuesta" && viva && (finCan("prepare") || finCan("settle"))) btn(li, "Adjuntar evidencia", async () => { if (await subirJustificante("regularizacion", g.id, "settle")) await reload("Evidencia adjuntada"); });
      if (g.estado === "propuesta" && viva && finCan("settle") && soyOtraPersona(g.propuesta_por)) {
        btn(li, "Aprobar", async () => { await rpc("tienda_regularizacion_resolver", { p_regularizacion: g.id, p_aprobar: true, p_motivo: null }); await reload("Regularización aprobada"); }, "");
        btn(li, "Rechazar", async () => {
          const r = await ask({ title: "Rechazar regularización", text: "", confirmLabel: "Rechazar", danger: true, fields: [{ key: "motivo", label: "Motivo (mínimo 10 caracteres)", type: "textarea", required: true }] });
          if (!r) return; await rpc("tienda_regularizacion_resolver", { p_regularizacion: g.id, p_aprobar: false, p_motivo: r.motivo }); await reload("Regularización rechazada");
        }, "ghost");
      }
      if (g.estado === "propuesta" && !soyOtraPersona(g.propuesta_por)) btn(li, "Retirar", async () => {
        await rpc("tienda_regularizacion_resolver", { p_regularizacion: g.id, p_aprobar: false, p_motivo: "Retirada por quien la propuso" }); await reload("Regularización retirada");
      }, "ghost");
      return li;
    });
    const quien = [`Preparó ${l.preparada_por_nombre || "—"} (${fmtDate(l.preparada_at)})`, l.validada_por_nombre ? `validó ${l.validada_por_nombre} (${fmtDate(l.validada_at)})` : "",
      l.confirmada_por_nombre ? `cerró ${l.confirmada_por_nombre} (${l.fecha_confirmacion || ""})` : "", l.devuelta_at && l.estado === "devuelta" ? `devuelta: ${l.devolucion_motivo || ""}` : "",
      l.descarte_motivo ? `descartada: ${l.descarte_motivo}` : "", l.doble_validacion ? "" : "registro histórico anterior a RC7 (sin doble validación)"].filter(Boolean).join(" · ");
    return el("div", { class: "ta-row", "aria-label": `Liquidación ${l.numero}` }, [el("div", {}),
      el("div", {}, [el("h3", { text: `${l.numero} · ${l.vendedor || ""}` }),
        el("small", { text: `Esperado ${money(l.aporte_neto)}${Number(l.ajustes_aplicados) > 0 ? ` (bruto ${money(l.aporte_bruto)} − créditos compensados antes de RC8 ${money(l.ajustes_aplicados)})` : ""}${l.moneda ? ` · ${l.moneda}` : ""}` }),
        ["validada", "conciliada_parcial", "confirmada"].includes(l.estado) ? el("small", { text: `Recibido ${money(s.recibido != null ? s.recibido : s.validado)} · en validación ${money(s.en_validacion)} · ajustes autorizados ${money(s.ajustes != null ? s.ajustes : s.regularizado)} · pendiente ${money(s.pendiente)}${Number(s.credito_disponible) > 0 ? ` · crédito a favor disponible ${money(s.credito_disponible)}` : ""}${Number(s.exceso) > 0 ? ` · exceso ${money(s.exceso)} (sin tratar ${money(s.exceso_pendiente)})` : ""}${Number(s.comisiones_dop) > 0 ? ` · comisiones ${money(s.comisiones_dop)}` : ""}${s.elegible_cierre ? " · lista para cerrar" : ""}` }) : null,
        el("small", { text: quien }), badge(ESTADO_LIQ, l.estado),
        cobros.length ? el("div", {}, [el("strong", { text: "Cobros" }), el("ul", { class: "muted" }, cobros)]) : null,
        regs.length ? el("div", {}, [el("strong", { text: "Regularizaciones" }), el("ul", { class: "muted" }, regs)]) : null]), acts]);
  }

  // Regularización (DEC-3): cubrir una diferencia pendiente o tratar un exceso recibido. La aprueba OTRA persona, con evidencia.
  async function openRegularizacion(l) {
    const s = l.saldo || {};
    const r = await ask({ title: `Regularización · ${l.numero}`, text: `Pendiente ${money(s.pendiente)} · crédito a favor del vendedor disponible ${money(s.credito_disponible || 0)} · exceso sin tratar ${money(s.exceso_pendiente)}. La aprueba otra persona con permiso de validación; salvo al aplicar un crédito ya registrado, adjunta la evidencia.`, confirmLabel: "Proponer",
      fields: [{ key: "tipo", label: "Tipo", type: "select", options: [["diferencia", TIPO_REG.diferencia], ["credito_aplicado", TIPO_REG.credito_aplicado], ["exceso_devolucion", TIPO_REG.exceso_devolucion], ["exceso_credito", TIPO_REG.exceso_credito]] },
        { key: "importe", label: "Importe (DOP)", type: "number", step: "0.01", min: "0", required: true },
        { key: "motivo", label: "Justificación (mínimo 15 caracteres)", type: "textarea", required: true, max: 1000 }],
      validate: (v) => (!(Number(v.importe) > 0) ? "Indica el importe." : String(v.motivo).length < 15 ? "La justificación necesita al menos 15 caracteres." : "") });
    if (!r) return false;
    await must(client().rpc("tienda_regularizacion_proponer", { p_liquidacion: l.id, p_tipo: r.tipo, p_importe: Number(r.importe), p_motivo: r.motivo }));
    return true;
  }

  // Conciliación manual DOP/EUR (DR-48): el aporte en DOP no cambia por el tipo de cambio; las comisiones se registran sin asumir quién las paga.
  async function openConciliacion(l) {
    const s = l.saldo || {};
    const r = await ask({ title: `Registrar cobro · ${l.numero}`, text: `Esperado ${money(l.aporte_neto)} · pendiente ${money(s.pendiente != null ? s.pendiente : l.aporte_neto)}. Se admiten varios cobros parciales; cada uno lo valida otra persona. Todo en ${l.moneda || (state.config && state.config.moneda) || "la moneda de la tienda"}: sin tipos de cambio. La comisión se registra aparte y no se descuenta del aporte.`, confirmLabel: "Registrar cobro",
      fields: [{ key: "fecha", label: "Fecha de recepción", type: "date", required: true, value: new Date().toISOString().slice(0, 10) },
        { key: "metodo", label: "Método", type: "select", options: [["transferencia", "Transferencia"], ["deposito", "Depósito"], ["efectivo", "Efectivo"], ["otro", "Otro"]] },
        { key: "referencia_bancaria", label: "Referencia bancaria (opcional)", max: 200 },
        { key: "importe_bruto", label: "Importe recibido", type: "number", step: "0.01", min: "0", required: true },
        { key: "comision", label: "Comisión bancaria (opcional)", type: "number", step: "0.01", min: "0" },
        { key: "observaciones", label: "Observaciones (opcional)", type: "textarea", max: 1000 }],
      validate: (v) => (!(Number(v.importe_bruto) > 0) ? "Indica el importe recibido." : "") });
    if (!r) return false;
    const datos = {}; ["fecha", "metodo", "referencia_bancaria", "importe_bruto", "comision", "observaciones"].forEach((k) => { if (r[k] !== "" && r[k] != null) datos[k] = r[k]; });
    await must(client().rpc("tienda_conciliacion_registrar", { p_liquidacion: l.id, p_datos: datos, p_excepcion: excArg(r) }));
    return true;
  }

  // ====================================================================================
  // AVISOS (DEC-4): historial de notificaciones, reintento de fallidos y reenvío manual a vendedores.
  // «Aceptada por Brevo» no significa «entregada» (DR-30): la entrega se revisa en los registros de Brevo.
  // ====================================================================================
  const ESTADO_AVISO = { pendiente: ["Pendiente", "warn"], enviando: ["Enviando", "info"], enviada: ["Aceptada por Brevo", "ok"], fallida: ["Fallida", "bad"], omitida: ["Omitida · contacto manual", ""] };
  async function renderAvisos() {
    const turno = ++state.turno;
    const rows = await must(client().from("tienda_notificaciones").select("id,created_at,tipo,evento,destinatario,estado,intentos,ultimo_error,enviada_at,proveedor_id,financiero,reenvio_de,datos").order("created_at", { ascending: false }).limit(200)) || [];
    const ref = (n) => (n.datos && (n.datos.operacion || n.datos.liquidacion)) || "";
    const procesar = el("button", { class: "ta-btn small soft", type: "button", text: "Enviar avisos pendientes", onclick: () => run(async () => { await procesarAvisos(); await renderAvisos(); toast("Procesamiento solicitado"); }) });
    const lista = rows.map((n) => {
      const acts = el("div", { class: "acts" });
      const puede = n.financiero ? (finCan("prepare") || finCan("settle")) : can("store_orders", "status");
      if (puede && n.estado === "fallida" && n.tipo === "vendedor") acts.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Reintentar", onclick: () => run(async () => {
        await must(client().rpc("tienda_notificacion_reintentar", { p_id: n.id })); await procesarAvisos(); await renderAvisos(); toast("Reintento solicitado");
      }) }));
      if (puede && n.tipo === "vendedor" && ["enviada", "fallida", "omitida"].includes(n.estado)) acts.appendChild(el("button", { class: "ta-btn small ghost", type: "button", text: "Reenviar", onclick: () => run(async () => {
        const r = await ask({ title: "Reenviar aviso al vendedor", text: "Se crea un aviso NUEVO con el correo vigente del vendedor. Queda registrado quién y por qué.", confirmLabel: "Reenviar", fields: [{ key: "motivo", label: "Motivo (mínimo 10 caracteres)", type: "textarea", required: true }] });
        if (!r) return; await must(client().rpc("tienda_notificacion_reenviar", { p_id: n.id, p_motivo: r.motivo })); await procesarAvisos(); await renderAvisos(); toast("Reenvío solicitado");
      }) }));
      return el("div", { class: "ta-row" }, [el("div", {}), el("div", {}, [
        el("h3", { text: `${EVENTO[n.evento] || n.evento} · ${n.tipo === "vendedor" ? "Vendedor" : n.tipo === "comprador" ? "Comprador" : "Administración"}${ref(n) ? ` · ${ref(n)}` : ""}${n.reenvio_de ? " · reenvío" : ""}` }),
        el("small", { text: `${fmtDate(n.created_at)} · ${n.destinatario || "sin correo"} · intentos ${n.intentos}${n.enviada_at ? ` · aceptada ${fmtDate(n.enviada_at)}` : ""}${n.ultimo_error ? ` · ${n.ultimo_error}` : ""}` }),
        badge(ESTADO_AVISO, n.estado)]), acts]);
    });
    pintar(turno, el("div", {}, [el("div", { class: "ta-bar" }, [el("p", { class: "muted grow", text: "Los vendedores reciben solo los avisos de sus propias operaciones. «Aceptada por Brevo» no confirma la entrega: revísala en los registros de Brevo. Sin correo del vendedor, el aviso queda «omitido» y se contacta manualmente (WhatsApp)." }), procesar]),
      lista.length ? el("div", { class: "ta-list" }, lista) : el("p", { class: "muted", text: "No hay avisos registrados." })]));
  }

  // ====================================================================================
  // VENDEDORES (DR-44): alta, edición, activación y desactivación. Nunca se borran.
  // ====================================================================================
  const FRECUENCIA = [["a_demanda", "A demanda"], ["semanal", "Semanal"], ["quincenal", "Quincenal"], ["mensual", "Mensual"], ["trimestral", "Trimestral"], ["otra", "Otra"]];
  async function renderVendedores() {
    const turno = ++state.turno;
    const rows = await must(client().from("tienda_vendedores").select("*").order("nombre_comercial")) || [];
    const q = el("input", { type: "search", class: "grow", placeholder: "Buscar por nombre o código…", "aria-label": "Buscar vendedores" });
    const est = el("select", { "aria-label": "Estado" }, [el("option", { value: "", text: "Todos" }), el("option", { value: "1", text: "Activos" }), el("option", { value: "0", text: "Inactivos" })]);
    const list = el("div", { class: "ta-list" });
    const manage = can("store_vendors", "manage");
    const draw = () => {
      const t = q.value.trim().toLowerCase(); list.replaceChildren();
      const items = rows.filter((v) => (!est.value || String(Number(v.activo)) === est.value) && (!t || v.nombre_comercial.toLowerCase().includes(t) || v.codigo.toLowerCase().includes(t)));
      if (!items.length) list.appendChild(el("div", { class: "t-empty" }, [el("h2", { text: rows.length ? "Sin resultados" : "Aún no hay vendedores" }), el("p", { text: rows.length ? "Cambia los filtros." : "Crea el primero con «Nuevo vendedor»." })]));
      items.forEach((v) => list.appendChild(el("div", { class: "ta-row" }, [el("div", { class: "thumb", style: "display:grid;place-items:center;font-weight:700", text: v.codigo.slice(0, 1) }),
        el("div", {}, [el("h3", { text: v.nombre_comercial }), el("small", { text: `${v.codigo} · ${v.pais} · ${v.moneda} · liquidación ${(FRECUENCIA.find((f) => f[0] === v.frecuencia_liquidacion) || ["", v.frecuencia_liquidacion])[1].toLowerCase()}` }),
          v.contacto_nombre || v.contacto_email || v.contacto_telefono ? el("small", { text: [v.contacto_nombre, v.contacto_email, v.contacto_telefono].filter(Boolean).join(" · ") }) : null,
          pill(v.activo ? "Activo" : "Inactivo", v.activo ? "ok" : "")]),
        el("div", { class: "acts" }, [el("button", { class: "ta-btn small ghost", type: "button", text: manage ? "Editar" : "Ver", onclick: () => openVendedor(v, !manage) }),
          manage ? el("button", { class: "ta-btn small soft", type: "button", text: v.activo ? "Desactivar" : "Activar", onclick: () => run(async () => {
            const r = await ask({ title: `${v.activo ? "Desactivar" : "Activar"} ${v.nombre_comercial}`, text: v.activo ? "Sus artículos dejan de mostrarse en la tienda y no admiten nuevas ventas. Sus operaciones, liquidaciones e historial se conservan." : "Sus artículos publicados vuelven a mostrarse.", confirmLabel: v.activo ? "Desactivar" : "Activar", danger: v.activo,
              fields: [{ key: "motivo", label: "Motivo", type: "textarea", required: true }] });
            if (!r) return; await must(client().rpc("tienda_vendedor_activar", { p_id: v.id, p_activo: !v.activo, p_motivo: r.motivo }));
            await loadVendedores(); await renderVendedores(); toast("Vendedor actualizado");
          }) }) : null])])));
    };
    q.addEventListener("input", draw); est.addEventListener("change", draw);
    pintar(turno, el("div", { class: "ta-bar" }, [q, est, manage ? el("button", { class: "ta-btn", type: "button", text: "Nuevo vendedor", onclick: () => openVendedor(null, false) }) : null]), list);
    draw();
  }

  function openVendedor(v, readOnly) {
    const isNew = !v; const d = v || { pais: "DO", moneda: "DOP", frecuencia_liquidacion: "a_demanda" };
    const txt = (k, max, type) => el("input", { type: type || "text", maxlength: String(max), value: d[k] || "" });
    const area = (k, max) => { const a = el("textarea", { rows: "3", maxlength: String(max) }); a.value = d[k] || ""; return a; };
    const f = {
      nombre_comercial: txt("nombre_comercial", 120), nombre_legal: txt("nombre_legal", 200), identificacion_fiscal: txt("identificacion_fiscal", 40),
      contacto_nombre: txt("contacto_nombre", 120), contacto_email: txt("contacto_email", 200, "email"), contacto_telefono: txt("contacto_telefono", 40),
      telefono_publico: txt("telefono_publico", 40), instrucciones_pago: area("instrucciones_pago", 1000), pais: txt("pais", 2), moneda: txt("moneda", 3),
      acuerdo_referencia: txt("acuerdo_referencia", 200), acuerdo_fecha: txt("acuerdo_fecha", 10, "date"), acuerdo_notas: area("acuerdo_notas", 2000),
      frecuencia_liquidacion: el("select", {}, FRECUENCIA.map(([k, t]) => el("option", { value: k, text: t }))), condiciones_liquidacion: area("condiciones_liquidacion", 1000),
    };
    f.frecuencia_liquidacion.value = d.frecuencia_liquidacion || "a_demanda";
    const err = el("p", { class: "t-error", role: "alert", hidden: true });
    const save = el("button", { class: "ta-btn", type: "button", text: isNew ? "Crear vendedor" : "Guardar cambios" });
    const dlg = openModal(isNew ? "Nuevo vendedor" : (readOnly ? d.nombre_comercial : `Editar ${d.nombre_comercial}`), el("div", { class: "t-form" }, [
      !isNew ? el("p", { class: "muted" }, [`Código ${d.codigo} · `, pill(d.activo ? "Activo" : "Inactivo", d.activo ? "ok" : "")]) : el("p", { class: "muted", text: "El código (V0001, V0002…) se asigna automáticamente y no cambia." }),
      el("h3", { text: "Identificación" }), el("div", { class: "ta-grid2" }, [field("Nombre comercial (público)", f.nombre_comercial), field("Nombre legal", f.nombre_legal), field("Identificación fiscal (RNC/NIF)", f.identificacion_fiscal), field("País (código ISO, p. ej. DO)", f.pais)]),
      el("h3", { text: "Contacto interno (no se publica)" }), el("div", { class: "ta-grid2" }, [field("Persona de contacto", f.contacto_nombre), field("Correo", f.contacto_email), field("Teléfono", f.contacto_telefono)]),
      el("h3", { text: "Lo que ve el comprador" }), el("div", { class: "ta-grid2" }, [field("Teléfono para compradores", f.telefono_publico, "Aparece en el correo y el PDF de la orden.")]),
      field("Instrucciones de pago", f.instrucciones_pago, "Se muestran al comprador en su orden. No incluyas datos que no deban ser públicos."),
      el("h3", { text: "Acuerdo y liquidación" }), el("div", { class: "ta-grid2" }, [field("Moneda (código ISO)", f.moneda), field("Frecuencia de liquidación", f.frecuencia_liquidacion), field("Referencia del acuerdo", f.acuerdo_referencia), field("Fecha del acuerdo", f.acuerdo_fecha)]),
      field("Condiciones de liquidación", f.condiciones_liquidacion), field("Notas del acuerdo", f.acuerdo_notas),
      err, readOnly ? null : el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar", onclick: () => dlg.close() }), save]),
    ]), { wide: true });
    if (readOnly) dlg.overlay.querySelectorAll("input,select,textarea").forEach((n) => { n.disabled = true; });
    save.addEventListener("click", () => run(async () => {
      err.hidden = true;
      const datos = {}; Object.entries(f).forEach(([k, input]) => { const val = input.value.trim(); if (isNew ? val !== "" : val !== String(d[k] ?? "")) datos[k] = val; });
      const problems = [];
      if (!f.nombre_comercial.value.trim()) problems.push("El nombre comercial es obligatorio.");
      if (f.contacto_email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contacto_email.value.trim())) problems.push("El correo no parece válido.");
      if (!/^[A-Za-z]{2}$/.test(f.pais.value.trim())) problems.push("El país debe ser un código de 2 letras.");
      if (!/^[A-Za-z]{3}$/.test(f.moneda.value.trim())) problems.push("La moneda debe ser un código de 3 letras.");
      if (problems.length) { err.textContent = problems.join(" "); err.hidden = false; return; }
      if (!isNew && !Object.keys(datos).length) { dlg.close(); return; }
      try { await must(client().rpc("tienda_vendedor_guardar", { p_id: isNew ? null : d.id, p_datos: datos })); }
      catch (e) { err.textContent = e.message; err.hidden = false; return; }
      dlg.close(); await loadVendedores(); await renderVendedores(); toast(isNew ? "Vendedor creado" : "Cambios guardados");
    }));
  }

  // ====================================================================================
  // CONFIGURACIÓN
  // ====================================================================================
  async function renderConfig() {
    const turno = ++state.turno;
    const wrap = el("div", {});
    if (can("store_settings", "params")) {
      const cfg = state.config;
      const f = { activa: el("input", { type: "checkbox" }), moneda: el("select", { "aria-label": "Moneda de la tienda" }, [el("option", { value: "DOP", text: "DOP · peso dominicano (RD$)" }), el("option", { value: "EUR", text: "EUR · euro (€)" })]),
        itbis: el("input", { type: "number", min: "0", max: "100", step: "0.01", value: cfg.itbis_pct_default ?? 18 }), email: el("input", { type: "email", value: cfg.contacto_email || "" }), tel: el("input", { type: "text", maxlength: "40", value: cfg.contacto_telefono || "" }), reserva: el("input", { type: "number", min: "1", max: "720", step: "1", value: cfg.reserva_horas ?? 72 }), msg: el("textarea", { rows: "6", maxlength: "2000" }) };
      f.activa.checked = !!cfg.activa; f.msg.value = cfg.mensaje_confirmacion || ""; f.moneda.value = cfg.moneda || "DOP";
      // RC8-01: una sola moneda operativa. El servidor impide cambiarla con operaciones financieras pendientes.
      let mon = null; try { mon = await must(client().rpc("tienda_monedas_resumen")); } catch (_) { mon = null; }
      const PEND = { pedidos_sin_pagar: "pedidos sin pagar", aportes_sin_liquidar: "aportes sin liquidar", liquidaciones_abiertas: "liquidaciones abiertas",
        reembolsos_sin_ejecutar: "reembolsos sin ejecutar", regularizaciones_pendientes: "ajustes pendientes", creditos_con_saldo: "créditos a favor con saldo" };
      const monHint = mon && !mon.cambio_permitido
        ? `Para cambiarla no puede haber operaciones pendientes: ${Object.entries(mon.pendientes || {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} ${PEND[k] || k}`).join(", ")}.`
        : "Todos los precios, pedidos, cobros y liquidaciones nuevos usan esta moneda. Los registros anteriores conservan la suya.";
      wrap.appendChild(el("h3", { text: "Parámetros de la tienda" }));
      wrap.appendChild(el("div", { class: "t-form" }, [el("label", { class: "ta-check" }, [f.activa, "Tienda activa (visible al público)"]),
        el("div", { class: "ta-grid2" }, [field("Moneda de la tienda", f.moneda, monHint), field("ITBIS por defecto (%)", f.itbis, "Los precios se registran sin ITBIS; el impuesto se suma encima."), field("Correo de contacto", f.email), field("Teléfono de contacto", f.tel), field("Duración de la reserva (horas)", f.reserva, "Por defecto 72. Solo se aplica a órdenes nuevas; las existentes conservan su fecha.")]),
        field("Mensaje de confirmación de la orden", f.msg),
        el("button", { class: "ta-btn", type: "button", text: "Guardar parámetros", onclick: () => run(async () => {
          await must(client().from("tienda_config").update({ activa: f.activa.checked, moneda: f.moneda.value, itbis_pct_default: Number(f.itbis.value), contacto_email: f.email.value.trim() || null, contacto_telefono: f.tel.value.trim() || null, mensaje_confirmacion: f.msg.value.trim(), reserva_horas: Number(f.reserva.value) }).eq("id", true));
          await loadShared(); toast("Parámetros guardados"); }) })]));
      wrap.appendChild(el("h3", { text: "Categorías" }));
      const catList = el("div", { class: "ta-list" });
      const drawCats = () => { catList.replaceChildren(); state.categorias.forEach((cat) => catList.appendChild(el("div", { class: "ta-row" }, [el("div", {}), el("div", {}, [el("h3", { text: cat.nombre }), pill(cat.activa ? "Activa" : "Inactiva", cat.activa ? "ok" : "")]),
        el("div", { class: "acts" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Renombrar", onclick: () => run(async () => { const r = await ask({ title: "Renombrar categoría", confirmLabel: "Guardar", fields: [{ key: "n", label: "Nombre", required: true, value: cat.nombre, max: 80 }] }); if (!r) return; await must(client().from("tienda_categorias").update({ nombre: r.n }).eq("id", cat.id)); await loadShared(); drawCats(); }) }),
          el("button", { class: "ta-btn small soft", type: "button", text: cat.activa ? "Desactivar" : "Activar", onclick: () => run(async () => { await must(client().from("tienda_categorias").update({ activa: !cat.activa }).eq("id", cat.id)); await loadShared(); drawCats(); }) })])]))); };
      drawCats(); wrap.appendChild(catList);
      wrap.appendChild(el("button", { class: "ta-btn small", type: "button", text: "+ Nueva categoría", onclick: () => run(async () => { const r = await ask({ title: "Nueva categoría", confirmLabel: "Crear", fields: [{ key: "n", label: "Nombre", required: true, max: 80 }] }); if (!r) return; await must(client().from("tienda_categorias").insert({ nombre: r.n, orden: state.categorias.length })); await loadShared(); drawCats(); }) }));
    }
    if (can("store_settings", "recipients")) {
      wrap.appendChild(el("h3", { text: "Destinatarios de avisos de nuevas órdenes" }));
      const box = el("div", {}); wrap.appendChild(box);
      const draw = async () => {
        const rows = await must(client().from("notification_recipients").select("id,email,active").eq("form", "store").order("email"));
        box.replaceChildren(rows.length ? el("div", { class: "ta-list" }, rows.map((r) => el("div", { class: "ta-row" }, [el("div", {}), el("div", {}, [el("h3", { text: r.email }), pill(r.active ? "Activo" : "Inactivo", r.active ? "ok" : "")]),
          el("div", { class: "acts" }, [el("button", { class: "ta-btn small soft", type: "button", text: r.active ? "Pausar" : "Activar", onclick: () => run(async () => { await must(client().from("notification_recipients").update({ active: !r.active }).eq("id", r.id)); await draw(); }) }),
            el("button", { class: "ta-btn small ghost", type: "button", text: "Quitar", onclick: () => run(async () => { const ok = await ask({ title: "Quitar destinatario", text: r.email, confirmLabel: "Quitar", danger: true }); if (!ok) return; await must(client().from("notification_recipients").delete().eq("id", r.id)); await draw(); }) })])])))
          : el("p", { class: "muted", text: "Sin destinatarios. Mientras no haya ninguno se usa el correo de contacto general del sitio." }),
          el("button", { class: "ta-btn small", type: "button", text: "+ Agregar destinatario", onclick: () => run(async () => { const r = await ask({ title: "Nuevo destinatario", confirmLabel: "Agregar", fields: [{ key: "e", type: "email", label: "Correo", required: true, max: 200 }] }); if (!r) return; await must(client().from("notification_recipients").insert({ form: "store", email: r.e.toLowerCase(), active: true })); await draw(); }) }));
      };
      await draw();
    }
    pintar(turno, wrap);
  }

  // ====================================================================================
  // ARRANQUE Y SESIÓN
  // ====================================================================================
  function show(which) { // which: login | denied | app
    $("loading").hidden = true; $("loginBox").hidden = which !== "login"; $("denied").hidden = which !== "denied"; $("app").hidden = which !== "app"; $("signOut").hidden = which === "login";
  }
  async function enter() {
    const ok = await loadAccess();
    if (!ok) { show("login"); return false; }
    await loadShared();
    const tabs = tabsAllowed();
    if (!tabs.length) { show("denied"); return true; }
    show("app"); selectTab(tabs[0][0]); return true;
  }

  async function boot() {
    if (!S.hasSupabaseConfig()) { $("loading").hidden = true; $("loginBox").hidden = false; $("loginError").textContent = "Falta la configuración de Supabase."; $("loginError").hidden = false; return; }
    $("loginForm").addEventListener("submit", (e) => { e.preventDefault(); run(async () => {
      $("loginError").hidden = true;
      const { error } = await client().auth.signInWithPassword({ email: $("loginEmail").value.trim(), password: $("loginPass").value });
      if (error) { $("loginError").textContent = "Correo o contraseña incorrectos."; $("loginError").hidden = false; return; }
      $("loginPass").value = "";
      if (!(await enter())) { $("loginError").textContent = "Esta cuenta no tiene acceso de administración."; $("loginError").hidden = false; }
    }); });
    $("signOut").addEventListener("click", () => run(async () => { await client().auth.signOut(); state.perms = new Set(); state.superAdmin = false; show("login"); }));
    await run(enter);
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
