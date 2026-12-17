/* Mi Tienda Solidaria · portal del colaborador (DR-UX01..08).
 * Reutiliza el acceso central de MCP930 (Supabase Auth + user_roles + roles granulares), el kit de la tienda (tienda-core,
 * tienda-ui) y la cola de avisos existente. Esta pantalla solo presenta: cada regla, permiso y aislamiento lo aplica la base
 * de datos (funciones tienda_portal_* que resuelven el colaborador desde la sesión; nunca desde un parámetro del navegador). */
(function () {
  "use strict";
  const S = window.McpSupabase;
  const T = window.McpTienda;
  const el = T.el;
  const UI = window.McpTiendaUI;
  const $ = (id) => document.getElementById(id);
  const client = () => S.getSupabaseBrowserClient();

  const state = { uid: null, perfil: null, config: {}, categorias: [], tab: "resumen", busy: false, turno: 0, noLeidos: 0, periodo: "mes" };
  const money = (n) => T.money(n, state.config || {});
  // 2026-12-18 · Impuesto por país: el de tu país según MCP930 (ITBIS en RD, MwSt en Alemania…); sin dato, «ITBIS» y el porcentaje por defecto.
  const impNombre = () => (state.config && state.config.impuesto && state.config.impuesto.nombre) || "ITBIS";
  const impPct = () => Number((state.config && state.config.impuesto && state.config.impuesto.pct) ?? (state.config && state.config.itbis_pct_default) ?? 18);
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "—");
  const fmtDia = (iso) => (iso ? new Date(String(iso).length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("es-DO", { dateStyle: "medium" }) : "—");
  const openModal = UI.openModal;
  const ask = UI.ask;

  function toast(message) { const n = $("toast"); n.textContent = message; n.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { n.hidden = true; }, 3200); }
  const fail = (e) => toast((e && e.message) || "No se pudo completar la acción.");
  async function run(fn) { if (state.busy) return; state.busy = true; try { return await fn(); } catch (e) { fail(e); } finally { state.busy = false; } }
  async function must(promise) { const { data, error } = await promise; if (error) throw new Error(error.message); return data; }
  const rpc = (fn, args) => must(client().rpc(fn, args || {}));
  // Avisos registrados por la base (correo al equipo o al colaborador): la Edge Function existente los envía. Nunca bloquea.
  async function procesarAvisos() {
    try {
      const { data: sess } = await client().auth.getSession(); if (!sess || !sess.session) return;
      await fetch(`${S.SUPABASE_URL}/functions/v1/send-store-notifications`, { method: "POST", headers: { "Content-Type": "application/json", apikey: S.SUPABASE_ANON_KEY, Authorization: `Bearer ${sess.session.access_token}` }, body: JSON.stringify({ pendientes: true }) });
    } catch (_) { /* quedan pendientes y se envían en el siguiente procesamiento */ }
  }

  const pill = (text, cls) => el("span", { class: `pill ${cls || ""}`, text });
  const badge = (map, key) => { const [t, c] = map[key] || [key, ""]; return pill(t, c); };
  const ESTADO_ART = { borrador: ["Borrador", "warn"], pendiente: ["Pendiente de aprobación", "info"], rechazado: ["Rechazado", "bad"], publicado: ["Publicado", "ok"],
    publicado_cambios: ["Publicado · cambios en revisión", "info"], retirado: ["Retirado temporalmente", ""], agotado: ["Agotado", "bad"], desactivado: ["Desactivado por MCP930", ""] };
  const ESTADO_OP = { recibida: ["Recibido", "info"], en_proceso: ["En proceso", "warn"], completada: ["Completado", "ok"], entregada: ["Entregado", "ok"], cancelada: ["Cancelado", "bad"], expirada: ["Reserva vencida", "bad"] };
  const ESTADO_PAGO = { pendiente: ["Pago por recibir", "warn"], parcial: ["Pago parcial", "warn"], pagado: ["Pagado", "ok"], reembolsado_parcial: ["Reembolso parcial", "warn"], reembolsado: ["Reembolsado", "bad"] };
  const ESTADO_LIQ = { preparada: ["En preparación", "warn"], devuelta: ["En corrección", "warn"], validada: ["Validada · pendiente de pago", "info"],
    conciliada_parcial: ["Pago parcial recibido", "warn"], confirmada: ["Liquidada", "ok"] };
  const ESTADO_DECL = { presentado: ["Informado · en revisión", "info"], procesado: ["Registrado por MCP930", "ok"], rechazado: ["No aceptado", "bad"] };
  const FRECUENCIA = { a_demanda: "A demanda", semanal: "Semanal", quincenal: "Quincenal", mensual: "Mensual", trimestral: "Trimestral" };
  const CAMPO_PERFIL = { nombre_legal: "Nombre legal", pais: "País", instrucciones_pago: "Instrucciones de pago", datos_bancarios: "Datos bancarios" };

  // ====================================================================================
  // ACCESO: sesión central → invitación pendiente → perfil de colaborador (o sin acceso)
  // ====================================================================================
  function show(which) {
    $("loading").hidden = true;
    ["loginBox", "inviteBox", "denied", "app"].forEach((id) => { $(id).hidden = id !== ({ login: "loginBox", invite: "inviteBox", denied: "denied", app: "app" })[which]; });
    $("signOut").hidden = which === "login";
    pintarQuien(which);
  }
  // 2026-12-14: arriba a la derecha, quién está conectado y, para el colaborador, el nombre de su tienda.
  function pintarQuien(which) {
    const p = state.perfil, correo = state.correo || "";
    const nombre = which === "app" && p ? (p.nombre_comercial || "") : correo;
    const sub = which === "app" && p ? ((p.contacto_nombre || "").trim() || correo) : (which === "login" ? "" : "Sesión iniciada");
    $("whoami").hidden = which === "login" || !nombre;
    $("whoName").textContent = nombre; $("whoSub").textContent = sub; $("whoami").title = [nombre, sub].filter(Boolean).join(" · ");
  }
  async function enter() {
    const { data } = await client().auth.getUser();
    const uid = data && data.user && data.user.id;
    state.correo = ((data && data.user && data.user.email) || "").toLowerCase();
    if (!uid) { show("login"); return false; }
    state.uid = uid;
    let perfil = null; try { perfil = await rpc("tienda_portal_perfil"); } catch (_) { perfil = null; }
    if (perfil) { state.perfil = perfil; await cargarComun(); show("app"); pintarHero(); selectTab(state.tab); return true; }
    let inv = null; try { inv = await rpc("tienda_colab_mi_invitacion"); } catch (_) { inv = null; }
    if (inv) { pintarInvitacion(inv); return true; }
    // Sin perfil de colaborador: nunca un callejón sin salida (igual que la app). Una cuenta de administración de la tienda
    // (superadministrador incluido) va a su panel; el resto ve la explicación de siempre.
    const admin = await esAdminTienda();
    $("deniedTitle").textContent = admin ? "Esta es una cuenta de administración" : "Sin acceso a Mi Tienda Solidaria";
    $("deniedText").textContent = admin
      ? "Mi Tienda Solidaria es el espacio de los colaboradores. Tu cuenta gestiona la tienda desde la administración."
      : "Esta cuenta no está vinculada a ningún colaborador con acceso activo. Si MCP930 te invitó, revisa que entras con el correo invitado; si tu acceso fue suspendido, contacta con MCP930.";
    const acciones = $("deniedActions");
    acciones.replaceChildren(...(admin ? [el("a", { class: "t-btn", href: "tienda-admin.html", text: "Abrir la administración de la tienda" })] : []),
      el("a", { class: admin ? "t-btn secondary" : "t-btn", href: "tienda.html", text: "Volver a la tienda" }));
    acciones.hidden = false;
    show("denied"); return true;
  }
  // Mismo criterio que la app (mi-tienda/index.tsx): puede consultar artículos, pedidos o finanzas de la tienda.
  async function esAdminTienda() {
    try {
      const filas = (await rpc("admin_current_module_permissions")) || [];
      const claves = new Set(filas.filter((r) => r.allowed).map((r) => r.permission_key));
      return ["store_articles.view", "store_orders.view", "store_finance.view", "store_finance.contributions"].some((k) => claves.has(k));
    } catch (_) { return false; }
  }
  function pintarInvitacion(inv) {
    const box = $("inviteBox");
    const aceptar = el("button", { class: "t-btn", type: "button", text: "Aceptar y entrar" });
    const err = el("p", { class: "t-error", role: "alert", hidden: true });
    box.replaceChildren(el("h1", { text: "Invitación de MCP930" }),
      el("p", {}, ["MCP930 te invita a gestionar ", el("strong", { text: inv.colaborador }), ` (${inv.codigo}) en Mi Tienda Solidaria.`]),
      el("p", { class: "muted", text: inv.vigente ? `Válida hasta el ${fmtDate(inv.expira_at).replace(/\.$/, "")}. Solo se puede usar una vez.` : "Esta invitación caducó. Pide a MCP930 una nueva." }),
      el("ul", { class: "mt-list" }, [el("li", { text: "Verás y gestionarás solo tus artículos, pedidos, ventas, aportes y perfil." }),
        el("li", { text: "Los cambios de contenido y los datos sensibles los revisa MCP930 antes de publicarse." }),
        el("li", { text: "El impuesto de tu país y el porcentaje de aporte solidario los fija MCP930 en tu acuerdo." })]), err,
      inv.vigente ? aceptar : null);
    aceptar.addEventListener("click", () => run(async () => {
      err.hidden = true; aceptar.disabled = true;
      try {
        const r = await rpc("tienda_colab_aceptar", { p_invitacion: inv.id });
        if (r && r.bloqueada) { err.textContent = r.mensaje || "MCP930 debe revisar esta invitación antes de activarla. Te avisarán."; err.hidden = false; aceptar.hidden = true; return; }
        // El rol de colaborador ya está asignado: la sesión se refresca para que el servidor lo vea en las siguientes llamadas.
        await client().auth.refreshSession().catch(() => {});
        toast("¡Bienvenida a Mi Tienda Solidaria!"); await procesarAvisos(); await enter();
      } catch (e) { err.textContent = e.message; err.hidden = false; aceptar.disabled = false; }
    }));
    show("invite");
  }
  async function cargarComun() {
    state.config = (await rpc("tienda_portal_config")) || {};
    state.categorias = ((await must(client().from("tienda_categorias").select("id,nombre,activa").order("orden").order("nombre"))) || []);
    try { const avisos = await rpc("tienda_mis_avisos", { p_limite: 100 }); state.noLeidos = (avisos || []).filter((a) => !a.leida).length; } catch (_) { state.noLeidos = 0; }
  }
  function pintarHero() {
    const p = state.perfil;
    const nombre = p.nombre_comercial || "Mi tienda";
    const logo = p.logo_url ? el("img", { src: p.logo_url, alt: "", class: "mt-logo" }) : el("span", { class: "mt-logo ph", "aria-hidden": "true", text: nombre.slice(0, 1).toUpperCase() });
    const meta = [p.codigo ? `Código ${p.codigo}` : null, p.pais ? UI.paisTexto(p.pais) : null,
      pill(p.activo ? "Colaborador activo" : "Inactivo en la tienda", p.activo ? "ok" : "")].filter(Boolean);
    $("hero").replaceChildren(logo, el("div", {}, [el("h1", { text: nombre }),
      el("p", { class: "muted" }, meta.flatMap((item, i) => i ? [" · ", item] : [item]))]));
  }
  function tabs() {
    return [["resumen", "Resumen"], ["articulos", "Mis artículos"], ["pedidos", "Pedidos y ventas"], ["aportes", "Aportes y liquidaciones"],
      ["avisos", state.noLeidos ? `Avisos (${state.noLeidos})` : "Avisos"], ["perfil", "Perfil"]];
  }
  function showTabs() {
    $("tabs").replaceChildren(...tabs().map(([k, t]) => el("button", { class: "ta-tab", type: "button", role: "tab", "aria-selected": String(state.tab === k), text: t, onclick: () => selectTab(k) })));
  }
  function selectTab(k) {
    state.tab = k; showTabs();
    const render = { resumen: renderResumen, articulos: renderArticulos, pedidos: renderPedidos, aportes: renderAportes, avisos: renderAvisos, perfil: renderPerfil }[k];
    $("panel").replaceChildren(el("p", { class: "muted", text: "Cargando…" }));
    Promise.resolve().then(render).catch((e) => { $("panel").replaceChildren(el("div", { class: "t-empty" }, [el("h2", { text: "No se pudo cargar" }), el("p", { text: e.message })])); });
  }
  const pintar = (turno, ...nodos) => { if (turno !== state.turno) return false; $("panel").replaceChildren(...nodos.filter((n) => n != null && n !== false)); return true; };   // un nodo opcional ausente (null) se escribiría como el texto «null»
  const head = (titulo, texto, acciones) => el("div", { class: "ta-head" }, [el("div", {}, [el("h2", { text: titulo }), texto ? el("p", { text: texto }) : null]), acciones ? el("div", { class: "acts" }, acciones) : null]);
  const kpi = (label, value, hint, cls) => el("div", { class: `ta-stat${cls ? ` ${cls}` : ""}` }, [el("span", { text: label }), el("strong", { text: value }), hint ? el("small", { text: hint }) : null]);

  // Periodo común (resumen e informes)
  const PERIODOS = [["mes", "Este mes"], ["trimestre", "Últimos 3 meses"], ["anio", "Este año"], ["todo", "Todo"]];
  function rango(p) {
    const hoy = new Date(); const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (p === "mes") return { desde: iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), hasta: null };
    if (p === "trimestre") return { desde: iso(new Date(hoy.getFullYear(), hoy.getMonth() - 2, 1)), hasta: null };
    if (p === "anio") return { desde: `${hoy.getFullYear()}-01-01`, hasta: null };
    return { desde: null, hasta: null };
  }

  // ====================================================================================
  // RESUMEN (dashboard) + informe propio
  // ====================================================================================
  async function renderResumen() {
    const turno = ++state.turno;
    const { desde, hasta } = rango(state.periodo);
    const r = await rpc("tienda_portal_resumen", { p_desde: desde, p_hasta: hasta });
    const ac = r.acuerdo || {};
    const seg = UI.segmentado(PERIODOS, state.periodo, (v) => { state.periodo = v; renderResumen().catch(fail); }, "Periodo");
    const informe = el("button", { class: "ta-btn small ghost", type: "button", text: "Descargar informe (CSV)", onclick: () => run(() => descargarInforme(desde, hasta)) });
    pintar(turno, head("Resumen", "Tus ventas, pedidos y aportes solidarios. Las cifras salen de los mismos registros que usa MCP930."),
      el("div", { class: "ta-bar mt-bar" }, [seg, informe]),
      el("h3", { class: "ta-h3", text: "Ventas" }),
      el("div", { class: "ta-cards" }, [kpi("Ventas registradas", money(r.ventas_registradas), "Pedidos no cancelados"), kpi("Ventas pagadas", money(r.ventas_pagadas), "Pago confirmado por MCP930"),
        kpi("Ventas completadas", money(r.ventas_completadas), "Pagadas y entregadas", "accent")]),
      el("h3", { class: "ta-h3", text: "Pedidos" }),
      el("div", { class: "ta-cards" }, [kpi("Pedidos recibidos", String(r.pedidos_recibidos)), kpi("Pagos por recibir", String(r.pendientes_pago)), kpi("Pendientes de entrega", String(r.pendientes_entrega)),
        kpi("Completados", String(r.completados)), kpi("Artículos activos", String(r.articulos_activos), "Publicados o agotados")]),
      el("h3", { class: "ta-h3", text: "Aporte solidario" }),
      el("div", { class: "ta-cards" }, [kpi("Aporte generado", money(r.aporte_generado), "De ventas pagadas"), kpi("Aporte exigible", money(r.aporte_exigible), "De ventas pagadas y entregadas"),
        kpi("Aporte recibido", money(r.aporte_recibido), "Conciliado por MCP930"), kpi("Aporte pendiente", money(r.aporte_pendiente), "Total pendiente (todas las fechas)", "hl"),
        Number(r.creditos) > 0 ? kpi("Crédito a tu favor", money(r.creditos), "Se descuenta de tu próxima liquidación") : null]),
      el("div", { class: "ta-card mt-acuerdo" }, [el("h3", { text: "Tu acuerdo solidario" }),
        el("p", { text: ac.modo === "general" ? `Aporte solidario general del ${UI.pct(ac.pct)} sobre la venta neta (sin ${impNombre()}) de todos tus artículos.` : "Aporte solidario definido por MCP930 en cada artículo." }),
        el("p", { class: "muted", text: "Lo gestiona MCP930. Cualquier cambio se te notifica, se justifica y solo se aplica a pedidos nuevos." })]));
  }
  // CSV con fórmulas neutralizadas (una celda que empieza por = + - @ se antepone con ').
  const celda = (v) => { let s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  async function descargarInforme(desde, hasta) {
    const ops = (await rpc("tienda_portal_pedidos", { p_desde: desde, p_hasta: hasta })) || [];
    // Reembolsos por línea y en su propia sección (REE-2/REE-3), igual que el informe de la app.
    const filas = [["Referencia", "Pedido", "Fecha", "Estado", "Pago", "Artículo", "SKU", "Talla", "Color", "Cantidad", "Precio unitario", "Descuento", "Impuesto", "Importe del impuesto", "Total", "Aporte %", "Aporte", "Uds. reembolsadas", "Importe reembolsado"]];
    ops.forEach((o) => (o.lineas || []).forEach((l) => filas.push([o.referencia, o.pedido, fmtDia(o.fecha), (ESTADO_OP[o.estado] || [o.estado])[0], (ESTADO_PAGO[o.estado_pago] || [o.estado_pago])[0],
      l.nombre, l.sku, l.talla, l.color, l.cantidad, l.precio_unitario, l.descuento, l.impuesto_nombre || o.impuesto_nombre || "ITBIS", l.itbis, l.total, l.aporte_pct, l.aporte, Number(l.cantidad_reembolsada || 0), Number(l.reemb_total || 0)])));
    const lineas = filas.length - 1;
    const reemb = ops.flatMap((o) => (o.reembolsos || []).map((r) => [o.referencia, o.pedido, fmtDia(r.fecha), r.total, r.aporte,
      r.aporte_ya_liquidado ? "Crédito en tu próxima liquidación" : "Reduce el aporte exigible", r.motivo, r.referencia || ""]));
    if (reemb.length) filas.push([], ["Reembolsos"], ["Referencia", "Pedido", "Fecha", "Importe", "Aporte afectado", "Efecto en el aporte", "Motivo", "Referencia del reembolso"], ...reemb);
    const csv = "﻿" + filas.map((f) => f.map(celda).join(";")).join("\r\n");
    const a = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: `mi-tienda-solidaria-${state.perfil.codigo}-${desde || "todo"}.csv` });
    document.body.appendChild(a); a.click(); a.remove(); toast(`Informe descargado · ${lineas} líneas`);
  }

  // ====================================================================================
  // MIS ARTÍCULOS (creación compartida; revisión selectiva)
  // ====================================================================================
  async function renderArticulos() {
    const turno = ++state.turno;
    const arts = (await rpc("tienda_portal_articulos")) || [];
    const q = el("input", { type: "search", placeholder: "Buscar por nombre o SKU…", "aria-label": "Buscar artículos" });
    const est = el("select", { "aria-label": "Estado" }, [el("option", { value: "", text: "Todos los estados" }), ...Object.entries(ESTADO_ART).map(([k, [t]]) => el("option", { value: k, text: t }))]);
    const list = el("div", { class: "ta-list" });
    const draw = () => {
      const t = T.textoBusqueda(q.value).toLowerCase();
      const rows = arts.filter((a) => (!t || a.nombre.toLowerCase().includes(t) || a.sku.toLowerCase().includes(t)) && (!est.value || a.estado_visible === est.value));
      list.replaceChildren(...(rows.length ? rows.map(filaArticulo) : [el("div", { class: "t-empty" }, [el("h2", { text: arts.length ? "Sin resultados" : "Todavía no tienes artículos" }),
        el("p", { text: arts.length ? "Prueba con otro filtro." : "Crea tu primer artículo: MCP930 lo revisará antes de publicarlo." })])]));
    };
    q.addEventListener("input", draw); est.addEventListener("change", draw);
    pintar(turno, head("Mis artículos", "Precio, descuento, tallas, colores y existencias se aplican al momento. Nombre, descripción, categoría e imágenes pasan por la revisión de MCP930.",
      [el("button", { class: "ta-btn", type: "button", text: "Nuevo artículo", onclick: () => editorArticulo(null) })]),
      el("div", { class: "ta-bar" }, [q, est]), list);
    draw();
  }
  function filaArticulo(a) {
    const img = (a.imagenes || []).find((i) => i.principal) || (a.imagenes || [])[0];
    const stock = (a.variantes || []).reduce((s, v) => s + Number(v.cantidad || 0) - Number(v.reservada || 0), 0);
    const acts = el("div", { class: "acts" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Ver y editar", onclick: () => editorArticulo(a) })]);
    if (["borrador", "rechazado"].includes(a.estado_visible)) acts.appendChild(el("button", { class: "ta-btn small", type: "button", text: "Solicitar publicación", onclick: () => run(() => enviarRevision(a)) }));
    if (["publicado", "agotado", "publicado_cambios"].includes(a.estado_visible)) acts.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Retirar", onclick: () => run(() => cambiarVisible(a, false)) }));
    if (a.estado_visible === "retirado") acts.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Volver a publicar", onclick: () => run(() => cambiarVisible(a, true)) }));
    return el("div", { class: "ta-row" }, [img ? el("img", { class: "thumb", src: img.url, alt: "" }) : el("div", { class: "thumb", "aria-hidden": "true" }),
      el("div", {}, [el("h3", { text: a.nombre }), el("small", { text: `Código ${a.sku} · ${money(T.precioConDescuento(a))}${Number(a.descuento_pct) > 0 ? ` (−${UI.pct(a.descuento_pct)})` : ""} sin ${T.impuestoNombre(a)} · ${stock} disponibles` }),
        a.revision_motivo && a.revision_estado === "rechazada" ? el("small", { class: "reserva", text: `Motivo de MCP930: ${a.revision_motivo}` }) : null,
        el("div", { class: "meta" }, [badge(ESTADO_ART, a.estado_visible), a.aporte_pct != null ? el("span", { class: "ta-tag accent", text: `Aporte solidario ${UI.pct(a.aporte_pct)}` }) : el("span", { class: "ta-tag", text: "Aporte: lo fija MCP930" })])]),
      acts]);
  }
  async function enviarRevision(a) {
    const ok = await ask({ title: "Solicitar publicación", text: `MCP930 revisará «${a.nombre}» y te avisará cuando esté publicado o si necesita cambios.`, confirmLabel: "Solicitar publicación" });
    if (!ok) return;
    await rpc("tienda_portal_articulo_enviar", { p_id: a.id }); await procesarAvisos(); toast("Enviado a revisión"); await renderArticulos();
  }
  async function cambiarVisible(a, visible) {
    const ok = await ask({ title: visible ? "Volver a publicar" : "Retirar temporalmente", text: visible ? `«${a.nombre}» vuelve a verse en la tienda con su versión aprobada.` : `«${a.nombre}» deja de verse en la tienda hasta que lo vuelvas a publicar. Los pedidos ya hechos no cambian.`, confirmLabel: visible ? "Publicar" : "Retirar" });
    if (!ok) return;
    await rpc("tienda_portal_articulo_visible", { p_id: a.id, p_visible: visible }); void procesarAvisos(); toast(visible ? "Publicado de nuevo" : "Retirado de la tienda"); await renderArticulos();
  }
  const nombreArchivo = (f) => { const ext = (f.type.split("/")[1] || "jpg").replace("jpeg", "jpg"); return `foto-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`; };
  function editorArticulo(a) {
    const isNew = !a;
    const p = (a && a.contenido_pendiente) || {};
    const d = a ? { ...a, nombre: p.nombre ?? a.nombre, descripcion: p.descripcion ?? a.descripcion, categoria_id: p.categoria_id ?? a.categoria_id } : { precio: "", descuento_pct: 0 };
    const bloqueado = a && a.estado_visible === "desactivado";
    const imagenesBase = p.imagenes ? p.imagenes.map((i) => ({ id: i.url, url: i.url, principal: !!i.principal })) : ((a && a.imagenes) || []).map((i) => ({ id: i.id, url: i.url, principal: i.principal }));
    const model = { usa: !!(a && a.usa_variantes), variantes: ((a && a.variantes) || []).map((v) => ({ ...v })), imagenes: imagenesBase };
    if (!model.variantes.length) model.variantes.push({ id: null, talla: "", color: "", cantidad: 0, reservada: 0 });
    const simbolo = state.config.simbolo || "RD$";
    const f = { nombre: el("input", { type: "text", maxlength: "160", value: d.nombre || "" }), descripcion: el("textarea", { rows: "4", maxlength: "4000" }),
      categoria: UI.combobox({ ariaLabel: "Categoría", placeholder: "Elige una categoría", value: d.categoria_id || "", options: state.categorias.filter((c) => c.activa).map((c) => ({ value: c.id, label: c.nombre })) }),
      precio: UI.importe({ value: d.precio ?? "", simbolo, ariaLabel: "Precio unitario" }), descuento: UI.porcentaje({ value: d.descuento_pct ?? 0, ariaLabel: "Descuento" }) };
    f.descripcion.value = d.descripcion || "";
    const enRevision = a && a.aprobado_at;
    const C = { nombre: UI.campo("Nombre", f.nombre, { required: true, hint: enRevision ? "Un cambio pasa a revisión de MCP930." : null }),
      descripcion: UI.campo("Descripción", f.descripcion, { required: true, full: true }), categoria: UI.campo("Categoría", f.categoria, { required: true }),
      precio: UI.campo(`Precio unitario sin ${impNombre()} (${state.config.moneda || "DOP"})`, f.precio, { required: true, hint: "Se aplica al momento." }),
      descuento: UI.campo("Descuento", f.descuento, { hint: "De 0 % a 100 %. Se aplica al momento." }) };
    const itbis = a ? a.itbis_pct : impPct(); const impN = a ? T.impuestoNombre(a) : impNombre();
    const aporte = a ? a.aporte_pct : (state.perfil.aporte_modo === "general" ? state.perfil.aporte_pct : null);
    const calc = el("div", { class: "ta-calc", "aria-live": "polite" });
    const drawCalc = () => {
      const pr = Number(f.precio.input.value), ds = Number(f.descuento.input.value) || 0;
      if (f.precio.input.value === "" || !(pr >= 0)) { calc.replaceChildren(el("small", { text: "Introduce el precio para ver el desglose por unidad." })); return; }
      const c = T.calcLine({ precio: pr, descuento_pct: ds, itbis_pct: itbis }, 1);
      const ap = aporte != null ? Math.round(Math.round(c.neta * 100) * Number(aporte) / 100) / 100 : null;
      calc.replaceChildren(el("strong", { text: "Desglose por unidad (informativo)" }),
        el("div", {}, [el("span", { text: "Importe neto" }), el("span", { text: money(c.neta) })]), el("div", {}, [el("span", { text: `${impN} ${UI.pct(itbis)} (lo fija MCP930)` }), el("span", { text: money(c.itbis) })]),
        el("div", {}, [el("span", { text: "Precio al comprador" }), el("span", { text: money(c.total) })]),
        el("div", { class: "hl" }, [el("span", { text: aporte != null ? `Aporte solidario ${UI.pct(aporte)}` : "Aporte solidario: lo fija MCP930" }), el("span", { text: ap != null ? money(ap) : "—" })]));
    };
    [f.precio.input, f.descuento.input].forEach((n) => n.addEventListener("input", drawCalc));
    const err = el("p", { class: "ui-field-error", role: "alert", hidden: true });
    const inv = UI.editorInventario(model, { readOnly: bloqueado });
    const ims = UI.editorImagenes(model, { readOnly: bloqueado, inputId: "mtImgFiles", onError: (m) => { err.textContent = m; err.hidden = false; } });
    const guardar = el("button", { class: "ta-btn", type: "button", text: isNew ? "Guardar borrador" : "Guardar cambios" });
    const guardarEnviar = (!a || !a.aprobado_at) && !(a && a.revision_estado === "pendiente") ? el("button", { class: "ta-btn soft", type: "button", text: "Guardar y solicitar publicación" }) : null;
    const aviso = !a ? el("p", { class: "ta-note", text: "Se guarda como borrador. Cuando esté listo (con al menos una imagen y existencias), solicita la publicación: MCP930 lo revisa." })
      : el("div", { class: "mt-estado" }, [badge(ESTADO_ART, a.estado_visible),
        a.contenido_pendiente ? el("p", { class: "ta-note", text: "Hay cambios de contenido en revisión. Mientras tanto la tienda muestra la versión aprobada; aquí ves tu propuesta." }) : null,
        a.revision_estado === "rechazada" && a.revision_motivo ? el("p", { class: "ta-alert", text: `MCP930 pidió cambios: ${a.revision_motivo}` }) : null,
        bloqueado ? el("p", { class: "ta-alert", text: "MCP930 desactivó este artículo: no se puede modificar. Contacta con el equipo." }) : null]);
    const dlg = openModal(isNew ? "Nuevo artículo" : a.nombre, el("div", {}, [aviso,
      UI.seccion("Información general", [C.nombre, C.categoria, C.descripcion]),
      UI.seccion("Precio", [C.precio, C.descuento, el("div", { class: "full" }, [calc])], `El ${impNombre()} y el aporte solidario los fija MCP930 según tu acuerdo.`),
      el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Imágenes" }), el("p", { class: "ui-section-desc", text: enRevision ? "Los cambios de imágenes pasan a revisión." : "La primera marcada como principal es la portada." }), el("div", { style: "margin-top:12px" }, [ims.nodo])]),
      el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Inventario" }), el("p", { class: "ui-section-desc", text: "Tallas, colores y existencias se aplican al momento. Lo reservado por pedidos sin pagar no se puede quitar." }), inv.nodo]),
      err, bloqueado ? null : el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar", onclick: () => dlg.close() }), guardarEnviar, guardar])]), { wide: true });
    if (bloqueado) dlg.overlay.querySelectorAll("input,textarea,button.ui-combo-btn").forEach((n) => { n.disabled = true; });
    inv.draw(); ims.draw(); drawCalc();
    const validar = () => {
      let n = 0; const set = (k, m) => { C[k].setError(m); if (m) n += 1; };
      const pr = f.precio.input.value === "" ? NaN : Number(f.precio.input.value), ds = Number(f.descuento.input.value);
      set("nombre", f.nombre.value.trim() ? "" : "El nombre es obligatorio."); set("descripcion", f.descripcion.value.trim() ? "" : "La descripción es obligatoria.");
      set("categoria", f.categoria.value ? "" : "Elige una categoría."); set("precio", pr >= 0 && Math.round(pr * 100) === pr * 100 ? "" : "Indica un precio de 0 o más, con hasta 2 decimales.");
      set("descuento", ds >= 0 && ds <= 100 ? "" : "El descuento debe estar entre 0 % y 100 %.");
      const otros = [];
      if (model.usa && !model.variantes.some((v) => v.talla || v.color)) otros.push("Elige al menos una talla o un color.");
      model.variantes.forEach((v) => { const q = Number(v.cantidad); if (!Number.isInteger(q) || q < 0) otros.push("Las existencias deben ser números enteros de 0 o más."); if (v.reservada > q) otros.push("Las existencias no pueden ser menores que las unidades reservadas."); });
      return { n, otros: [...new Set(otros)] };
    };
    const enviar = (solicitar) => run(async () => {
      err.hidden = true;
      const { n, otros } = validar();
      if (n || otros.length) { err.textContent = [n ? (n > 1 ? `Revisa los ${n} campos marcados.` : "Revisa el campo marcado.") : "", ...otros].filter(Boolean).join(" "); err.hidden = false; return; }
      [guardar, guardarEnviar].forEach((b) => { if (b) b.disabled = true; }); guardar.textContent = "Guardando…";
      const subidas = [];
      try {
        const carpeta = `tienda/colaboradores/${state.perfil.id}`;
        for (const im of model.imagenes) if (im.file) { const ff = new File([im.file], nombreArchivo(im.file), { type: im.file.type }); im.url = await S.uploadImageToSupabaseBucket(ff, "mcp930-images", carpeta); subidas.push(im.url); im.file = null; }
        const datos = { nombre: f.nombre.value.trim(), descripcion: f.descripcion.value.trim(), categoria_id: f.categoria.value, precio: Number(f.precio.input.value), descuento_pct: Number(f.descuento.input.value) || 0 };
        const variantes = (model.usa ? model.variantes.filter((v) => v.talla || v.color) : model.variantes.slice(0, 1)).map((v) => ({ id: v.id || null, talla: model.usa ? v.talla : "", color: model.usa ? v.color : "", cantidad: Number(v.cantidad) }));
        const imagenes = model.imagenes.map((im, i) => ({ url: im.url, orden: i, principal: !!im.principal }));
        const id = await rpc("tienda_portal_articulo_guardar", { p_id: a ? a.id : null, p_datos: datos, p_variantes: variantes, p_imagenes: imagenes });
        if (solicitar) await rpc("tienda_portal_articulo_enviar", { p_id: id });
        await procesarAvisos();
        dlg.close(); toast(solicitar ? "Guardado y enviado a revisión" : (enRevision && (datos.nombre !== a.nombre || datos.descripcion !== a.descripcion || datos.categoria_id !== a.categoria_id) ? "Guardado · los cambios de contenido quedan en revisión" : "Cambios guardados"));
        await renderArticulos();
      } catch (e) {
        if (subidas.length) { const paths = subidas.map((u) => decodeURIComponent((u.match(/\/object\/public\/mcp930-images\/(.+)$/) || [])[1] || "")).filter(Boolean); try { await client().storage.from("mcp930-images").remove(paths); } catch (_) { /* mejor esfuerzo */ } }
        err.textContent = e.message; err.hidden = false; [guardar, guardarEnviar].forEach((b) => { if (b) b.disabled = false; }); guardar.textContent = isNew ? "Guardar borrador" : "Guardar cambios";
      }
    });
    guardar.addEventListener("click", () => enviar(false));
    if (guardarEnviar) guardarEnviar.addEventListener("click", () => enviar(true));
  }

  // ====================================================================================
  // PEDIDOS Y VENTAS (solo su parte; avisos operativos sin efecto financiero)
  // ====================================================================================
  const FILTRO_OP = [["", "Todos"], ["pago", "Pagos por recibir"], ["entrega", "Pendientes de entrega"], ["completados", "Completados"], ["cancelados", "Cancelados"]];
  const enFiltro = (o, f) => !f || (f === "pago" && o.estado_pago === "pendiente" && !["cancelada", "expirada"].includes(o.estado))
    || (f === "entrega" && o.estado_pago !== "pendiente" && !["entregada", "cancelada", "expirada"].includes(o.estado)) || (f === "completados" && o.estado === "entregada")
    || (f === "cancelados" && ["cancelada", "expirada"].includes(o.estado));
  function declaraciones(o) {
    // Solo avisos antiguos que aún no se reflejan en el estado (desde 2026-12-13 el colaborador confirma directamente).
    return [o.colab_pago_declarado_at && o.estado_pago === "pendiente" && el("span", { class: "ta-tag", text: `Pago informado ${fmtDia(o.colab_pago_declarado_at)}` }),
      o.colab_entrega_declarada_at && o.estado !== "entregada" && el("span", { class: "ta-tag", text: `Entrega informada ${fmtDia(o.colab_entrega_declarada_at)}` }),
      o.colab_cancelacion_solicitada_at && o.estado !== "cancelada" && el("span", { class: "ta-tag", text: "Cancelación solicitada" }), o.colab_reembolso_solicitado_at && el("span", { class: "ta-tag", text: "Reembolso solicitado" })].filter(Boolean);
  }
  async function renderPedidos() {
    const turno = ++state.turno;
    const desde = el("input", { type: "date", "aria-label": "Desde" }), hasta = el("input", { type: "date", "aria-label": "Hasta" });
    const filtro = el("select", { "aria-label": "Situación" }, FILTRO_OP.map(([k, t]) => el("option", { value: k, text: t })));
    const list = el("div", { class: "ta-list" });
    let ops = [];
    const draw = () => {
      const rows = ops.filter((o) => enFiltro(o, filtro.value));
      list.replaceChildren(...(rows.length ? rows.map((o) => el("div", { class: "ta-row" }, [el("div", { class: "thumb", style: "display:grid;place-items:center;font-weight:700", text: "#" }),
        el("div", {}, [el("h3", { text: o.referencia }), el("small", { text: `Pedido ${o.pedido} · ${fmtDate(o.fecha)} · ${o.comprador.nombre} ${o.comprador.apellido}` }),
          el("small", { text: (o.lineas || []).map((l) => `${l.cantidad}× ${l.nombre}`).join(", ") }), el("small", { text: `Total ${money(o.total)} · aporte solidario ${money(o.aporte)}` }),
          el("div", { class: "meta" }, [badge(ESTADO_OP, o.estado), badge(ESTADO_PAGO, o.estado_pago), ...declaraciones(o)])]),
        el("div", { class: "acts" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Ver detalle", onclick: () => detallePedido(o, load) })])]))
        : [el("div", { class: "t-empty" }, [el("h2", { text: "Sin pedidos" }), el("p", { text: ops.length ? "No hay pedidos con ese filtro." : "Cuando alguien compre tus artículos los verás aquí." })])]));
    };
    const load = async () => { ops = (await rpc("tienda_portal_pedidos", { p_desde: desde.value || null, p_hasta: hasta.value || null })) || []; draw(); };
    [desde, hasta].forEach((n) => n.addEventListener("change", () => run(load))); filtro.addEventListener("change", draw);
    await load();
    pintar(turno, head("Pedidos y ventas", "Solo tu parte de cada pedido. Tú coordinas con el comprador el pago, la entrega y los reembolsos, y los confirmas aquí; MCP930 recibe un aviso de cada paso."),
      el("div", { class: "ta-bar" }, [UI.campo("Situación", filtro), UI.campo("Desde", desde), UI.campo("Hasta", hasta)]), list);
  }
  /** Recibo de SU parte del pedido para compartir con el comprador (igual que la app: sin aporte solidario). */
  function ordenPdfDeOperacion(o) {
    const lineas = (o.lineas || []).map((l) => ({ nombre: l.nombre, sku: l.sku, talla: l.talla, color: l.color, cantidad: l.cantidad,
      precio_unitario: Number(l.precio_unitario || 0), descuento: Number(l.descuento || 0), itbis: Number(l.itbis || 0), impuesto_nombre: l.impuesto_nombre || o.impuesto_nombre, total: Number(l.total) }));
    return { numero: o.pedido, impuesto_nombre: o.impuesto_nombre, fecha: o.fecha, estado: o.estado, estado_pago: o.estado_pago, moneda: "DOP", comprador: Object.assign({}, o.comprador), observaciones: null,
      subtotal: lineas.reduce((t, l) => t + l.precio_unitario * l.cantidad, 0), descuento_total: lineas.reduce((t, l) => t + l.descuento, 0), itbis_total: Number(o.itbis), total: Number(o.total), lineas,
      reembolsos: (o.reembolsos || []).map((r) => ({ fecha: r.fecha, total: Number(r.total) })) };
  }
  function detallePedido(o, recargar) {
    const c = o.comprador || {};
    const wa = T.whatsappUrl(c.nombre, o.pedido, c.telefono);
    // El comprador paga al colaborador: el colaborador confirma el pago, la entrega y la cancelación (efecto inmediato).
    const declarar = (tipo, titulo, fields, texto, confirmLabel, hecho, danger = false) => run(async () => {
      const r = await ask({ title: titulo, text: texto, confirmLabel, fields, danger }); if (!r) return;
      await rpc("tienda_portal_operacion_declarar", { p_operacion: o.id, p_tipo: tipo, p_texto: r.t || null }); await procesarAvisos();
      dlg.close(); toast(hecho); await recargar();
    });
    const activa = !["cancelada", "expirada"].includes(o.estado);
    const acciones = el("div", { class: "ta-dialog-actions mt-acciones" }, [
      activa && o.estado_pago === "pendiente" ? el("button", { class: "ta-btn small", type: "button", text: "Confirmar pago recibido", onclick: () => declarar("pago", "Confirmar pago recibido", [{ key: "t", label: "Referencia del pago (opcional)", max: 200 }],
        `Confirmas que ${c.nombre || "el comprador"} te pagó ${money(o.total)}. Las existencias reservadas se descuentan y el comprador recibe la confirmación por correo.`, "Confirmar pago", "Pago confirmado") }) : null,
      activa && ["pagado", "reembolsado_parcial"].includes(o.estado_pago) && o.estado !== "entregada" ? el("button", { class: "ta-btn small", type: "button", text: "Marcar entregado", onclick: () => declarar("entrega", "Marcar entregado", [],
        "Confirmas que entregaste los artículos al comprador. Desde ese momento el aporte solidario de este pedido entra en tu próxima liquidación.", "Marcar entregado", "Entrega confirmada") }) : null,
      activa && o.estado_pago === "pendiente" ? el("button", { class: "ta-btn small ghost", type: "button", text: "Cancelar pedido", onclick: () => declarar("cancelacion", "Cancelar tu parte del pedido", [{ key: "t", type: "textarea", label: "Motivo", required: true, max: 500 }],
        "Se cancela tu parte del pedido y las existencias reservadas vuelven a estar disponibles. No se puede deshacer.", "Cancelar pedido", "Pedido cancelado", true) }) : null,
      ["pagado", "reembolsado_parcial"].includes(o.estado_pago) && pendientesReembolso(o).length ? el("button", { class: "ta-btn small ghost", type: "button", text: "Reembolsar artículos", onclick: () => run(() => registrarReembolso(o, dlg, recargar)) }) : null,
      ["pagado", "reembolsado_parcial"].includes(o.estado_pago) && pendientesReembolso(o).some((l) => importePendiente(l) > 0) ? el("button", { class: "ta-btn small ghost", type: "button", text: "Devolver parte del precio", onclick: () => run(() => registrarReembolsoImporte(o, dlg, recargar)) }) : null]);
    const dlg = openModal(o.referencia, el("div", {}, [
      el("div", { class: "meta", style: "margin-bottom:12px" }, [badge(ESTADO_OP, o.estado), badge(ESTADO_PAGO, o.estado_pago), ...declaraciones(o)]),
      el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Comprador" }),
        el("dl", { class: "ta-kv" }, [el("dt", { text: "Nombre" }), el("dd", { text: `${c.nombre} ${c.apellido}` }), el("dt", { text: "Teléfono" }), el("dd", {}, [UI.formatoTelefono(c.telefono), wa ? el("a", { href: wa, target: "_blank", rel: "noopener", class: "mt-wa", text: " · WhatsApp" }) : null]),
          c.email ? el("dt", { text: "Correo" }) : null, c.email ? el("dd", { text: c.email }) : null])]),
      // Como la app: cada artículo en una fila (nombre, código, talla/color y aporte debajo; importe a la derecha) y los importes por filas.
      el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Artículos" }),
        el("div", { class: "mt-lineas" }, (o.lineas || []).map((l) => el("div", { class: "mt-linea" }, [
          el("div", {}, [el("strong", { text: `${l.cantidad}× ${l.nombre}` }),
            l.sku ? el("span", { text: `Código ${l.sku}` }) : null,
            [l.talla && `Talla ${l.talla}`, l.color].filter(Boolean).length ? el("span", { text: [l.talla && `Talla ${l.talla}`, l.color].filter(Boolean).join(" · ") }) : null,
            el("span", { text: `Aporte solidario ${UI.pct(l.aporte_pct)} · ${money(l.aporte)}` })]),
          el("span", { class: "mt-linea-imp", text: money(l.total) })])))]),
      el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Importes de tu parte" }),
        el("div", { class: "mt-importes" }, [
          el("div", {}, [el("span", { text: `Venta neta (sin ${T.impuestoNombre(o)})` }), el("span", { text: money(o.venta_neta) })]),
          el("div", {}, [el("span", { text: T.impuestoNombre(o) }), el("span", { text: money(o.itbis) })]),
          el("div", { class: "total" }, [el("span", { text: "Total" }), el("span", { text: money(o.total) })]),
          el("div", {}, [el("span", { text: "Aporte solidario" }), el("span", { text: money(o.aporte) })]),
          el("div", {}, [el("span", { text: "Liquidación" }), el("span", { text: o.liquidacion ? `${o.liquidacion.numero} · ${(ESTADO_LIQ[o.liquidacion.estado] || [o.liquidacion.estado])[0]}` : "Sin liquidar" })])])]),
      (o.reembolsos || []).length ? el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Reembolsos" }),
        el("div", { class: "mt-importes" }, o.reembolsos.map((r) => el("div", {}, [el("span", { text: `${fmtDia(r.fecha)} · ${r.motivo}${r.referencia ? ` · ${r.referencia}` : ""}` }), el("span", { style: "white-space:nowrap", text: `− ${money(r.total)}` })]))),
        el("p", { class: "muted", text: o.reembolsos.some((r) => r.aporte_ya_liquidado && Number(r.aporte) > 0) ? "El aporte que ya habías pagado por lo reembolsado se descuenta de tu próxima liquidación." : "El aporte solidario de lo reembolsado ya no se cobra." })]) : null,
      el("div", { class: "mt-acciones" }, [el("button", { class: "ta-btn small ghost", type: "button", text: "Descargar pedido (PDF)", onclick: () => run(async () => { await T.downloadOrderPdf(ordenPdfDeOperacion(o), null); }) })]),
      o.colab_nota ? el("p", { class: "ta-note", text: `Tu nota: ${o.colab_nota}` }) : null,
      acciones.children.length ? el("p", { class: "muted", text: "Tú confirmas el pago, la entrega y la cancelación; se aplican al momento y MCP930 recibe un aviso de cada paso. El reembolso lo haces tú y queda registrado al informarlo." }) : null, acciones.children.length ? acciones : null]), { wide: true });
  }
  /** Líneas con unidades aún sin reembolsar. */
  const pendientesReembolso = (o) => (o.lineas || []).filter((l) => l.id && Number(l.cantidad) - Number(l.cantidad_reembolsada || 0) > 0);
  const importePendiente = (l) => Math.max(0, Math.round((Number(l.total) - Number(l.reemb_total || 0)) * 100) / 100);
  /** 2026-12-13 (pruebas build 9): el colaborador también devuelve una PARTE del precio (descuento por defecto, retraso…).
   *  El artículo sigue vendido y las existencias no cambian; la base ajusta ITBIS y aporte en proporción. */
  async function registrarReembolsoImporte(o, dlg, recargar) {
    const lineas = pendientesReembolso(o).filter((l) => importePendiente(l) > 0);
    const leer = (x) => { const t = String(x || "").trim().replace(",", "."); return t === "" ? 0 : /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN; };
    const r = await ask({ title: `Devolver parte del precio · ${o.referencia}`, confirmLabel: "Registrar e informar a MCP930",
      text: "Registra el dinero que ya devolviste al comprador sin que devuelva el artículo (por ejemplo, un descuento por un defecto). Tus existencias no cambian; el impuesto y el aporte solidario se ajustan en proporción.",
      fields: [...lineas.map((l) => ({ key: `i_${l.id}`, type: "number", label: `Importe devuelto · ${l.nombre}`, hint: `Máximo ${money(importePendiente(l))}`, value: "", step: "0.01", min: "0" })),
        { key: "motivo", type: "textarea", label: "Motivo", required: true, max: 500 },
        { key: "ref", label: "Cómo devolviste el dinero", hint: "Por ejemplo: transferencia BHD 12345 o efectivo en mano", required: true, max: 200 },
        { key: "fecha", type: "date", label: "Fecha del reembolso", required: true, value: new Date().toISOString().slice(0, 10) }],
      validate: (v) => {
        const sel = lineas.map((l) => [l, leer(v[`i_${l.id}`])]);
        if (sel.some(([, n]) => Number.isNaN(n))) return "Escribe los importes con números y hasta 2 decimales.";
        const pasa = sel.find(([l, n]) => n > importePendiente(l));
        if (pasa) return `«${pasa[0].nombre}»: como máximo puedes devolver ${money(importePendiente(pasa[0]))}.`;
        if (!sel.some(([, n]) => n > 0)) return "Indica el importe que devolviste de al menos un artículo.";
        if (v.motivo.length < 10) return "Explica el motivo (mínimo 10 caracteres).";
        if (v.fecha > new Date().toISOString().slice(0, 10)) return "La fecha no puede ser futura.";
        return "";
      } });
    if (!r) return;
    const p_lineas = lineas.map((l) => ({ linea_id: l.id, importe: leer(r[`i_${l.id}`]), tratamiento: "sin_devolucion" })).filter((x) => x.importe > 0);
    const res = await rpc("tienda_portal_reembolsar", { p_operacion: o.id, p_lineas, p_motivo: r.motivo, p_referencia: r.ref, p_fecha: r.fecha });
    await procesarAvisos(); dlg.close();
    toast(res && res.efecto_aporte === "credito_proxima_liquidacion" ? `Reembolso registrado. ${money(res.aporte)} de aporte se descontará de tu próxima liquidación.` : "Reembolso registrado. No tienes que hacer nada más.");
    await recargar();
  }
  /** Regla 2026-12-06: la colaboradora devuelve el dinero al comprador y lo registra aquí; MCP930 recibe el aviso.
   *  El aporte ya pagado no se devuelve: se descuenta de su próxima liquidación. */
  async function registrarReembolso(o, dlg, recargar) {
    const lineas = pendientesReembolso(o);
    const disp = (l) => Number(l.cantidad) - Number(l.cantidad_reembolsada || 0);
    const r = await ask({ title: `Registrar reembolso · ${o.referencia}`, confirmLabel: "Registrar e informar a MCP930",
      text: "Registra aquí el dinero que ya devolviste al comprador. MCP930 recibe el aviso. Si ya pagaste el aporte solidario de esta venta, no se te devuelve: se descuenta de tu próxima liquidación.",
      fields: [...lineas.map((l) => ({ key: `l_${l.id}`, type: "number", label: `Unidades reembolsadas · ${l.nombre}`, hint: `Máximo ${disp(l)}`, value: lineas.length === 1 && disp(l) === 1 ? "1" : "0", step: "1", min: "0" })),
        { key: "reponer", type: "checkbox", label: "El comprador devolvió los artículos (vuelven a mis existencias)", checked: false },
        { key: "motivo", type: "textarea", label: "Motivo", required: true, max: 500 },
        { key: "ref", label: "Cómo devolviste el dinero", hint: "Por ejemplo: transferencia BHD 12345 o efectivo en mano", required: true, max: 200 },
        { key: "fecha", type: "date", label: "Fecha del reembolso", required: true, value: new Date().toISOString().slice(0, 10) }],
      validate: (v) => {
        const sel = lineas.map((l) => [l, Number(v[`l_${l.id}`] || 0)]);
        if (sel.some(([l, n]) => !Number.isInteger(n) || n < 0 || n > disp(l))) return "Revisa las unidades: enteros entre 0 y el máximo indicado.";
        if (!sel.some(([, n]) => n > 0)) return "Indica al menos una unidad reembolsada.";
        if (v.motivo.length < 10) return "Explica el motivo (mínimo 10 caracteres).";
        if (v.fecha > new Date().toISOString().slice(0, 10)) return "La fecha no puede ser futura.";
        return "";
      } });
    if (!r) return;
    const p_lineas = lineas.map((l) => ({ linea_id: l.id, cantidad: Number(r[`l_${l.id}`] || 0), tratamiento: r.reponer ? "devolucion_reponer" : "sin_devolucion" })).filter((x) => x.cantidad > 0);
    const res = await rpc("tienda_portal_reembolsar", { p_operacion: o.id, p_lineas, p_motivo: r.motivo, p_referencia: r.ref, p_fecha: r.fecha });
    await procesarAvisos(); dlg.close();
    toast(res && res.efecto_aporte === "credito_proxima_liquidacion" ? `Reembolso registrado. ${money(res.aporte)} de aporte se descontará de tu próxima liquidación.` : "Reembolso registrado. No tienes que hacer nada más.");
    await recargar();
  }

  // ====================================================================================
  // APORTES Y LIQUIDACIONES (justificantes en carpeta privada del colaborador)
  // ====================================================================================
  async function renderAportes() {
    const turno = ++state.turno;
    const [r, liqs] = await Promise.all([rpc("tienda_portal_resumen", { p_desde: null, p_hasta: null }), rpc("tienda_portal_liquidaciones")]);
    const list = el("div", { class: "ta-list" }, (liqs || []).length ? liqs.map(filaLiquidacion) : [el("div", { class: "t-empty" }, [el("h2", { text: "Sin liquidaciones" }), el("p", { text: "MCP930 prepara las liquidaciones de tus aportes según la frecuencia de tu acuerdo." })])]);
    pintar(turno, head("Aportes y liquidaciones", "El aporte solidario se calcula sobre la venta neta (sin impuestos) y se vuelve exigible con el pedido pagado y entregado."),
      el("div", { class: "ta-cards" }, [kpi("Aporte generado", money(r.aporte_generado)), kpi("Aporte exigible", money(r.aporte_exigible)), kpi("Aporte recibido", money(r.aporte_recibido)), kpi("Aporte pendiente", money(r.aporte_pendiente), null, "hl"),
        Number(r.creditos) > 0 ? kpi("Crédito a tu favor", money(r.creditos), "Se descuenta de tu próxima liquidación") : null]),
      el("h3", { class: "ta-h3", text: "Liquidaciones" }), list);
  }
  function filaLiquidacion(l) {
    const saldo = l.saldo || {};
    const puedePagar = ["validada", "conciliada_parcial"].includes(l.estado);
    return el("div", { class: "ta-row" }, [el("div", { class: "thumb", style: "display:grid;place-items:center;font-weight:700", text: "Σ" }),
      el("div", {}, [el("h3", { text: l.numero }), el("small", { text: `Preparada ${fmtDia(l.preparada_at)} · ${(l.operaciones || []).length} operaciones` }),
        Number(l.ajustes_aplicados) > 0 ? el("small", { text: `Aporte ${money(l.aporte_bruto)} − crédito a tu favor descontado ${money(l.ajustes_aplicados)}` }) : null,
        el("small", { text: `Aporte neto ${money(l.aporte_neto)}${saldo.pendiente != null ? ` · pendiente ${money(saldo.pendiente)}` : ""}` }),
        ...(l.declarados || []).map((x) => el("small", {}, [`Pago informado ${money(x.importe)} · ${fmtDia(x.fecha)} · `, badge(ESTADO_DECL, x.estado), x.motivo ? ` ${x.motivo}` : ""])),
        el("div", { class: "meta" }, [badge(ESTADO_LIQ, l.estado)])]),
      el("div", { class: "acts" }, [puedePagar ? el("button", { class: "ta-btn small", type: "button", text: "Informar pago del aporte", onclick: () => run(() => informarAporte(l)) }) : null])]);
  }
  async function informarAporte(l) {
    const r = await ask({ title: `Informar pago · ${l.numero}`, text: "Adjunta el justificante (PDF o imagen). MCP930 lo registrará como cobro con su doble validación.", confirmLabel: "Enviar justificante",
      fields: [{ key: "importe", type: "number", label: `Importe pagado (${state.config.moneda || "DOP"})`, required: true, step: "0.01", min: "0.01", value: l.saldo && l.saldo.pendiente ? String(l.saldo.pendiente) : "" },
        { key: "fecha", type: "date", label: "Fecha del pago", required: true, value: new Date().toISOString().slice(0, 10) }, { key: "ref", label: "Referencia (opcional)", max: 200 },
        { key: "file", type: "file", label: "Justificante", required: true, accept: "application/pdf,image/jpeg,image/png,image/webp" }],
      validate: (v) => (!(Number(v.importe) > 0) ? "Indica un importe mayor que 0." : !/^(application\/pdf|image\/(jpeg|png|webp))$/.test(v.file.type) ? "El justificante debe ser PDF, JPG, PNG o WebP." : v.file.size > 10 * 1024 * 1024 ? "El justificante supera los 10 MB." : "") });
    if (!r) return;
    const ext = r.file.type === "application/pdf" ? "pdf" : r.file.type.split("/")[1].replace("jpeg", "jpg");
    const ruta = `aportes/${state.perfil.id}/${crypto.randomUUID()}.${ext}`;
    await must(client().storage.from("tienda-justificantes").upload(ruta, r.file, { contentType: r.file.type, upsert: false }));
    await rpc("tienda_portal_aporte_declarar", { p_liquidacion: l.id, p_importe: Number(r.importe), p_fecha: r.fecha, p_referencia: r.ref || null, p_ruta: ruta, p_nombre: r.file.name });
    await procesarAvisos(); toast("Justificante enviado a MCP930"); await renderAportes();
  }

  // ====================================================================================
  // AVISOS (misma cola de la tienda: avisos internos de esta cuenta)
  // ====================================================================================
  // ---- Avisos con el mismo formato que la app: icono por evento, hora relativa, referencia, detalle en líneas, importe destacado y acción ----
  const KIND_AVISO = { nuevo_pedido: ["receipt", "#2f5f9e"], pago_confirmado: ["card", "#2f7a4f"], pedido_entregado: ["cube", "#2f7a4f"], aporte_pendiente: ["heart", "#9a6a00"],
    cancelacion: ["x", "#b3261e"], perfil_actualizado: ["user", "#57534e"] };
  const kindAviso = (n) => KIND_AVISO[n.evento] || (n.liquidacion_id ? ["wallet", "#a44840"] : ["bag", "#a44840"]);
  const dos = (x) => String(x).padStart(2, "0");
  function horaAviso(iso) {
    const t = new Date(iso).getTime(), ahora = Date.now(), diff = ahora - t;
    if (diff < 60000) return "ahora";
    if (diff < 3600000) return `hace ${Math.floor(diff / 60000)} min`;
    const d = new Date(t), hm = `${dos(d.getHours())}:${dos(d.getMinutes())}`, hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    if (t >= hoy.getTime()) return hm;
    if (t >= hoy.getTime() - 86400000) return `ayer ${hm}`;
    return d.toLocaleDateString("es", { day: "numeric", month: "short" }).replace(".", "");
  }
  const RE_IMPORTE = /^(total|aporte solidario|importe|saldo)\s+([\d.,]+\s[A-Z]{3})\.?$/i, RE_CODIGO = /^(?:MCP|LIQ)-[\w-]+$/;
  /** «Nuevo pedido · MCP-…» + «Colaborador · MCP-…-V0001 · total 2,017.80 DOP.» → título, referencia, detalle, importe y código (igual que la app). */
  function estructurarAviso(titulo, cuerpo) {
    const i = String(titulo || "").lastIndexOf(" · "), sufijo = i > 0 ? titulo.slice(i + 3) : "";
    const out = { titulo: RE_CODIGO.test(sufijo) ? titulo.slice(0, i) : (titulo || "Aviso"), ref: RE_CODIGO.test(sufijo) ? sufijo : null, detalle: [], importe: null, codigo: null };
    const texto = String(cuerpo || "").trim(); if (!texto) return out;
    const partes = texto.split(" · ");
    if (partes.length === 1 && !RE_IMPORTE.test(texto)) { out.detalle = [texto]; return out; }
    partes.forEach((raw) => {
      const x = raw.trim().replace(/\.$/, ""), m = RE_IMPORTE.exec(x);
      if (m) { out.importe = { label: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), valor: m[2] }; return; }
      if (RE_CODIGO.test(x)) { out.codigo = x; if (!(out.ref && (x === out.ref || x.startsWith(`${out.ref}-`)))) out.detalle.push(x); return; }
      if (x) out.detalle.push(x);
    });
    return out;
  }
  function destinoAviso(n, e) {
    const ev = n.evento || "", d = n.destino;
    // Caso exacto calculado por el servidor (tienda_mis_avisos → destino).
    if (d && d.tipo === "articulo") return ["Ver el artículo", async () => {
      selectTab("articulos"); const a = ((await rpc("tienda_portal_articulos")) || []).find((x) => x.id === d.id);
      if (a) editorArticulo(a); else toast("El artículo ya no aparece en tu portal.");
    }];
    if (n.liquidacion_id || ev.startsWith("aporte") || ev.startsWith("liquidacion") || (e.codigo || "").startsWith("LIQ-")) return ["Ver aportes", () => selectTab("aportes")];
    if (n.orden_id || (e.ref || "").startsWith("MCP-") || /pedido|pago|entrega|cancelacion|reembolso/.test(ev)) return ["Ver pedido", () => abrirPedidoDeAviso(e)];
    if (ev.startsWith("articulo")) return ["Ver artículos", () => selectTab("articulos")];
    if (ev.startsWith("acuerdo") || ev.startsWith("perfil")) return ["Ver acuerdo", () => selectTab("perfil")];
    return null;
  }
  async function abrirPedidoDeAviso(e) {
    selectTab("pedidos");
    const ops = (await rpc("tienda_portal_pedidos", { p_desde: null, p_hasta: null })) || [];
    // El código puede venir en el título (ref) o en el cuerpo (codigo), como referencia de la operación o número de pedido (igual que la app).
    const codigos = [e.codigo, e.ref].map((c) => String(c || "").replace(/\u2011/g, "-").trim()).filter(Boolean);
    const o = codigos.map((c) => ops.find((x) => x.referencia === c)).find(Boolean) || codigos.map((c) => ops.find((x) => x.pedido === c)).find(Boolean);
    if (o) detallePedido(o, () => selectTab("pedidos")); else toast(`El pedido ${e.ref || ""} ya no aparece en tu portal.`);
  }
  async function renderAvisos() {
    const turno = ++state.turno;
    const avisos = (await rpc("tienda_mis_avisos", { p_limite: 100 })) || [];
    state.noLeidos = avisos.filter((a) => !a.leida).length; showTabs();
    const marcar = state.noLeidos ? el("button", { class: "ta-btn small soft", type: "button", text: "Marcar leídos", onclick: () => run(async () => { await rpc("tienda_mis_avisos_leer", { p_id: null }); await renderAvisos(); }) }) : null;
    const fila = (n) => {
      const [k, tinte] = kindAviso(n), e = estructurarAviso(n.titulo, n.cuerpo), dest = destinoAviso(n, e);
      const abrir = () => run(async () => {
        if (!n.leida) { n.leida = true; state.noLeidos = Math.max(0, state.noLeidos - 1); await rpc("tienda_mis_avisos_leer", { p_id: n.id }); }
        if (dest) await dest[1](); else await renderAvisos();
      });
      const tile = el("span", { class: "mt-av-ico", style: `background:${tinte}` }, [ico(k, "mt-av-svg"), n.leida ? null : el("span", { class: "mt-av-dot", "aria-hidden": "true" })]);
      return el("button", { class: `mt-av${n.leida ? "" : " nuevo"}`, type: "button", "aria-label": `${n.leida ? "" : "Nuevo. "}${n.titulo}. ${n.cuerpo || ""}. ${horaAviso(n.fecha)}`, onclick: abrir }, [tile,
        el("span", { class: "mt-av-body" }, [
          el("span", { class: "mt-av-top" }, [el("strong", { class: "mt-av-tit", text: e.titulo }), el("span", { class: "mt-av-hora", text: horaAviso(n.fecha) })]),
          e.ref ? el("span", { class: "mt-av-ref", text: e.ref }) : null,
          ...e.detalle.map((d) => el("span", { class: "mt-av-det", text: d })),
          e.importe || dest ? el("span", { class: "mt-av-pie" }, [e.importe ? el("span", { class: "mt-av-imp" }, [el("span", { text: e.importe.label }), el("strong", { text: e.importe.valor })]) : el("span"),
            dest ? el("span", { class: "mt-av-acc", text: `${dest[0]} ›` }) : null]) : null])]);
    };
    pintar(turno, head(state.noLeidos ? `Avisos · ${state.noLeidos} nuevos` : "Avisos", "Aprobaciones, pedidos, cambios de tu acuerdo y liquidaciones.", marcar ? [marcar] : null),
      avisos.length ? el("div", { class: "mt-avisos" }, avisos.map(fila))
        : el("div", { class: "t-empty" }, [el("h2", { text: "Sin avisos por ahora" }), el("p", { text: "Aquí verás aprobaciones, pedidos y cambios de tu acuerdo." })]));
  }

  // ====================================================================================
  // PERFIL (directo lo comercial; en revisión lo sensible; solo lectura el acuerdo)
  // ====================================================================================
  // Iconos de línea (mismo estilo que la app) para el perfil.
  const ICO = {
    user: "M20 21a8 8 0 1 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8", mail: "M4 6h16v12H4zM4 7l8 6 8-6", chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12",
    phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2", pin: "M12 21s-7-6.1-7-11a7 7 0 1 1 14 0c0 4.9-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
    globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18", camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    card: "M3 6h18v12H3zM3 10h18", lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3", heart: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10",
    repeat: "M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4", cash: "M3 7h18v10H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6", key: "M15 7a4 4 0 1 1-3.9 5H3v3h3v2h3v-2h2.1A4 4 0 0 1 15 7z",
    building: "M5 21V4h10v17M15 9h4v12M8 8h2M8 12h2M8 16h2", flag: "M5 21V4M5 4h11l-2 4 2 4H5",
    receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h4", cube: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
    x: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9 9l6 6M15 9l-6 6", bag: "M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2", wallet: "M4 7h15a1 1 0 0 1 1 1v11H4zM4 7l12-3v3M16 13h2",
  };
  const ico = (k, cls = "mt-ico") => { const sp = document.createElement("span"); sp.className = cls; sp.setAttribute("aria-hidden", "true");
    sp.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18"><path d="${ICO[k]}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`; return sp; };
  const filaP = (k, label, valor, nota) => el("div", { class: "mt-fila" }, [ico(k), el("div", {}, [el("span", { class: "mt-fila-l", text: label }),
    el("span", { class: `mt-fila-v${valor ? "" : " vacio"}`, text: valor || "Sin registrar" }), nota ? el("span", { class: "mt-fila-n", text: nota }) : null])]);
  const grupoP = (titulo, filas) => el("div", { class: "mt-grupo" }, [el("span", { class: "mt-grupo-t", text: titulo }), el("div", { class: "mt-grupo-c" }, filas)]);
  const iniciales = (n) => String(n || "").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  const urlRed = (v, base) => (/^https?:\/\//i.test(v) ? v : base + String(v).replace(/^@/, "").replace(/^(www\.)?(instagram|facebook)\.com\//i, ""));

  async function renderPerfil() {
    const turno = ++state.turno;
    state.perfil = await rpc("tienda_portal_perfil"); pintarHero(); pintarQuien("app");
    const p = state.perfil; const pend = p.perfil_pendiente || {};
    const redes = p.redes || {};
    const enRev = (k) => (k in pend ? "En revisión por MCP930" : null);
    // Cabecera como en la app: portada, foto del negocio (se cambia aquí mismo), nombre, código, estado, descripción y contacto rápido.
    const archivo = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp", hidden: true, onchange: () => run(async () => {
      const f = archivo.files && archivo.files[0]; if (!f) return;
      if (f.size > 10 * 1024 * 1024) throw new Error("La imagen supera los 10 MB.");
      const url = await S.uploadImageToSupabaseBucket(new File([f], nombreArchivo(f), { type: f.type }), "mcp930-images", `tienda/colaboradores/${p.id}`);
      await rpc("tienda_portal_perfil_guardar", { p_datos: { logo_url: url } }); toast("Foto actualizada"); await renderPerfil();
    }) });
    const foto = el("button", { class: "mt-p-foto", type: "button", "aria-label": p.logo_url ? "Cambiar la foto del negocio" : "Añadir una foto del negocio", onclick: () => archivo.click() }, [
      p.logo_url ? el("img", { src: p.logo_url, alt: "" }) : el("span", { class: "mt-p-ini", text: iniciales(p.nombre_comercial) }), ico("camera", "mt-p-cam")]);
    const wa = T.whatsappNumber(p.contacto_telefono || "");
    const acciones = [wa && ["chat", "WhatsApp", `https://wa.me/${wa}`], p.contacto_email && ["mail", "Correo", `mailto:${p.contacto_email}`],
      redes.instagram && ["camera", "Instagram", urlRed(redes.instagram, "https://instagram.com/")], redes.facebook && ["user", "Facebook", urlRed(redes.facebook, "https://facebook.com/")],
      redes.web && ["globe", "Web", urlRed(redes.web, "https://")]].filter(Boolean);
    const cabecera = el("div", { class: "mt-p-cab" }, [el("div", { class: "mt-p-portada", "aria-hidden": "true" }, [el("img", { class: "mt-p-logo", src: "brand/logo/mcp-logo-blanco.svg", alt: "" })]), foto, archivo,
      el("h2", { class: "mt-p-nombre", text: p.nombre_comercial }),
      el("div", { class: "mt-p-meta" }, [p.codigo ? el("span", { class: "mt-p-cod", text: p.codigo }) : null, el("span", { class: `mt-p-estado${p.activo ? "" : " off"}`, text: p.activo ? "Colaborador activo" : "Inactivo en la tienda" })]),
      p.descripcion_comercial ? el("p", { class: "mt-p-desc", text: p.descripcion_comercial }) : null,
      acciones.length ? el("div", { class: "mt-p-acc" }, acciones.map(([k, l, u]) => el("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, [ico(k, "mt-p-acc-i"), el("span", { text: l })]))) : null,
      p.logo_url ? el("button", { class: "mt-p-quitar", type: "button", text: "Quitar foto", onclick: () => run(async () => { if (!(await ask({ title: "Quitar la foto", text: "Tu perfil mostrará tus iniciales.", confirmLabel: "Quitar" }))) return; await rpc("tienda_portal_perfil_guardar", { p_datos: { logo_url: "" } }); await renderPerfil(); }) }) : null]);
    pintar(turno, head("Perfil", "Tus datos comerciales se actualizan al momento. Los datos legales, de pago y bancarios los revisa MCP930.",
      [el("button", { class: "ta-btn", type: "button", text: "Editar perfil", onclick: () => editorPerfil() })]),
      cabecera,
      Object.keys(pend).length ? el("p", { class: "ta-note", text: `En revisión por MCP930 desde ${fmtDate(p.perfil_pendiente_at)}: ${Object.keys(pend).map((k) => CAMPO_PERFIL[k] || k).join(", ")}. Hasta entonces se mantienen los datos aprobados.` }) : null,
      p.perfil_revision_motivo ? el("p", { class: "ta-alert", text: `MCP930 no aceptó tu último cambio de perfil: ${p.perfil_revision_motivo}` }) : null,
      el("div", { class: "mt-grupos" }, [
        grupoP("Contacto", [filaP("user", "Persona de contacto", p.contacto_nombre), filaP("mail", "Correo de contacto", p.contacto_email),
          filaP("chat", "Teléfono de contacto (WhatsApp)", p.contacto_telefono ? UI.formatoTelefono(p.contacto_telefono) : ""), filaP("phone", "Teléfono para compradores", p.telefono_publico ? UI.formatoTelefono(p.telefono_publico) : ""),
          filaP("pin", "Dirección", p.direccion)]),
        grupoP("Redes y sitio web", [filaP("camera", "Instagram", redes.instagram), filaP("user", "Facebook", redes.facebook), filaP("globe", "Sitio web", redes.web)]),
        grupoP("Datos legales y de pago", [filaP("building", "Nombre legal", p.nombre_legal, enRev("nombre_legal")), filaP("flag", "País", p.pais ? UI.paisTexto(p.pais) : "", enRev("pais")),
          filaP("card", "Instrucciones de pago", p.instrucciones_pago, enRev("instrucciones_pago")), filaP("lock", "Datos bancarios", p.datos_bancarios ? "Registrados (solo los ve MCP930)" : "", enRev("datos_bancarios"))]),
        grupoP("Acuerdo con MCP930", [filaP("heart", "Aporte solidario", p.aporte_modo === "general" ? `General del ${UI.pct(p.aporte_pct)}` : "Por artículo"),
          filaP("repeat", "Frecuencia de liquidación", FRECUENCIA[p.frecuencia_liquidacion] || p.frecuencia_liquidacion), filaP("cash", "Moneda", p.moneda)]),
        grupoP("Acceso", [filaP("key", "Correo de acceso", p.correo_acceso), el("div", { class: "ta-dialog-actions mt-acciones", style: "padding:10px 14px" }, [
          el("button", { class: "ta-btn small ghost", type: "button", text: "Cambiar contraseña", onclick: () => run(cambiarClave) }),
          el("button", { class: "ta-btn small ghost", type: "button", text: "Cambiar correo de acceso", onclick: () => run(cambiarCorreo) })])]),
      ]));
  }
  function editorPerfil() {
    const p = state.perfil; const pend = p.perfil_pendiente || {}; const redes = p.redes || {};
    const txt = (v, max, extra) => el("input", { type: "text", maxlength: String(max), value: v || "", ...(extra || {}) });
    const area = (v, max) => { const a = el("textarea", { rows: "3", maxlength: String(max) }); a.value = v || ""; return a; };
    const f = { nombre_comercial: txt(p.nombre_comercial, 120), descripcion_comercial: area(p.descripcion_comercial, 1000), direccion: txt(p.direccion, 300),
      telefono_publico: UI.telefono({ value: p.telefono_publico || "", pais: p.pais || "DO", ariaLabel: "Teléfono para compradores" }), contacto_nombre: txt(p.contacto_nombre, 120, { autocomplete: "name" }),
      contacto_email: el("input", { type: "email", inputmode: "email", autocomplete: "email", autocapitalize: "off", spellcheck: "false", maxlength: "200", value: p.contacto_email || "" }),
      contacto_telefono: UI.telefono({ value: p.contacto_telefono || "", pais: p.pais || "DO", ariaLabel: "Teléfono de contacto" }),
      instagram: txt(redes.instagram, 100, { placeholder: "@usuario" }), facebook: txt(redes.facebook, 200), web: el("input", { type: "url", maxlength: "300", value: redes.web || "", placeholder: "https://" }),
      nombre_legal: txt(pend.nombre_legal ?? p.nombre_legal, 200), pais: UI.comboPais(pend.pais ?? p.pais ?? "", { allowEmpty: true, placeholder: "Elige tu país" }),
      instrucciones_pago: area(pend.instrucciones_pago ?? p.instrucciones_pago, 1000), datos_bancarios: area(pend.datos_bancarios ?? p.datos_bancarios, 1000) };
    let logoFile = null; let logoUrl = p.logo_url || "";
    const logoPrev = el("div", { class: "mt-logo-edit" });
    const drawLogo = () => logoPrev.replaceChildren(logoUrl || logoFile ? el("img", { src: logoFile ? URL.createObjectURL(logoFile) : logoUrl, alt: "Logotipo", class: "mt-logo" }) : el("span", { class: "mt-logo ph", text: "Logo" }),
      el("label", { class: "ta-btn small ghost", for: "mtLogo" }, ["Cambiar logotipo", el("input", { type: "file", id: "mtLogo", class: "sr-only", accept: "image/jpeg,image/png,image/webp", onchange: (e) => { const fl = e.target.files && e.target.files[0]; if (fl && /^image\/(jpeg|png|webp)$/.test(fl.type) && fl.size <= 5 * 1024 * 1024) { logoFile = fl; drawLogo(); } else if (fl) toast("El logotipo debe ser JPG, PNG o WebP de hasta 5 MB."); } })]),
      logoUrl || logoFile ? el("button", { class: "ta-btn small ghost", type: "button", text: "Quitar", onclick: () => { logoFile = null; logoUrl = ""; drawLogo(); } }) : null);
    drawLogo();
    const C = { nombre_comercial: UI.campo("Nombre comercial", f.nombre_comercial, { required: true, hint: "Es el nombre que ve el comprador." }), descripcion_comercial: UI.campo("Descripción", f.descripcion_comercial, { optional: true, full: true }),
      direccion: UI.campo("Dirección", f.direccion, { optional: true, full: true }), telefono_publico: UI.campo("Teléfono para compradores", f.telefono_publico, { optional: true }),
      contacto_nombre: UI.campo("Persona de contacto", f.contacto_nombre, { optional: true }), contacto_email: UI.campo("Correo de contacto comercial", f.contacto_email, { required: true, hint: "Es distinto del correo de acceso; puedes usar la misma dirección." }),
      contacto_telefono: UI.campo("Teléfono de contacto (WhatsApp)", f.contacto_telefono, { required: true }), instagram: UI.campo("Instagram", f.instagram, { optional: true }),
      facebook: UI.campo("Facebook", f.facebook, { optional: true }), web: UI.campo("Sitio web", f.web, { optional: true }),
      nombre_legal: UI.campo("Nombre legal", f.nombre_legal, { optional: true }), pais: UI.campo("País", f.pais, { optional: true }),
      instrucciones_pago: UI.campo("Instrucciones de pago", f.instrucciones_pago, { optional: true, full: true, hint: "Se muestran al comprador en su orden." }),
      datos_bancarios: UI.campo("Datos bancarios", f.datos_bancarios, { optional: true, full: true, hint: "Solo para MCP930 (no se publican)." }) };
    const err = el("p", { class: "ui-field-error", role: "alert", hidden: true });
    const save = el("button", { class: "ta-btn", type: "button", text: "Guardar perfil" });
    const dlg = openModal("Editar perfil", el("div", {}, [
      el("section", { class: "ui-section" }, [el("h3", { class: "ui-section-title", text: "Logotipo" }), logoPrev]),
      UI.seccion("Datos comerciales", [C.nombre_comercial, C.direccion, C.descripcion_comercial], "Se actualizan al momento."),
      UI.seccion("Contacto", [C.contacto_nombre, C.contacto_email, C.contacto_telefono, C.telefono_publico]),
      UI.seccion("Redes", [C.instagram, C.facebook, C.web]),
      UI.seccion("Datos legales y de pago", [C.nombre_legal, C.pais, C.instrucciones_pago, C.datos_bancarios], "Un cambio aquí lo revisa MCP930 antes de aplicarse."),
      err, el("div", { class: "ta-dialog-actions" }, [el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar", onclick: () => dlg.close() }), save])]), { wide: true });
    save.addEventListener("click", () => run(async () => {
      err.hidden = true; let n = 0; const set = (k, m) => { C[k].setError(m); if (m) n += 1; };
      const email = UI.normalizarEmail(f.contacto_email.value).toLowerCase(); f.contacto_email.value = email;
      set("nombre_comercial", f.nombre_comercial.value.trim() ? "" : "El nombre comercial es obligatorio."); set("contacto_email", UI.errorEmail(email, true));
      const tel = {}; for (const k of ["telefono_publico", "contacto_telefono"]) { const r = f[k].analizar(); set(k, k === "contacto_telefono" && r.empty ? "El teléfono de contacto es obligatorio." : r.empty ? "" : r.error); tel[k] = r.empty ? "" : r.e164; }
      const web = f.web.value.trim(); set("web", !web || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(web) ? "" : "Escribe la dirección completa, empezando por https://");
      if (n) { err.textContent = n > 1 ? `Revisa los ${n} campos marcados.` : "Revisa el campo marcado."; err.hidden = false; return; }
      if (logoFile) logoUrl = await S.uploadImageToSupabaseBucket(new File([logoFile], nombreArchivo(logoFile), { type: logoFile.type }), "mcp930-images", `tienda/colaboradores/${p.id}`);
      const val = { logo_url: logoUrl, nombre_comercial: f.nombre_comercial.value.trim(), descripcion_comercial: f.descripcion_comercial.value.trim(), direccion: f.direccion.value.trim(),
        telefono_publico: tel.telefono_publico, contacto_nombre: f.contacto_nombre.value.trim(), contacto_email: email, contacto_telefono: tel.contacto_telefono };
      const datos = {}; Object.entries(val).forEach(([k, v]) => { if (v !== (p[k] || "")) datos[k] = v; });
      const nuevasRedes = { instagram: f.instagram.value.trim(), facebook: f.facebook.value.trim(), web }; Object.keys(nuevasRedes).forEach((k) => { if (!nuevasRedes[k]) delete nuevasRedes[k]; });
      if (JSON.stringify(nuevasRedes) !== JSON.stringify(Object.fromEntries(Object.entries(redes).filter(([, v]) => v)))) datos.redes = nuevasRedes;
      const sens = { nombre_legal: f.nombre_legal.value.trim(), pais: f.pais.value || "", instrucciones_pago: f.instrucciones_pago.value.trim(), datos_bancarios: f.datos_bancarios.value.trim() };
      Object.entries(sens).forEach(([k, v]) => { const actual = pend[k] ?? p[k] ?? ""; if (v !== actual) datos[k] = v; });
      if (!Object.keys(datos).length) { dlg.close(); return; }
      const r = await rpc("tienda_portal_perfil_guardar", { p_datos: datos });
      dlg.close(); toast((r.en_revision || []).length ? "Guardado · los datos legales y de pago quedan en revisión" : "Perfil actualizado"); await renderPerfil();
    }));
  }
  async function cambiarClave() {
    const r = await ask({ title: "Cambiar contraseña", confirmLabel: "Cambiar", fields: [{ key: "a", type: "password", label: "Nueva contraseña", required: true, max: 72 }, { key: "b", type: "password", label: "Repite la contraseña", required: true, max: 72 }],
      validate: (v) => (v.a.length < 8 ? "Usa al menos 8 caracteres." : v.a !== v.b ? "Las contraseñas no coinciden." : "") });
    if (!r) return;
    const { error } = await client().auth.updateUser({ password: r.a }); if (error) throw new Error(error.message); toast("Contraseña actualizada");
  }
  async function cambiarCorreo() {
    const r = await ask({ title: "Cambiar correo de acceso", text: "Recibirás un enlace de confirmación en el correo nuevo. Hasta confirmarlo sigues entrando con el actual.", confirmLabel: "Enviar confirmación",
      fields: [{ key: "e", type: "email", label: "Correo nuevo", required: true, max: 200 }], validate: (v) => UI.errorEmail(UI.normalizarEmail(v.e), true) });
    if (!r) return;
    const { error } = await client().auth.updateUser({ email: UI.normalizarEmail(r.e).toLowerCase() }); if (error) throw new Error(error.message); toast("Revisa tu correo nuevo para confirmar el cambio");
  }

  // ====================================================================================
  // ARRANQUE
  // ====================================================================================
  async function boot() {
    if (!S.hasSupabaseConfig()) { $("loading").hidden = true; $("loginBox").hidden = false; $("loginError").textContent = "Falta la configuración de Supabase."; $("loginError").hidden = false; return; }
    $("loginForm").addEventListener("submit", (e) => { e.preventDefault(); run(async () => {
      $("loginError").hidden = true;
      const { error } = await client().auth.signInWithPassword({ email: $("loginEmail").value.trim(), password: $("loginPass").value });
      if (error) { $("loginError").textContent = "Correo o contraseña incorrectos."; $("loginError").hidden = false; return; }
      $("loginPass").value = ""; await enter();
    }); });
    // Recuperación (2026-12-13): si el enlace de la invitación caducó o olvidó la contraseña, pide uno nuevo con su correo.
    $("forgotLoginPassword").addEventListener("click", async () => {
      const email = $("loginEmail").value.trim().toLowerCase(); const boton = $("forgotLoginPassword");
      $("loginError").hidden = true; $("loginOk").hidden = true;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("loginError").textContent = "Escribe arriba el correo con el que te invitaron y vuelve a pulsar aquí."; $("loginError").hidden = false; $("loginEmail").focus(); return; }
      boton.disabled = true;
      try {
        const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: new URL("reset-password.html", location.href).href });
        if (error) throw error;
        $("loginOk").textContent = `Si ${email} tiene una cuenta, te llegará un correo con un enlace para crear tu contraseña. Revisa también el correo no deseado.`; $("loginOk").hidden = false;
      } catch (_) { $("loginError").textContent = "No se pudo enviar el enlace. Inténtalo de nuevo en unos minutos."; $("loginError").hidden = false; }
      finally { boton.disabled = false; }
    });
    $("signOut").addEventListener("click", () => run(async () => { await client().auth.signOut(); state.perfil = null; state.correo = ""; state.tab = "resumen"; show("login"); }));
    await run(enter);
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
