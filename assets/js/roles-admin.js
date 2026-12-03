/* Roles y permisos (web, Super Admin only) — same flow as the app:
 * 1) search people (3+ letters), select several; 2) "Asignar rol": pick a role,
 * review/adjust its permissions, save; plus people with a role, roles list and
 * individual exceptions. All rules are enforced by the database. */
(function () {
  "use strict";

  const MODULES = [
    { key: "events", label: "Eventos y reuniones", perms: [["view", "Visualizar"], ["create", "Crear"], ["edit", "Editar"], ["delete", "Eliminar"]] },
    { key: "devotionals", label: "Devocionales", perms: [["view", "Visualizar"], ["create", "Crear"], ["edit", "Editar"], ["delete", "Eliminar"], ["publish", "Publicar"]] },
    { key: "gallery", label: "Galería de fotos", perms: [["view", "Visualizar imágenes"], ["add", "Agregar imágenes"], ["edit", "Modificar imágenes"], ["delete", "Eliminar imágenes"]] },
    { key: "content", label: "Contenidos y publicaciones", perms: [["view", "Visualizar"], ["create", "Crear"], ["edit", "Editar"], ["delete", "Eliminar"], ["publish", "Publicar"]] },
    { key: "notices", label: "Enviar aviso", perms: [["view", "Acceder al módulo"], ["send", "Enviar avisos"]] },
    { key: "dashboard", label: "Dashboard", perms: [["view", "Visualizar"], ["contacts", "Ver contactos y exportar"], ["followup", "Seguimiento y estadísticas"]] },
    { key: "store_articles", label: "Tienda Solidaria · Artículos", perms: [["view", "Ver artículos"], ["create", "Crear artículos"], ["edit", "Modificar artículos"], ["delete", "Eliminar o desactivar"], ["publish", "Publicar y retirar"]] },
    { key: "store_orders", label: "Tienda Solidaria · Órdenes", perms: [["view", "Consultar órdenes"], ["status", "Actualizar estados"], ["confirm_payment", "Confirmar pagos"], ["cancel", "Cancelar órdenes"], ["deliver", "Confirmar entregas"]] },
    { key: "store_vendors", label: "Tienda Solidaria · Vendedores", perms: [["view", "Consultar vendedores"], ["manage", "Crear, editar y activar vendedores"]] },
    { key: "store_finance", label: "Tienda Solidaria · Finanzas", perms: [["view", "Consultar reportes y aportes"], ["contributions", "Consultar aportes"], ["refund", "Registrar reembolsos"], ["prepare", "Preparar liquidaciones"],
      ["settle", "Confirmar liquidaciones y registrar conciliaciones"], ["adjust", "Consultar ajustes y saldos de vendedores"], ["receipts", "Consultar justificantes"], ["export", "Exportar reportes"]] },
    { key: "store_settings", label: "Tienda Solidaria · Configuración", perms: [["recipients", "Destinatarios de notificaciones"], ["params", "Parámetros de la tienda"]] },
    { key: "roles_audit", label: "Auditoría de permisos", perms: [["view", "Consultar historial de permisos"]] },
  ];
  // RC7 (DEC-1): claves financieras. No se asignan por rol, plantilla ni excepción: solo por autorización de dos personas.
  const FIN = new Set(["store_orders.confirm_payment", "store_finance.refund", "store_finance.prepare", "store_finance.settle", "store_finance.receipts", "store_finance.export"]);
  const PERMISSION_DESCRIPTIONS = {
    "events.view": "Consulta las reuniones publicadas y su información.",
    "events.create": "Crea reuniones y añade sus datos de horario y acceso.",
    "events.edit": "Modifica reuniones existentes, horarios, enlaces e imágenes.",
    "events.delete": "Elimina reuniones del sistema.",
    "devotionals.view": "Consulta los devocionales visibles y los que permite el flujo editorial.",
    "devotionals.create": "Prepara borradores conservando la autoría y el flujo de revisión.",
    "devotionals.edit": "Edita contenido respetando autoría, borradores y revisión.",
    "devotionals.delete": "Elimina devocionales según las reglas editoriales vigentes.",
    "devotionals.publish": "Publica devocionales mediante las transiciones autorizadas.",
    "gallery.view": "Consulta las fotos y categorías de la galería.",
    "gallery.add": "Añade fotos a la galería.",
    "gallery.edit": "Edita fotos, categorías, portada y orden.",
    "gallery.delete": "Elimina fotos de la galería.",
    "content.view": "Consulta destacados y publicaciones de YouTube.",
    "content.create": "Añade destacados y publicaciones de YouTube.",
    "content.edit": "Edita destacados, videos y banners.",
    "content.delete": "Elimina destacados y publicaciones de YouTube.",
    "content.publish": "Controla qué destacados y videos se muestran al público.",
    "notices.view": "Consulta el módulo de avisos.",
    "notices.send": "Envía avisos a sus destinatarios.",
    "dashboard.view": "Abre el dashboard y consulta sus secciones permitidas.",
    "dashboard.contacts": "Consulta datos de contacto y exporta registros.",
    "dashboard.followup": "Consulta seguimiento, actividad y estadísticas.",
    "store_articles.view": "Consulta los artículos de la Tienda Solidaria, sus variantes e inventario.",
    "store_articles.create": "Registra artículos nuevos y sus imágenes.",
    "store_articles.edit": "Modifica artículos, precios, variantes, imágenes e inventario.",
    "store_articles.delete": "Desactiva o elimina artículos que nunca se vendieron.",
    "store_articles.publish": "Publica artículos en el catálogo público y los retira.",
    "store_orders.view": "Consulta las órdenes y los datos de contacto de los compradores.",
    "store_orders.status": "Cambia el estado de las órdenes y reintenta notificaciones.",
    "store_orders.confirm_payment": "Confirma pagos de cada vendedor del pedido.",
    "store_orders.cancel": "Cancela órdenes (o la parte de un vendedor) sin pagar.",
    "store_orders.deliver": "Confirma que una orden pagada fue entregada.",
    "store_finance.view": "Consulta el dashboard, los reportes y los aportes de la tienda.",
    "store_finance.contributions": "Consulta los aportes pendientes de entregar.",
    "store_vendors.view": "Consulta los vendedores y sus datos de contacto y acuerdo.",
    "store_vendors.manage": "Da de alta, modifica, activa y desactiva vendedores (nunca se borran) y asigna vendedor a pedidos anteriores.",
    "store_finance.refund": "Registra reembolsos totales o parciales y adjunta sus justificantes. Autorización financiera (dos personas).",
    "store_finance.prepare": "Prepara liquidaciones, registra cobros y propone regularizaciones. Autorización financiera (dos personas).",
    "store_finance.settle": "Valida y cierra lo que preparó OTRA persona: liquidaciones, cobros y regularizaciones. Autorización financiera (dos personas).",
    "roles_audit.view": "Consulta el historial de asignaciones, revocaciones y autorizaciones de permisos.",
    "store_finance.adjust": "Consulta los ajustes por reembolso y el saldo a favor de cada vendedor.",
    "store_finance.receipts": "Abre los justificantes privados (cada consulta queda auditada).",
    "store_finance.export": "Exporta los reportes de la tienda a PDF y Excel (sin teléfonos de compradores). Autorización financiera.",
    "store_settings.recipients": "Gestiona quién recibe los correos de nuevas órdenes.",
    "store_settings.params": "Gestiona categorías, moneda, ITBIS y mensajes de la tienda.",
  };
  const CATALOG = MODULES.flatMap((m) => m.perms.map(([a, label]) => ({ key: `${m.key}.${a}`, module: m.key, action: a, label })));
  const SENSITIVE = new Set(["delete", "publish", "send", "contacts", "followup", "confirm_payment", "cancel", "deliver", "settle", "export", "params", "recipients", "refund", "prepare", "manage", "receipts"]);
  const PRESETS = [["Nada", []], ["Solo lectura", ["view"]], ["Editor", ["view", "create", "add", "edit"]], ["Todo", null]];

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const client = () => window.McpSupabase?.getSupabaseBrowserClient?.() || window.getAdminSupabaseClient?.();
  const toast = (type, title, msg) => window.showAdminToast?.(type, title, msg);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const actionOf = (key) => key.split(".")[1];

  const state = { users: [], roles: [], perms: {}, assignments: [], overrideCounts: {}, picked: [], ready: false };
  let sheet = null; // { kind: 'assign' | 'role' | 'overrides', ... }

  async function rpc(name, args) {
    const { data, error } = await client().rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
  }
  async function refresh() {
    const c = client();
    const [{ data: users, error: ue }, roles, rp, asg, overrides] = await Promise.all([
      c.functions.invoke("manage-users", { body: { action: "list" } }),
      c.from("admin_roles").select("id,name,description,view_only,es_plantilla,plantilla_clave,plantilla_origen,permisos_financieros_sugeridos").order("es_plantilla", { ascending: false }).order("name"),
      c.from("admin_role_permissions").select("role_id,permission_key"),
      c.from("admin_role_assignments").select("user_id,role_id"),
      readAllOverrides(c),
    ]);
    if (ue) throw new Error(ue.message);
    [roles, rp, asg].forEach((r) => { if (r.error) throw new Error(r.error.message); });
    state.users = (users?.users || []).filter((u) => !u.isSuperAdmin && !u.isRevoked);
    state.roles = roles.data || [];
    state.perms = {};
    (rp.data || []).forEach((row) => { (state.perms[row.role_id] ||= []).push(row.permission_key); });
    state.assignments = asg.data || [];
    state.overrideCounts = {};
    overrides.forEach((row) => { state.overrideCounts[row.user_id] = (state.overrideCounts[row.user_id] || 0) + 1; });
    state.ready = true;
    render();
    renderFin().catch((err) => { const b = $("rpFinBody"); if (b) b.innerHTML = `<div class="admin-empty">No se pudieron cargar las autorizaciones financieras: ${esc(err.message)}</div>`; });
  }

  // ---------- Autorizaciones financieras (RC7, DEC-1): solicitud + aprobación por OTRA persona; revocación inmediata ----------
  const FIN_LABEL = (k) => CATALOG.find((c) => c.key === k)?.label || k;
  const EVENTO_HIST = { "financiero.solicitado": "Solicitud", "financiero.aprobado": "Aprobación", "financiero.rechazado": "Rechazo", "financiero.cancelado": "Cancelación",
    "financiero.concedido": "Concesión", "financiero.revocado": "Revocación", "intento.autoaprobacion": "Intento de autoaprobación (rechazado)", "alerta.aprobacion": "Alerta de aprobación",
    "rol.asignado": "Rol asignado", "rol.cambiado": "Rol cambiado", "rol.quitado": "Rol quitado", "rol.permiso_anadido": "Permiso añadido al rol", "rol.permiso_retirado": "Permiso retirado del rol",
    "excepcion.insert": "Excepción creada", "excepcion.update": "Excepción cambiada", "excepcion.delete": "Excepción eliminada", "superadmin.concedido": "Super Admin concedido",
    "superadmin.retirado": "Super Admin retirado", "grupo.cambiado": "Grupo cambiado", "acceso.revocado": "Acceso revocado", "acceso.restaurado": "Acceso restaurado" };
  async function renderFin() {
    const box = $("rpFinBody"); if (!box) return;
    const [estado, hist, me] = await Promise.all([rpc("admin_fin_estado"),
      client().from("admin_permisos_historial").select("created_at,evento,resultado,actor,autorizador,afectado,permisos_antes,permisos_despues,motivo,origen").order("id", { ascending: false }).limit(60),
      client().auth.getUser()]);
    const yo = me?.data?.user?.id;
    const nombre = (id) => { const u = state.users.find((x) => x.userId === id); return u ? (u.nombre || u.email) : (id === yo ? "tú" : (id ? "otra persona" : "sistema")); };
    const pend = (estado.solicitudes || []).filter((s) => s.estado === "pendiente");
    const aviso = estado.superadministradores_activos < 2 ? `<div class="rp-note"><i class="fa-solid fa-triangle-exclamation"></i> Hay ${estado.superadministradores_activos} Super Admin activa: para aprobar hacen falta al menos dos personas distintas (decisión de gobernanza del propietario).</div>` : "";
    box.innerHTML = `${aviso}
      <p class="rp-mini">Autorizaciones vigentes</p>
      ${(estado.vigentes || []).length ? (estado.vigentes || []).map((v) => `<div class="rp-assigned"><span class="rp-person-text"><strong>${esc(v.nombre || v.email)}</strong><span>${esc(v.email)} · ${esc(FIN_LABEL(v.permiso))} · aprobó ${esc(v.aprobador_email || "—")}</span></span>
        <span class="rp-actions"><button type="button" class="danger" data-fin-revoke="${esc(v.user_id)}|${esc(v.permiso)}"><i class="fa-regular fa-circle-xmark"></i> Revocar</button></span></div>`).join("") : '<div class="admin-empty">Nadie tiene autorizaciones financieras.</div>'}
      <p class="rp-mini" style="margin-top:14px">Solicitudes pendientes</p>
      ${pend.length ? pend.map((s) => {
        const propia = s.solicitante === yo || s.beneficiario === yo;
        return `<div class="rp-assigned"><span class="rp-person-text"><strong>${esc(s.email)} · ${esc(FIN_LABEL(s.permiso))}</strong><span>Pidió ${esc(s.solicitante_email || "—")} · ${esc(s.motivo)}</span>${propia ? '<em>Debe aprobarla otra persona (no quien la pidió ni quien la recibe).</em>' : ""}</span>
        <span class="rp-actions">${propia ? "" : `<button type="button" data-fin-approve="${esc(s.id)}"><i class="fa-solid fa-check"></i> Aprobar</button><button type="button" class="danger" data-fin-reject="${esc(s.id)}"><i class="fa-solid fa-xmark"></i> Rechazar</button>`}
          <button type="button" data-fin-cancel="${esc(s.id)}">Cancelar</button></span></div>`;
      }).join("") : '<div class="admin-empty">No hay solicitudes pendientes.</div>'}
      <p class="rp-mini" style="margin-top:14px">Solicitar autorización</p>
      <input class="rp-input" id="rpFinEmail" type="email" placeholder="Correo de la persona (ya invitada al panel)">
      <div class="rp-card">${(estado.permisos || []).map((k) => `<label class="rp-radio"><input type="checkbox" data-fin-key="${esc(k.permiso)}"><span class="rp-person-text"><strong>${esc(FIN_LABEL(k.permiso))}</strong><span>${esc(PERMISSION_DESCRIPTIONS[k.permiso] || "")}</span></span></label>`).join("")}</div>
      <textarea class="rp-input" id="rpFinMotivo" rows="2" maxlength="500" placeholder="Motivo (mínimo 10 caracteres): responsabilidad designada por la directiva…"></textarea>
      <button type="button" class="btn" id="rpFinRequest"><i class="fa-solid fa-paper-plane"></i> Solicitar (la aprueba otra persona)</button>
      <p class="rp-mini" style="margin-top:14px">Historial reciente de permisos</p>
      <div class="rp-hist">${(hist.data || []).map((h) => `<div class="rp-hint">${esc(new Date(h.created_at).toLocaleString("es-DO"))} · ${esc(EVENTO_HIST[h.evento] || h.evento)}${h.resultado === "rechazado" ? " (rechazado)" : ""} · afecta a ${esc(nombre(h.afectado))} · por ${esc(nombre(h.actor))}${h.autorizador ? ` · autorizó ${esc(nombre(h.autorizador))}` : ""}${h.motivo ? ` · «${esc(h.motivo)}»` : ""} · ${esc(h.origen)}</div>`).join("") || '<div class="admin-empty">Sin movimientos.</div>'}</div>`;
  }
  async function finAction(e) {
    const t2 = e.target.closest("[data-fin-approve],[data-fin-reject],[data-fin-cancel],[data-fin-revoke],#rpFinRequest");
    if (!t2) return;
    try {
      if (t2.id === "rpFinRequest") {
        const keys = Array.from(document.querySelectorAll("[data-fin-key]")).filter((i) => i.checked).map((i) => i.dataset.finKey);
        const r = await rpc("admin_fin_solicitar", { p_email: $("rpFinEmail").value.trim(), p_permisos: keys, p_motivo: $("rpFinMotivo").value.trim() });
        toast("success", "Solicitud registrada", `${(r.creadas || []).length} pendiente(s) de aprobación por otra persona${(r.omitidas || []).length ? ` · ${r.omitidas.length} omitida(s)` : ""}.`);
      } else if (t2.dataset.finApprove || t2.dataset.finReject) {
        const aprobar = Boolean(t2.dataset.finApprove);
        const motivo = aprobar ? (window.prompt("Comentario de la aprobación (opcional):") || "") : window.prompt("Motivo del rechazo:");
        if (!aprobar && !motivo) return;
        const r = await rpc("admin_fin_resolver", { p_solicitud: t2.dataset.finApprove || t2.dataset.finReject, p_aprobar: aprobar, p_motivo: motivo });
        if (!r.ok) return toast("error", "No se pudo resolver", r.error);
        toast("success", aprobar ? "Autorización aprobada" : "Solicitud rechazada", r.alertas && (r.alertas.reciproca || r.alertas.aprobador_reciente) ? "Queda señalada para revisión del propietario." : "");
      } else if (t2.dataset.finCancel) {
        await rpc("admin_fin_cancelar", { p_solicitud: t2.dataset.finCancel, p_motivo: "Cancelada desde la web" }); toast("success", "Solicitud cancelada", "");
      } else if (t2.dataset.finRevoke) {
        const [uid, key] = t2.dataset.finRevoke.split("|");
        const motivo = window.prompt(`Motivo de la revocación de «${FIN_LABEL(key)}» (efecto inmediato):`);
        if (!motivo) return;
        await rpc("admin_fin_revocar", { p_user: uid, p_permiso: key, p_motivo: motivo }); toast("success", "Autorización revocada", "Efecto inmediato, también en sesiones abiertas.");
      }
      await renderFin();
    } catch (err) { toast("error", "No se pudo completar", err.message); }
  }
  async function readAllOverrides(c) {
    const rows = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await c.from("admin_user_permission_overrides")
        .select("user_id,permission_key").order("user_id").order("permission_key").range(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      rows.push(...(data || []));
      if (!data || data.length < pageSize) return rows;
    }
  }
  const roleOf = (userId) => {
    const a = state.assignments.find((x) => x.user_id === userId);
    return a ? state.roles.find((r) => r.id === a.role_id) || null : null;
  };
  const userById = (id) => state.users.find((u) => u.userId === id);

  // ---------- Main panel ----------
  function render() {
    const root = $("rpRoot");
    if (!root || !state.ready) return;
    const q = ($("rpSearch")?.value || "").trim().toLocaleLowerCase("es");
    const results = q.length >= 3 ? state.users.filter((u) => `${u.nombre} ${u.email}`.toLocaleLowerCase("es").includes(q)).slice(0, 8) : [];
    const picked = state.picked.map(userById).filter(Boolean);
    const withRole = state.users.filter((u) => roleOf(u.userId))
      .sort((a, b) => (roleOf(a.userId)?.name || "").localeCompare(roleOf(b.userId)?.name || "", "es") || a.email.localeCompare(b.email));

    $("rpResults").innerHTML = q.length > 0 && q.length < 3 ? '<p class="rp-hint">Escribe al menos 3 letras.</p>'
      : q.length >= 3 && !results.length ? '<p class="rp-hint">No hay cuentas con ese nombre o correo. Invítala primero en Usuarios y roles.</p>'
      : results.map((u) => {
        const on = state.picked.includes(u.userId); const r = roleOf(u.userId);
        return `<button type="button" class="rp-person${on ? " is-on" : ""}" data-rp-pick="${esc(u.userId)}" aria-pressed="${on}">
          <span class="rp-avatar">${esc((u.nombre || u.email).charAt(0).toUpperCase())}</span>
          <span class="rp-person-text"><strong>${esc(u.nombre || "Sin nombre")}</strong><span>${esc(u.email)}</span><em>${r ? `Rol actual: ${esc(r.name)}` : "Sin rol"}</em></span>
          <i class="fa-${on ? "solid fa-circle-check" : "regular fa-circle"} rp-check" aria-hidden="true"></i></button>`;
      }).join("");
    $("rpChips").innerHTML = picked.map((u) => `<button type="button" class="rp-chip" data-rp-pick="${esc(u.userId)}">${esc(u.nombre || u.email)} <i class="fa-solid fa-xmark"></i></button>`).join("");
    const btn = $("rpAssignBtn");
    btn.disabled = !picked.length;
    btn.innerHTML = `<i class="fa-solid fa-shield-halved"></i> ${picked.length ? `Asignar rol a ${plural(picked.length, "persona", "personas")}` : "Selecciona personas para asignar"}`;

    $("rpWithRoleCount").textContent = withRole.length;
    $("rpWithRole").innerHTML = withRole.length ? withRole.map((u) => {
      const r = roleOf(u.userId);
      return `<div class="rp-assigned">
        <span class="rp-avatar">${esc((u.nombre || u.email).charAt(0).toUpperCase())}</span>
        <span class="rp-person-text"><strong>${esc(u.nombre || "Sin nombre")}</strong><span>${esc(u.email)}</span></span>
        <span class="rp-role-badges"><span class="rp-role-pill${r.view_only ? " is-read" : ""}">${esc(r.name)}</span>${state.overrideCounts[u.userId] ? `<span class="rp-exception-badge">Excepción (${state.overrideCounts[u.userId]})</span>` : ""}</span>
        <span class="rp-actions">
          <button type="button" data-rp-change="${esc(u.userId)}"><i class="fa-solid fa-right-left"></i> Cambiar rol</button>
          <button type="button" data-rp-overrides="${esc(u.userId)}"><i class="fa-solid fa-sliders"></i> Excepciones${state.overrideCounts[u.userId] ? ` (${state.overrideCounts[u.userId]})` : ""}</button>
          <button type="button" class="danger" data-rp-remove="${esc(u.userId)}"><i class="fa-regular fa-circle-xmark"></i> Quitar</button>
        </span></div>`;
    }).join("") : '<div class="admin-empty">Todavía nadie tiene un rol asignado.</div>';

    $("rpRoles").innerHTML = state.roles.map((r) => {
      const assigned = state.assignments.filter((a) => a.role_id === r.id);
      const n = assigned.length; const p = (state.perms[r.id] || []).length;
      const exceptions = assigned.reduce((sum, assignment) => sum + (state.overrideCounts[assignment.user_id] || 0), 0);
      return `<button type="button" class="rp-role-row" data-rp-role="${esc(r.id)}">
        <span class="rp-role-icon"><i class="fa-solid ${r.view_only ? "fa-eye" : "fa-shield-halved"}"></i></span>
        <span class="rp-person-text"><strong>${esc(r.name)}</strong><span>${r.es_plantilla ? "Plantilla · " : r.plantilla_origen ? "Basado en plantilla · " : ""}${plural(n, "persona", "personas")} · ${p ? plural(p, "permiso", "permisos") : "sin configurar"}${r.view_only ? " · solo lectura" : ""}${(r.permisos_financieros_sugeridos || []).length ? ` · sugiere ${plural(r.permisos_financieros_sugeridos.length, "autorización financiera", "autorizaciones financieras")}` : ""}</span></span>
        ${exceptions ? `<span class="rp-exception-badge">Excepciones (${exceptions})</span>` : ""}
        <i class="fa-solid fa-chevron-right rp-chev"></i></button>`;
    }).join("");
  }

  // ---------- Permission editor (inside sheets) ----------
  function editorHtml(viewOnly, value) {
    const summary = MODULES.map((m) => ({ label: m.label, acts: m.perms.filter(([a]) => value.includes(`${m.key}.${a}`)).map(([, l]) => l.toLowerCase()) })).filter((x) => x.acts.length);
    return `${viewOnly ? '<div class="rp-note"><i class="fa-solid fa-lock"></i> Rol de solo lectura: solo admite permisos de visualizar. Nadie con este rol puede crear, editar, eliminar, publicar ni enviar avisos.</div>' : ""}
      <div class="rp-summary"><span class="rp-summary-title">Este rol puede</span>${summary.length
        ? summary.map((x) => `<div class="rp-summary-line"><i class="fa-solid fa-circle-check"></i><span><strong>${esc(x.label)}:</strong> ${esc(x.acts.join(", "))}</span></div>`).join("")
        : '<p class="rp-hint" style="margin:0">Todavía no tiene permisos. Elige una opción rápida o activa los permisos abajo.</p>'}</div>
      <p class="rp-mini">Opciones rápidas</p>
      <div class="rp-presets">${PRESETS.filter(([, acts]) => !viewOnly || (acts && acts.every((a) => a === "view"))).map(([label], i) => `<button type="button" data-rp-preset="${i}">${label}</button>`).join("")}</div>
      ${MODULES.map((m) => `<div class="rp-module"><h4>${esc(m.label)}</h4>${m.perms.filter(([a]) => !viewOnly || a === "view").map(([a, label]) => {
        const key = `${m.key}.${a}`;
        if (FIN.has(key)) return `<div class="rp-toggle is-fin"><span class="rp-toggle-copy"><strong>${esc(label)} <em>Autorización financiera</em></strong><small>${esc(PERMISSION_DESCRIPTIONS[key] || "")} No se asigna en el rol: se solicita en «Autorizaciones financieras».</small></span><i class="fa-solid fa-lock" aria-hidden="true"></i></div>`;
        return `<label class="rp-toggle"><span class="rp-toggle-copy"><strong>${esc(label)}${SENSITIVE.has(a) ? ' <em>Importante</em>' : ""}</strong><small>${esc(PERMISSION_DESCRIPTIONS[key] || "Controla esta acción dentro del módulo.")}</small></span><input type="checkbox" data-rp-perm="${key}" aria-label="${esc(label)}" ${value.includes(key) ? "checked" : ""}></label>`;
      }).join("")}</div>`).join("")}`;
  }
  function readEditor(box) {
    return Array.from(box.querySelectorAll("[data-rp-perm]")).filter((i) => i.checked).map((i) => i.dataset.rpPerm);
  }

  function syncSheetSave() {
    const button = $("rpSheetSave");
    if (button) button.disabled = !sheet || typeof sheet.isDirty !== "function" || !sheet.isDirty();
  }

  function openSheet(html, onSave, saveLabel = "Guardar") {
    $("rpSheetBody").innerHTML = html;
    $("rpSheetSave").textContent = saveLabel;
    $("rpSheetSave").disabled = true;
    $("rpSheet").hidden = false;
    document.body.classList.add("rp-sheet-open");
    sheet = { onSave };
  }
  function closeSheet() { $("rpSheet").hidden = true; document.body.classList.remove("rp-sheet-open"); sheet = null; }

  function confirmSensitive(role, next) {
    const before = state.perms[role.id] || [];
    const risky = CATALOG.filter((p) => next.includes(p.key) && SENSITIVE.has(p.action) && !before.includes(p.key));
    if (!risky.length) return true;
    const lines = risky.map((p) => `• ${MODULES.find((m) => m.key === p.module).label}: ${p.label.toLowerCase()}`).join("\n");
    return window.confirm(`Las personas con el rol «${role.name}» podrán:\n${lines}\n\n¿Continuar?`);
  }

  // Assign flow
  function openAssign(ids) {
    if (ids) state.picked = ids;
    const people = state.picked.map(userById).filter(Boolean);
    let role = people.map((u) => roleOf(u.userId)).find(Boolean) || null;
    const initialRoleId = role?.id || null;
    const initialPerms = role ? [...(state.perms[role.id] || [])].sort() : [];
    const draw = () => {
      const value = role ? (sheet?.draft ?? (state.perms[role.id] || [])) : [];
      $("rpSheetBody").innerHTML = `<p class="rp-mini">Para</p><div class="rp-chips">${people.map((u) => `<span class="rp-chip is-static">${esc(u.nombre || u.email)}</span>`).join("")}</div>
        <p class="rp-mini" style="margin-top:16px">Elige un rol</p>
        <div class="rp-card">${state.roles.map((r) => `<label class="rp-radio"><input type="radio" name="rpRole" value="${esc(r.id)}" ${role?.id === r.id ? "checked" : ""}>
          <span class="rp-person-text"><strong>${esc(r.name)}</strong><span>${(state.perms[r.id] || []).length ? plural((state.perms[r.id] || []).length, "permiso", "permisos") : "Sin configurar"}${r.view_only ? " · solo lectura" : ""}</span></span></label>`).join("")}</div>
        ${role ? `<p class="rp-mini" style="margin-top:16px">Permisos de ${esc(role.name)}</p><p class="rp-hint">Los cambios se aplican a todas las personas con el rol ${esc(role.name)}.</p><div id="rpEditor">${editorHtml(Boolean(role.view_only), value)}</div>` : '<p class="rp-hint">Elige un rol para ver y ajustar sus permisos.</p>'}`;
    };
    openSheet("", async () => {
      if (!role) return toast("error", "Elige un rol", "Selecciona el rol que quieres asignar.");
      const next = readEditor($("rpSheetBody"));
      if (!next.length && !window.confirm(`«${role.name}» no tiene ningún permiso: estas personas no verán ningún módulo. ¿Asignarlo igualmente?`)) return;
      if (!confirmSensitive(role, next)) return;
      const before = state.perms[role.id] || [];
      if (role.es_plantilla && (next.length !== before.length || next.some((k) => !before.includes(k)))) return toast("error", "Las plantillas no se modifican", "Asigna la plantilla tal cual o crea un rol a partir de ella.");
      if (next.length !== before.length || next.some((k) => !before.includes(k))) await rpc("admin_guardar_permisos_rol", { p_role_id: role.id, p_permisos: next, p_motivo: "Asignación de rol desde la web" });
      for (const u of people) await rpc("admin_assign_role", { p_email: u.email, p_role_id: role.id });
      closeSheet(); state.picked = []; if ($("rpSearch")) $("rpSearch").value = "";
      await refresh();
      toast("success", "Rol asignado", `${role.name} asignado a ${plural(people.length, "persona", "personas")}.`);
    });
    $("rpSheetTitle").textContent = "Asignar rol";
    draw();
    sheet.isDirty = () => {
      if (!role) return false;
      const next = readEditor($("rpSheetBody")).sort();
      return role.id !== initialRoleId || JSON.stringify(next) !== JSON.stringify(initialPerms);
    };
    sheet.redraw = (newRoleId) => { role = state.roles.find((r) => r.id === newRoleId) || null; sheet.draft = null; draw(); syncSheetSave(); };
    syncSheetSave();
  }

  async function openTemplate(role) {
    const perms = state.perms[role.id] || [];
    const sug = role.permisos_financieros_sugeridos || [];
    openSheet(`<p class="rp-hint">${esc(role.description || "")}</p>
      <div class="rp-note"><i class="fa-solid fa-lock"></i> Plantilla del sistema: no se modifica. Asígnala tal cual o crea un rol personalizable a partir de ella.</div>
      <div id="rpEditor">${editorHtml(Boolean(role.view_only), perms)}</div>
      ${sug.length ? `<p class="rp-mini" style="margin-top:12px">Autorizaciones financieras sugeridas</p><p class="rp-hint">${sug.map((k) => esc(CATALOG.find((c) => c.key === k)?.label || k)).join(", ")}. Se solicitan aparte y las aprueba otra persona.</p>` : ""}
      <p class="rp-mini" style="margin-top:16px">Nombre del nuevo rol</p><input class="rp-input" id="rpFromTplName" maxlength="80" placeholder="Ej. Tesorería · preparación (Ana)">`, async () => {
      const name = $("rpFromTplName").value.trim();
      if (!name) return toast("error", "Falta el nombre", "Escribe un nombre para el nuevo rol.");
      await rpc("admin_rol_desde_plantilla", { p_plantilla: role.id, p_nombre: name, p_descripcion: null });
      closeSheet(); await refresh(); toast("success", "Rol creado a partir de la plantilla", name);
    }, "Crear rol a partir de la plantilla");
    $("rpSheetTitle").textContent = role.name;
    $("rpSheetBody").querySelectorAll("[data-rp-perm]").forEach((i) => { i.disabled = true; });
    sheet.isDirty = () => Boolean($("rpFromTplName")?.value.trim());
    syncSheetSave();
  }

  function openRole(roleId) {
    const role = roleId ? state.roles.find((r) => r.id === roleId) : null;
    if (role?.es_plantilla) return openTemplate(role);
    if (role?.plantilla_origen) rpc("admin_rol_diferencias", { p_rol: role.id }).then((d) => {
      const box = $("rpDiff"); if (!box || !d || !d.plantilla) return;
      const n = (k) => esc(CATALOG.find((c) => c.key === k)?.label || k);
      box.innerHTML = `<div class="rp-note"><i class="fa-solid fa-code-compare"></i> Basado en «${esc(d.plantilla)}». Añadidos: ${(d.anadidos || []).map(n).join(", ") || "ninguno"} · Retirados: ${(d.retirados || []).map(n).join(", ") || "ninguno"}.</div>`;
    }).catch(() => {});
    const initial = JSON.stringify({ name: role?.name || "", description: role?.description || "", permissions: [...(role ? state.perms[role.id] || [] : [])].sort() });
    openSheet(`<p class="rp-mini">Nombre</p><input class="rp-input" id="rpRoleName" maxlength="80" value="${esc(role?.name || "")}" placeholder="Ej. Coordinadora Europa">
      <p class="rp-mini" style="margin-top:12px">Descripción</p><textarea class="rp-input" id="rpRoleDesc" maxlength="300" rows="3" placeholder="Para qué sirve este rol">${esc(role?.description || "")}</textarea>
      <div id="rpDiff"></div><p class="rp-mini" style="margin-top:16px">Permisos</p><div id="rpEditor">${editorHtml(Boolean(role?.view_only), role ? state.perms[role.id] || [] : [])}</div>`, async () => {
      const name = $("rpRoleName").value.trim();
      if (!name) return toast("error", "Falta el nombre", "Escribe un nombre para el rol.");
      const next = readEditor($("rpSheetBody"));
      if (role && !confirmSensitive(role, next)) return;
      const id = await rpc("admin_save_role", { p_name: name, p_description: $("rpRoleDesc").value.trim(), p_role_id: role?.id || null });
      await rpc("admin_guardar_permisos_rol", { p_role_id: id, p_permisos: next, p_motivo: role ? "Edición del rol desde la web" : "Rol nuevo desde la web" });
      closeSheet(); await refresh();
      toast("success", "Rol guardado", name);
    });
    $("rpSheetTitle").textContent = role ? "Editar rol" : "Nuevo rol";
    sheet.isDirty = () => JSON.stringify({
      name: $("rpRoleName")?.value.trim() || "",
      description: $("rpRoleDesc")?.value.trim() || "",
      permissions: readEditor($("rpSheetBody")).sort()
    }) !== initial;
    syncSheetSave();
  }

  async function openOverrides(userId) {
    const u = userById(userId); const role = roleOf(userId);
    if (!u || !role) return;
    const { data, error } = await client().from("admin_user_permission_overrides").select("permission_key,allowed").eq("user_id", userId);
    if (error) return toast("error", "No se pudieron leer las excepciones", error.message);
    const state2 = Object.fromEntries(CATALOG.filter((p) => !FIN.has(p.key)).map((p) => [p.key, null]));
    (data || []).forEach((row) => { if (!FIN.has(row.permission_key)) state2[row.permission_key] = row.allowed; });
    const inherited = state.perms[role.id] || [];
    const initialOverrides = JSON.stringify(state2);
    const draw = () => {
      $("rpSheetBody").innerHTML = `<div class="rp-person-text"><strong>${esc(u.nombre || "Sin nombre")}</strong><span>${esc(u.email)} · ${esc(role.name)}</span></div>
        <p class="rp-hint" style="margin-top:10px">Toca un permiso para cambiarlo solo para esta persona: Heredar (lo que diga su rol) → Permitir → Denegar.${role.view_only ? " Su rol es de solo lectura: solo puedes ajustar qué puede ver." : ""}</p>
        ${MODULES.map((m) => `<div class="rp-module"><h4>${esc(m.label)}</h4>${m.perms.filter(([a]) => (!role.view_only || a === "view") && !FIN.has(`${m.key}.${a}`)).map(([a, label]) => {
          const key = `${m.key}.${a}`; const v = state2[key]; const eff = v === null ? inherited.includes(key) : v;
          return `<button type="button" class="rp-override" data-rp-cycle="${key}"><span><span class="rp-ov-label">${esc(label)}</span><small>${eff ? "Puede hacerlo" : "Sin acceso"}</small></span>
            <span class="rp-state ${v === true ? "is-allow" : v === false ? "is-deny" : ""}">${v === null ? "Heredar" : v ? "Permitir" : "Denegar"}</span></button>`;
        }).join("")}</div>`).join("")}`;
    };
    openSheet("", async () => {
      const explicit = Object.fromEntries(Object.entries(state2).filter(([, v]) => v !== null));
      await rpc("admin_guardar_excepciones", { p_user_id: userId, p_overrides: explicit, p_motivo: "Excepciones desde la web" });
      closeSheet();
      await refresh();
      toast("success", "Excepciones guardadas", u.nombre || u.email);
    });
    $("rpSheetTitle").textContent = "Excepciones";
    sheet.cycle = (key) => {
      const cur = state2[key]; const canAllow = !role.view_only || actionOf(key) === "view";
      state2[key] = cur === null ? (inherited.includes(key) ? false : canAllow ? true : false) : cur === true ? false : null;
      draw();
      syncSheetSave();
    };
    sheet.isDirty = () => JSON.stringify(state2) !== initialOverrides;
    draw();
    syncSheetSave();
  }

  function wire() {
    $("rpSearch").addEventListener("input", render);
    $("rpFin")?.addEventListener("click", finAction);
    $("rpAssignBtn").addEventListener("click", () => openAssign());
    $("rpNewRole").addEventListener("click", () => openRole(null));
    $("rpSheetCancel").addEventListener("click", closeSheet);
    $("rpSheet").addEventListener("click", (e) => { if (e.target.id === "rpSheet") closeSheet(); });
    $("rpSheetSave").addEventListener("click", async (e) => {
      if (!sheet) return;
      const saveButton = e.currentTarget;
      saveButton.disabled = true;
      try { await sheet.onSave(); } catch (err) { toast("error", "No se pudo guardar", err.message); }
      finally { syncSheetSave(); }
    });
    $("rpSheetBody").addEventListener("input", syncSheetSave);
    $("rpRoot").addEventListener("click", async (e) => {
      const pick = e.target.closest("[data-rp-pick]");
      if (pick) { const id = pick.dataset.rpPick; state.picked = state.picked.includes(id) ? state.picked.filter((x) => x !== id) : [...state.picked, id]; return render(); }
      const change = e.target.closest("[data-rp-change]"); if (change) return openAssign([change.dataset.rpChange]);
      const ov = e.target.closest("[data-rp-overrides]"); if (ov) return openOverrides(ov.dataset.rpOverrides);
      const rm = e.target.closest("[data-rp-remove]");
      if (rm) {
        const u = userById(rm.dataset.rpRemove); const r = roleOf(rm.dataset.rpRemove);
        if (!window.confirm(`¿Quitar el rol ${r?.name || ""} a ${u?.nombre || u?.email}? Dejará de ver los módulos del panel.`)) return;
        try { await rpc("admin_remove_role_assignment", { p_user_id: rm.dataset.rpRemove }); await refresh(); toast("success", "Rol quitado", u?.nombre || u?.email || ""); }
        catch (err) { toast("error", "No se pudo quitar", err.message); }
        return;
      }
      const role = e.target.closest("[data-rp-role]"); if (role) openRole(role.dataset.rpRole);
    });
    $("rpSheetBody").addEventListener("change", (e) => {
      if (e.target.name === "rpRole") return sheet?.redraw?.(e.target.value);
      if (e.target.matches("[data-rp-perm]")) { const box = $("rpEditor"); if (box) { const v = readEditor(box); if (sheet) sheet.draft = v; const vo = Boolean(box.querySelector(".rp-note")); box.innerHTML = editorHtml(vo, v); syncSheetSave(); } }
    });
    $("rpSheetBody").addEventListener("click", (e) => {
      const preset = e.target.closest("[data-rp-preset]");
      if (preset) {
        const box = $("rpEditor"); const vo = Boolean(box.querySelector(".rp-note"));
        const acts = PRESETS[Number(preset.dataset.rpPreset)][1];
        const v = CATALOG.filter((p) => !FIN.has(p.key) && (acts === null || acts.includes(p.action)) && (!vo || p.action === "view")).map((p) => p.key);
        if (sheet) sheet.draft = v; box.innerHTML = editorHtml(vo, v); syncSheetSave(); return;
      }
      const cyc = e.target.closest("[data-rp-cycle]"); if (cyc) sheet?.cycle?.(cyc.dataset.rpCycle);
    });
  }

  let wired = false;
  window.initRolesAdmin = async function initRolesAdmin(access) {
    if (!access?.is_super_admin || !$("rpRoot")) return;
    if (!wired) { wired = true; wire(); }
    try { await refresh(); } catch (err) { toast("error", "No se pudo cargar Roles y permisos", err.message); }
  };
})();
