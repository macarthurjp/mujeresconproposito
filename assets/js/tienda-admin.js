/* Tienda Solidaria · administración (artículos, órdenes, finanzas y configuración).
 * Esta pantalla solo adapta lo que se ve: cada regla y permiso lo valida la base de datos. */
(function () {
  "use strict";
  const S = window.McpSupabase;
  const T = window.McpTienda;
  const el = T.el;
  const UI = window.McpTiendaUI;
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
  // Doble validación: la cuenta superadministradora con excepción (decisión de la propietaria) puede hacer todos los pasos; el servidor lo audita.
  const puedeValidar = (...ids) => !!state.fin.excepcion || soyOtraPersona(...ids);
  const money = (n) => T.money(n, state.config || {});
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "—");

  function toast(message) { const n = $("toast"); n.textContent = message; n.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { n.hidden = true; }, 3200); }
  const fail = (e) => toast((e && e.message) || "No se pudo completar la acción.");
  async function run(fn) { // evita dobles clics y muestra los errores de la base de datos tal cual
    if (state.busy) return; state.busy = true;
    try { return await fn(); } catch (e) { fail(e); } finally { state.busy = false; }
  }
  async function must(promise) { const { data, error } = await promise; if (error) throw new Error(error.message); return data; }
  // RC7 (DEC-4): pide a la Edge Function que envíe los avisos ya registrados por la base (a colaboradores). Nunca bloquea la acción.
  async function procesarAvisos() {
    try {
      const { data: sess } = await client().auth.getSession();
      if (!sess || !sess.session) return;
      await fetch(`${S.SUPABASE_URL}/functions/v1/send-store-notifications`, { method: "POST", headers: { "Content-Type": "application/json", apikey: S.SUPABASE_ANON_KEY, Authorization: `Bearer ${sess.session.access_token}` }, body: JSON.stringify({ pendientes: true }) });
    } catch (_) { /* sin red o sin función: los avisos quedan pendientes y se envían en el siguiente procesamiento */ }
  }

  // ---------- diálogos (kit compartido con Mi Tienda Solidaria) ----------
  const openModal = UI.openModal;
  const ask = UI.ask;

  // ---------- acceso ----------
  async function loadAccess() {
    const { data: userData } = await client().auth.getUser();
    const uid = userData && userData.user && userData.user.id;
    if (!uid) return false;
    const role = await must(client().from("user_roles").select("is_super_admin,is_revoked,nombre").eq("user_id", uid).maybeSingle());
    if (!role || role.is_revoked) return false;
    state.uid = uid;
    state.superAdmin = !!role.is_super_admin;
    // 2026-12-14: arriba a la derecha, quién está conectado.
    const correo = (userData.user.email || "").toLowerCase();
    state.quien = { nombre: (role.nombre || "").trim() || correo, sub: (role.nombre || "").trim() ? correo : (state.superAdmin ? "Superadministración" : "Administración") };
    state.perms = new Set();
    // También para el superadministrador: el servidor devuelve las claves financieras solo si tiene autorización vigente.
    (await must(client().rpc("admin_current_module_permissions"))).filter((r) => r.allowed).forEach((r) => state.perms.add(r.permission_key));
    state.fin = { superadministrador: state.superAdmin, explicitos: [] };
    try { const f = await must(client().rpc("tienda_mis_permisos_financieros")); if (f) state.fin = { superadministrador: !!f.superadministrador, explicitos: f.explicitos || [], excepcion: !!f.excepcion_superadministrador }; }
    catch (_) { /* sin la función (base anterior a RC6): ninguna acción financiera nueva */ }
    return true;
  }
  function tabsAllowed() {
    const base = [
      can("store_articles", "view") && ["articulos", "Artículos"],
      can("store_orders", "view") && ["ordenes", "Órdenes"],
      (can("store_vendors", "view") || can("store_vendors", "manage")) && ["vendedores", "Colaboradores"],
      (can("store_finance", "view") || can("store_finance", "contributions") || can("store_finance", "prepare") || can("store_finance", "settle")) && ["finanzas", "Aportes y reportes"],
      (can("store_orders", "view") || can("store_finance", "view")) && ["avisos", "Avisos"],
      (can("store_settings", "params") || can("store_settings", "recipients")) && ["config", "Configuración"],
    ].filter(Boolean);
    // «Mis avisos» acompaña a las pestañas de gestión (una cuenta sin permisos de la tienda no entra aquí).
    return base.length ? [...base, ["misavisos", state.noLeidos ? `Mis avisos (${state.noLeidos})` : "Mis avisos"]] : base;
  }
  async function loadShared() {
    state.config = (await must(client().from("tienda_config").select("*").maybeSingle())) || {};
    state.categorias = (await must(client().from("tienda_categorias").select("*").order("orden").order("nombre"))) || [];
    // 2026-12-18 · Impuesto por país (sin la migración, lista vacía: todo sigue como «ITBIS»).
    try { state.impuestos = (await must(client().from("tienda_impuestos_pais").select("*").order("pais"))) || []; } catch (_) { state.impuestos = []; }
    await loadVendedores();
  }
  async function loadVendedores() {
    state.vendedores = [];
    if (!(can("store_articles", "view") || can("store_vendors", "view") || can("store_vendors", "manage"))) return;
    try { state.vendedores = (await must(client().rpc("tienda_vendedores_opciones"))) || []; } catch (_) { state.vendedores = []; }
  }
  /** Impuesto que corresponde a un colaborador según su país ({nombre, pct, pais}); sin colaborador o sin país, República Dominicana. */
  const impuestoDe = (vid) => {
    const v = state.vendedores.find((x) => x.id === vid);
    if (v && v.impuesto) return v.impuesto;
    const pais = (v && v.pais ? String(v.pais).toUpperCase() : "DO"); const i = (state.impuestos || []).find((x) => x.pais === pais);
    return i ? { nombre: i.nombre, pct: Number(i.pct), pais } : { nombre: pais === "DO" ? "ITBIS" : "Impuesto", pct: Number(state.config.itbis_pct_default ?? 18), pais };
  };
  const impuestoTexto = (imp) => `${imp.nombre} · ${UI.paisTexto(imp.pais)}`;
  const vendedorNombre = (id) => { const v = state.vendedores.find((x) => x.id === id); return v ? v.nombre : ""; };
  function showTabs() {
    const tabs = tabsAllowed();
    const nav = $("tabs"); nav.replaceChildren();
    tabs.forEach(([key, label]) => nav.appendChild(el("button", { class: `ta-tab${key === "config" ? " ta-tab-config" : ""}`, type: "button", role: "tab", "aria-selected": String(state.tab === key), text: key === "config" ? `⚙ ${label}` : label, "aria-label": label, onclick: () => selectTab(key) })));
  }
  function selectTab(key) { if (key !== state.tab) state.configEditando = false; state.tab = key; showTabs(); const render = { articulos: renderArticulos, ordenes: renderOrdenes, vendedores: renderVendedores, finanzas: renderFinanzas, avisos: renderAvisos, config: renderConfig, misavisos: renderMisAvisos }[key]; $("panel").replaceChildren(el("p", { class: "muted", text: "Cargando…" })); return Promise.resolve().then(render).catch(fail); }

  // ---------- campos reutilizables ----------
  // Turno de pintado: cada render toma un turno; si al terminar ya empezó otro (cambio de pestaña o recarga más reciente), no
  // pinta. Antes, un informe lento que terminaba tras pasar a «Órdenes» sobrescribía esa pestaña con datos de otra (RC6).
  const pintar = (turno, ...nodos) => { if (turno !== state.turno) return false; $("panel").replaceChildren(...nodos.filter((n) => n != null && n !== false)); return true; };   // un nodo opcional ausente (null) se escribiría como el texto «null»
  function field(label, input, hint) { return el("label", { class: "ta-field" }, [label, input, hint ? el("span", { class: "muted", style: "font-weight:400", text: hint }) : null]); }
  function pill(text, cls) { return el("span", { class: `pill ${cls || ""}`, text }); }
  const ESTADO_ART = { borrador: ["Borrador", "warn"], publicado: ["Publicado", "ok"], agotado: ["Agotado", "bad"], desactivado: ["Desactivado", ""] };
  const ESTADO_ORD = { recibida: ["Recibida", "info"], en_proceso: ["En proceso", "warn"], completada: ["Completada", "ok"], entregada: ["Entregada", "ok"], cancelada: ["Cancelada", "bad"], expirada: ["Expirada", "bad"] };
  const ESTADO_PAGO = { pendiente: ["Pago por recibir", "warn"], parcial: ["Pago parcial", "warn"], pagado: ["Pagado", "ok"], reembolsado_parcial: ["Reembolso parcial", "warn"], reembolsado: ["Reembolsado", "bad"] };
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
    const q = el("input", { id: "tiendaAdminArticuloBusqueda", name: "tiendaAdminArticuloBusqueda", type: "search", class: "grow", placeholder: "Buscar por nombre o SKU…", "aria-label": "Buscar artículos" });
    const est = el("select", { id: "tiendaAdminArticuloEstado", name: "tiendaAdminArticuloEstado", "aria-label": "Estado" }, [el("option", { value: "", text: "Todos los estados" }), ...Object.entries(ESTADO_ART).map(([k, [t]]) => el("option", { value: k, text: t })), el("option", { value: "__rev", text: "Pendientes de revisión" })]);
    const list = el("div", { class: "ta-list" });
    const draw = () => {
      const text = T.textoBusqueda(q.value).toLowerCase();
      list.replaceChildren();
      const items = state.articulos.filter((a) => (!est.value || (est.value === "__rev" ? a.revision_estado === "pendiente" : a.estado === est.value)) && (!text || a.nombre.toLowerCase().includes(text) || a.sku.toLowerCase().includes(text)));
      if (!items.length) list.appendChild(el("div", { class: "t-empty" }, [el("h2", { text: state.articulos.length ? "Sin resultados" : "Aún no hay artículos" }), el("p", { text: state.articulos.length ? "Cambia los filtros." : "Crea el primero con «Nuevo artículo»." })]));
      items.forEach((a) => {
        const imgs = (a.tienda_imagenes || []).slice().sort((x, y) => Number(y.principal) - Number(x.principal) || x.orden - y.orden);
        const stock = (a.tienda_variantes || []).reduce((s, v) => s + v.cantidad, 0); const reserved = (a.tienda_variantes || []).reduce((s, v) => s + v.reservada, 0);
        const acts = [];
        if (can("store_articles", "edit") || can("store_articles", "view")) acts.push(el("button", { class: "ta-btn small ghost", type: "button", text: "Ver detalle", onclick: () => openArticleDetalle(a) }));
        // DR-UX03: un artículo de colaborador sin aprobar se publica solo desde «Revisar» (aprobación con aporte fijado).
        if (a.revision_estado === "pendiente" && can("store_articles", "review")) acts.push(el("button", { class: "ta-btn small", type: "button", text: "Revisar", onclick: () => run(() => openRevision(a)) }));
        const sinAprobar = a.creado_por_colaborador && !a.aprobado_at;
        if (can("store_articles", "publish") && ["borrador", "publicado", "agotado"].includes(a.estado) && !sinAprobar && (a.estado !== "borrador" || a.aporte_pct != null)) {
          const live = a.estado !== "borrador";
          acts.push(el("button", { class: "ta-btn small soft", type: "button", text: live ? "Retirar" : "Publicar", onclick: () => run(() => setArticleState(a, live ? "borrador" : "publicado")) }));
        }
        if (can("store_articles", "delete") && a.estado !== "desactivado") acts.push(el("button", { class: "ta-btn small ghost", type: "button", text: "Desactivar", onclick: () => run(() => setArticleState(a, "desactivado", true)) }));
        if (can("store_articles", "delete") && a.estado === "desactivado") acts.push(el("button", { class: "ta-btn small ghost", type: "button", text: "Reactivar", onclick: () => run(() => setArticleState(a, "borrador")) }));
        list.appendChild(el("div", { class: "ta-row" }, [
          imgs[0] ? el("img", { class: "thumb", src: imgs[0].url, alt: "" }) : el("div", { class: "thumb" }),
          el("div", {}, [el("h3", { text: a.nombre }), el("small", { text: `${a.sku} · ${a.vendedor_id ? (vendedorNombre(a.vendedor_id) || "colaborador asignado") : "sin colaborador"} · existencias ${stock}${reserved ? ` (${reserved} reservadas)` : ""} · ${imgs.length} ${imgs.length === 1 ? "imagen" : "imágenes"}` }),
            el("div", { class: "meta" }, [badge(ESTADO_ART, a.estado), el("span", { class: "ta-tag", text: money(a.precio) }), Number(a.descuento_pct) > 0 ? el("span", { class: "ta-tag", text: `Descuento ${UI.pct(a.descuento_pct)}` }) : null,
              a.aporte_pct != null ? el("span", { class: "ta-tag accent", text: `Aporte solidario ${UI.pct(a.aporte_pct)}` }) : el("span", { class: "ta-tag", text: "Aporte sin fijar" }),
              a.revision_estado === "pendiente" ? pill(a.aprobado_at ? "Cambios en revisión" : "Pendiente de aprobación", "info") : null, a.revision_estado === "rechazada" ? pill("Rechazado · en corrección", "bad") : null,
              a.creado_por_colaborador ? el("span", { class: "ta-tag", text: "Creado por el colaborador" }) : null])]),
          el("div", { class: "acts" }, acts),
        ]));
      });
    };
    q.addEventListener("input", draw); est.addEventListener("change", draw);
    // §8: artículos anteriores a RC6 sin colaborador → revisión y asignación con motivo (no se publican sin colaborador activo).
    const sinVendedor = state.articulos.filter((a) => !a.vendedor_id).length;
    const enRevision = state.articulos.filter((a) => a.revision_estado === "pendiente").length;
    const avisoRev = enRevision && can("store_articles", "review") ? el("aside", { class: "ta-review-banner", role: "region", "aria-label": "Revisión del catálogo" }, [
      el("span", { class: "ta-review-icon", "aria-hidden": "true", text: "!" }),
      el("div", { class: "ta-review-copy" }, [el("span", { class: "ta-review-eyebrow", text: "Revisión del catálogo" }),
        el("strong", { text: `${enRevision} ${enRevision === 1 ? "artículo espera" : "artículos esperan"} tu revisión` }),
        el("p", { text: "Publicaciones y cambios enviados por los colaboradores." })]),
      el("button", { class: "ta-review-action", type: "button", text: "Ver pendientes", onclick: () => { est.value = "__rev"; draw(); } })]) : null;
    const aviso = sinVendedor ? el("div", { class: "ta-bar ta-alert", role: "status" }, [el("span", { text: `${sinVendedor} ${sinVendedor === 1 ? "artículo no tiene" : "artículos no tienen"} colaborador asignado: no pueden publicarse hasta asignarlo.` }),
      can("store_articles", "edit") ? el("button", { class: "ta-btn small soft", type: "button", text: "Revisar y asignar", onclick: () => run(openSinVendedor) }) : null]) : null;
    pintar(turno, el("div", { class: "ta-head" }, [el("div", {}, [el("h2", { text: "Artículos" }), el("p", { text: "Catálogo de la tienda: precio, aporte solidario, imágenes e inventario por talla y color." })]),
      can("store_articles", "create") ? el("div", { class: "acts" }, [el("button", { class: "ta-btn", type: "button", text: "Nuevo artículo", onclick: () => openArticleEditor(null) })]) : null]),
    avisoRev || "", aviso || "", el("div", { class: "ta-bar" }, [q, est]), list);
    draw();
  }

  // DR-UX03: revisión selectiva. Publicación inicial (con aporte fijado) o cambios de contenido de un artículo ya aprobado
  // (la versión aprobada sigue publicada mientras tanto). Rechazo con motivo; el colaborador recibe el aviso.
  async function openRevision(a) {
    const c = a.contenido_pendiente || {}; const inicial = !a.aprobado_at;
    const cat = (id) => (state.categorias.find((x) => x.id === id) || {}).nombre || "—";
    const filas = inicial ? [["Nombre", a.nombre], ["Categoría", cat(a.categoria_id)], ["Descripción", a.descripcion], ["Precio", `${money(a.precio)}${Number(a.descuento_pct) ? ` · descuento ${UI.pct(a.descuento_pct)}` : ""}`],
      ["Existencias", String((a.tienda_variantes || []).reduce((n, v) => n + v.cantidad, 0))]]
      : [c.nombre != null && ["Nombre", `${a.nombre}  →  ${c.nombre}`], c.categoria_id != null && ["Categoría", `${cat(a.categoria_id)}  →  ${cat(c.categoria_id)}`],
        c.descripcion != null && ["Descripción", `Antes: ${a.descripcion}\n\nPropuesta: ${c.descripcion}`], c.imagenes && ["Imágenes", `${(a.tienda_imagenes || []).length} → ${c.imagenes.length}`]].filter(Boolean);
    const imgs = (c.imagenes || a.tienda_imagenes || []).slice().sort((x, y) => x.orden - y.orden);
    const puedeAcuerdo = can("store_agreements", "manage");
    const v = state.vendedores.find((x) => x.id === a.vendedor_id);
    const aporte = UI.porcentaje({ value: a.aporte_pct ?? "", min: 0.01, ariaLabel: "Aporte solidario" });
    const necesitaAporte = inicial && a.aporte_pct == null;
    const campoAporte = necesitaAporte ? UI.campo("Aporte solidario del artículo", aporte, { required: true, hint: puedeAcuerdo ? "Se fija al aprobar (queda en el historial del acuerdo)." : "Falta fijarlo: lo hace quien tiene el permiso «Gestionar acuerdos solidarios»." }) : null;
    if (necesitaAporte && !puedeAcuerdo) aporte.input.disabled = true;
    const err = el("p", { class: "ui-field-error", role: "alert", hidden: true });
    let dlg;
    const aprobar = el("button", { class: "ta-btn", type: "button", text: inicial ? "Aprobar y publicar" : "Aprobar cambios", disabled: necesitaAporte && !puedeAcuerdo, onclick: () => run(async () => {
      err.hidden = true;
      try {
        if (necesitaAporte) { const n = Number(aporte.input.value); if (!(n > 0 && n <= 100)) { campoAporte.setError("Indica un porcentaje mayor que 0 % y hasta 100 %."); return; }
          await must(client().rpc("tienda_articulo_aporte_fijar", { p_articulo: a.id, p_pct: n, p_motivo: "Aporte fijado al aprobar la publicación inicial" })); }
        await must(client().rpc("tienda_articulo_revisar", { p_id: a.id, p_aprobar: true, p_motivo: null })); await procesarAvisos();
        dlg.close(); toast(inicial ? "Artículo aprobado y publicado" : "Cambios aprobados y publicados"); await renderArticulos();
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    }) });
    const rechazar = el("button", { class: "ta-btn ghost", type: "button", text: "Rechazar", onclick: () => run(async () => {
      const r = await ask({ title: "Rechazar", text: inicial ? "El artículo vuelve al colaborador para corregirlo." : "Se descartan los cambios propuestos; la versión aprobada sigue publicada.", confirmLabel: "Rechazar", danger: true,
        fields: [{ key: "m", type: "textarea", label: "Motivo (lo recibe el colaborador)", required: true, max: 500 }], validate: (x) => (x.m.length < 10 ? "Explica el motivo (mínimo 10 caracteres)." : "") });
      if (!r) return;
      await must(client().rpc("tienda_articulo_revisar", { p_id: a.id, p_aprobar: false, p_motivo: r.m })); await procesarAvisos();
      dlg.close(); toast("Rechazado · el colaborador recibe el motivo"); await renderArticulos();
    }) });
    const cuerpo = el("div", {}, [el("p", { class: "ta-note", text: inicial ? `Publicación inicial solicitada por ${v ? v.nombre : "el colaborador"}${a.enviado_revision_at ? ` el ${fmtDate(a.enviado_revision_at)}` : ""}.` : `Cambios de contenido propuestos por ${v ? v.nombre : "el colaborador"}. La versión aprobada sigue publicada mientras decides.` }),
      kvSec(inicial ? "Artículo" : "Cambios propuestos", filas),
      imgs.length ? el("div", { class: "ta-img-list", style: "margin:12px 0" }, imgs.map((i) => el("div", { class: `ta-img${i.principal ? " main" : ""}` }, [el("img", { src: i.url, alt: "" })]))) : null,
      campoAporte ? el("div", { class: "ui-grid", style: "margin-top:12px" }, [campoAporte]) : null, err,
      el("div", { class: "ta-dialog-actions" }, [rechazar, aprobar])]);
    cuerpo.querySelectorAll("dd").forEach((d) => { d.style.whiteSpace = "pre-line"; });
    dlg = openModal(`Revisar · ${a.nombre}`, cuerpo, { wide: true });
  }

  async function openSinVendedor() {
    const rows = await must(client().rpc("tienda_articulos_sin_vendedor"));
    const activos = state.vendedores.filter((v) => v.activo);
    const list = el("div", { class: "ta-list" });
    if (!rows.length) list.appendChild(el("p", { class: "muted", text: "Todos los artículos tienen colaborador." }));
    let dlg;
    rows.forEach((a) => list.appendChild(el("div", { class: "ta-row" }, [el("div", {}), el("div", {}, [el("h3", { text: a.nombre }), el("small", { text: `${a.sku} · ${(ESTADO_ART[a.estado] || [a.estado])[0]} · ${a.ventas} ${Number(a.ventas) === 1 ? "venta" : "ventas"} registradas` })]),
      el("div", { class: "acts" }, [el("button", { class: "ta-btn small", type: "button", text: "Asignar", disabled: !activos.length, onclick: () => run(async () => {
        const r = await ask({ title: `Asignar colaborador · ${a.nombre}`, text: "La asignación queda auditada. Las ventas anteriores conservan su registro histórico.", confirmLabel: "Asignar",
          fields: [{ key: "v", label: "Colaborador", type: "select", options: activos.map((v) => [v.id, `${v.nombre} (${v.codigo})`]) }, { key: "motivo", label: "Motivo", type: "textarea", required: true }] });
        if (!r) return;
        await must(client().rpc("tienda_asignar_vendedor_articulo", { p_articulo: a.id, p_vendedor: r.v, p_motivo: r.motivo }));
        dlg.close(); await renderArticulos(); toast("Colaborador asignado");
      }) })])])));
    dlg = openModal("Artículos sin colaborador", el("div", {}, [activos.length ? null : el("p", { class: "t-error", text: "No hay colaboradores activos: crea o activa uno en la pestaña Colaboradores." }), list]), { wide: true });
  }

  async function setArticleState(a, estado, confirmFirst) {
    if (confirmFirst) {
      const r = await ask({ title: "Desactivar artículo", text: `«${a.nombre}» dejará de mostrarse en la tienda. Las órdenes anteriores se conservan.`, confirmLabel: "Desactivar", danger: true });
      if (!r) return;
    }
    await must(client().from("tienda_articulos").update({ estado }).eq("id", a.id));
    await renderArticulos(); toast("Artículo actualizado");
  }


  // ---------- fichas en modo consulta (el formulario solo se abre con «Editar») ----------
  const kvSec = (titulo, pares) => el("section", { class: "ta-detail-sec" }, [el("h3", { text: titulo }),
    el("dl", { class: "ta-kv" }, pares.filter(Boolean).flatMap(([k, v, num]) => [el("dt", { text: k }), el("dd", { class: num ? "num" : null }, [v == null || v === "" ? "—" : v])]))]);
  function pieConsulta(dlg, puedeEditar, editar) {
    return el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cerrar", onclick: () => dlg.close() }),
      puedeEditar ? el("button", { class: "ta-btn", type: "button", text: "Editar", onclick: () => { dlg.close(); editar(); } }) : null]);
  }
  function openArticleDetalle(a) {
    const imgs = (a.tienda_imagenes || []).slice().sort((x, y) => Number(y.principal) - Number(x.principal) || x.orden - y.orden);
    const cat = state.categorias.find((c) => c.id === a.categoria_id); const v = state.vendedores.find((x) => x.id === a.vendedor_id);
    const c = T.calcLine({ precio: a.precio, descuento_pct: a.descuento_pct, itbis_pct: a.itbis_pct }, 1);
    const apImp = Math.round(Math.round(c.neta * 100) * Number(a.aporte_pct) / 100) / 100;
    const vars = (a.tienda_variantes || []).filter((x) => x.talla || x.color);
    const total = (a.tienda_variantes || []).reduce((t, x) => t + x.cantidad, 0), res = (a.tienda_variantes || []).reduce((t, x) => t + x.reservada, 0);
    let dlg;
    const cuerpo = el("div", {}, [
      imgs.length ? el("div", { class: "ta-img-list", style: "margin-bottom:16px" }, imgs.map((im, i) => el("div", { class: `ta-img${i === 0 ? " main" : ""}` }, [el("img", { src: im.url, alt: `Imagen ${i + 1}` }), i === 0 ? el("span", { class: "star", text: "Principal" }) : null]))) : null,
      kvSec("Información general", [["Estado", badge(ESTADO_ART, a.estado)], ["SKU", a.sku], ["Categoría", cat ? cat.nombre : "—"], ["Colaborador", v ? `${v.nombre} (${v.codigo})` : "Sin colaborador"],
        ["Descripción", el("span", { style: "white-space:pre-line", text: a.descripcion })]]),
      kvSec("Precio y aporte solidario", [[`Precio unitario sin ${impuestoDe(a.vendedor_id).nombre}`, money(a.precio), 1], Number(a.descuento_pct) > 0 ? ["Descuento", `${UI.pct(a.descuento_pct)} (− ${money(c.descuento)})`, 1] : null,
        [impuestoDe(a.vendedor_id).nombre, Number(a.itbis_pct) > 0 ? UI.pct(a.itbis_pct) : "Exento", 1], ["Precio al comprador", el("strong", { text: money(c.total) }), 1],
        ["Aporte solidario", `${UI.pct(a.aporte_pct)} → ${money(apImp)} por unidad${v && v.aporte_modo === "general" ? " · fijado por el acuerdo del colaborador" : ""}`, 1]]),
      el("section", { class: "ta-detail-sec" }, [el("h3", { text: "Inventario" }),
        vars.length ? el("div", { class: "ta-table-wrap" }, [el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, [el("th", { text: "Combinación" }), el("th", { class: "num", text: "Existencias" }), el("th", { class: "num", text: "Reservadas" })])]),
          el("tbody", {}, vars.map((x) => el("tr", {}, [el("td", {}, [el("span", { class: "combo", style: "display:inline-flex;gap:8px;align-items:center" }, [x.color ? UI.swatch(x.color) : null, [x.talla && `Talla ${x.talla}`, x.color].filter(Boolean).join(" · ")])]),
            el("td", { class: "num", text: String(x.cantidad) }), el("td", { class: "num", text: x.reservada ? String(x.reservada) : "—" })])))])])
          : el("p", { class: "muted", text: `${total} unidades en existencia${res ? ` · ${res} reservadas` : ""}.` })]),
    ]);
    dlg = openModal(a.nombre, el("div", {}, [cuerpo, pieConsulta({ close: () => dlg.close() }, can("store_articles", "edit"), () => openArticleEditor(a))]), { wide: true });
  }
  function openColaboradorDetalle(v, arts) {
    const abrir = async () => {
    const detalle = await must(client().rpc("tienda_vendedor_admin_detalle", { p_vendedor: v.id }));
    v = detalle.perfil || v;
    const p = UI.pais(v.pais); const ap = (arts || []).filter((x) => x.vendedor_id === v.id && x.estado !== "desactivado");
    const frec = (FRECUENCIA.find((f) => f[0] === v.frecuencia_liquidacion) || ["", v.frecuencia_liquidacion])[1];
    const mon = UI.monedas().find((m) => m.code === v.moneda);
    let dlg;
    const iniciales = (v.nombre_comercial || "?").trim().split(/\s+/).slice(0, 2).map((x) => x[0] || "").join("").toUpperCase();
    const avatar = v.logo_url
      ? el("img", { class: "ta-vendor-avatar", src: v.logo_url, alt: `Logotipo de ${v.nombre_comercial}` })
      : el("div", { class: "ta-vendor-avatar placeholder", "aria-hidden": "true", text: iniciales });
    const perfilSeccion = (titulo, pares) => el("section", { class: "ta-profile-card" }, [
      el("div", { class: "ta-profile-card-head" }, [el("span", { class: "ta-profile-card-mark", "aria-hidden": "true", text: "✦" }), el("h3", { text: titulo })]),
      el("dl", { class: "ta-profile-facts" }, pares.filter(Boolean).map(([label, value, wide]) => el("div", { class: `ta-profile-fact${wide ? " wide" : ""}` }, [
        el("dt", { text: label }), el("dd", {}, [value == null || value === "" ? el("span", { class: "ta-profile-empty", text: "Pendiente de completar" }) : value]),
      ]))),
    ]);
    const perfil = el("div", { class: "ta-profile-panel ta-vendor-profile" }, [
      el("section", { class: "ta-vendor-profile-hero" }, [avatar,
        el("div", { class: "ta-vendor-profile-copy" }, [
          el("span", { class: "ta-profile-eyebrow", text: "Perfil del colaborador" }),
          el("div", { class: "ta-vendor-name-line" }, [el("h2", { text: v.nombre_comercial }), el("span", { class: "ta-vendor-code", text: v.codigo || "Sin código" })]),
          el("p", { class: "ta-vendor-description", text: v.descripcion_comercial || "Información comercial y datos de contacto del colaborador." }),
          el("div", { class: "ta-vendor-statuses" }, [pill(v.activo ? "Colaborador activo" : "Colaborador inactivo", v.activo ? "ok" : ""), badge(ACCESO, v.acceso_estado || "sin_acceso"), p ? el("span", { class: "ta-vendor-country", text: `${p.flag} ${p.name}` }) : null]),
        ]),
      ]),
      el("div", { class: "ta-vendor-stats" }, [
        el("div", { class: "ta-vendor-stat" }, [el("span", { text: "Artículos activos" }), el("strong", { text: String(ap.length) }), el("small", { text: "En el catálogo" })]),
        el("div", { class: "ta-vendor-stat" }, [el("span", { text: "Aporte solidario" }), el("strong", { text: v.aporte_modo === "general" ? "Acuerdo general" : "Por artículo" }), el("small", { text: v.aporte_modo === "general" ? UI.pct(v.aporte_pct) : "Fijado en cada artículo" })]),
        el("div", { class: "ta-vendor-stat" }, [el("span", { text: "Liquidación" }), el("strong", { text: frec || "A demanda" }), el("small", { text: mon ? `${mon.code} · ${mon.name}` : (v.moneda || "Moneda pendiente") })]),
      ]),
      perfilSeccion("Datos comerciales", [["Nombre legal", v.nombre_legal], ["País", p ? `${p.flag} ${p.name}` : ""], ["Dirección", v.direccion], ["Identificación fiscal", v.identificacion_fiscal]]),
      perfilSeccion("Contacto y presencia", [["Persona de contacto", v.contacto_nombre], ["Correo comercial", v.contacto_email], ["Teléfono y WhatsApp", v.contacto_telefono && UI.formatoTelefono(v.contacto_telefono)], ["Teléfono público", v.telefono_publico && UI.formatoTelefono(v.telefono_publico)], ["Redes sociales", Object.entries(v.redes || {}).filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join(" · "), true]]),
      perfilSeccion("Pagos y liquidación", [["Moneda", mon ? `${mon.code} — ${mon.name}` : v.moneda], ["Frecuencia", frec], ["Instrucciones de pago", v.instrucciones_pago && el("span", { class: "ta-profile-preline", text: v.instrucciones_pago }), true],
        detalle.puede_ver_banco ? ["Datos bancarios", v.datos_bancarios && el("span", { class: "ta-profile-preline", text: v.datos_bancarios }), true] : ["Datos bancarios", "Restringidos · requiere permiso financiero vigente", true]]),
    ]);
    const acuerdo = el("div", { class: "ta-profile-panel", hidden: true }, [kvSec("Acuerdo solidario", [["Estado administrativo", pill(v.activo ? "Activo" : "Inactivo", v.activo ? "ok" : "")], ["Modalidad", v.aporte_modo === "general" ? "Porcentaje general del acuerdo" : "Por artículo (catálogo)"],
        v.aporte_modo === "general" ? ["Porcentaje del acuerdo", el("strong", { text: UI.pct(v.aporte_pct) })] : null,
        ap.length ? ["Artículos activos", ap.map((x) => `${x.nombre} · ${UI.pct(x.aporte_pct)}`).join("\n")] : ["Artículos activos", "Ninguno"]]),
      kvSec("Liquidación", [["Moneda operativa", mon ? `${mon.code} — ${mon.name}` : v.moneda], ["Frecuencia", frec], ["Referencia del acuerdo", v.acuerdo_referencia], ["Fecha del acuerdo", v.acuerdo_fecha], ["Condiciones", v.condiciones_liquidacion], ["Notas", v.acuerdo_notas]]),
    ]);
    const acceso = el("div", { class: "ta-profile-panel", hidden: true }, []);
    const hist = el("div", { class: "ta-profile-panel", hidden: true }, [el("p", { class: "muted", text: "Cargando historial…" })]);
    pintarExtrasColaborador(v, acceso, () => { dlg.close(); return renderVendedores(); }, detalle).catch((e) => acceso.replaceChildren(el("p", { class: "ui-field-error", text: e.message })));
    // Como en la app: acciones y campos en lenguaje claro (sin códigos internos ni JSON); los datos protegidos, como «modificado».
    must(client().rpc("tienda_vendedor_admin_historial", { p_vendedor: v.id })).then((rows) => hist.replaceChildren(...((rows || []).length ? (rows || []).map((r) => {
      const filas = cambiosHistorial(r.detalle);
      return el("div", { class: "ta-hist" }, [el("div", { class: "ta-hist-head" }, [el("strong", { text: ACCION_HIST[r.accion] || "Modificación" }), el("span", { class: "muted", text: fmtDate(r.fecha) })]),
        el("span", { class: "muted", text: r.usuario }),
        ...filas.map((x) => el("p", { class: "ta-hist-row" }, [el("strong", { text: `${x.campo}: ` }), x.texto]))]);
    }) : [el("p", { class: "muted", text: "Sin modificaciones registradas." })]))).catch((e) => hist.replaceChildren(el("p", { class:"ui-field-error", text:e.message })));
    const panels = [perfil, acuerdo, acceso, hist];
    const tabs = el("div", { class:"ta-profile-tabs", role:"tablist", "aria-label":"Secciones de la ficha del colaborador" }, ["Perfil","Acuerdo solidario","Acceso y permisos","Historial"].map((label,i)=>el("button", { class:`ta-profile-tab${i===0?" active":""}`, type:"button", role:"tab", "aria-selected":String(i===0), text:label, onclick:()=>{panels.forEach((n,j)=>n.hidden=j!==i);tabs.querySelectorAll("button").forEach((b,j)=>{b.classList.toggle("active",i===j);b.setAttribute("aria-selected",String(i===j));});} })));
    dlg = openModal(v.nombre_comercial, el("div", {}, [tabs, ...panels, pieConsulta({ close: () => dlg.close() }, can("store_vendors", "manage"), () => openVendedor(v, false, arts))]), { wide: true });
    for (const dd of dlg.overlay.querySelectorAll(".ta-kv dd")) dd.style.whiteSpace = "pre-line";
    };
    abrir().catch((e) => toast(e.message || "No se pudo cargar la ficha."));
  }
  const ACCION_HIST = { "vendedor.creado": "Colaborador creado", "vendedor.modificado": "Datos modificados", "portal.perfil_modificado": "Cambio propuesto por el colaborador", "perfil.aprobado": "Cambios aprobados", "perfil.rechazado": "Cambios rechazados" };
  const CAMPO_HIST = { nombre_comercial: "Nombre comercial", nombre_legal: "Nombre legal", descripcion_comercial: "Descripción", pais: "País", direccion: "Dirección", contacto_nombre: "Persona de contacto",
    contacto_email: "Correo comercial", contacto_telefono: "Teléfono de contacto", telefono_publico: "Teléfono para compradores", redes: "Redes sociales", instrucciones_pago: "Instrucciones de pago", datos_bancarios: "Datos bancarios",
    identificacion_fiscal: "Identificación fiscal", logo_url: "Logotipo", moneda: "Moneda", frecuencia_liquidacion: "Frecuencia de liquidación", condiciones_liquidacion: "Condiciones de liquidación", acuerdo_fecha: "Fecha del acuerdo",
    acuerdo_referencia: "Referencia del acuerdo", acuerdo_notas: "Notas del acuerdo", aporte_modo: "Modalidad del aporte", aporte_pct: "Aporte solidario", acceso_estado: "Acceso", user_id: "Cuenta vinculada", activo: "Estado" };
  /** Mismo criterio que la ficha de la app: tres formatos ({antes, despues} · {cambios} · {campo: "modificado"}) → filas legibles. */
  function cambiosHistorial(detalle) {
    if (!detalle || typeof detalle !== "object") return [];
    const filas = [];
    const valor = (k, x) => {
      if (x === null || x === undefined || x === "" || (typeof x === "object" && !Array.isArray(x) && !Object.keys(x).length)) return "—";
      if (k === "user_id") return "cuenta vinculada";
      if (k === "acceso_estado") return ((ACCESO[x] || [String(x)])[0]).toLowerCase();
      if (k === "aporte_pct") return UI.pct(x);
      if (k === "activo") return x ? "activo" : "desactivado";
      if (k === "frecuencia_liquidacion") return ({ a_demanda: "A demanda", semanal: "Semanal", quincenal: "Quincenal", mensual: "Mensual", trimestral: "Trimestral", otra: "Otra" })[x] || String(x);
      if (k === "aporte_modo") return x === "general" ? "Porcentaje general" : "Por artículo";
      if (typeof x === "object") return Object.entries(x).filter(([, y]) => y).map(([a, b]) => `${a}: ${b}`).join(" · ") || "—";
      return String(x);
    };
    const add = (k, antes, despues) => {
      if (!CAMPO_HIST[k]) return;
      if (antes === "modificado" || despues === "modificado") { filas.push({ campo: CAMPO_HIST[k], texto: "modificado (dato protegido)" }); return; }
      const a = valor(k, antes), d = valor(k, despues);
      if (a !== d) filas.push({ campo: CAMPO_HIST[k], texto: a === "—" ? d : `${a} → ${d}` });
    };
    if (detalle.cambios && typeof detalle.cambios === "object") Object.entries(detalle.cambios).forEach(([k, x]) => { if (x && typeof x === "object" && "despues" in x) add(k, x.antes, x.despues); else add(k, null, x); });
    else if (detalle.antes || detalle.despues) { const a = detalle.antes || {}, d = detalle.despues || {}; [...new Set([...Object.keys(a), ...Object.keys(d)])].forEach((k) => add(k, a[k], d[k])); }
    else Object.entries(detalle).forEach(([k, x]) => add(k, null, x));
    return filas;
  }
  const ACCESO = { sin_acceso: ["Sin acceso", ""], invitado: ["Invitación pendiente", "info"], activo: ["Acceso activo", "ok"], suspendido: ["Acceso suspendido", "bad"], bloqueado: ["Vinculación bloqueada", "bad"] };
  const ESTADO_INV = { pendiente: ["Pendiente", "info"], usada: ["Aceptada", "ok"], revocada: ["Revocada", ""], expirada: ["Caducada", "warn"], bloqueada: ["Bloqueada", "bad"] };
  const CAMPO_PERFIL = { nombre_legal: "Nombre legal", pais: "País", instrucciones_pago: "Instrucciones de pago", datos_bancarios: "Datos bancarios" };
  async function llamarManageUsers(body) {
    const { data: sess } = await client().auth.getSession();
    const r = await fetch(`${S.SUPABASE_URL}/functions/v1/manage-users`, { method: "POST", headers: { "Content-Type": "application/json", apikey: S.SUPABASE_ANON_KEY, Authorization: `Bearer ${sess && sess.session ? sess.session.access_token : S.SUPABASE_ANON_KEY}` }, body: JSON.stringify(body) });
    let j = {}; try { j = await r.json(); } catch (_) { j = {}; }
    return { status: r.status, ...j };
  }
  async function invitarColaborador(v, recargar) {
    if (UI.errorEmail(UI.normalizarEmail(v.contacto_email || ""), true) || !/^\+[1-9][0-9]{7,14}$/.test(String(v.contacto_telefono || ""))) {
      throw new Error("Antes de invitar, completa un correo comercial válido y un teléfono con prefijo internacional en la ficha. El correo de acceso puede coincidir con el comercial.");
    }
    const r = await ask({ title: `Invitar a ${v.nombre_comercial}`, note: { title: "Antes de enviar la invitación", icon: "✦", body: "El correo de acceso puede coincidir con el correo comercial o ser distinto.", items: [["Contacto comercial", v.contacto_email || "Pendiente"], ["Teléfono", UI.formatoTelefono(v.contacto_telefono) || "Pendiente"], ["Vigencia", "Un solo uso · 7 días"], ["Control", "Puedes revocarla cuando quieras"]] },
      confirmLabel: "Enviar invitación", fields: [{ key: "e", type: "email", label: "Correo de acceso / invitación", required: true, max: 200, value: v.contacto_email || "" }], validate: (x) => UI.errorEmail(UI.normalizarEmail(x.e), true) });
    if (!r) return;
    const email = UI.normalizarEmail(r.e).toLowerCase();
    let res = await llamarManageUsers({ action: "invite_collaborator", vendedorId: v.id, email, nombre: v.contacto_nombre || v.nombre_comercial });
    if (res.needsConfirmation) {
      const ok = await ask({ title: "Ese correo ya tiene cuenta", text: `${res.error} Cuenta: ${(res.cuenta && (res.cuenta.nombre || res.cuenta.email)) || email}.`, confirmLabel: "Invitar esa cuenta" });
      if (!ok) return;
      res = await llamarManageUsers({ action: "invite_collaborator", vendedorId: v.id, email, confirmExisting: true });
    }
    if (!res.ok) throw new Error(res.error || "No se pudo crear la invitación.");
    toast(res.message || "Invitación creada"); await recargar();
  }
  async function pintarExtrasColaborador(v, box, recargar, detalle = {}) {
    const manage = can("store_vendors", "manage");
    const nodos = [];
    // Perfil pendiente (datos sensibles propuestos por el colaborador)
    const pend = v.perfil_pendiente || {};
    if (Object.keys(pend).length) {
      const filas = Object.entries(pend).map(([k, nuevo]) => [CAMPO_PERFIL[k] || k, `${(k === "pais" ? UI.paisTexto(v[k]) : v[k]) || "—"}  →  ${(k === "pais" ? UI.paisTexto(nuevo) : nuevo) || "(vacío)"}`]);
      const sec = kvSec(`Cambios de perfil para revisar · ${fmtDate(v.perfil_pendiente_at)}`, filas);
      if (manage) sec.appendChild(el("div", { class: "ta-dialog-actions mt-acciones" }, [
        el("button", { class: "ta-btn small", type: "button", text: "Aprobar cambios", onclick: () => run(async () => { await must(client().rpc("tienda_vendedor_perfil_revisar", { p_vendedor: v.id, p_aprobar: true, p_motivo: null })); toast("Perfil actualizado"); await recargar(); }) }),
        el("button", { class: "ta-btn small ghost", type: "button", text: "Rechazar", onclick: () => run(async () => { const r = await ask({ title: "Rechazar cambios de perfil", confirmLabel: "Rechazar", danger: true, fields: [{ key: "m", type: "textarea", label: "Motivo (se envía al colaborador)", required: true, max: 500 }], validate: (x) => (x.m.length < 10 ? "Explica el motivo (mínimo 10 caracteres)." : "") }); if (!r) return; await must(client().rpc("tienda_vendedor_perfil_revisar", { p_vendedor: v.id, p_aprobar: false, p_motivo: r.m })); await procesarAvisos(); toast("Cambios rechazados"); await recargar(); }) })]));
      nodos.push(sec);
    }
    // Acceso a Mi Tienda Solidaria
    const acc = await must(client().rpc("tienda_colab_acceso_admin", { p_vendedor: v.id }));
    const invs = acc.invitaciones || [];
    const linked = detalle.cuenta;
    const secAcc = kvSec("Cuenta MCP930 y acceso", [["Estado", badge(ACCESO, acc.acceso_estado || "sin_acceso")], ["Cuenta vinculada", linked ? `${linked.nombre || ""}${linked.nombre ? " · " : ""}${linked.email}` : acc.cuenta ? `${acc.cuenta.nombre || ""}${acc.cuenta.nombre ? " · " : ""}${acc.cuenta.email}` : "Ninguna"],
      ["Estado de cuenta", linked?.estado || (acc.cuenta ? "Activa" : "Sin cuenta")], ["Correo de acceso", linked?.email || acc.cuenta?.email || "—"], ["Rol central", linked?.rol || "Sin rol central asignado"],
      ["Permisos efectivos", linked?.permisos?.length ? linked.permisos.join(" · ") : "Sin permisos adicionales"], ["Portal", `${location.origin}${location.pathname.replace(/[^/]*$/, "")}mi-tienda.html`]]);
    if (linked && state.superAdmin) secAcc.appendChild(el("p", { class:"ta-context-links" }, [el("a", { href:"admin.html#roles", text:"Abrir en Usuarios y roles de MCP930" }), el("a", { href:"admin.html#permisos", text:"Ver Roles y permisos centrales" })]));
    if (invs.length) secAcc.appendChild(el("ul", { class: "mt-invs" }, invs.slice(0, 5).map((i) => el("li", {}, [badge(ESTADO_INV, i.estado), ` ${i.email} · ${fmtDate(i.created_at)}`, i.estado === "pendiente" ? ` · caduca ${fmtDate(i.expira_at)}` : "", i.motivo ? ` · ${i.motivo}` : "",
      manage && i.estado === "pendiente" ? el("button", { class: "ta-btn small", type: "button", text: "Reenviar", onclick: () => run(async () => {
        // Una invitación nueva sustituye a la pendiente; si la cuenta aún no creó su contraseña, recibe un enlace nuevo.
        const ok = await ask({ title: "Reenviar invitación", text: `Se enviará un correo nuevo a ${i.email} con un enlace nuevo. El enlace anterior dejará de funcionar.`, confirmLabel: "Reenviar" }); if (!ok) return;
        let res = await llamarManageUsers({ action: "invite_collaborator", vendedorId: v.id, email: i.email, nombre: v.contacto_nombre || v.nombre_comercial });
        if (res.needsConfirmation) { const c = await ask({ title: "Ese correo ya tiene cuenta", text: res.error, confirmLabel: "Invitar esa cuenta" }); if (!c) return; res = await llamarManageUsers({ action: "invite_collaborator", vendedorId: v.id, email: i.email, confirmExisting: true }); }
        if (!res.ok) throw new Error(res.error || "No se pudo reenviar la invitación.");
        toast(res.message || "Invitación reenviada"); await recargar(); }) }) : null,
      manage && i.estado === "pendiente" ? el("button", { class: "ta-btn small ghost", type: "button", text: "Revocar", onclick: () => run(async () => { const r = await ask({ title: "Revocar invitación", text: i.email, confirmLabel: "Revocar", danger: true, fields: [{ key: "m", label: "Motivo (opcional)", max: 300 }] }); if (!r) return; await must(client().rpc("tienda_colab_invitacion_revocar", { p_id: i.id, p_motivo: r.m || null })); toast("Invitación revocada"); await recargar(); }) }) : null]))));
    // 2026-12-13: vinculación bloqueada → motivo y salida clara (nunca «Invitación pendiente»).
    const bloqueo = acc.acceso_estado === "bloqueado" ? invs.find((i) => i.estado === "bloqueada") : null;
    if (bloqueo) secAcc.appendChild(el("p", { class: "ta-aviso-bloqueo", role: "note" }, [el("strong", { text: "No se pudo vincular la cuenta. " }),
      `${bloqueo.email}: ${bloqueo.motivo || "la cuenta no puede ser colaborador"}. Envía una invitación nueva a otro correo, o quita antes a esa cuenta su rol o permisos en Usuarios y roles y vuelve a invitarla.`]));
    const accs = el("div", { class: "ta-dialog-actions mt-acciones" });
    if (manage && !acc.cuenta && v.activo && !invs.some((i) => i.estado === "pendiente")) accs.appendChild(el("button", { class: "ta-btn small", type: "button", text: invs.length ? "Enviar una invitación nueva" : "Invitar a Mi Tienda Solidaria", onclick: () => run(() => invitarColaborador(v, recargar)) }));
    if (manage && acc.cuenta && ["activo", "suspendido"].includes(acc.acceso_estado)) {
      const activo = acc.acceso_estado === "activo";
      accs.appendChild(el("button", { class: `ta-btn small ${activo ? "ghost" : "soft"}`, type: "button", text: activo ? "Suspender acceso" : "Reactivar acceso", onclick: () => run(async () => {
        const r = await ask({ title: activo ? "Suspender acceso" : "Reactivar acceso", text: activo ? "La cuenta deja de entrar en Mi Tienda Solidaria (se retira su rol). Sus artículos, pedidos e historial se conservan." : "La cuenta recupera el rol de colaborador.", confirmLabel: activo ? "Suspender" : "Reactivar", danger: activo,
          fields: [{ key: "m", type: "textarea", label: "Motivo", required: true, max: 500 }], validate: (x) => (x.m.length < 10 ? "Indica el motivo (mínimo 10 caracteres)." : "") });
        if (!r) return; await must(client().rpc("tienda_colab_acceso", { p_vendedor: v.id, p_activo: !activo, p_motivo: r.m })); toast(activo ? "Acceso suspendido" : "Acceso reactivado"); await recargar(); }) }));
    }
    if (!manage && !acc.cuenta) secAcc.appendChild(el("p", { class: "ui-field-hint", text: "Necesitas el permiso «Administrar colaboradores» para vincular una cuenta MCP930." }));
    if (accs.children.length) secAcc.appendChild(accs);
    nodos.push(secAcc);
    // Historial del acuerdo (antes/después, autor, fecha y motivo)
    let hist = []; try { hist = (await must(client().rpc("tienda_acuerdo_historial", { p_vendedor: v.id }))) || []; } catch (_) { hist = []; }
    const txtAc = (x) => (x == null ? "sin fijar" : typeof x === "object" ? (x.modo === "general" ? `general ${UI.pct(x.pct)}` : "por artículo") : UI.pct(x));
    nodos.push(el("section", { class: "ta-detail-sec" }, [el("h3", { text: "Historial del acuerdo" }), hist.length ? el("ul", { class: "mt-invs" }, hist.map((h) => el("li", {},
      [el("strong", { text: fmtDate(h.fecha) }), ` · ${h.responsable} · `, h.detalle.articulo ? `«${h.detalle.articulo}» ` : "", `${txtAc(h.detalle.antes)} → ${txtAc(h.detalle.despues)}`, h.detalle.motivo ? el("span", { class: "sub", text: ` Motivo: ${h.detalle.motivo}` }) : null])))
      : el("p", { class: "muted", text: "Sin cambios registrados." })]));
    box.replaceChildren(...nodos);
  }

  function openArticleEditor(article) {
    const isNew = !article;
    const readOnly = !isNew && !can("store_articles", "edit");
    const a = article || { id: (crypto.randomUUID ? crypto.randomUUID() : null), estado: "borrador", itbis_pct: impuestoDe(null).pct, descuento_pct: 0, aporte_pct: "", usa_variantes: false, tienda_variantes: [], tienda_imagenes: [] };
    const model = {
      variantes: (a.tienda_variantes || []).map((v) => ({ ...v })),
      imagenes: (a.tienda_imagenes || []).slice().sort((x, y) => x.orden - y.orden).map((i) => ({ ...i })),
      usa: !!a.usa_variantes,
    };
    if (!model.variantes.length) model.variantes.push({ id: null, talla: "", color: "", cantidad: 0, reservada: 0 });
    const simbolo = (state.config && state.config.simbolo) || "RD$";
    const precio = UI.importe({ value: a.precio ?? "", simbolo, ariaLabel: "Precio sin impuestos" });
    const descuento = UI.porcentaje({ value: a.descuento_pct ?? 0, ariaLabel: "Descuento" });
    const itbis = UI.porcentaje({ value: a.itbis_pct ?? 18, ariaLabel: "Impuesto" });
    const aporte = UI.porcentaje({ value: a.aporte_pct ?? "", min: 0.01, ariaLabel: "Aporte solidario" });
    const f = {
      nombre: el("input", { type: "text", maxlength: "160", value: a.nombre || "" }), sku: el("input", { type: "text", maxlength: "60", value: a.sku || "", autocapitalize: "characters", spellcheck: "false" }),
      descripcion: el("textarea", { maxlength: "4000", rows: "4" }),
      categoria: UI.combobox({ ariaLabel: "Categoría", placeholder: "Elige una categoría", value: a.categoria_id || "", options: state.categorias.filter((c) => c.activa || c.id === a.categoria_id).map((c) => ({ value: c.id, label: c.nombre })) }),
      vendedor: UI.combobox({ ariaLabel: "Colaborador", placeholder: "Elige el colaborador", value: a.vendedor_id || "", options: state.vendedores.filter((v) => v.activo || v.id === a.vendedor_id).map((v) => ({ value: v.id, label: v.nombre, sub: `${v.codigo}${v.activo ? "" : " · inactivo"}` })) }),
      precio: precio.input, descuento: descuento.input, itbis: itbis.input, aporte: aporte.input,
    };
    f.descripcion.value = a.descripcion || "";
    const C = {
      nombre: UI.campo("Nombre", f.nombre, { required: true }), sku: UI.campo("Código SKU", f.sku, { required: true, hint: "Único por artículo." }),
      descripcion: UI.campo("Descripción", f.descripcion, { required: true, full: true }), categoria: UI.campo("Categoría", f.categoria, { required: true }),
      vendedor: UI.campo("Colaborador", f.vendedor, { required: true, hint: "Obligatorio para publicar." }),
      precio: UI.campo("Precio sin impuestos", precio, { required: true }),
      descuento: UI.campo("Descuento", descuento), itbis: UI.campo("Impuesto", itbis, { hint: " " }),
      aporte: UI.campo("Aporte solidario", aporte, { required: true, hint: "Porcentaje de la venta neta (sin impuestos) que el colaborador aporta a la comunidad. Mayor que 0 % y hasta 100 %." }),
    };
    // DR-UX04: el aporte por artículo solo lo fija quien tiene el permiso de acuerdos; un cambio exige justificación.
    const puedeAcuerdo = can("store_agreements", "manage");
    f.aporteMotivo = el("textarea", { rows: "2", maxlength: "500", placeholder: "Por qué cambia el aporte (mínimo 10 caracteres)" });
    C.aporteMotivo = UI.campo("Justificación del cambio de aporte", f.aporteMotivo, { required: true, full: true, hint: "Se aplica a pedidos nuevos, queda en el historial del acuerdo y se notifica al colaborador." });
    const aporteOriginal = a.aporte_pct != null && a.aporte_pct !== "" ? String(Number(a.aporte_pct)) : "";
    f.aporteFijo = () => { const v = state.vendedores.find((x) => x.id === f.vendedor.value); return !!(v && v.aporte_modo === "general" && v.aporte_pct != null); };
    f.puedeAcuerdo = puedeAcuerdo;
    f.aporteCambia = () => !f.aporteFijo() && f.aporte.value.trim() !== "" && String(Number(f.aporte.value)) !== aporteOriginal;
    const pintarMotivo = () => { C.aporteMotivo.hidden = isNew || !puedeAcuerdo || !f.aporteCambia(); };
    f.aporte.addEventListener("input", pintarMotivo);
    const calc = el("div", { class: "ta-calc", "aria-live": "polite" });
    const drawCalc = () => {
      const p = Number(f.precio.value), d = Number(f.descuento.value) || 0, i = Number(f.itbis.value) || 0, ap = Number(f.aporte.value);
      if (!(p >= 0) || f.precio.value === "") { calc.replaceChildren(el("small", { text: "Introduce el precio para ver el desglose por unidad." })); return; }
      const c = T.calcLine({ precio: p, descuento_pct: d, itbis_pct: i }, 1);
      const aporteImp = ap > 0 ? Math.round(Math.round(c.neta * 100) * ap / 100) / 100 : null;
      calc.replaceChildren(el("strong", { text: "Desglose por unidad (informativo)" }),
        el("div", {}, [el("span", { text: "Precio" }), el("span", { text: money(c.subtotal) })]),
        d > 0 ? el("div", {}, [el("span", { text: `Descuento ${UI.pct(d)}` }), el("span", { text: `− ${money(c.descuento)}` })]) : null,
        el("div", {}, [el("span", { text: "Importe neto (base del aporte)" }), el("span", { text: money(c.neta) })]),
        el("div", {}, [el("span", { text: `${impuestoDe(f.vendedor.value || null).nombre} ${UI.pct(i)}` }), el("span", { text: money(c.itbis) })]),
        el("div", {}, [el("span", { text: "Precio al comprador" }), el("span", { text: money(c.total) })]),
        el("div", { class: "hl" }, [el("span", { text: ap > 0 ? `Aporte solidario ${UI.pct(ap)}` : "Aporte solidario —" }), el("span", { text: aporteImp != null ? money(aporteImp) : "—" })]),
        el("small", { text: "El servidor recalcula cada pedido con estas mismas reglas y redondeo." }));
    };
    [f.precio, f.descuento, f.itbis, f.aporte].forEach((n) => n.addEventListener("input", drawCalc));
    // Colaborador con acuerdo general: el aporte del artículo es el del acuerdo (la base de datos también lo impone).
    const aporteHint = C.aporte.querySelector(".ui-field-hint"); const hintBase = aporteHint ? aporteHint.textContent : "";
    const syncAporte = () => {
      const v = state.vendedores.find((x) => x.id === f.vendedor.value);
      const fijo = !!(v && v.aporte_modo === "general" && v.aporte_pct != null);
      if (fijo) f.aporte.value = String(Number(v.aporte_pct));
      f.aporte.disabled = readOnly || fijo || !puedeAcuerdo;
      if (aporteHint) aporteHint.textContent = fijo ? `Fijado por el acuerdo general con ${v.nombre}: ${UI.pct(v.aporte_pct)}. Se cambia en la ficha del colaborador.`
        : (!puedeAcuerdo ? (aporteOriginal ? "Lo modifica quien tiene el permiso «Gestionar acuerdos solidarios»." : "Pendiente: lo fija quien tiene el permiso «Gestionar acuerdos solidarios» antes de publicar.") : hintBase);
      syncImpuesto(); pintarMotivo(); drawCalc();
    };
    // Impuesto por país: el del país del colaborador. En un artículo nuevo se propone su porcentaje (mientras no se toque a mano).
    const impHint = C.itbis.querySelector(".ui-field-hint"); let impTocado = !isNew;
    f.itbis.addEventListener("input", () => { impTocado = true; });
    const syncImpuesto = () => {
      const imp = impuestoDe(f.vendedor.value || null);
      if (!impTocado && !readOnly) f.itbis.value = String(Number(imp.pct));
      if (impHint) impHint.textContent = `${impuestoTexto(imp)}: ${UI.pct(imp.pct)} según Configuración. Puedes cambiarlo en este artículo (p. ej. 0 % si está exento).`;
    };
    syncImpuesto();
    f.vendedor.onChange = syncAporte;

    // ---- Inventario e imágenes: editores compartidos del kit (también los usa Mi Tienda Solidaria) ----
    const err = el("p", { class: "ui-field-error", role: "alert", hidden: true });
    const inv = UI.editorInventario(model, { readOnly }); const varBox = inv.nodo; const drawVariants = inv.draw;
    const ims = UI.editorImagenes(model, { readOnly, onError: (m) => { err.textContent = m; err.hidden = false; } }); const imgBox = ims.nodo; const drawImages = ims.draw;

    const save = el("button", { class: "ta-btn", type: "button", text: isNew ? "Crear artículo" : "Guardar cambios" });
    const dlg = openModal(isNew ? "Nuevo artículo" : (readOnly ? a.nombre : "Editar artículo"), el("div", {}, [
      !isNew ? el("p", { class: "muted", style: "margin:0 0 8px" }, ["Estado: ", badge(ESTADO_ART, a.estado), " · se cambia con Publicar, Retirar o Desactivar en la lista."]) : el("p", { class: "ta-note", text: "Se guarda como borrador. Publícalo desde la lista cuando esté listo." }),
      UI.seccion("Información general", [C.nombre, C.sku, C.descripcion, C.categoria, C.vendedor]),
      (() => { // Como en la app: precio + descuento e impuesto + aporte en dos filas alineadas; la explicación del aporte, debajo y a lo ancho.
        const sec = UI.seccion("Precio y aporte solidario", [C.precio, C.descuento, C.itbis, C.aporte, el("div", { class: "full ta-precio-nota" }, aporteHint ? [aporteHint] : []), C.aporteMotivo, el("div", { class: "full" }, [calc])]);
        sec.classList.add("ta-precios"); return sec; })(),
      el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Imágenes" }), el("div", { style: "margin-top:12px" }, [imgBox])]),
      el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Inventario" }), el("p", { class: "ui-section-desc", text: "Las existencias se llevan por combinación de talla y color." }), varBox]),
      err, readOnly ? null : el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar", onclick: () => dlg.close() }), save]),
    ]), { wide: true });
    if (readOnly) { dlg.overlay.querySelectorAll("input,select,textarea").forEach((n) => { n.disabled = true; }); f.categoria.disabled = true; f.vendedor.disabled = true; }
    drawVariants(); drawImages(); syncAporte();

    save.addEventListener("click", () => run(async () => {
      err.hidden = true;
      const { campos, otros } = validateArticle(f, model, C);
      if (campos || otros.length) {
        err.textContent = [campos ? (campos > 1 ? `Revisa los ${campos} campos marcados.` : "Revisa el campo marcado.") : "", ...otros].filter(Boolean).join(" "); err.hidden = false;
        const first = dlg.overlay.querySelector(".ui-field.invalid input, .ui-field.invalid button, .ui-field.invalid textarea"); if (first) first.focus(); return;
      }
      save.disabled = true; save.textContent = "Guardando…";
      try { await persistArticle(a, isNew, f, model); dlg.close(); await renderArticulos(); toast(isNew ? "Artículo creado" : "Cambios guardados"); }
      catch (e) { err.textContent = e.message; err.hidden = false; save.disabled = false; save.textContent = isNew ? "Crear artículo" : "Guardar cambios"; }
    }));
  }

  function validateArticle(f, model, C) {
    const p = []; let campos = 0; const num = (v) => (v === "" ? NaN : Number(v)); const set = (k, m) => { if (C && C[k]) C[k].setError(m); if (m) campos += 1; };
    set("nombre", f.nombre.value.trim() ? "" : "El nombre es obligatorio.");
    set("descripcion", f.descripcion.value.trim() ? "" : "La descripción es obligatoria.");
    set("sku", f.sku.value.trim() ? "" : "El SKU es obligatorio.");
    set("categoria", f.categoria.value ? "" : "Elige una categoría.");
    set("vendedor", f.vendedor.value ? "" : "Elige el colaborador del artículo.");
    const pr = num(f.precio.value), d = num(f.descuento.value), i = num(f.itbis.value), ap = num(f.aporte.value);
    const dec2 = (v) => Number.isFinite(v) && Math.round(v * 100) === Math.round(v * 100 * 1e6) / 1e6;
    set("precio", pr >= 0 && dec2(pr) ? "" : "El precio debe ser un importe de 0 o más, con hasta 2 decimales.");
    set("descuento", d >= 0 && d <= 100 && dec2(d) ? "" : "El descuento debe estar entre 0 % y 100 %.");
    set("itbis", i >= 0 && i <= 100 && dec2(i) ? "" : "El impuesto debe estar entre 0 % y 100 %.");
    set("aporte", !f.puedeAcuerdo && f.aporte.value.trim() === "" ? "" : (ap > 0 && ap <= 100 && dec2(ap) ? "" : "El aporte solidario debe ser mayor que 0 % y no superar el 100 % (hasta 2 decimales)."));
    if (C && C.aporteMotivo && !C.aporteMotivo.hidden) set("aporteMotivo", f.aporteMotivo.value.trim().length >= 10 ? "" : "Explica el cambio de aporte (mínimo 10 caracteres).");
    const seen = new Set();
    if (model.usa && !model.variantes.some((v) => v.talla || v.color)) p.push("Elige al menos una talla o un color.");
    model.variantes.forEach((v) => {
      const q = Number(v.cantidad); if (!Number.isInteger(q) || q < 0) p.push("Las existencias deben ser números enteros de 0 o más.");
      const k = `${v.talla.trim().toLowerCase()}|${v.color.trim().toLowerCase()}`; if (seen.has(k)) p.push("Hay combinaciones repetidas."); seen.add(k);
      if (v.reservada > q) p.push("Las existencias no pueden ser menores que las unidades reservadas.");
    });
    if (model.imagenes.length > 10) p.push("Máximo 10 imágenes.");
    return { campos, otros: [...new Set(p)] };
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
      precio: Number(f.precio.value), descuento_pct: Number(f.descuento.value), itbis_pct: Number(f.itbis.value), usa_variantes: model.usa,
      vendedor_id: f.vendedor.value || null };
    // El aporte va aparte: con acuerdo general se copia el del acuerdo (la base lo admite); si no, lo fija la función protegida.
    if (f.aporteFijo()) fields.aporte_pct = Number(f.aporte.value);
    // 2) Artículo.
    if (isNew) await must(c.from("tienda_articulos").insert({ id: a.id, ...fields, estado: "borrador" }));
    else await must(c.from("tienda_articulos").update(fields).eq("id", a.id));
    if (f.puedeAcuerdo && f.aporteCambia()) {
      await must(c.rpc("tienda_articulo_aporte_fijar", { p_articulo: a.id, p_pct: Number(f.aporte.value),
        p_motivo: isNew ? "Aporte inicial al dar de alta el artículo" : f.aporteMotivo.value.trim() }));
    }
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
    const q = el("input", { type: "search", placeholder: "Número, nombre o teléfono…", "aria-label": "Buscar órdenes" });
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
      const text = T.textoBusqueda(q.value).replace(/[%,()]/g, "");
      if (text) query = query.or(`numero.ilike.%${text}%,nombre.ilike.%${text}%,apellido.ilike.%${text}%,telefono.ilike.%${text}%`);
      const rows = await must(query);
      list.replaceChildren();
      if (!rows.length) list.appendChild(el("div", { class: "t-empty" }, [el("h2", { text: "Sin órdenes" }), el("p", { text: "No hay órdenes con esos filtros." })]));
      rows.forEach((o) => list.appendChild(el("div", { class: "ta-row" }, [
        el("div", { class: "thumb", style: "display:grid;place-items:center;font-weight:700", text: "#" }),
        el("div", {}, [el("h3", { text: o.numero }), el("small", { text: `${o.nombre} ${o.apellido} · ${UI.formatoTelefono(o.telefono)}${o.whatsapp ? " · WhatsApp" : ""}${o.email ? ` · ${o.email}` : ""}` }), el("small", { text: (o.tienda_orden_lineas || []).map((l) => `${l.cantidad}× ${l.nombre}`).join(", ") }),
          (o.tienda_orden_vendedores || []).length ? el("small", { text: `${(o.tienda_orden_vendedores || []).length > 1 ? `${o.tienda_orden_vendedores.length} colaboradores: ` : "Colaborador: "}${o.tienda_orden_vendedores.map((x) => x.vendedor_nombre || "sin asignar").join(", ")}` }) : null, el("small", { text: `${fmtDate(o.created_at)} · total ${money(o.total)} · aporte solidario ${money(o.aporte_total)}` }),
          o.estado_pago === "pendiente" && ["recibida", "en_proceso"].includes(o.estado) && o.reserva_vence_at ? el("small", { class: "reserva", text: `Reserva vence ${fmtDate(o.reserva_vence_at)} · restan ${restante(o.reserva_vence_at)}` }) : null,
          o.estado === "expirada" && o.expirada_at ? el("small", { class: "reserva", text: `Expiró ${fmtDate(o.expirada_at)} · inventario liberado` }) : null,
          el("div", { class: "meta" }, [badge(ESTADO_ORD, o.estado), badge(ESTADO_PAGO, o.estado_pago)])]),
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
    pintar(turno, el("div", { class: "ta-head" }, [el("div", {}, [el("h2", { text: "Órdenes" }), el("p", { text: "Cada colaborador de un pedido es una operación con su pago, entrega y aporte propios." })])]),
      resumen, el("div", { class: "ta-bar" }, [(() => { const c = UI.campo("Buscar", q); c.classList.add("grow"); return c; })(), UI.campo("Estado", est), UI.campo("Pago", pago), UI.campo("Desde", desde), UI.campo("Hasta", hasta)]), list);
    await loadAll();
  }

  const digits = (s) => String(s || "").replace(/\D/g, "");

  async function openOrder(id, onChange) {
    const o = await must(client().rpc("tienda_orden_admin", { p_orden: id }));
    const notifs = await must(client().from("tienda_notificaciones").select("*").eq("orden_id", id).order("created_at"));
    const ops = o.operaciones || [];
    // Avisos del colaborador. Desde 2026-12-13 confirma pago, entrega y cancelación directamente; aquí solo quedan avisos antiguos sin reflejar.
    try { const decl = (await must(client().from("tienda_orden_vendedores").select("id,colab_pago_declarado_at,colab_pago_referencia,colab_entrega_declarada_at,colab_cancelacion_solicitada_at,colab_reembolso_solicitado_at,colab_nota").eq("orden_id", id))) || [];
      decl.forEach((d) => { const s = ops.find((x) => x.id === d.id); if (s) Object.assign(s, d); }); } catch (_) { /* sin columnas (base anterior): sin avisos del colaborador */ }
    const c = o.comprador || {};
    const waUrl = c.whatsapp ? T.whatsappUrl(c.nombre, o.numero, c.telefono) : null;
    // Como en la app: tarjeta «Comprador» con teléfono y correo en filas con icono.
    const contact = el("div", { class: "ta-od-card" }, [
      el("span", { class: "ta-od-cap", text: "Comprador" }),
      el("strong", { class: "ta-od-name", text: `${c.nombre} ${c.apellido}` }),
      el("a", { class: "ta-od-row", href: `tel:${c.telefono}` }, [el("span", { class: "ta-od-ico", "aria-hidden": "true", text: "☎" }), UI.formatoTelefono(c.telefono), c.whatsapp ? el("span", { class: "ta-od-tag", text: "WhatsApp" }) : null]),
      c.email ? el("a", { class: "ta-od-row", href: `mailto:${c.email}?subject=${encodeURIComponent(`Tu orden ${o.numero}`)}` }, [el("span", { class: "ta-od-ico", "aria-hidden": "true", text: "✉" }), c.email])
        : el("p", { class: "muted", text: "No indicó correo." }),
      o.observaciones ? el("p", { class: "ta-od-note", text: o.observaciones }) : null,
      waUrl ? el("a", { class: "ta-btn small soft", href: waUrl, target: "_blank", rel: "noopener noreferrer", text: "Contactar por WhatsApp" }) : (c.whatsapp ? el("p", { class: "muted", text: "El teléfono no tiene un formato válido para WhatsApp." }) : null)]);
    const sums = el("div", { class: "ta-calc ta-od-sums" }, [el("div", {}, [el("span", { text: "Subtotal" }), el("span", { text: money(o.subtotal) })]), Number(o.descuento_total) > 0 ? el("div", {}, [el("span", { text: "Descuentos" }), el("span", { text: `− ${money(o.descuento_total)}` })]) : null,
      ...T.desgloseImpuestos(o).map((i) => el("div", {}, [el("span", { text: i.nombre }), el("span", { text: money(i.importe) })])), el("div", {}, [el("strong", { text: "Total del pedido" }), el("strong", { text: money(o.total) })]),
      el("div", { class: "hl" }, [el("span", { text: "Aporte solidario total" }), el("span", { text: money(o.aporte_total) })])]);
    const actions = el("div", { class: "ta-dialog-actions", style: "flex-wrap:wrap" });
    let dlg;
    // F-RC4-2: el aviso sale cuando la lista ya está recargada; antes, un clic durante la recarga se descartaba sin respuesta.
    const after = async () => { dlg.close(); await onChange(); toast("Orden actualizada"); procesarAvisos(); };
    const reservaViva = o.estado_pago === "pendiente" && ["recibida", "en_proceso"].includes(o.estado);
    const button = (box, label, fn, cls) => box.appendChild(el("button", { class: `ta-btn small ${cls || "soft"}`, type: "button", text: label, onclick: () => run(async () => { const done = await fn(); if (done !== false) await after(); }) }));
    const act = (label, fn, cls) => button(actions, label, fn, cls);
    const call = (fn, args) => must(client().rpc(fn, args));
    const lineTable = (lineas, conAporte) => el("div", { class: "ta-table-wrap", style: "margin:8px 0" }, [el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, [["Artículo"], ["Cant.", 1], ["P. unit.", 1], ["Desc.", 1], [T.etiquetaImpuesto(lineas), 1], ["Total", 1], conAporte ? ["Aporte solidario", 1] : null].filter(Boolean).map(([h, n]) => el("th", { class: n ? "num" : null, text: h })))]),
      el("tbody", {}, lineas.map((l) => el("tr", {}, [
        el("td", { class: "wrap" }, [el("strong", { text: l.nombre }), el("span", { class: "sub", text: [l.talla && `Talla ${l.talla}`, l.color].filter(Boolean).join(" · ") }),
          Number(l.reemb_total) > 0 ? el("span", { class: "sub", text: `Reembolsado ${money(l.reemb_total)}${l.cantidad_reembolsada ? ` (${l.cantidad_reembolsada} u.)` : ""}` }) : null]),
        el("td", { class: "num", text: String(l.cantidad) }), el("td", { class: "num", text: money(l.precio_unitario) }),
        el("td", { class: "num", text: Number(l.descuento) > 0 ? `− ${money(l.descuento)}` : "—" }), el("td", { class: "num", text: money(l.itbis) }), el("td", { class: "num", text: money(l.total) }),
        conAporte ? el("td", { class: "num" }, [money(l.aporte), l.aporte_pct != null ? el("span", { class: "sub", text: UI.pct(l.aporte_pct) }) : null]) : null])))])]);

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
        const r = await ask({ title: "Cancelar orden", cancelLabel: "Volver", text: "Se liberan las existencias reservadas. No se puede deshacer.", confirmLabel: "Cancelar orden", danger: true, fields: [{ key: "motivo", label: "Motivo", type: "textarea", required: true }] });
        if (!r) return false; await call("tienda_cancelar_orden", { p_orden: id, p_motivo: r.motivo });
      }, "danger");
      if (finCan("refund") && o.estado_pago === "pagado") act("Reembolsar", async () => {
        const r = await ask({ title: "Reembolsar orden", text: "Reembolso total de lo pagado. Si su aporte ya se liquidó, queda un crédito a favor del colaborador.", confirmLabel: "Reembolsar", danger: true,
          fields: [{ key: "nota", label: "Nota del reembolso", type: "textarea", required: true }, { key: "reponer", type: "checkbox", label: "Devolver los artículos al inventario" }] });
        if (!r) return false; await call("tienda_reembolsar_orden", { p_orden: id, p_nota: r.nota, p_reponer_inventario: !!r.reponer });
      }, "danger");
      body = el("div", {}, [lineTable(o.lineas || [], true)]);
    } else {
      // RC6 (DR-47): cada colaborador es una operación con pago, entrega, cancelación y reembolso propios.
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

    const nBox = el("section", { class: "ta-detail-sec" }, [el("h3", { text: "Avisos por correo" }), notifs.length ? el("ul", { class: "ta-notifs" }, notifs.map((n) => avisoItem(n))) : el("p", { class: "muted", text: "Sin avisos registrados." }),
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
    const reservaBox = (reservaViva && o.reserva_vence_at) || o.estado === "expirada" || (o.prorrogas || []).length ? el("div", { class: "ta-od-reservas" }, [
      reservaViva && o.reserva_vence_at ? el("div", { class: "ta-od-reserva" }, [el("span", { "aria-hidden": "true", text: "◷" }), `Reserva hasta ${fmtDate(o.reserva_vence_at)} · quedan ${restante(o.reserva_vence_at)}`]) : null,
      o.estado === "expirada" ? el("div", { class: "ta-od-reserva bad" }, [el("span", { "aria-hidden": "true", text: "!" }), `Expiró ${fmtDate(o.expirada_at)}: inventario liberado. Si la persona sigue interesada, debe generar una orden nueva.`]) : null,
      ...(o.prorrogas || []).map((p) => el("p", { class: "muted", text: `Prórroga ${fmtDate(p.fecha)}: ${fmtDate(p.anterior)} → ${fmtDate(p.nueva)} · ${p.motivo}` }))]) : null;
    dlg = openModal(`Orden ${o.numero}`, el("div", { class: "ta-od" }, [el("div", { class: "ta-od-head" }, [badge(ESTADO_ORD, o.estado), badge(ESTADO_PAGO, o.estado_pago), el("span", { class: "muted", text: fmtDate(o.fecha) })]), contact, reservaBox,
      body, sums, actions, nBox]), { wide: true });
  }

  // Una operación (colaborador) del pedido: estado, importes, aporte, liquidación, reembolsos y sus acciones.
  function declaracionesColab(s) {
    const d = [s.colab_pago_declarado_at && s.estado_pago === "pendiente" && `Pago informado el ${fmtDate(s.colab_pago_declarado_at)}${s.colab_pago_referencia ? ` (ref. ${s.colab_pago_referencia})` : ""}`,
      s.colab_entrega_declarada_at && s.estado !== "entregada" && `Entrega informada el ${fmtDate(s.colab_entrega_declarada_at)}`, s.colab_cancelacion_solicitada_at && s.estado !== "cancelada" && `Cancelación solicitada el ${fmtDate(s.colab_cancelacion_solicitada_at)}`,
      s.colab_reembolso_solicitado_at && `Reembolso solicitado el ${fmtDate(s.colab_reembolso_solicitado_at)}`].filter(Boolean);
    if (!d.length) return null;
    return el("div", { class: "ta-note mt-decl" }, [el("strong", { text: "Informado por el colaborador (aún sin aplicar)" }), el("ul", {}, d.map((t) => el("li", { text: t }))), s.colab_nota ? el("p", { text: `Nota: ${s.colab_nota}` }) : null]);
  }
  function opCard(o, s, lineas, justs, { button, call, lineTable }) {
    const acts = el("div", { class: "ta-dialog-actions", style: "flex-wrap:wrap;justify-content:flex-start" });
    const btn = (label, fn, cls) => button(acts, label, fn, cls);
    const viva = !["cancelada", "expirada"].includes(s.estado);
    const pagada = ["pagado", "reembolsado_parcial"].includes(s.estado_pago);
    const nombre = s.vendedor_nombre || "Sin colaborador (pedido anterior a RC6)";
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
      const r = await ask({ title: "Cancelar operación", cancelLabel: "Volver", text: `Se liberan las existencias reservadas de ${nombre}. Las demás operaciones del pedido no cambian. No se puede deshacer.`, confirmLabel: "Cancelar operación", danger: true, fields: [{ key: "motivo", label: "Motivo", type: "textarea", required: true }] });
      if (!r) return false; await call("tienda_op_cancelar", { p_operacion: s.id, p_motivo: r.motivo });
    }, "danger");
    // Regla de la propietaria (2026-12-13): el reembolso de una operación lo hace solo el colaborador, desde Mi Tienda.
    if (can("store_vendors", "manage") && s.legado && !s.vendedor_id && state.vendedores.length) btn("Asignar colaborador", async () => {
      const r = await ask({ title: `Asignar colaborador · ${s.referencia}`, text: "Pedido anterior a RC6: la clasificación es manual, queda auditada y no cambia importes.", confirmLabel: "Asignar",
        fields: [{ key: "v", label: "Colaborador", type: "select", options: state.vendedores.map((v) => [v.id, `${v.nombre} (${v.codigo})`]) }, { key: "motivo", label: "Motivo (mínimo 10 caracteres)", type: "textarea", required: true }] });
      if (!r) return false; await call("tienda_clasificar_operacion", { p_operacion: s.id, p_vendedor: r.v, p_motivo: r.motivo });
    });
    const liq = s.liquidacion ? `Liquidación ${s.liquidacion.numero} (${lbl(ESTADO_LIQ)(s.liquidacion.estado)})` : (s.liquidada_rc5 ? "Aporte entregado con el sistema anterior (RC5)" : "");
    // DEC-4: contacto MANUAL con el colaborador por WhatsApp (enlace wa.me, sin API ni envíos automáticos). Mensaje mínimo, sin importes.
    const telV = digits(s.vendedor_contacto && s.vendedor_contacto.telefono);
    const waV = telV.length >= 10 ? `https://wa.me/${telV}?text=${encodeURIComponent(`Hola, te escribimos de Mujeres con Propósito sobre la operación ${s.referencia} de la Tienda Solidaria.`)}` : null;
    if (waV) acts.appendChild(el("a", { class: "ta-btn small ghost", href: waV, target: "_blank", rel: "noopener noreferrer", text: "WhatsApp al colaborador" }));
    if (s.vendedor_contacto && !s.vendedor_contacto.tiene_email && s.vendedor_id) acts.appendChild(el("span", { class: "muted", text: "Este colaborador no tiene correo: no recibe avisos automáticos." }));
    const reembolsos = (s.reembolsos || []).map((r) => {
      const js = justs.filter((j) => j.reembolso_id === r.id);
      const box = el("li", {}, [`${r.fecha} · ${money(r.total)} · aporte ${money(r.aporte)}${r.aporte_ya_liquidado ? " (ya pagado → se descuenta de su próxima liquidación)" : ""} · ${r.motivo}`,
        ` · ${EJECUCION[r.estado_ejecucion] || (r.ejecutado_at ? "declarado ejecutado" : "pendiente de ejecutar por el colaborador")}${r.ejecutado_at ? ` (${r.ejecutado_referencia || "sin referencia"})` : ""}`, r.excepcional ? " · intervención excepcional (RC6)" : "",
        ...js.map((j) => el("button", { class: "ta-btn small ghost", type: "button", text: `Ver ${j.nombre_archivo}`, onclick: () => run(() => verJustificante(j.id)) }))]);
      // Como el resto de acciones de la operación: cierra el detalle, recarga y avisa (el detalle reabierto muestra el cambio).
      if (finCan("refund") && !r.ejecutado_at) button(box, "Marcar ejecutado", async () => {
        const x = await ask({ title: "Declarar reembolso ejecutado", text: "Registra la DECLARACIÓN de que el colaborador devolvió el dinero al comprador. El sistema no puede comprobar la transferencia: adjunta el justificante.", confirmLabel: "Registrar declaración", fields: [{ key: "ref", label: "Referencia del pago del reembolso", required: true, max: 300 }, ...excFields("refund")] });
        if (!x) return false; await call("tienda_reembolso_ejecutado", { p_reembolso: r.id, p_referencia: x.ref, p_excepcion: excArg(x) });
      });
      if (finCan("refund")) button(box, "Adjuntar justificante", () => subirJustificante("reembolso", r.id, "refund"));
      return box;
    });
    return el("section", { class: "ta-op", "aria-label": `Operación ${s.referencia}` }, [
      el("h3", { class: "ta-h" }, [nombre, el("small", { class: "muted", text: ` · ${s.referencia}` })]),
      el("p", {}, [badge(ESTADO_ORD, s.estado), " ", badge(ESTADO_PAGO, s.estado_pago), s.pago_referencia ? el("small", { class: "muted", text: ` · ref. ${s.pago_referencia}` }) : null]),
      declaracionesColab(s),
      lineTable(lineas, true),
      el("p", { class: "muted", text: `Total ${money(s.total)} · aporte solidario ${money(s.aporte)} · exigible ${money(s.exigible || 0)}${liq ? ` · ${liq}` : ""}` }),
      reembolsos.length ? el("div", {}, [el("strong", { text: "Reembolsos" }), el("ul", { class: "muted" }, reembolsos)]) : null,
      acts]);
  }

  // Reembolso de una operación: total o por líneas (unidades o importe), con tratamiento de inventario (DR-46).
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
  const finState = { vista: "resumen", desde: "", hasta: "", estado: "", pago: "", categoria: "", vendedor: "", tipo: "pedidos", liqVendedor: "", estadoAporte: "", estadoLiq: "" };
  function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("No se pudo cargar la librería de Excel.")); document.head.appendChild(s); }); }

  // ====================================================================================
  // APORTES SOLIDARIOS (rediseño): resumen, aportes por operación, liquidaciones, créditos e informes.
  // Solo cambia la presentación: importes, estados, permisos y doble validación los calcula y exige el servidor.
  // ====================================================================================
  const VISTAS_FIN = [["resumen", "Resumen"], ["aportes", "Aportes"], ["liquidaciones", "Liquidaciones"], ["creditos", "Créditos y ajustes"], ["informes", "Informes"]];
  const ESTADO_APORTE_UI = { estimado: ["Estimado · sin pagar", ""], devengado: ["Devengado · sin entregar", "info"], exigible: ["Exigible · por liquidar", "warn"], en_liquidacion: ["En liquidación", "info"],
    liquidado: ["Liquidado", "ok"], liquidado_rc5: ["Liquidado (sistema anterior)", "ok"], "liquidado (RC5)": ["Liquidado (sistema anterior)", "ok"], "en liquidación": ["En liquidación", "info"],
    sin_aporte: ["Sin aporte", ""], "sin aporte": ["Sin aporte", ""], mixto: ["Mixto", "info"] };
  const numTd = (v, extra) => el("td", { class: `num${extra ? ` ${extra}` : ""}`, text: v });
  const tabla = (cabecera, filas, pie) => el("div", { class: "ta-table-wrap" }, [el("table", { class: "ta-table" }, [
    el("thead", {}, [el("tr", {}, cabecera.map(([t, num]) => el("th", { class: num ? "num" : null, text: t })))]), el("tbody", {}, filas), pie ? el("tfoot", {}, [pie]) : null])]);
  const vacio = (titulo, texto) => el("div", { class: "ta-empty" }, [el("h3", { text: titulo }), el("p", { text: texto })]);

  async function renderFinanzas() {
    const turno = ++state.turno;
    if (!pintar(turno, el("p", { class: "muted", text: "Cargando…" }))) return;
    const canView = can("store_finance", "view");
    const vistas = VISTAS_FIN.filter(([k]) => canView || k === "liquidaciones");
    if (!vistas.some(([k]) => k === finState.vista)) finState.vista = vistas[0][0];
    const rerender = () => run(() => renderFinanzas());
    const desde = el("input", { type: "date", value: finState.desde, "aria-label": "Desde" }); desde.addEventListener("change", () => { finState.desde = desde.value; rerender(); });
    const hasta = el("input", { type: "date", value: finState.hasta, "aria-label": "Hasta" }); hasta.addEventListener("change", () => { finState.hasta = hasta.value; rerender(); });
    const vend = UI.combobox({ ariaLabel: "Colaborador", value: finState.vendedor, options: [{ value: "", label: "Todos los colaboradores" }, ...state.vendedores.map((v) => ({ value: v.id, label: v.nombre, sub: v.codigo }))],
      onChange: (v) => { finState.vendedor = v; rerender(); } });
    const limpiar = finState.desde || finState.hasta || finState.vendedor ? el("button", { class: "ta-btn small link", type: "button", text: "Quitar filtros", onclick: () => { finState.desde = ""; finState.hasta = ""; finState.vendedor = ""; rerender(); } }) : null;
    const acciones = finCan("prepare") && state.vendedores.length ? el("div", { class: "acts" }, [el("button", { class: "ta-btn", type: "button", text: "Preparar liquidación", onclick: () => run(() => openPreparar()) })]) : null;
    const sub = el("div", { class: "ta-sub", role: "tablist", "aria-label": "Vistas de aportes" }, vistas.map(([k, t]) => el("button", { type: "button", role: "tab", "aria-selected": String(finState.vista === k), text: t, onclick: () => { finState.vista = k; rerender(); } })));
    const args = { p_desde: finState.desde || null, p_hasta: finState.hasta || null, p_estado: null, p_pago: null, p_articulo: null, p_categoria: null, p_vendedor: finState.vendedor || null };
    const cuerpo = await ({ resumen: vistaResumen, aportes: vistaAportes, liquidaciones: vistaLiquidaciones, creditos: vistaCreditos, informes: vistaInformes }[finState.vista])(args);
    pintar(turno, el("div", { class: "ta-head" }, [el("div", {}, [el("h2", { text: "Aportes solidarios" }),
      el("p", { text: "Lo que cada colaborador aporta a la comunidad por sus ventas. Un aporte es exigible cuando la operación está pagada y entregada; se liquida por colaborador con doble validación." })]), acciones]),
    canView ? el("div", { class: "ta-bar" }, [UI.campo("Desde", desde), UI.campo("Hasta", hasta), el("div", { class: "ui-field filtro-colaborador" }, [el("span", { class: "ui-label", text: "Colaborador" }), vend]), limpiar]) : null,
    sub, cuerpo);
  }

  async function avisoMonedas() {
    try {
      const mon = await must(client().rpc("tienda_monedas_resumen"));
      if ((mon.historicas || []).length > 1) return el("p", { class: "ta-alert", role: "note", text: `Hay pedidos en varias monedas (${mon.historicas.map((h) => `${h.moneda}: ${h.pedidos}`).join(", ")}). La tienda opera ahora en ${mon.activa}; filtra por fechas para no sumar importes de monedas distintas.` });
    } catch (_) { /* sin permiso: sin aviso */ }
    return null;
  }

  async function vistaResumen(args) {
    const d = await must(client().rpc("tienda_dashboard", args)); const ap = d.aportes || {};
    const n = (v) => money(v || 0);
    const rows = (await must(client().rpc("tienda_reporte", { ...args, p_para_exportar: false, p_tipo: "vendedores" }))) || [];
    const kpi = (label, value, hint, cls) => el("div", { class: `ta-stat${cls ? ` ${cls}` : ""}` }, [el("span", { text: label }), el("strong", { text: value }), hint ? el("small", { text: hint }) : null]);
    const t = (k) => rows.reduce((x, r) => x + Number(r[k] || 0), 0);
    return el("div", {}, [await avisoMonedas(),
      el("div", { class: "ta-cards" }, [
        kpi("Aportes exigibles", n(ap.exigible), "Operaciones pagadas y entregadas.", "hl"),
        kpi("Pendientes de liquidar", n(ap.pendiente_liquidacion), "Exigibles aún sin liquidación.", "accent"),
        kpi("En liquidación", n(ap.en_liquidacion), "Preparados, en validación o cobro."),
        kpi("Liquidados", n(ap.liquidado), "Liquidaciones cerradas."),
        ap.recibido !== undefined ? kpi("Recibidos", n(ap.recibido), "Cobros validados por otra persona.") : null,
        ap.saldo_favor_vendedores !== undefined ? kpi("Créditos disponibles", n(ap.saldo_favor_vendedores), "A favor de colaboradores por reembolsos de aportes ya liquidados.") : null]),
      el("h3", { class: "ta-h3", text: "Aún no exigibles" }),
      el("div", { class: "ta-flow" }, [
        el("div", {}, [el("span", {}, [el("b", { text: "1" }), "Estimado"]), el("strong", { text: n(ap.estimado) }), el("small", { text: "Pedidos sin pagar." })]),
        el("div", {}, [el("span", {}, [el("b", { text: "2" }), "Devengado"]), el("strong", { text: n(ap.devengado) }), el("small", { text: "Pagados, falta la entrega." })]),
        el("div", { class: "cur" }, [el("span", {}, [el("b", { text: "3" }), "Exigible"]), el("strong", { text: n(ap.exigible) }), el("small", { text: "Pagados y entregados: se liquidan." })]),
        ap.sin_vendedor ? el("div", {}, [el("span", { text: "Sin colaborador" }), el("strong", { text: n(ap.sin_vendedor) }), el("small", { text: "Pedidos anteriores a RC6: asigna el colaborador." })]) : null]),
      el("h3", { class: "ta-h3", text: "Por colaborador" }),
      rows.length ? tabla([["Colaborador"], ["Aporte exigible", 1], ["Pendiente de liquidar", 1], ["Liquidado", 1], ["Recibido", 1], ["Saldo pendiente", 1], ["Crédito a favor", 1]],
        rows.map((r) => el("tr", { class: "clickable", tabindex: "0", onclick: () => { finState.vendedor = state.vendedores.some((v) => v.nombre === r.vendedor) ? state.vendedores.find((v) => v.nombre === r.vendedor).id : ""; finState.vista = "aportes"; run(() => renderFinanzas()); } }, [
          el("td", {}, [el("strong", { text: r.vendedor }), el("span", { class: "sub", text: `${r.codigo}${r.activo ? "" : " · inactivo"}` })]),
          numTd(money(r.aporte_exigible)), numTd(money(r.pendiente_liquidacion)), numTd(money(r.liquidado_neto)), numTd(money(r.recibido)), numTd(money(r.saldo_pendiente)), numTd(Number(r.saldo_favor_vendedor) > 0 ? money(r.saldo_favor_vendedor) : "—")])),
        el("tr", {}, [el("td", { text: "Total" }), numTd(money(t("aporte_exigible"))), numTd(money(t("pendiente_liquidacion"))), numTd(money(t("liquidado_neto"))), numTd(money(t("recibido"))), numTd(money(t("saldo_pendiente"))), numTd(money(t("saldo_favor_vendedor")))]))
        : vacio("Sin colaboradores", "No hay datos para estos filtros.")]);
  }

  async function vistaAportes(args) {
    const [ops, lineas] = await Promise.all([must(client().rpc("tienda_reporte", { ...args, p_para_exportar: false, p_tipo: "operaciones" })), must(client().rpc("tienda_reporte", { ...args, p_para_exportar: false, p_tipo: "lineas" }))]);
    const porOp = new Map(); (lineas || []).forEach((l) => { const g = porOp.get(l.operacion) || { base: 0, pcts: new Set() }; g.base += Number(l.total || 0) - Number(l.itbis || 0); g.pcts.add(Number(l.aporte_pct)); porOp.set(l.operacion, g); });
    const estSel = el("select", { "aria-label": "Estado del aporte" }, [el("option", { value: "", text: "Todos los estados" }), ...["estimado", "devengado", "exigible", "en liquidación", "liquidado", "sin aporte"].map((k) => el("option", { value: k, text: ESTADO_APORTE_UI[k][0] }))]);
    estSel.value = finState.estadoAporte || "";
    const box = el("div", {});
    const draw = () => {
      finState.estadoAporte = estSel.value;
      const items = (ops || []).filter((o) => !estSel.value || o.estado_aporte === estSel.value);
      const tot = items.reduce((x, o) => { const g = porOp.get(o.referencia) || { base: 0 }; x.base += g.base; x.ap += Number(o.aporte_vivo ?? o.aporte ?? 0); return x; }, { base: 0, ap: 0 });
      box.replaceChildren(items.length ? tabla([["Operación"], ["Colaborador"], ["Fecha"], ["Base", 1], ["Aporte solidario", 1], ["Aporte", 1], ["Estado"], ["Liquidación"]],
        items.map((o) => { const g = porOp.get(o.referencia) || { base: null, pcts: new Set() }; const ps = [...g.pcts].sort((x, y) => x - y);
          const pctTxt = !ps.length ? "—" : ps.length === 1 ? UI.pct(ps[0]) : `Variable ${UI.pct(ps[0])}–${UI.pct(ps[ps.length - 1])}`;
          const vivo = Number(o.aporte_vivo ?? o.aporte); const [et, ec] = ESTADO_APORTE_UI[o.estado_aporte] || [o.estado_aporte, ""];
          return el("tr", {}, [el("td", {}, [el("strong", { text: o.referencia }), el("span", { class: "sub", text: `Pedido ${o.pedido}` })]), el("td", { text: o.vendedor || "—" }), el("td", { text: o.fecha ? new Date(o.fecha).toLocaleDateString("es-DO", { dateStyle: "medium" }) : "—" }),
            numTd(g.base == null ? "—" : money(g.base)), numTd(pctTxt), el("td", { class: "num" }, [money(vivo), vivo !== Number(o.aporte) ? el("span", { class: "sub", text: `original ${money(o.aporte)} · reembolso` }) : null]),
            el("td", {}, [pill(et, ec)]), el("td", { text: o.liquidacion || "—" })]); }),
        el("tr", {}, [el("td", { text: `${items.length} ${items.length === 1 ? "operación" : "operaciones"}`, colspan: "3" }), numTd(money(tot.base)), el("td", {}), numTd(money(tot.ap)), el("td", { colspan: "2" })]))
        : vacio("Sin aportes", "No hay operaciones con estos filtros."));
    };
    estSel.addEventListener("change", draw); draw();
    return el("div", {}, [el("p", { class: "ta-note", text: "Base del aporte = venta neta (precio con descuento, sin impuestos). El porcentaje es el de cada artículo; si una operación mezcla artículos con porcentajes distintos, se indica «variable». Lo recibido se registra por liquidación." }),
      el("div", { class: "ta-bar" }, [UI.campo("Estado del aporte", estSel)]), box]);
  }

  async function openPreparar() {
    const v = UI.combobox({ ariaLabel: "Colaborador a liquidar", placeholder: "Elige un colaborador", value: finState.liqVendedor || finState.vendedor || "", options: state.vendedores.map((x) => ({ value: x.id, label: x.nombre, sub: x.codigo })) });
    const box = el("div", {}); const desde = el("input", { type: "date" }); const hasta = el("input", { type: "date" }); const notas = el("textarea", { rows: "2", maxlength: "1000" });
    const err = el("p", { class: "ui-field-error", role: "alert", hidden: true });
    let checks = [];
    const sum = el("strong", { class: "num", text: money(0) });
    const recompute = () => { sum.textContent = money(checks.filter((c) => c.input.checked).reduce((t, c) => t + Number(c.r.exigible), 0)); };
    const cargar = async () => {
      finState.liqVendedor = v.value; box.replaceChildren(); checks = []; recompute();
      if (!v.value) return;
      const ops = await must(client().rpc("tienda_liquidables", { p_vendedor: v.value })) || [];
      if (!ops.length) { box.appendChild(vacio("Nada que liquidar", "Este colaborador no tiene operaciones pagadas, entregadas y sin liquidar.")); return; }
      checks = ops.map((r) => ({ r, input: el("input", { type: "checkbox", checked: true, "aria-label": `Incluir ${r.referencia}` }) }));
      checks.forEach((c) => c.input.addEventListener("change", recompute));
      box.appendChild(tabla([[""], ["Operación"], ["Entregada"], ["Total", 1], ["Aporte exigible", 1]], checks.map(({ r, input }) => el("tr", {}, [el("td", {}, [input]), el("td", {}, [el("strong", { text: r.referencia }), el("span", { class: "sub", text: `Pedido ${r.pedido}` })]),
        el("td", { text: fmtDate(r.entregada_at) }), numTd(money(r.total)), numTd(money(r.exigible))]))));
      recompute();
    };
    v.onChange = () => run(cargar);
    const ok = el("button", { class: "ta-btn", type: "button", text: "Preparar liquidación" });
    const dlg = openModal("Preparar liquidación", el("div", {}, [
      el("p", { class: "ta-note", text: "Si el colaborador tiene crédito a favor (aporte ya pagado de ventas que reembolsó), se descuenta automáticamente del aporte de esta liquidación. Otra persona valida la liquidación; nada se cobra ni se cierra todavía." }),
      el("div", { class: "ui-grid" }, [UI.campo("Colaborador", v, { required: true, full: true })]), el("div", { style: "margin:16px 0" }, [box]),
      el("div", { class: "ta-calc" }, [el("div", { class: "hl" }, [el("span", { text: "Aporte bruto seleccionado" }), sum])]),
      UI.seccion("Datos opcionales", [UI.campo("Periodo desde", desde, { optional: true }), UI.campo("Periodo hasta", hasta, { optional: true }), UI.campo("Notas", notas, { optional: true, full: true })]),
      err, el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar", onclick: () => dlg.close() }), ok])]), { wide: true });
    ok.addEventListener("click", () => run(async () => {
      err.hidden = true;
      const ids = checks.filter((c) => c.input.checked).map((c) => c.r.id);
      if (!v.value) { err.textContent = "Elige un colaborador."; err.hidden = false; return; }
      if (!ids.length) { err.textContent = "Selecciona al menos una operación."; err.hidden = false; return; }
      try { await must(client().rpc("tienda_liquidacion_preparar", { p_vendedor: v.value, p_operaciones: ids, p_desde: desde.value || null, p_hasta: hasta.value || null, p_notas: notas.value.trim() || null, p_excepcion: excArg({}) })); }
      catch (e) { err.textContent = e.message; err.hidden = false; return; }
      dlg.close(); finState.vista = "liquidaciones"; await renderFinanzas(); toast("Liquidación preparada: pendiente de validación por otra persona");
    }));
    if (v.value) await cargar();
  }

  async function vistaLiquidaciones() {
    const todas = ((await must(client().rpc("tienda_liquidaciones_admin", { p_vendedor: finState.vendedor || null, p_incluir_cerradas: true }))) || []).slice(0, 100);
    const estSel = el("select", { "aria-label": "Estado de la liquidación" }, [el("option", { value: "", text: "Todos los estados" }), el("option", { value: "abiertas", text: "Abiertas" }), ...Object.entries(ESTADO_LIQ).map(([k, [t]]) => el("option", { value: k, text: t }))]);
    estSel.value = finState.estadoLiq || "";
    const box = el("div", {});
    const draw = () => {
      finState.estadoLiq = estSel.value;
      const items = todas.filter((l) => !estSel.value || (estSel.value === "abiertas" ? !["confirmada", "descartada"].includes(l.estado) : l.estado === estSel.value));
      box.replaceChildren(items.length ? tabla([["Liquidación"], ["Colaborador"], ["Preparada"], ["Esperado", 1], ["Recibido", 1], ["Pendiente", 1], ["Estado"], [""]],
        items.map((l) => { const s = l.saldo || {}; const abierta = ["validada", "conciliada_parcial"].includes(l.estado);
          const tarea = l.estado === "preparada" ? (puedeValidar(l.preparada_por, l.reenviada_por) && finCan("settle") ? "Puedes validarla" : "Espera validación") : (l.cobros || []).some((c) => c.estado === "registrada") ? "Cobro por validar" : abierta && s.elegible_cierre ? "Lista para cerrar" : "";
          return el("tr", { class: "clickable", tabindex: "0", onclick: () => run(() => openLiquidacion(l)), onkeydown: (e) => { if (e.key === "Enter") run(() => openLiquidacion(l)); } }, [
            el("td", {}, [el("strong", { text: l.numero }), tarea ? el("span", { class: "sub", text: tarea }) : null]), el("td", { text: l.vendedor || "—" }), el("td", { text: fmtDate(l.preparada_at) }),
            numTd(money(l.aporte_neto)), numTd(["validada", "conciliada_parcial", "confirmada"].includes(l.estado) ? money(s.recibido != null ? s.recibido : s.validado) : "—"),
            numTd(["validada", "conciliada_parcial"].includes(l.estado) ? money(s.pendiente) : "—"), el("td", {}, [badgeLiq(l)]),
            el("td", { class: "num" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Ver", onclick: (e) => { e.stopPropagation(); run(() => openLiquidacion(l)); } })])]); }))
        : vacio("Sin liquidaciones", "No hay liquidaciones con estos filtros."));
    };
    estSel.addEventListener("change", draw); draw();
    return el("div", {}, [el("p", { class: "ta-note", text: "Doble validación: quien prepara una liquidación no puede validarla ni cerrarla; quien registra un cobro o propone una regularización no puede validarlos. Solo se cierra sin saldo pendiente ni exceso sin tratar." }),
      el("div", { class: "ta-bar" }, [UI.campo("Estado", estSel)]), box]);
  }

  function openLiquidacion(l) {
    let dlg; const p = liqPartes(l, () => dlg && dlg.close()); const s = p.s || {};
    // Cada cobro/ajuste: el texto arriba y sus acciones en una fila propia.
    const ordenar = (li) => { const bs = [...li.querySelectorAll(":scope > button")]; if (bs.length) { const d = el("div", { class: "acts" }); bs.forEach((b) => d.appendChild(b)); li.appendChild(d); } return li; };
    p.cobros.forEach(ordenar); p.regs.forEach(ordenar);
    const kv = (pares) => el("dl", { class: "ta-kv" }, pares.filter(Boolean).flatMap(([k, v, num]) => [el("dt", { text: k }), el("dd", { class: num ? "num" : null }, [v])]));
    const sec = (titulo, contenido) => el("section", { class: "ta-detail-sec" }, [el("h3", { text: titulo }), contenido]);
    const viva = ["validada", "conciliada_parcial", "confirmada"].includes(l.estado);
    const justs = [...(l.cobros || []).flatMap((c) => (c.justificantes || []).map((j) => ({ j, de: `Cobro ${c.fecha} · ${money(c.importe_bruto)}` }))), ...(l.regularizaciones || []).flatMap((g) => (g.justificantes || []).map((j) => ({ j, de: `${TIPO_REG[g.tipo] || g.tipo} · ${money(g.importe)}` })))];
    const actsBar = p.acts.children.length ? el("div", { class: "ta-dialog-actions", style: "justify-content:flex-start" }, [...p.acts.childNodes]) : null;
    const declBox = el("div", {});
    pintarAportesInformados(l, declBox, () => dlg && dlg.close()).catch(() => {});
    dlg = openModal(`Liquidación ${l.numero}`, el("div", {}, [
      sec("Información general", kv([["Colaborador", `${l.vendedor || "—"}${l.codigo ? ` (${l.codigo})` : ""}`], ["Estado", badgeLiq(l)], l.periodo_desde || l.periodo_hasta ? ["Periodo", `${l.periodo_desde || "…"} – ${l.periodo_hasta || "…"}`] : null,
        ["Moneda", l.moneda || (state.config && state.config.moneda) || "—"], l.notas ? ["Notas", l.notas] : null])),
      sec("Desglose financiero", kv([["Aporte bruto", money(l.aporte_bruto ?? l.aporte_neto), 1], Number(l.ajustes_aplicados) > 0 ? ["Crédito a favor descontado", `− ${money(l.ajustes_aplicados)}`, 1] : null,
        ["Neto esperado", el("strong", { text: money(l.aporte_neto) }), 1], viva ? ["Recibido y validado", money(s.recibido != null ? s.recibido : s.validado), 1] : null, viva && Number(s.en_validacion) > 0 ? ["Cobros en validación", money(s.en_validacion), 1] : null,
        viva ? ["Ajustes autorizados", money(s.ajustes != null ? s.ajustes : s.regularizado), 1] : null, viva ? ["Pendiente", el("strong", { text: money(s.pendiente) }), 1] : null,
        Number(s.exceso) > 0 ? ["Exceso recibido", `${money(s.exceso)} (sin tratar ${money(s.exceso_pendiente)})`, 1] : null, Number(s.comisiones_dop) > 0 ? ["Comisiones bancarias", money(s.comisiones_dop), 1] : null,
        Number(s.credito_disponible) > 0 ? ["Crédito a favor del colaborador disponible", money(s.credito_disponible), 1] : null])),
      sec("Operaciones incluidas", (l.operaciones || []).length ? tabla([["Operación"], ["Aporte exigible", 1]], l.operaciones.map((o) => el("tr", {}, [el("td", {}, [o.referencia, o.vigente === false ? el("span", { class: "sub", text: "ya no vigente" }) : null]), numTd(money(o.aporte_exigible))])))
        : el("p", { class: "muted", text: "Sin operaciones." })),
      sec("Recepciones (cobros)", p.cobros.length ? el("ul", {}, p.cobros) : el("p", { class: "muted", text: "Todavía no hay cobros registrados." })),
      sec("Justificantes", justs.length ? el("ul", {}, justs.map(({ j, de }) => el("li", {}, [el("strong", { text: j.nombre }), el("span", { class: "muted", text: ` · ${de}` }), el("div", { class: "acts" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Ver justificante", onclick: () => run(() => verJustificante(j.id)) })])])))
        : el("p", { class: "muted", text: "Sin justificantes." })),
      declBox,
      sec("Ajustes y créditos", p.regs.length ? el("ul", {}, p.regs) : el("p", { class: "muted", text: Number(s.credito_disponible) > 0 ? `El colaborador tiene ${money(s.credito_disponible)} de crédito a favor; se descontará automáticamente en su próxima liquidación.` : "Sin ajustes." })),
      sec("Historial y auditoría", el("ul", {}, p.quien.split(" · ").map((t) => el("li", { text: t.charAt(0).toUpperCase() + t.slice(1) })))),
      actsBar,
    ]), { wide: true });
  }

  // DR-UX07: pagos de aporte informados por el colaborador con su justificante. MCP930 registra el cobro con la doble
  // validación existente y vincula el justificante a ese cobro, o no acepta la declaración con un motivo. Nunca cambia importes por sí sola.
  const ESTADO_DECL = { presentado: ["Pendiente de revisar", "warn"], procesado: ["Vinculado a un cobro", "ok"], rechazado: ["No aceptado", "bad"] };
  async function pintarAportesInformados(l, box, cerrar) {
    const decl = (await must(client().rpc("tienda_aportes_declarados_admin", { p_liquidacion: l.id }))) || [];
    if (!decl.length) return;
    const puede = finCan("prepare") || finCan("settle");
    const registrados = (l.cobros || []).filter((c) => c.estado === "registrada");
    box.replaceChildren(el("section", { class: "ta-detail-sec" }, [el("h3", { text: "Pagos informados por el colaborador" }),
      el("p", { class: "muted", text: "Registra primero el cobro (doble validación) y vincúlale este justificante, o indica por qué no se acepta." }),
      el("ul", {}, decl.map((d) => el("li", {}, [el("strong", { text: `${money(d.importe)} · ${d.fecha}` }), d.referencia ? ` · ref. ${d.referencia}` : "", " ", badge(ESTADO_DECL, d.estado), d.motivo ? el("span", { class: "sub", text: `Motivo: ${d.motivo}` }) : null,
        el("div", { class: "acts" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Ver justificante", onclick: () => run(async () => { const { data, error } = await client().storage.from("tienda-justificantes").createSignedUrl(d.ruta, 60); if (error || !data) throw new Error("No tienes acceso a los justificantes."); const a = el("a", { href: data.signedUrl, target: "_blank", rel: "noopener noreferrer" }); document.body.appendChild(a); a.click(); a.remove(); }) }),
          puede && d.estado === "presentado" && registrados.length ? el("button", { class: "ta-btn small soft", type: "button", text: "Vincular a un cobro", onclick: () => run(async () => {
            const r = await ask({ title: "Vincular a un cobro registrado", text: "El justificante pasa a formar parte del cobro elegido.", confirmLabel: "Vincular", fields: [{ key: "c", type: "select", label: "Cobro", options: registrados.map((c) => [c.id, `${c.fecha} · ${money(c.importe_bruto)}`]) }] });
            if (!r) return; await must(client().rpc("tienda_aporte_declarado_resolver", { p_declaracion: d.id, p_conciliacion: r.c, p_motivo: null })); toast("Justificante vinculado al cobro"); cerrar(); }) }) : null,
          puede && d.estado === "presentado" ? el("button", { class: "ta-btn small ghost", type: "button", text: "No aceptar", onclick: () => run(async () => {
            const r = await ask({ title: "No aceptar el pago informado", confirmLabel: "No aceptar", danger: true, fields: [{ key: "m", type: "textarea", label: "Motivo (lo recibe el colaborador)", required: true, max: 500 }], validate: (x) => (x.m.length < 10 ? "Explica el motivo (mínimo 10 caracteres)." : "") });
            if (!r) return; await must(client().rpc("tienda_aporte_declarado_resolver", { p_declaracion: d.id, p_conciliacion: null, p_motivo: r.m })); await procesarAvisos(); toast("Declaración no aceptada"); cerrar(); }) }) : null])])))]));
  }

  async function vistaCreditos(args) {
    const filas = (await must(client().rpc("tienda_reporte", { ...args, p_para_exportar: false, p_tipo: "ajustes" }))) || [];
    const saldo = filas.reduce((t, r) => t + Number(r.saldo || 0), 0);
    const [liq5, aj5] = await Promise.all([must(client().from("tienda_liquidaciones").select("*").order("fecha_entrega", { ascending: false }).limit(50)), must(client().from("tienda_ajustes").select("*").order("created_at", { ascending: false }).limit(50))]);
    return el("div", {}, [
      el("p", { class: "ta-note", text: "Un crédito a favor del colaborador nace cuando reembolsa una venta cuyo aporte ya había pagado, o cuando pagó de más y se autorizó dejar el exceso como crédito. No se le devuelve dinero: se descuenta automáticamente del aporte de su próxima liquidación." }),
      el("div", { class: "ta-cards" }, [el("div", { class: "ta-stat hl" }, [el("span", { text: "Saldo de créditos disponibles" }), el("strong", { text: money(saldo) })]), el("div", { class: "ta-stat" }, [el("span", { text: "Movimientos" }), el("strong", { text: String(filas.length) })])]),
      filas.length ? tabla([["Fecha"], ["Colaborador"], ["Operación"], ["Tipo"], ["Importe", 1], ["Compensado", 1], ["Saldo", 1], ["Motivo"]], filas.map((r) => el("tr", {}, [el("td", { text: fmtDate(r.fecha) }), el("td", { text: r.vendedor || "—" }), el("td", { text: r.operacion || "—" }),
        el("td", { text: TIPO_AJUSTE[r.tipo] || r.tipo }), numTd(money(r.importe)), numTd(money(r.aplicado || 0)), numTd(money(r.saldo || 0)), el("td", { class: "wrap", text: r.motivo || "" })]))) : vacio("Sin créditos ni ajustes", "No hay movimientos con estos filtros."),
      (liq5 || []).length || (aj5 || []).length ? el("div", {}, [el("h3", { class: "ta-h3", text: "Historial anterior (antes de liquidar por colaborador)" }),
        el("ul", { class: "muted" }, [...(liq5 || []).map((l) => el("li", { text: `Entrega ${l.fecha_entrega} · ${money(l.importe_total)}${l.referencia ? ` · ${l.referencia}` : ""}` })), ...(aj5 || []).map((a) => el("li", { text: `Ajuste ${fmtDate(a.created_at)} · ${money(a.importe)} · ${a.motivo}` }))])]) : null]);
  }

  async function vistaInformes(args) {
    const sel = (key, opts, label) => { const x = el("select", { "aria-label": label }, opts.map(([v, t]) => el("option", { value: v, text: t }))); x.value = finState[key]; x.addEventListener("change", () => { finState[key] = x.value; run(() => renderFinanzas()); }); return x; };
    const a2 = { ...args, p_estado: finState.estado || null, p_pago: finState.pago || null, p_categoria: finState.categoria || null };
    const d = await must(client().rpc("tienda_dashboard", a2));
    const tipoSel = sel("tipo", Object.entries(INFORMES).map(([k, x]) => [k, x.titulo]), "Tipo de informe");
    const rows = await must(client().rpc("tienda_reporte", { ...a2, p_para_exportar: false, p_tipo: finState.tipo })) || [];
    const kpi = (l, v) => el("div", { class: "ta-stat" }, [el("span", { text: l }), el("strong", { text: v })]);
    return el("div", {}, [await avisoMonedas(),
      el("div", { class: "ta-cards" }, [kpi("Ventas pagadas", money(d.ventas_pagadas || 0)), kpi("Pagos por recibir", money(d.ventas_pendientes_pago || 0)), d.reembolsos !== undefined ? kpi("Reembolsos", money(d.reembolsos || 0)) : null,
        kpi("Descuentos", money(d.total_descuentos || 0)), kpi("Impuestos", money(d.total_itbis || 0)), kpi("Pedidos", String(d.ordenes.total))]),
      el("div", { class: "ta-bar" }, [UI.campo("Informe", tipoSel), UI.campo("Estado del pedido", sel("estado", [["", "Todos"], ...Object.entries(ESTADO_ORD).map(([k, [t]]) => [k, t])], "Estado del pedido")),
        UI.campo("Pago", sel("pago", [["", "Todos"], ...Object.entries(ESTADO_PAGO).map(([k, [t]]) => [k, t])], "Pago")), UI.campo("Categoría", sel("categoria", [["", "Todas"], ...state.categorias.map((x) => [x.id, x.nombre])], "Categoría")),
        can("store_finance", "export") ? el("div", { style: "display:flex;gap:8px;margin-left:auto" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Exportar Excel", onclick: () => run(() => exportReport(a2, "xlsx")) }),
          el("button", { class: "ta-btn small ghost", type: "button", text: "Exportar PDF", onclick: () => run(() => exportReport(a2, "pdf")) })]) : null]),
      el("div", { class: "ta-table-wrap" }, [reportTable(finState.tipo, rows)])]);
  }

  // ---------- informes ----------
  const TIPO_APORTE = { estimado: "Estimado", confirmado: "Confirmado", entregado: "Entregado", "sin aporte": "Sin aporte" };
  const ESTADO_APORTE = { estimado: "Estimado", devengado: "Devengado", exigible: "Exigible", en_liquidacion: "En liquidación", liquidado: "Liquidado", liquidado_rc5: "Liquidado (anterior)", sin_aporte: "Sin aporte", "sin aporte": "Sin aporte", mixto: "Mixto" };
  // RC7 (DEC-2/DEC-3): ciclo de aprobación. «Borrador» no se guarda: es la selección previa a preparar.
  const ESTADO_LIQ = { preparada: ["Pendiente de validación", "warn"], devuelta: ["Devuelta para corrección", "bad"], validada: ["Validada · pendiente de cobro", "info"],
    conciliada_parcial: ["Parcialmente conciliada", "warn"], confirmada: ["Conciliada y cerrada", "ok"], descartada: ["Descartada", ""] };
  // «conciliada_parcial» abarca cualquier cobro validado, también el que ya cubre todo lo esperado: entonces se dice así.
  const badgeLiq = (l) => (l.estado === "conciliada_parcial" && l.saldo && l.saldo.elegible_cierre ? pill("Cobrada · lista para cerrar", "info") : badge(ESTADO_LIQ, l.estado));
  const ESTADO_COBRO = { registrada: ["Pendiente de validación", "warn"], validada: ["Validado", "ok"], rechazada: ["Rechazado", "bad"], anulada: ["Anulado", ""] };
  const TIPO_REG = { diferencia: "Regularización de diferencia", credito_aplicado: "Aplicar crédito a favor del colaborador", exceso_devolucion: "Exceso devuelto al colaborador", exceso_credito: "Exceso como crédito a favor del colaborador" };
  const ESTADO_REG = { propuesta: ["Pendiente de aprobación", "warn"], aprobada: ["Aprobada", "ok"], rechazada: ["Rechazada", "bad"], anulada: ["Retirada", ""] };
  // DEC-4 / §14: el sistema no verifica transferencias externas; «ejecutado» es siempre una declaración.
  const EJECUCION = { pendiente_ejecucion: "pendiente de ejecutar por el colaborador", declarado_ejecutado_sin_evidencia: "declarado ejecutado, sin justificante (no verificado)",
    declarado_ejecutado_con_evidencia: "declarado ejecutado con justificante (no verificado por el sistema)" };
  const EVENTO = { orden_nueva: "Pedido nuevo", pedido_nuevo: "Pedido nuevo", pago_registrado: "Pago registrado", cancelacion: "Cancelación", expiracion: "Reserva vencida", prorroga: "Prórroga",
    reembolso: "Reembolso", liquidacion_validada: "Liquidación validada", aporte_recibido: "Aporte recibido", liquidacion_cerrada: "Liquidación cerrada", liquidacion_descartada: "Liquidación descartada", ajuste: "Ajuste",
    nuevo_pedido: "Pedido nuevo", pago_confirmado: "Pago", pedido_entregado: "Entrega", stock_bajo: "Stock bajo", articulo_pendiente: "Artículo por revisar", articulo_aprobado: "Artículo aprobado",
    articulo_rechazado: "Artículo rechazado", acuerdo_modificado: "Acuerdo solidario", aporte_pendiente: "Aporte pendiente", liquidacion_preparada: "Liquidación preparada",
    liquidacion_pendiente_validacion: "Liquidación por validar", liquidacion_confirmada: "Liquidación confirmada", perfil_actualizado: "Perfil actualizado",
    colaborador_activado: "Cuenta de colaborador", articulo_modificado: "Artículo modificado", promocion_modificada: "Promoción", aporte_registrado: "Aporte recibido" };
  const TIPO_AJUSTE = { reduccion_exigible: "Reducción del exigible", credito_vendedor: "Crédito a favor del colaborador" };
  // Columnas: [clave, título, tipo]. Tipos: t texto, m importe, d fecha, f fecha y hora, n número, b sí/no, x tasa, y función de etiqueta.
  const lbl = (map) => (v) => (Array.isArray(map[v]) ? map[v][0] : map[v]) || v;
  const INFORMES = {
    // RC7: sin teléfono del comprador (minimización: no se muestra en el informe y el servidor lo excluye de las exportaciones).
    pedidos: { titulo: "Pedidos", cols: [["numero", "Pedido", "t"], ["fecha", "Fecha", "f"], ["comprador", "Comprador", "t"], ["estado", "Estado", lbl(ESTADO_ORD)], ["estado_pago", "Pago", lbl(ESTADO_PAGO)],
      ["operaciones", "Colaboradores", "n"], ["subtotal", "Subtotal", "m"], ["descuento", "Desc.", "m"], ["itbis", "Impuestos", "m"], ["total", "Total", "m"], ["reembolsado", "Reembolsado", "m"], ["aporte", "Aporte", "m"], ["aporte_tipo", "Tipo", lbl(TIPO_APORTE)], ["estado_aporte", "Estado del aporte", lbl(ESTADO_APORTE)]] },
    operaciones: { titulo: "Operaciones por colaborador", cols: [["referencia", "Operación", "t"], ["pedido", "Pedido", "t"], ["fecha", "Fecha", "f"], ["vendedor", "Colaborador", "t"], ["estado", "Estado", lbl(ESTADO_ORD)], ["estado_pago", "Pago", lbl(ESTADO_PAGO)],
      ["entregada_at", "Entregada", "f"], ["total", "Total", "m"], ["reembolsado", "Reembolsado", "m"], ["aporte", "Aporte", "m"], ["aporte_vivo", "Aporte vigente", "m"], ["estado_aporte", "Estado del aporte", lbl(ESTADO_APORTE)], ["liquidacion", "Liquidación", "t"]] },
    lineas: { titulo: "Líneas vendidas", cols: [["pedido", "Pedido", "t"], ["fecha", "Fecha", "f"], ["operacion", "Operación", "t"], ["vendedor", "Colaborador", "t"], ["sku", "SKU", "t"], ["articulo", "Artículo", "t"], ["categoria", "Categoría", "t"],
      ["cantidad", "Cant.", "n"], ["precio_unitario", "P. unit.", "m"], ["descuento", "Desc.", "m"], ["impuesto_nombre", "Impuesto", "t"], ["itbis", "Importe del impuesto", "m"], ["total", "Total", "m"], ["aporte_pct", "Aporte solidario (%)", "n"], ["aporte", "Aporte", "m"],
      ["cantidad_reembolsada", "Cant. reemb.", "n"], ["reembolsado", "Reembolsado", "m"], ["aporte_reembolsado", "Aporte reemb.", "m"], ["estado_aporte", "Estado del aporte", lbl(ESTADO_APORTE)]] },
    articulos: { titulo: "Por artículo", cols: [["sku", "SKU", "t"], ["articulo", "Artículo", "t"], ["vendedor", "Colaborador", "t"], ["unidades", "Unidades", "n"], ["unidades_reembolsadas", "Reembolsadas", "n"], ["venta_neta", "Venta neta", "m"], ["itbis", "Impuestos", "m"], ["total_pagado", "Total pagado", "m"], ["reembolsado", "Reembolsado", "m"], ["aporte", "Aporte", "m"]] },
    vendedores: { titulo: "Por colaborador (saldos)", cols: [["codigo", "Código", "t"], ["vendedor", "Colaborador", "t"], ["activo", "Activo", "b"], ["operaciones", "Operaciones", "n"], ["ventas_pagadas", "Ventas pagadas", "m"], ["reembolsos", "Reembolsos", "m"], ["aporte_exigible", "Aporte exigible", "m"],
      ["pendiente_liquidacion", "Pendiente de liquidar", "m"], ["liquidaciones_abiertas", "Liquidaciones abiertas", "n"], ["liquidado_neto", "Liquidado (neto)", "m"], ["recibido", "Recibido y validado", "m"], ["en_validacion", "Cobros en validación", "m"],
      ["saldo_pendiente", "Saldo pendiente", "m"], ["exceso_pendiente", "Exceso sin tratar", "m"], ["saldo_favor_vendedor", "Saldo a favor del colaborador", "m"]] },
    reembolsos: { titulo: "Reembolsos", cols: [["fecha", "Fecha", "d"], ["operacion", "Operación", "t"], ["vendedor", "Colaborador", "t"], ["tipo", "Tipo", "t"], ["motivo", "Motivo", "t"], ["referencia", "Referencia", "t"], ["total", "Total", "m"], ["itbis", "Impuestos", "m"], ["aporte", "Aporte", "m"],
      ["aporte_ya_liquidado", "Aporte ya liquidado", "b"], ["estado_ejecucion", "Ejecución (declarada)", lbl(EJECUCION)], ["excepcional", "Excepcional (RC6)", "b"]] },
    ajustes: { titulo: "Ajustes por colaborador", cols: [["fecha", "Fecha", "f"], ["vendedor", "Colaborador", "t"], ["operacion", "Operación", "t"], ["tipo", "Tipo", lbl(TIPO_AJUSTE)], ["importe", "Importe", "m"], ["aplicado", "Compensado", "m"], ["saldo", "Saldo", "m"], ["motivo", "Motivo", "t"]] },
    liquidaciones: { titulo: "Liquidaciones", cols: [["numero", "Número", "t"], ["vendedor", "Colaborador", "t"], ["estado", "Estado", lbl(ESTADO_LIQ)], ["periodo_desde", "Desde", "d"], ["periodo_hasta", "Hasta", "d"], ["preparada_at", "Preparada", "f"], ["fecha_confirmacion", "Confirmada", "d"],
      ["operaciones", "Operaciones", "n"], ["aporte_bruto", "Bruto", "m"], ["ajustes_aplicados", "Ajustes", "m"], ["aporte_neto", "Neto (esperado)", "m"], ["cobros_validados", "Cobros validados", "n"], ["recibido_dop", "Recibido y validado (DOP)", "m"],
      ["regularizado", "Regularizado", "m"], ["saldo_pendiente", "Saldo pendiente", "m"], ["exceso", "Exceso", "m"], ["exceso_pendiente", "Exceso sin tratar", "m"], ["diferencia", "Diferencia", "m"],
      ["preparada_por", "Preparó", "t"], ["validada_por", "Validó", "t"], ["confirmada_por", "Cerró", "t"], ["doble_validacion", "Doble validación", "b"], ["excepcional", "Excepcional (RC6)", "b"]] },
    conciliaciones: { titulo: "Conciliaciones", cols: [["fecha", "Fecha", "d"], ["liquidacion", "Liquidación", "t"], ["vendedor", "Colaborador", "t"], ["metodo", "Método", "t"], ["referencia_bancaria", "Referencia", "t"], ["moneda", "Moneda", "t"], ["importe_bruto", "Bruto", "n2"], ["comision", "Comisión", "n2"],
      ["comision_moneda", "Moneda comisión", "t"], ["importe_neto", "Neto", "n2"], ["tipo_cambio", "Tipo de cambio", "x"], ["equivalente_dop", "Equivalente DOP", "m"], ["comision_dop", "Comisión DOP", "m"], ["diferencia_cambio_dop", "Dif. cambio DOP", "m"], ["estado", "Estado", lbl(ESTADO_COBRO)], ["registrado_por", "Registró", "t"], ["validado_por", "Validó", "t"], ["justificantes", "Justificantes", "n"]] },
    regularizaciones: { titulo: "Regularizaciones", cols: [["fecha", "Fecha", "f"], ["liquidacion", "Liquidación", "t"], ["vendedor", "Colaborador", "t"], ["tipo", "Tipo", lbl(TIPO_REG)], ["importe", "Importe", "m"], ["motivo", "Motivo", "t"],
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
    const isNum = (kind) => ["m", "n", "n2", "x"].includes(kind);
    return el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, cols.map((c) => el("th", { class: isNum(c[2]) ? "num" : null, text: c[1] })))]),
      el("tbody", {}, rows.length ? rows.map((r) => el("tr", {}, cols.map(([k, , kind]) => el("td", { class: isNum(kind) ? "num" : null, text: fmtCol(kind, r[k]) }))))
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
    // El nombre del fichero lo ve el usuario: nunca «vendedores» (terminología «colaborador»).
    const nombre = tipo === "pedidos" ? `tienda-solidaria-${stamp}` : `tienda-solidaria-${tipo === "vendedores" ? "colaboradores" : tipo}-${stamp}`;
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

  // Piezas de una liquidación (acciones, cobros, regularizaciones, responsables). Mismas reglas que antes (DEC-2/DEC-3).
  function liqPartes(l, cerrar) {
    const s = l.saldo || {};
    const acts = el("div", { class: "acts" });
    const btn = (box, label, fn, cls) => box.appendChild(el("button", { class: `ta-btn small ${cls || "soft"}`, type: "button", text: label, onclick: () => run(fn) }));
    const reload = async (msg) => { if (cerrar) cerrar(); await renderFinanzas(); toast(msg); procesarAvisos(); };
    const viva = ["validada", "conciliada_parcial"].includes(l.estado);
    const otra = puedeValidar(l.preparada_por, l.reenviada_por);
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
      // Sin pendiente (cubierta o con exceso) no se ofrece otro cobro: toca cerrar o tratar el exceso. Igual que la app.
      if (!s.elegible_cierre && !(s.pendiente != null && Number(s.pendiente) <= 0)) btn(acts, "Registrar cobro", async () => { if (await openConciliacion(l)) await reload("Cobro registrado: adjunta su justificante y pide su validación"); });
      btn(acts, "Proponer regularización", async () => { if (await openRegularizacion(l)) await reload("Regularización propuesta: adjunta la evidencia"); }, "ghost");
    }
    // Solo cubierta (sin pendiente ni exceso sin tratar), como en la app: antes se ofrecía y el servidor lo rechazaba.
    if (viva && finCan("settle") && otra && s.elegible_cierre) btn(acts, "Cerrar liquidación", async () => {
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
      // Sin justificante no se ofrece validar (el servidor lo rechazaría): mismas reglas que la app.
      if (c.estado === "registrada" && viva && finCan("settle") && puedeValidar(c.created_by)) {
        if ((c.justificantes || []).length) btn(li, "Validar cobro", async () => {
          // Paso con dinero: se confirma como el resto (igual que en la app).
          const ok = await ask({ title: "Validar cobro", text: `Confirmas que ${Number(c.importe_bruto).toLocaleString("es-DO", { minimumFractionDigits: 2 })} ${c.moneda} llegó a la cuenta de MCP930 y coincide con el justificante.`, confirmLabel: "Validar cobro" });
          if (!ok) return; await rpc("tienda_cobro_validar", { p_cobro: c.id, p_aprobar: true, p_motivo: null }); await reload("Cobro validado"); }, "");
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
      if (g.estado === "propuesta" && viva && finCan("settle") && puedeValidar(g.propuesta_por)) {
        if (g.tipo === "credito_aplicado" || (g.justificantes || []).length) btn(li, "Aprobar", async () => { await rpc("tienda_regularizacion_resolver", { p_regularizacion: g.id, p_aprobar: true, p_motivo: null }); await reload("Regularización aprobada"); }, "");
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
    return { acts, cobros, regs, quien, s };
  }

  // Regularización (DEC-3): cubrir una diferencia pendiente o tratar un exceso recibido. La aprueba OTRA persona, con evidencia.
  async function openRegularizacion(l) {
    const s = l.saldo || {};
    const r = await ask({ title: `Regularización · ${l.numero}`, text: `Pendiente ${money(s.pendiente)} · crédito a favor del colaborador disponible ${money(s.credito_disponible || 0)} · exceso sin tratar ${money(s.exceso_pendiente)}. La aprueba otra persona con permiso de validación; salvo al aplicar un crédito ya registrado, adjunta la evidencia.`, confirmLabel: "Proponer",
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
  // AVISOS (DEC-4): historial de notificaciones, reintento de fallidos y reenvío manual a colaboradores.
  // «Aceptada por Brevo» no significa «entregada» (DR-30): la entrega se revisa en los registros de Brevo.
  // ====================================================================================
  // Un aviso: quién lo recibe y por qué evento, destinatario, estado y (si lo hay) el motivo en lenguaje claro.
  const motivoAviso = (e) => (!e ? "" : /EMAIL_ALLOWLIST/.test(e) ? "No enviado: el entorno de pruebas solo envía a direcciones autorizadas (protección de Staging)." : e);
  function avisoItem(n, { extra, acciones } = {}) {
    const quien = n.tipo === "comprador" ? "Comprador" : n.tipo === "vendedor" ? "Colaborador" : n.tipo === "equipo" ? "Equipo MCP930" : "Administración";
    const evento = EVENTO[n.evento] || n.evento || ""; const motivo = motivoAviso(n.ultimo_error);
    return el("li", { class: "ta-notif" }, [el("span", { class: "ico", "aria-hidden": "true", text: n.tipo === "comprador" ? "🛍️" : n.tipo === "vendedor" ? "🤝" : "🏛️" }),
      el("div", { class: "tit" }, [quien, evento ? el("small", { text: ` · ${evento}` }) : null]), badge(ESTADO_AVISO, n.estado),
      el("div", { class: "dest", text: [n.destinatario || "Sin correo: contacto manual por WhatsApp", extra].filter(Boolean).join(" · ") }),
      motivo ? el("div", { class: "motivo" }, [el("b", { text: "Motivo: " }), motivo]) : null, acciones && acciones.children.length ? acciones : null]);
  }
  const ESTADO_AVISO = { pendiente: ["Pendiente", "warn"], enviando: ["Enviando", "info"], enviada: ["Aceptada por Brevo", "ok"], fallida: ["Fallida", "bad"], omitida: ["Omitida · contacto manual", ""] };
  // DR-UX05: avisos internos de la cuenta (misma cola de la tienda; no es un centro paralelo).
  async function contarNoLeidos() { try { state.noLeidos = ((await must(client().rpc("tienda_mis_avisos", { p_limite: 100 }))) || []).filter((a) => !a.leida).length; } catch (_) { state.noLeidos = 0; } }
  // Caso exacto de un aviso (tienda_mis_avisos → destino): la orden, la liquidación, el artículo o la ficha del colaborador.
  function casoAviso(n) {
    const d = n.destino || (n.orden_id ? { tipo: "operacion", orden_id: n.orden_id } : n.liquidacion_id ? { tipo: "liquidacion", id: n.liquidacion_id } : n.vendedor_id ? { tipo: "vendedor", id: n.vendedor_id } : null);
    const hay = (k) => tabsAllowed().some(([t]) => t === k);
    if (!d) return null;
    if (d.tipo === "operacion" && d.orden_id && hay("ordenes")) return ["Ver la orden", async () => { await selectTab("ordenes"); await openOrder(d.orden_id, () => selectTab("ordenes")); }];
    if (d.tipo === "articulo" && hay("articulos")) return ["Ver el artículo", async () => {
      await selectTab("articulos"); const a = (state.articulos || []).find((x) => x.id === d.id);
      if (a) openArticleDetalle(a); else toast("El artículo ya no existe.");
    }];
    if (d.tipo === "liquidacion" && hay("finanzas")) return ["Ver la liquidación", async () => {
      finState.vista = "liquidaciones"; finState.vendedor = ""; await selectTab("finanzas");
      const l = ((await must(client().rpc("tienda_liquidaciones_admin", { p_vendedor: null, p_incluir_cerradas: true }))) || []).find((x) => x.id === d.id);
      if (l) openLiquidacion(l); else toast("La liquidación ya no aparece.");
    }];
    if (d.tipo === "vendedor" && hay("vendedores")) return ["Ver el colaborador", async () => { history.replaceState(null, "", `${location.pathname}?vendedor=${encodeURIComponent(d.id)}`); await selectTab("vendedores"); }];
    return null;
  }
  async function renderMisAvisos() {
    const turno = ++state.turno;
    const avisos = (await must(client().rpc("tienda_mis_avisos", { p_limite: 100 }))) || [];
    state.noLeidos = avisos.filter((a) => !a.leida).length; showTabs();
    const marcar = state.noLeidos ? el("button", { class: "ta-btn small soft", type: "button", text: "Marcar todo como leído", onclick: () => run(async () => { await must(client().rpc("tienda_mis_avisos_leer", { p_id: null })); await renderMisAvisos(); }) }) : null;
    pintar(turno, el("div", { class: "ta-head" }, [el("div", {}, [el("h2", { text: "Mis avisos" }), el("p", { text: "Avisos de la Tienda Solidaria para tu cuenta: los superadmin reciben todos; el resto del equipo, los eventos en los que lo incluyeron (Configuración → Destinatarios)." })]), marcar ? el("div", { class: "acts" }, [marcar]) : null]),
      avisos.length ? el("ul", { class: "ta-notifs" }, avisos.map((n) => { const caso = casoAviso(n);
        const abrir = caso ? () => run(async () => { if (!n.leida) { await must(client().rpc("tienda_mis_avisos_leer", { p_id: n.id })); state.noLeidos = Math.max(0, state.noLeidos - 1); } await caso[1](); }) : null;
        return el("li", { class: `ta-notif${n.leida ? "" : " nuevo"}${caso ? " clickable" : ""}`, tabindex: caso ? "0" : null, role: caso ? "button" : null, "aria-label": caso ? `${n.titulo || "Aviso"}. ${caso[0]}` : null,
          onclick: abrir ? (e) => { if (!e.target.closest("button")) abrir(); } : null, onkeydown: abrir ? (e) => { if (e.key === "Enter" && e.target === e.currentTarget) abrir(); } : null }, [el("span", { class: "ico", "aria-hidden": "true", text: n.evento === "perfil_actualizado" ? "👤" : n.liquidacion_id ? "💳" : n.orden_id ? "🧾" : "🛍️" }),
        el("div", { class: "tit" }, [n.titulo || "Aviso", el("small", { text: ` · ${EVENTO[n.evento] || n.evento || ""} · ${fmtDate(n.fecha)}` })]), n.leida ? pill("Leído", "") : pill("Nuevo", "info"),
        n.prioridad === "alta" ? pill("Prioridad alta", "warn") : null,
        n.cuerpo ? el("div", { class: "dest", text: n.cuerpo }) : null,
        caso || !n.leida ? el("div", { class: "acts" }, [caso ? el("button", { class: "ta-btn small", type: "button", text: `${caso[0]} ›`, onclick: () => abrir() }) : null,
          n.leida ? null : el("button", { class: "ta-btn small ghost", type: "button", text: "Marcar como leído", onclick: () => run(async () => { await must(client().rpc("tienda_mis_avisos_leer", { p_id: n.id })); await renderMisAvisos(); }) })]) : null]); }))
        : el("div", { class: "t-empty" }, [el("h2", { text: "Sin avisos" }), el("p", { text: "Cuando ocurra un evento en el que te incluyeron, lo verás aquí." })]));
  }
  async function renderAvisos() {
    const turno = ++state.turno;
    const rows = await must(client().from("tienda_notificaciones").select("id,created_at,tipo,evento,destinatario,estado,intentos,ultimo_error,enviada_at,proveedor_id,financiero,reenvio_de,datos").not("tipo", "in", "(interno,push)").order("created_at", { ascending: false }).limit(200)) || [];
    const ref = (n) => (n.datos && (n.datos.operacion || n.datos.liquidacion)) || "";
    const procesar = el("button", { class: "ta-btn small soft", type: "button", text: "Enviar avisos pendientes", onclick: () => run(async () => { await procesarAvisos(); await renderAvisos(); toast("Procesamiento solicitado"); }) });
    const lista = rows.map((n) => {
      const acts = el("div", { class: "acts" });
      const puede = n.financiero ? (finCan("prepare") || finCan("settle")) : can("store_orders", "status");
      if (puede && n.estado === "fallida" && n.tipo === "vendedor") acts.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Reintentar", onclick: () => run(async () => {
        await must(client().rpc("tienda_notificacion_reintentar", { p_id: n.id })); await procesarAvisos(); await renderAvisos(); toast("Reintento solicitado");
      }) }));
      if (puede && n.tipo === "vendedor" && ["enviada", "fallida", "omitida"].includes(n.estado)) acts.appendChild(el("button", { class: "ta-btn small ghost", type: "button", text: "Reenviar", onclick: () => run(async () => {
        const r = await ask({ title: "Reenviar aviso al colaborador", text: "Se crea un aviso NUEVO con el correo vigente del colaborador. Queda registrado quién y por qué.", confirmLabel: "Reenviar", fields: [{ key: "motivo", label: "Motivo (mínimo 10 caracteres)", type: "textarea", required: true }] });
        if (!r) return; await must(client().rpc("tienda_notificacion_reenviar", { p_id: n.id, p_motivo: r.motivo })); await procesarAvisos(); await renderAvisos(); toast("Reenvío solicitado");
      }) }));
      return avisoItem(n, { acciones: acts, extra: [ref(n), fmtDate(n.created_at), `${n.intentos} ${n.intentos === 1 ? "intento" : "intentos"}`, n.enviada_at ? `aceptada ${fmtDate(n.enviada_at)}` : "", n.reenvio_de ? "reenvío" : ""].filter(Boolean).join(" · ") });
    });
    pintar(turno, el("div", {}, [el("div", { class: "ta-head" }, [el("div", {}, [el("h2", { text: "Avisos" })])]), el("div", { class: "ta-bar" }, [el("p", { class: "muted grow", text: "Los colaboradores reciben solo los avisos de sus propias operaciones. «Aceptada por Brevo» no confirma la entrega: revísala en los registros de Brevo. Sin correo del colaborador, el aviso queda «omitido» y se contacta manualmente (WhatsApp)." }), procesar]),
      lista.length ? el("ul", { class: "ta-notifs" }, lista) : el("div", { class: "ta-empty" }, [el("h3", { text: "Sin avisos" }), el("p", { text: "Todavía no se ha registrado ningún aviso." })])]));
  }

  // ====================================================================================
  // COLABORADORES (DR-44): alta, edición, activación y desactivación. Nunca se borran.
  // ====================================================================================
  const FRECUENCIA = [["a_demanda", "A demanda"], ["semanal", "Semanal"], ["quincenal", "Quincenal"], ["mensual", "Mensual"], ["trimestral", "Trimestral"], ["otra", "Otra"]];
  // Porcentajes de aporte de los artículos de cada colaborador: se muestran tal cual (no hay un porcentaje «del colaborador»).
  function aportesDeVendedor(arts, id) {
    const ps = [...new Set(arts.filter((x) => x.vendedor_id === id && x.estado !== "desactivado").map((x) => Number(x.aporte_pct)))].sort((x, y) => x - y);
    if (!ps.length) return { texto: "Sin artículos activos", ps };
    return { texto: ps.length === 1 ? `Aporte solidario ${UI.pct(ps[0])}` : `Aporte solidario variable: ${UI.pct(ps[0])} – ${UI.pct(ps[ps.length - 1])}`, ps };
  }
  async function renderVendedores() {
    const turno = ++state.turno;
    const rows = await must(client().from("tienda_vendedores").select("id,codigo,nombre_comercial,nombre_legal,identificacion_fiscal,pais,contacto_nombre,contacto_email,contacto_telefono,telefono_publico,instrucciones_pago,moneda,acuerdo_referencia,acuerdo_fecha,acuerdo_notas,aporte_modo,aporte_pct,frecuencia_liquidacion,condiciones_liquidacion,activo,created_at,created_by,updated_at,updated_by,user_id,acceso_estado,logo_url,descripcion_comercial,direccion,redes,perfil_pendiente_at,perfil_revision_motivo").order("nombre_comercial")) || [];
    let arts = []; if (can("store_articles", "view")) { try { arts = (await must(client().from("tienda_articulos").select("id,nombre,vendedor_id,aporte_pct,estado"))) || []; } catch (_) { arts = []; } }
    const q = el("input", { type: "search", class: "grow", placeholder: "Buscar por nombre, código o contacto…", "aria-label": "Buscar colaboradores" });
    const est = el("select", { "aria-label": "Estado" }, [el("option", { value: "", text: "Todos los estados" }), el("option", { value: "1", text: "Activos" }), el("option", { value: "0", text: "Inactivos" })]);
    const presentes = [...new Set(rows.map((v) => v.pais || ""))];
    const paisSel = el("select", { "aria-label": "País" }, [el("option", { value: "*", text: "Todos los países" }), ...presentes.filter(Boolean).map((c) => [c, UI.paisTexto(c)]).sort((x, y) => x[1].localeCompare(y[1], "es")).map(([c, t]) => el("option", { value: c, text: t })),
      presentes.includes("") ? el("option", { value: "", text: "Sin país registrado" }) : null]);
    const list = el("div", { class: "ta-list" });
    const manage = can("store_vendors", "manage");
    const draw = () => {
      const t = T.textoBusqueda(q.value).toLowerCase(); list.replaceChildren();
      const items = rows.filter((v) => (!est.value || String(Number(v.activo)) === est.value) && (paisSel.value === "*" || (v.pais || "") === paisSel.value)
        && (!t || [v.nombre_comercial, v.codigo, v.contacto_nombre, v.contacto_email].filter(Boolean).some((x) => x.toLowerCase().includes(t))));
      if (!items.length) list.appendChild(el("div", { class: "ta-empty" }, [el("h3", { text: rows.length ? "Sin resultados" : "Aún no hay colaboradores" }), el("p", { text: rows.length ? "Cambia la búsqueda o los filtros." : "Crea el primero con «Nuevo colaborador»." })]));
      items.forEach((v) => {
        const ap = v.aporte_modo === "general" ? { texto: `Aporte general del acuerdo: ${UI.pct(v.aporte_pct)}`, ps: [1] } : aportesDeVendedor(arts, v.id); const p = UI.pais(v.pais);
        list.appendChild(el("div", { class: "ta-row" }, [el("div", { class: "thumb", style: "display:grid;place-items:center;font-size:26px", "aria-hidden": "true", text: p ? p.flag : "🏳" }),
          el("div", {}, [el("h3", { text: v.nombre_comercial }),
            el("small", { text: [v.codigo, p ? p.name : "Sin país registrado", v.contacto_nombre, v.contacto_email, v.contacto_telefono && UI.formatoTelefono(v.contacto_telefono)].filter(Boolean).join(" · ") }),
            el("div", { class: "meta" }, [pill(v.activo ? "Activo" : "Inactivo", v.activo ? "ok" : ""), v.acceso_estado && v.acceso_estado !== "sin_acceso" ? badge(ACCESO, v.acceso_estado) : null, v.perfil_pendiente_at ? el("span", { class: "ta-tag accent", text: "Perfil para revisar" }) : null, arts.length || ap.ps.length ? el("span", { class: "ta-tag accent", text: v.aporte_modo === "general" ? ap.texto : `Aporte por artículo · ${ap.texto.replace(/^Aporte solidario (variable: )?/, "")}` }) : null,
              el("span", { class: "ta-tag", text: `Liquidación ${((FRECUENCIA.find((f) => f[0] === v.frecuencia_liquidacion) || ["", v.frecuencia_liquidacion])[1] || "").toLowerCase()}` }), v.contacto_email ? null : el("span", { class: "ta-tag", text: "Sin correo: avisos por WhatsApp" })])]),
          el("div", { class: "acts" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Ver detalle", onclick: () => openColaboradorDetalle(v, arts) }),
            manage ? el("button", { class: "ta-btn small ghost", type: "button", text: v.activo ? "Desactivar" : "Activar", onclick: () => run(async () => {
              const r = await ask({ title: `${v.activo ? "Desactivar" : "Activar"} ${v.nombre_comercial}`, text: v.activo ? "Sus artículos dejan de mostrarse en la tienda y no admiten nuevas ventas. Sus operaciones, liquidaciones e historial se conservan." : "Sus artículos publicados vuelven a mostrarse.", confirmLabel: v.activo ? "Desactivar" : "Activar", danger: v.activo,
                fields: [{ key: "motivo", label: "Motivo", type: "textarea", required: true }] });
              if (!r) return; await must(client().rpc("tienda_vendedor_activar", { p_id: v.id, p_activo: !v.activo, p_motivo: r.motivo }));
              await loadVendedores(); await renderVendedores(); toast("Colaborador actualizado");
            }) }) : null])]));
      });
      const target = new URLSearchParams(location.search).get("vendedor");
      if (target && items.some((v) => v.id === target)) {
        const row = items.find((v) => v.id === target); history.replaceState(null, "", location.pathname);
        openColaboradorDetalle(row, arts);
      }
    };
    q.addEventListener("input", draw); est.addEventListener("change", draw); paisSel.addEventListener("change", draw);
    pintar(turno, el("div", { class: "ta-head" }, [el("div", {}, [el("h2", { text: "Colaboradores" }), el("p", { text: "Cada artículo pertenece a un colaborador, que cobra y entrega su parte y liquida su aporte solidario por separado." })]),
      manage ? el("div", { class: "acts" }, [el("button", { class: "ta-btn", type: "button", text: "Nuevo colaborador", onclick: () => openVendedor(null, false, arts) })]) : null]),
    el("div", { class: "ta-bar" }, [q, est, paisSel]), list);
    draw();
  }

  function openVendedor(v, readOnly, arts) {
    const isNew = !v; const d = v || { pais: null, moneda: (state.config && state.config.moneda) || "DOP", frecuencia_liquidacion: "a_demanda" };
    const txt = (k, max, extra) => el("input", { type: "text", maxlength: String(max), value: d[k] || "", ...(extra || {}) });
    const area = (k, max) => { const a = el("textarea", { rows: "3", maxlength: String(max) }); a.value = d[k] || ""; return a; };
    const f = {
      nombre_comercial: txt("nombre_comercial", 120), nombre_legal: txt("nombre_legal", 200), identificacion_fiscal: txt("identificacion_fiscal", 40, { autocapitalize: "characters" }),
      pais: UI.comboPais(d.pais || "", { allowEmpty: !isNew && !d.pais, placeholder: "Elige el país del colaborador" }),
      contacto_nombre: txt("contacto_nombre", 120, { autocomplete: "name" }), contacto_email: el("input", { type: "email", inputmode: "email", autocomplete: "email", autocapitalize: "off", spellcheck: "false", maxlength: "200", value: d.contacto_email || "" }),
      contacto_telefono: UI.telefono({ value: d.contacto_telefono || "", pais: d.pais || "DO", ariaLabel: "Teléfono de contacto" }),
      telefono_publico: UI.telefono({ value: d.telefono_publico || "", pais: d.pais || "DO", ariaLabel: "Teléfono para compradores" }),
      instrucciones_pago: area("instrucciones_pago", 1000), moneda: UI.comboMoneda(d.moneda || "DOP", { ariaLabel: "Moneda de liquidación" }),
      acuerdo_referencia: txt("acuerdo_referencia", 200), acuerdo_fecha: el("input", { type: "date", value: d.acuerdo_fecha || "" }), acuerdo_notas: area("acuerdo_notas", 2000),
      frecuencia_liquidacion: el("select", {}, FRECUENCIA.map(([k, t]) => el("option", { value: k, text: t }))), condiciones_liquidacion: area("condiciones_liquidacion", 1000),
    };
    f.frecuencia_liquidacion.value = d.frecuencia_liquidacion || "a_demanda";
    // Aporte solidario acordado: porcentaje general para todos sus artículos, o definido en cada artículo del catálogo.
    let aporteModo = d.aporte_modo || "por_articulo";
    const aportePct = UI.porcentaje({ value: d.aporte_pct ?? "", min: 0.01, ariaLabel: "Porcentaje general del acuerdo" });
    const modoSeg = UI.segmentado([["general", "Porcentaje general del acuerdo"], ["por_articulo", "Por artículo (catálogo)"]], aporteModo, (v) => { aporteModo = v; pintarModo(); }, "Modalidad del aporte solidario");
    // Al elegir un país se sugiere su prefijo en los teléfonos vacíos (se puede escribir un número de otro país con «+»).
    f.pais.onChange = (cc) => { [f.contacto_telefono, f.telefono_publico].forEach((ph) => { if (!ph.input.value.trim()) { const combo = ph.querySelector(".ui-combo"); if (combo) { combo.value = cc; combo.onChange && combo.onChange(cc); } } }); };
    const C = {
      nombre_comercial: UI.campo("Nombre comercial", f.nombre_comercial, { required: true, hint: "Es el nombre que ve el comprador." }), nombre_legal: UI.campo("Nombre legal", f.nombre_legal, { optional: true }),
      identificacion_fiscal: UI.campo("Identificación fiscal", f.identificacion_fiscal, { optional: true, hint: "RNC, NIF u otro identificador del país del colaborador." }),
      pais: UI.campo("País", f.pais, { required: isNew, hint: isNew ? "País donde opera el colaborador. Define el impuesto de sus artículos nuevos (Configuración → Impuestos por país); no cambia la moneda de la tienda." : (d.pais ? "Define el impuesto de sus artículos nuevos (Configuración → Impuestos por país); no cambia la moneda ni los pedidos ya hechos." : "Este colaborador no tiene país registrado: complétalo si lo conoces.") }),
      contacto_nombre: UI.campo("Persona de contacto", f.contacto_nombre, { optional: true }), contacto_email: UI.campo("Correo de contacto", f.contacto_email, { optional: !isNew, hint: isNew ? "Obligatorio para invitar. No cambia el correo de acceso a MCP930." : "Recibe los avisos de sus operaciones. El correo de acceso se administra por separado." }),
      contacto_telefono: UI.campo("Teléfono de contacto (WhatsApp)", f.contacto_telefono, { optional: !isNew }),
      telefono_publico: UI.campo("Teléfono para compradores", f.telefono_publico, { optional: true, hint: "Aparece en el correo y el PDF de la orden." }),
      instrucciones_pago: UI.campo("Instrucciones de pago", f.instrucciones_pago, { optional: true, full: true, hint: "Se muestran al comprador en su orden. No incluyas datos que no deban ser públicos." }),
      moneda: UI.campo("Moneda de liquidación", f.moneda, { hint: "Solo las monedas que admite la tienda." }), frecuencia_liquidacion: UI.campo("Frecuencia de liquidación", f.frecuencia_liquidacion),
      acuerdo_referencia: UI.campo("Referencia del acuerdo", f.acuerdo_referencia, { optional: true }), acuerdo_fecha: UI.campo("Fecha del acuerdo", f.acuerdo_fecha, { optional: true }),
      condiciones_liquidacion: UI.campo("Condiciones de liquidación", f.condiciones_liquidacion, { optional: true, full: true }), acuerdo_notas: UI.campo("Notas del acuerdo", f.acuerdo_notas, { optional: true, full: true }),
    };
    const artsV = !isNew ? (arts || []).filter((x) => x.vendedor_id === d.id && x.estado !== "desactivado") : [];
    C.aporte_pct = UI.campo("Porcentaje general del acuerdo", aportePct, { required: true, hint: "Se aplica a todos sus artículos. Los pedidos ya registrados conservan su porcentaje; el cambio afecta a pedidos nuevos." });
    const modoNota = el("p", { class: "ui-field-hint" });
    const tablaArts = artsV.length ? el("div", { class: "ta-table-wrap", style: "margin-top:12px" }, [el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, [el("th", { text: "Artículo activo" }), el("th", { class: "num", text: "Aporte solidario actual" })])]),
      el("tbody", {}, artsV.map((x) => el("tr", {}, [el("td", { text: x.nombre }), el("td", { class: "num", text: UI.pct(x.aporte_pct) })])))])]) : null;
    // DR-UX04: el acuerdo solo lo cambia quien tiene el permiso de acuerdos, con justificación (pedidos nuevos).
    const puedeAcuerdo = can("store_agreements", "manage");
    const motivoAcuerdo = el("textarea", { rows: "2", maxlength: "500", placeholder: "Por qué cambia el acuerdo (mínimo 10 caracteres)" });
    C.aporte_motivo = UI.campo("Justificación del cambio", motivoAcuerdo, { required: true, full: true, hint: "Queda en el historial del acuerdo y se notifica al colaborador." });
    const pctActual = () => (aporteModo === "general" ? String(Number(aportePct.input.value.replace(",", "."))) : "");
    const acuerdoCambia = () => !isNew && (aporteModo !== (d.aporte_modo || "por_articulo") || (aporteModo === "general" && pctActual() !== (d.aporte_pct != null ? String(Number(d.aporte_pct)) : "")));
    aportePct.input.addEventListener("input", () => pintarModo());
    const pintarModo = () => {
      C.aporte_pct.hidden = aporteModo !== "general";
      C.aporte_motivo.hidden = !acuerdoCambia();
      modoNota.textContent = aporteModo === "general" ? "El porcentaje del artículo queda fijado por este acuerdo y no se puede cambiar desde el catálogo."
        : "Cada artículo define su propio porcentaje en el catálogo de productos.";
    };
    const aporteBox = el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Aporte solidario (acuerdo)" }),
      el("div", { class: "ui-field", style: "margin-top:12px" }, [el("span", { class: "ui-label", text: "Modalidad" }), modoSeg, modoNota]),
      el("div", { class: "ui-grid", style: "margin-top:16px" }, [C.aporte_pct, C.aporte_motivo]),
      puedeAcuerdo ? null : el("p", { class: "ui-field-hint", text: "Solo quien tiene el permiso «Gestionar acuerdos solidarios» puede cambiar el acuerdo." }), tablaArts]);
    pintarModo();
    if (!puedeAcuerdo && !readOnly) setTimeout(() => aporteBox.querySelectorAll("input,button.ui-seg-btn").forEach((n) => { n.disabled = true; }), 0);
    const err = el("p", { class: "ui-field-error", role: "alert", hidden: true });
    const save = el("button", { class: "ta-btn", type: "button", text: isNew ? "Crear colaborador" : "Guardar cambios" });
    const dlg = openModal(isNew ? "Nuevo colaborador" : (readOnly ? d.nombre_comercial : `Editar · ${d.nombre_comercial}`), el("div", {}, [
      !isNew ? el("p", { class: "muted", style: "margin:0 0 8px" }, [`Código ${d.codigo} · `, pill(d.activo ? "Activo" : "Inactivo", d.activo ? "ok" : "")]) : el("p", { class: "ta-note", text: "El código (V0001, V0002…) se asigna automáticamente y no cambia." }),
      UI.seccion("Identificación", [C.nombre_comercial, C.pais, C.nombre_legal, C.identificacion_fiscal]),
      aporteBox,
      UI.seccion("Contacto interno", [C.contacto_nombre, C.contacto_email, C.contacto_telefono], "No se publica."),
      UI.seccion("Lo que ve el comprador", [C.telefono_publico, C.instrucciones_pago]),
      UI.seccion("Acuerdo y liquidación", [C.moneda, C.frecuencia_liquidacion, C.acuerdo_referencia, C.acuerdo_fecha, C.condiciones_liquidacion, C.acuerdo_notas]),
      err, readOnly ? null : el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar", onclick: () => dlg.close() }), save]),
    ]), { wide: true });
    if (readOnly) { dlg.overlay.querySelectorAll("input,select,textarea,button.ui-combo-btn,button.ui-seg-btn").forEach((n) => { n.disabled = true; }); }
    save.addEventListener("click", () => run(async () => {
      err.hidden = true;
      const val = {
        nombre_comercial: f.nombre_comercial.value.trim(), nombre_legal: f.nombre_legal.value.trim(), identificacion_fiscal: f.identificacion_fiscal.value.trim(), pais: f.pais.value || "",
        contacto_nombre: f.contacto_nombre.value.trim(), contacto_email: UI.normalizarEmail(f.contacto_email.value).toLowerCase(), instrucciones_pago: f.instrucciones_pago.value.trim(), moneda: f.moneda.value,
        acuerdo_referencia: f.acuerdo_referencia.value.trim(), acuerdo_fecha: f.acuerdo_fecha.value, acuerdo_notas: f.acuerdo_notas.value.trim(), frecuencia_liquidacion: f.frecuencia_liquidacion.value, condiciones_liquidacion: f.condiciones_liquidacion.value.trim(),
      };
      f.contacto_email.value = val.contacto_email;
      const problems = []; const set = (k, m) => { C[k].setError(m); if (m) problems.push(m); };
      set("nombre_comercial", val.nombre_comercial ? "" : "El nombre comercial es obligatorio.");
      set("pais", isNew && !val.pais ? "Elige el país del colaborador." : "");
      set("contacto_email", UI.errorEmail(val.contacto_email, isNew));
      for (const k of ["contacto_telefono", "telefono_publico"]) { const r = f[k].analizar(); set(k, r.empty ? (k === "contacto_telefono" && isNew ? "El teléfono de contacto es obligatorio." : "") : r.error); val[k] = r.empty ? "" : r.e164; }
      if (!UI.MONEDAS_SOPORTADAS.includes(val.moneda) && val.moneda !== d.moneda) set("moneda", "Elige una moneda admitida.");
      const tocaAcuerdo = puedeAcuerdo && (isNew ? aporteModo === "general" : acuerdoCambia());
      if (puedeAcuerdo && aporteModo === "general") { const n = Number(aportePct.input.value.replace(",", ".")); set("aporte_pct", aportePct.input.value.trim() && n > 0 && n <= 100 && Math.round(n * 100) === n * 100 ? "" : "Indica un porcentaje mayor que 0 % y hasta 100 % (2 decimales como máximo)."); }
      if (tocaAcuerdo && !isNew) set("aporte_motivo", motivoAcuerdo.value.trim().length >= 10 ? "" : "Explica el cambio del acuerdo (mínimo 10 caracteres).");
      if (problems.length) { err.textContent = problems.length > 1 ? `Revisa los ${problems.length} campos marcados.` : "Revisa el campo marcado."; err.hidden = false; const first = dlg.overlay.querySelector(".ui-field.invalid input, .ui-field.invalid button, .ui-field.invalid textarea"); if (first) first.focus(); return; }
      const datos = {}; Object.entries(val).forEach(([k, x]) => { if (isNew ? x !== "" : x !== String(d[k] ?? "")) datos[k] = x; });
      if (!isNew && !Object.keys(datos).length && !tocaAcuerdo) { dlg.close(); return; }
      // Cambiar el acuerdo general reajusta el porcentaje de todos sus artículos (solo para pedidos nuevos): se confirma antes.
      if (tocaAcuerdo && aporteModo === "general" && artsV.length) {
        const ok = await ask({ title: "Aplicar el acuerdo a sus artículos", text: `Sus ${artsV.length} artículos activos pasarán a un aporte solidario del ${UI.pct(pctActual())}. Los pedidos ya registrados conservan su porcentaje.`, confirmLabel: "Aplicar acuerdo" });
        if (!ok) return;
      }
      let id = isNew ? null : d.id;
      try {
        if (isNew || Object.keys(datos).length) { const r = await must(client().rpc("tienda_vendedor_guardar", { p_id: id, p_datos: datos })); if (isNew) id = (r && (r.id || r)) || null; }
        if (tocaAcuerdo && id) await must(client().rpc("tienda_acuerdo_guardar", { p_vendedor: id, p_modo: aporteModo, p_pct: aporteModo === "general" ? Number(pctActual()) : null,
          p_motivo: isNew ? "Acuerdo inicial al registrar al colaborador" : motivoAcuerdo.value.trim() }));
      }
      catch (e) { err.textContent = e.message; err.hidden = false; return; }
      dlg.close(); await loadVendedores(); await renderVendedores(); toast(isNew ? "Colaborador creado" : "Cambios guardados");
    }));
  }

  // ====================================================================================
  // CONFIGURACIÓN
  // ====================================================================================
  /** Impuestos por país: cada artículo nuevo toma el del país de su colaborador; los pedidos guardan el nombre y el porcentaje aplicados. */
  async function tarjetaImpuestos() {
    let lista = [];
    try { lista = (await must(client().rpc("tienda_impuestos_resumen"))) || []; }
    catch (_) { return el("div", { class: "ta-card" }, [el("p", { class: "muted", text: "Los impuestos por país aún no están disponibles en este servidor." })]); }
    const defecto = Number(state.config.itbis_pct_default ?? 18);
    const editar = async (it) => {
      const nuevo = !it || !it.configurado; const art = it ? Number(it.articulos || 0) : 0;
      const usados = new Set(lista.filter((x) => x.configurado).map((x) => x.pais));
      const opciones = UI.paises().filter((p) => !usados.has(p.code)).map((p) => [p.code, `${p.flag} ${p.name}`]).sort((x, y) => x[1].localeCompare(y[1], "es"));
      const r = await ask({ title: nuevo ? (it ? `Impuesto de ${UI.paisTexto(it.pais)}` : "Añadir país") : `Impuesto de ${UI.paisTexto(it.pais)}`, confirmLabel: "Guardar",
        text: "El nombre y el porcentaje se muestran al comprador en la tienda, el carrito, los correos y los recibos. Los pedidos ya hechos no cambian.",
        fields: [
          !it ? { key: "pais", type: "select", label: "País", options: opciones, required: true } : null,
          { key: "nombre", label: "Nombre del impuesto", required: true, max: 24, value: (it && it.nombre) || "", hint: "Por ejemplo: ITBIS, IVA, MwSt, TVA, Sales tax." },
          { key: "pct", type: "number", label: "Porcentaje", required: true, value: it && it.pct != null ? String(Number(it.pct)) : "", step: "0.01", min: "0" },
          { key: "aplicar", type: "checkbox", label: art ? `Poner también este porcentaje en ${art === 1 ? "el artículo" : `los ${art} artículos`} de colaboradores de este país` : "Poner también este porcentaje en los artículos de colaboradores de este país", checked: false },
        ].filter(Boolean),
        validate: (v) => { const n = Number(String(v.pct).replace(",", ".")); return n >= 0 && n <= 100 && /^\d+([.,]\d{1,2})?$/.test(String(v.pct)) ? "" : "El porcentaje debe estar entre 0 % y 100 %, con hasta 2 decimales."; } });
      if (!r) return;
      if (r.aplicar && !(await ask({ title: "¿Cambiar el porcentaje de los artículos?", text: "Todos los artículos activos de colaboradores de este país tendrán este porcentaje, también los que tengas como exentos (0 %). Los pedidos ya hechos no cambian.", confirmLabel: "Sí, cambiar" }))) return;
      const res = await must(client().rpc("tienda_impuesto_pais_guardar", { p_pais: it ? it.pais : r.pais, p_nombre: r.nombre, p_pct: Number(String(r.pct).replace(",", ".")), p_aplicar: !!r.aplicar }));
      await loadShared(); await loadVendedores(); await renderConfig();
      toast(res && res.articulos ? `Impuesto guardado · ${res.articulos} ${res.articulos === 1 ? "artículo actualizado" : "artículos actualizados"}` : "Impuesto guardado");
    };
    const quitar = async (it) => {
      if (!(await ask({ title: `¿Quitar el impuesto de ${UI.paisTexto(it.pais)}?`, text: `Los artículos nuevos de ese país usarán «Impuesto» con el ${UI.pct(defecto)} por defecto. Los artículos y pedidos actuales no cambian.`, confirmLabel: "Quitar", danger: true }))) return;
      await must(client().rpc("tienda_impuesto_pais_quitar", { p_pais: it.pais }));
      await loadShared(); await loadVendedores(); await renderConfig(); toast("Impuesto quitado");
    };
    const puede = can("store_settings", "params");
    const items = lista.map((it) => {
      const n = Number(it.colaboradores || 0), a = Number(it.articulos || 0), dif = Number(it.distintos || 0);
      const det = [`${n} ${n === 1 ? "colaborador" : "colaboradores"}`, `${a} ${a === 1 ? "artículo" : "artículos"}`, dif ? `${dif} con otro porcentaje` : null].filter(Boolean).join(" · ");
      return el("li", { class: "ta-cat" }, [
        el("div", { class: "ta-cat-txt" }, [el("strong", { text: UI.paisTexto(it.pais) }),
          el("small", { text: it.configurado ? `${it.nombre} ${UI.pct(it.pct)} · ${det}` : `Sin configurar: se usa «Impuesto» ${UI.pct(defecto)} · ${det}` })]),
        puede ? el("button", { class: "ta-btn small ghost", type: "button", text: it.configurado ? "Editar" : "Configurar", onclick: () => run(() => editar(it)) }) : null,
        puede && it.configurado && it.pais !== "DO" ? el("button", { class: "ta-btn small ghost", type: "button", text: "Quitar", onclick: () => run(() => quitar(it)) }) : null]);
    });
    return el("section", { class: "ta-card ta-cat-card" }, [
      el("p", { class: "ta-note", text: "Cada artículo nuevo toma el impuesto del país de su colaborador (sin país: República Dominicana). Puedes cambiar el porcentaje de un artículo concreto en su ficha, por ejemplo si está exento. El impuesto se calcula después del descuento; el aporte solidario sigue sobre la venta neta." }),
      el("ul", { class: "ta-cat-list" }, items),
      puede ? el("div", { class: "ta-dialog-actions", style: "justify-content:flex-start" }, [el("button", { class: "ta-btn small soft", type: "button", text: "Añadir país", onclick: () => run(() => editar(null)) })]) : null]);
  }
  async function renderConfig() {
    const turno = ++state.turno;
    const wrap = el("div", {});
    if (can("store_settings", "params")) {
      const cfg = state.config;
      // RC8-01: una sola moneda operativa. El servidor impide cambiarla con operaciones financieras pendientes.
      let mon = null; try { mon = await must(client().rpc("tienda_monedas_resumen")); } catch (_) { mon = null; }
      const PEND = { pedidos_sin_pagar: "pedidos sin pagar", aportes_sin_liquidar: "aportes sin liquidar", liquidaciones_abiertas: "liquidaciones abiertas",
        reembolsos_sin_ejecutar: "reembolsos sin ejecutar", regularizaciones_pendientes: "ajustes pendientes", creditos_con_saldo: "créditos a favor con saldo" };
      const bloqueada = !!(mon && !mon.cambio_permitido);
      const itbis = UI.porcentaje({ value: cfg.itbis_pct_default ?? 18, ariaLabel: "Impuesto para países sin configurar" });
      const reserva = el("div", { class: "ui-affix" }, [el("input", { type: "number", inputmode: "numeric", min: "1", max: "720", step: "1", value: cfg.reserva_horas ?? 72, "aria-label": "Duración de la reserva" }), el("span", { class: "ui-suffix", text: "horas" })]);
      reserva.input = reserva.querySelector("input");
      const f = { activa: el("input", { type: "checkbox", role: "switch" }), moneda: UI.comboMoneda(cfg.moneda || "DOP", { ariaLabel: "Moneda de la tienda" }), itbis,
        email: el("input", { type: "email", inputmode: "email", autocomplete: "email", autocapitalize: "off", spellcheck: "false", maxlength: "200", value: cfg.contacto_email || "" }),
        tel: UI.telefono({ value: cfg.contacto_telefono || "", pais: "DO", ariaLabel: "Teléfono de contacto" }), reserva, msg: el("textarea", { rows: "6", maxlength: "2000" }) };
      f.activa.checked = !!cfg.activa; f.msg.value = cfg.mensaje_confirmacion || ""; f.moneda.disabled = bloqueada;
      const monHint = bloqueada
        ? `No se puede cambiar ahora: hay ${Object.entries(mon.pendientes || {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} ${PEND[k] || k}`).join(", ")}.`
        : "Una sola moneda operativa. Los precios, pedidos, cobros y liquidaciones nuevos usan esta moneda; los anteriores conservan la suya. Sin conversiones.";
      const C = { moneda: UI.campo("Moneda de la tienda", f.moneda, { hint: monHint }), itbis: UI.campo("Impuesto para países sin configurar", itbis, { hint: "Para artículos nuevos de un país que no está en «Impuestos por país». Los precios se registran sin impuestos." }),
        email: UI.campo("Correo de contacto", f.email, { optional: true }), tel: UI.campo("Teléfono de contacto", f.tel, { optional: true }),
        reserva: UI.campo("Duración de la reserva", reserva, { hint: "De 1 a 720 horas. Solo para órdenes nuevas." }), msg: UI.campo("Mensaje de confirmación de la orden", f.msg, { required: true, full: true, hint: "El primer párrafo es el título; deja una línea en blanco entre párrafos." }) };
      const guardar = el("button", { class: "ta-btn", type: "button", text: "Guardar parámetros", onclick: () => run(async () => {
        const email = UI.normalizarEmail(f.email.value).toLowerCase(); f.email.value = email;
        const tel = f.tel.analizar(); const it = Number(itbis.input.value); const rh = Number(reserva.input.value);
        const probs = []; const set = (k, m) => { C[k].setError(m); if (m) probs.push(m); };
        set("email", UI.errorEmail(email, false)); set("tel", tel.empty ? "" : tel.error);
        set("itbis", it >= 0 && it <= 100 ? "" : "El impuesto debe estar entre 0 % y 100 %."); set("reserva", Number.isInteger(rh) && rh >= 1 && rh <= 720 ? "" : "Indica un número entero de horas entre 1 y 720.");
        set("msg", f.msg.value.trim() ? "" : "Este campo es obligatorio.");
        if (probs.length) return;
        await must(client().from("tienda_config").update({ activa: f.activa.checked, moneda: f.moneda.value, itbis_pct_default: it, contacto_email: email || null, contacto_telefono: tel.empty ? null : tel.e164, mensaje_confirmacion: f.msg.value.trim(), reserva_horas: rh }).eq("id", true));
        await loadShared(); state.configEditando = false; await renderConfig(); toast("Parámetros guardados"); }) });
      wrap.appendChild(el("div", { class: "ta-head" }, [el("div", {}, [el("h2", { text: "Configuración" }), el("p", { text: "Parámetros generales de la tienda, categorías y destinatarios de avisos." })])]));
      wrap.appendChild(el("h3", { class:"ta-h3", text:"Configuración general" }));
      // Modo consulta por defecto (evita cambios accidentales); el formulario solo se abre con «Editar».
      if (!state.configEditando) {
        const mon = UI.monedas().find((m) => m.code === (cfg.moneda || "DOP"));
        const fila = (k, v) => [el("dt", { text: k }), el("dd", {}, [v])];
        wrap.appendChild(el("div", { class: "ta-card ta-resumen" }, [
          el("div", { class: "ta-resumen-head" }, [el("div", {}, [el("strong", { text: "Parámetros de la tienda" })]),
            el("button", { class: "ta-btn ghost small", type: "button", text: "Editar", onclick: () => { state.configEditando = true; run(() => renderConfig()); } })]),
          el("dl", { class: "ta-kv" }, [
            ...fila("Tienda", pill(cfg.activa ? "Activa · visible al público" : "Inactiva · oculta al público", cfg.activa ? "ok" : "")),
            ...fila("Moneda", mon ? `${mon.code} — ${mon.name} (${mon.symbol})` : (cfg.moneda || "—")),
            ...fila("Impuesto para países sin configurar", UI.pct(cfg.itbis_pct_default ?? 18)),
            ...fila("Correo de contacto", cfg.contacto_email || "—"),
            ...fila("Teléfono de contacto", cfg.contacto_telefono ? UI.formatoTelefono(cfg.contacto_telefono) : "—"),
            ...fila("Duración de la reserva", `${cfg.reserva_horas ?? 72} horas`),
            ...fila("Mensaje de confirmación", el("span", { style: "white-space:pre-line", text: cfg.mensaje_confirmacion || "—" })),
          ])]));
      } else wrap.appendChild(el("div", { class: "ta-card" }, [
        el("label", { class: "ta-check", style: "justify-content:space-between" }, [el("span", {}, [el("strong", { text: "Tienda activa" }), el("span", { class: "muted", style: "display:block;font-size:13px", text: "Visible al público en la web y en la app." })]), f.activa]),
        UI.seccion("Moneda e impuestos", [C.moneda, C.itbis]), UI.seccion("Contacto", [C.email, C.tel]), UI.seccion("Pedidos", [C.reserva, C.msg]),
        el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar", onclick: () => { state.configEditando = false; run(() => renderConfig()); } }), guardar])]));
      // 2026-12-18 · Impuestos por país: nombre y porcentaje del impuesto de cada país (ITBIS en RD, MwSt en Alemania…).
      wrap.appendChild(el("h3", { class: "ta-h3", text: "Impuestos por país" }));
      wrap.appendChild(await tarjetaImpuestos());
      // Categorías: una tarjeta compacta con buscador, filtro por estado y número de artículos por categoría.
      wrap.appendChild(el("h3", { class:"ta-h3", text:"Categorías y variantes" }));
      let usos = {}; try { (await must(client().from("tienda_articulos").select("categoria_id").neq("estado", "desactivado"))).forEach((x) => { usos[x.categoria_id] = (usos[x.categoria_id] || 0) + 1; }); } catch (_) { usos = {}; }
      const catQ = el("input", { type: "search", placeholder: "Buscar categoría…", "aria-label": "Buscar categorías", value: state.catBusqueda || "" });
      const catEstado = UI.segmentado([["activas", "Activas"], ["inactivas", "Inactivas"], ["todas", "Todas"]], state.catEstado || "activas", (v) => { state.catEstado = v; drawCats(); }, "Estado de las categorías");
      const catList = el("ul", { class: "ta-cat-list" });
      const cuenta = el("span", { class: "muted", style: "font-size:13px" });
      const nombreCat = async (cat) => {
        const r = await ask({ title: cat ? "Renombrar categoría" : "Nueva categoría", confirmLabel: cat ? "Guardar" : "Crear", fields: [{ key: "n", label: "Nombre", required: true, value: cat ? cat.nombre : "", max: 80 }],
          validate: (v) => (state.categorias.some((c) => c.id !== (cat && cat.id) && c.nombre.trim().toLowerCase() === v.n.trim().toLowerCase()) ? "Ya existe una categoría con ese nombre." : "") });
        if (!r) return;
        if (cat) await must(client().from("tienda_categorias").update({ nombre: r.n }).eq("id", cat.id));
        else await must(client().from("tienda_categorias").insert({ nombre: r.n, orden: state.categorias.length }));
        await loadShared(); drawCats(); toast(cat ? "Categoría renombrada" : "Categoría creada");
      };
      const drawCats = () => {
        state.catBusqueda = catQ.value; const est = state.catEstado || "activas";
        const t = T.textoBusqueda(catQ.value).toLowerCase();
        const items = state.categorias.filter((c) => (est === "todas" || (est === "activas") === !!c.activa) && (!t || c.nombre.toLowerCase().includes(t)));
        cuenta.textContent = `${items.length} de ${state.categorias.length}`;
        catList.replaceChildren(...(items.length ? items.map((cat) => {
          const sw = el("input", { type: "checkbox", role: "switch", "aria-label": `${cat.nombre}: ${cat.activa ? "activa" : "inactiva"}` }); sw.checked = !!cat.activa;
          sw.addEventListener("change", () => run(async () => { await must(client().from("tienda_categorias").update({ activa: sw.checked }).eq("id", cat.id)); await loadShared(); drawCats(); toast(sw.checked ? "Categoría activada" : "Categoría desactivada"); }));
          const n = usos[cat.id] || 0;
          return el("li", { class: "ta-cat" }, [el("div", { class: "ta-cat-txt" }, [el("strong", { text: cat.nombre }), el("small", { text: `${n} ${n === 1 ? "artículo" : "artículos"} · ${cat.activa ? "visible en la tienda" : "oculta en la tienda"}` })]),
            el("button", { class: "ta-btn small ghost", type: "button", text: "Renombrar", onclick: () => run(() => nombreCat(cat)) }), sw]);
        }) : [el("li", { class: "ta-cat-vacio", text: t ? "Ninguna categoría coincide con la búsqueda." : est === "inactivas" ? "No hay categorías inactivas." : "No hay categorías activas." })]));
      };
      catQ.addEventListener("input", drawCats);
      wrap.appendChild(el("section", { class: "ta-card ta-cat-card" }, [
        el("div", { class: "ta-resumen-head" }, [el("div", {}, [el("strong", { text: "Categorías" }), el("p", { class: "muted", style: "margin:2px 0 0;font-size:13px", text: "Agrupan los artículos en la tienda. Una categoría inactiva no se muestra al público." })]),
          el("button", { class: "ta-btn small", type: "button", text: "Nueva categoría", onclick: () => run(() => nombreCat(null)) })]),
        el("div", { class: "ta-bar", style: "margin-bottom:12px" }, [catQ, catEstado, cuenta]), catList]));
      drawCats();
    }
    if (can("store_settings", "recipients")) {
      // DR-UX05: destinatarios internos por evento (usuarios de MCP930 con el permiso del evento, o correo externo autorizado).
      // Misma tabla de destinatarios y misma cola de avisos de siempre; quien pierde el permiso deja de recibirlos.
      wrap.appendChild(el("h3", { class: "ta-h3", text: "Notificaciones y destinatarios" }));
      wrap.appendChild(el("p", { class: "muted", text: "Los superadmin reciben todos los avisos sin configurar nada: en «Mis avisos», por correo con los detalles y como notificación en su teléfono. Aquí eliges además a otras personas del equipo; solo se pueden elegir usuarios con el permiso del evento y, si lo pierden, su suscripción se desactiva sola." }));
      const box = el("div", { class: "mt-eventos" }); wrap.appendChild(box);
      const draw = async () => {
        const d = (await must(client().rpc("tienda_destinatarios_eventos"))) || {};
        const usuarios = d.usuarios || [];
        // Nombre legible del permiso (catálogo central, como la app); la clave técnica solo si el catálogo no responde.
        if (!state.permEtiquetas) { try { state.permEtiquetas = Object.fromEntries(((await must(client().from("admin_permission_catalog").select("permission_key,label"))) || []).map((c) => [c.permission_key, c.label])); } catch (_) { state.permEtiquetas = {}; } }
        const permiso = (k) => state.permEtiquetas[k] || k;
        box.replaceChildren(...(d.eventos || []).map((ev) => {
          const rs = (d.destinatarios || []).filter((r) => r.evento === ev.evento);
          return el("section", { class: "ta-cat-card mt-evento" }, [el("div", { class: "mt-evento-head" }, [el("div", {}, [el("strong", { text: ev.etiqueta }), el("small", { class: "muted mt-evento-permiso", text: `Requiere: ${permiso(ev.permiso)}` })]),
            el("button", { class: "ta-btn small soft", type: "button", text: "+ Añadir", onclick: () => run(async () => {
              const r = await ask({ title: `Añadir destinatario · ${ev.etiqueta}`, confirmLabel: "Añadir", fields: [
                { key: "u", type: "select", label: "Usuario de MCP930", options: [["", "— Correo externo —"], ...usuarios.map((u) => [u.user_id, `${u.nombre || u.email} · ${u.email}`])] },
                { key: "e", type: "email", label: "Correo externo autorizado (si no eliges usuario)", max: 200 }],
                validate: (x) => (x.u ? "" : UI.errorEmail(UI.normalizarEmail(x.e || ""), true)) });
              if (!r) return;
              await must(client().rpc("tienda_destinatario_evento_guardar", { p_evento: ev.evento, p_user: r.u || null, p_email: r.u ? null : UI.normalizarEmail(r.e).toLowerCase(), p_activo: true }));
              toast("Destinatario añadido"); await draw(); }) })]),
            rs.length ? el("ul", { class: "mt-invs" }, rs.map((x) => el("li", {}, [el("span", { text: x.nombre ? `${x.nombre} · ${x.email}` : x.email }), x.user_id ? null : el("span", { class: "ta-tag", text: "Externo" }),
              pill(x.activo ? "Activo" : "Pausado", x.activo ? "ok" : ""), x.tiene_permiso === false ? pill("Sin permiso", "bad") : null,
              el("button", { class: "ta-btn small ghost", type: "button", text: x.activo ? "Pausar" : "Activar", onclick: () => run(async () => { await must(client().rpc("tienda_destinatario_evento_guardar", { p_evento: ev.evento, p_user: x.user_id, p_email: x.user_id ? null : x.email, p_activo: !x.activo })); await draw(); }) }),
              el("button", { class: "ta-btn small ghost", type: "button", text: "Quitar", onclick: () => run(async () => { const ok = await ask({ title: "Quitar destinatario", text: `${x.email} · ${ev.etiqueta}`, confirmLabel: "Quitar", danger: true }); if (!ok) return; await must(client().from("notification_recipients").delete().eq("id", x.id)); await draw(); }) })])))
              : el("p", { class: "muted", text: ev.evento === "nuevo_pedido" ? "Sin destinatarios: se usa el correo de contacto general del sitio." : "Sin destinatarios." })]);
        }));
      };
      await draw();
    }
    if (state.superAdmin && (can("store_settings", "params") || can("store_settings", "recipients"))) {
      wrap.appendChild(el("section", { class:"ta-card ta-cat-card" }, [el("h3", { class:"ta-h3", text:"Acceso a usuarios y permisos centrales" }),
        el("p", { class:"muted", text:"La tienda utiliza las mismas cuentas y permisos granulares de MCP930." }),
        el("div", { class:"ta-context-links" }, [el("a", { href:"admin.html#roles", text:"Usuarios y roles" }),el("a", { href:"admin.html#permisos", text:"Roles y permisos" })]) ]));
    }
    pintar(turno, wrap);
  }

  // ====================================================================================
  // ARRANQUE Y SESIÓN
  // ====================================================================================
  function show(which) { // which: login | denied | app
    $("loading").hidden = true; $("loginBox").hidden = which !== "login"; $("denied").hidden = which !== "denied"; $("app").hidden = which !== "app"; $("signOut").hidden = which === "login";
    const q = which !== "login" && state.quien; $("whoami").hidden = !q;
    if (q) { $("whoName").textContent = q.nombre; $("whoSub").textContent = q.sub; $("whoami").title = `${q.nombre} · ${q.sub}`; }
  }
  async function enter() {
    const ok = await loadAccess();
    if (!ok) { show("login"); return false; }
    const tabs = tabsAllowed();
    // Una cuenta de colaborador tiene permiso para su portal, no para el panel
    // administrativo. Si llega aquí desde un enlace antiguo o una URL guardada,
    // llévala a su espacio autorizado en vez de mostrarle una denegación confusa.
    if (!tabs.length) {
      // 2026-12-13: también quien tiene una invitación de colaborador pendiente (aún sin rol): se acepta en Mi Tienda.
      let invitado = false;
      if (!can("store_portal", "access")) { try { invitado = Boolean(await must(client().rpc("tienda_colab_mi_invitacion"))); } catch (_) { invitado = false; } }
      if (can("store_portal", "access") || invitado) {
        location.replace(new URL("mi-tienda.html", location.href).href);
        return true;
      }
      show("denied"); return true;
    }
    await loadShared(); await contarNoLeidos();
    show("app");
    // 2026-12-17: enlace de un correo interno (?caso=operacion|liquidacion|articulo|vendedor&id=…&orden=…): abre el caso exacto.
    const q = new URLSearchParams(location.search);
    if (q.has("caso") && q.get("id")) {
      const caso = casoAviso({ destino: { tipo: q.get("caso"), id: q.get("id"), orden_id: q.get("orden") } });
      history.replaceState(null, "", location.pathname);
      if (caso) { await caso[1](); return true; }
    }
    if (new URLSearchParams(location.search).has("vendedor") && tabs.some(([k]) => k === "vendedores")) selectTab("vendedores");
    else selectTab(tabs[0][0]);
    return true;
  }

  async function boot() {
    const rememberEmailKey = "mcp930.tiendaAdmin.rememberedEmail";
    const loginError = $("loginError");
    const loginMessage = (message, kind = "error") => { loginError.className = `ta-login-message ${kind}`; loginError.textContent = message; loginError.hidden = false; };
    try { const saved = localStorage.getItem(rememberEmailKey); if (saved) { $("loginEmail").value = saved; $("rememberLogin").checked = true; } } catch (_) {}
    $("forgotLoginPassword")?.addEventListener("click", async () => {
      const email = $("loginEmail").value.trim();
      loginError.hidden = true;
      if (!email) { loginMessage("Escribe tu correo para enviarte el enlace de recuperación."); $("loginEmail").focus(); return; }
      if (!S.hasSupabaseConfig()) { loginMessage("La recuperación no está disponible porque falta la configuración de Supabase."); return; }
      const button = $("forgotLoginPassword"); button.disabled = true;
      try {
        const redirectTo = new URL("reset-password.html", location.href).href;
        const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;
        loginMessage("Si existe una cuenta con ese correo, recibirás un enlace para cambiar la contraseña.", "success");
      } catch (_) { loginMessage("No se pudo solicitar la recuperación. Inténtalo de nuevo más tarde."); }
      finally { button.disabled = false; }
    });
    if (!S.hasSupabaseConfig()) { $("loading").hidden = true; $("loginBox").hidden = false; loginMessage("Falta la configuración de Supabase."); return; }
    $("loginForm").addEventListener("submit", (e) => { e.preventDefault(); run(async () => {
      loginError.hidden = true;
      const email = $("loginEmail").value.trim();
      const { error } = await client().auth.signInWithPassword({ email, password: $("loginPass").value });
      if (error) { loginMessage("Correo o contraseña incorrectos."); $("loginPass").value = ""; $("loginPass").focus(); return; }
      try { $("rememberLogin").checked ? localStorage.setItem(rememberEmailKey, email) : localStorage.removeItem(rememberEmailKey); } catch (_) {}
      $("loginPass").value = "";
      if (!(await enter())) loginMessage("Esta cuenta no tiene acceso de administración.");
    }); });
    $("signOut").addEventListener("click", () => run(async () => { await client().auth.signOut(); state.perms = new Set(); state.superAdmin = false; state.quien = null; show("login"); }));
    await run(enter);
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
