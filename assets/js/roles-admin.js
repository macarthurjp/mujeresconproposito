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
    { key: "store_articles", label: "Tienda Solidaria · Artículos", perms: [["view", "Ver artículos"], ["create", "Crear artículos"], ["edit", "Modificar artículos"], ["delete", "Eliminar o desactivar"], ["publish", "Publicar y retirar"], ["review", "Revisar artículos de colaboradores"]] },
    { key: "store_orders", label: "Tienda Solidaria · Órdenes", perms: [["view", "Consultar órdenes"], ["status", "Actualizar estados"], ["confirm_payment", "Confirmar pagos"], ["cancel", "Cancelar órdenes"], ["deliver", "Confirmar entregas"]] },
    { key: "store_vendors", label: "Tienda Solidaria · Colaboradores", perms: [["view", "Consultar colaboradores"], ["manage", "Crear, editar y activar colaboradores"]] },
    { key: "store_agreements", label: "Tienda Solidaria · Acuerdos solidarios", perms: [["manage", "Gestionar acuerdos solidarios"]] },
    { key: "store_portal", label: "Tienda Solidaria · Mi Tienda Solidaria", perms: [["access", "Acceder al portal del colaborador"]] },
    { key: "store_finance", label: "Tienda Solidaria · Finanzas", perms: [["view", "Consultar reportes y aportes"], ["contributions", "Consultar aportes"], ["refund", "Registrar reembolsos"], ["prepare", "Preparar liquidaciones"],
      ["settle", "Confirmar liquidaciones y registrar conciliaciones"], ["adjust", "Consultar ajustes y saldos de colaboradores"], ["receipts", "Consultar justificantes"], ["export", "Exportar reportes"]] },
    { key: "store_settings", label: "Tienda Solidaria · Configuración", perms: [["recipients", "Destinatarios de notificaciones"], ["params", "Parámetros de la tienda"]] },
    { key: "roles_audit", label: "Auditoría de permisos", perms: [["view", "Consultar historial de permisos"]] },
  ];
  // RC8-02 / RC8.1: claves financieras dentro del sistema granular central. Ser Super Admin no concede ninguna; se conceden de forma
  // explícita (rol o excepción individual; a una superadministradora, solo por excepción) y siempre por OTRA persona: la base de
  // datos impide la autoasignación por cualquier vía y mantiene la doble validación.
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
    "store_articles.review": "Aprueba o rechaza (con motivo) los artículos y cambios de contenido enviados por los colaboradores.",
    "store_orders.view": "Consulta las órdenes y los datos de contacto de los compradores.",
    "store_orders.status": "Cambia el estado de las órdenes y reintenta notificaciones.",
    "store_orders.confirm_payment": "Confirma pagos de cada colaborador del pedido.",
    "store_orders.cancel": "Cancela órdenes (o la parte de un colaborador) sin pagar.",
    "store_orders.deliver": "Confirma que una orden pagada fue entregada.",
    "store_finance.view": "Consulta el dashboard, los reportes y los aportes de la tienda.",
    "store_finance.contributions": "Consulta los aportes pendientes de entregar.",
    "store_vendors.view": "Consulta los colaboradores y sus datos de contacto y acuerdo.",
    "store_vendors.manage": "Da de alta, modifica, activa y desactiva colaboradores (nunca se borran) y asigna colaborador a pedidos anteriores.",
    "store_agreements.manage": "Cambia el porcentaje de aporte solidario (acuerdo general o por artículo) con justificación obligatoria; se aplica a pedidos nuevos y se notifica al colaborador.",
    "store_portal.access": "Acceso de un colaborador a Mi Tienda Solidaria, limitado a sus propios artículos, pedidos, aportes y perfil. Se asigna al aceptar la invitación.",
    "store_finance.refund": "Registra reembolsos totales o parciales y adjunta sus justificantes.",
    "store_finance.prepare": "Prepara liquidaciones, registra cobros y propone ajustes.",
    "store_finance.settle": "Valida y cierra lo que preparó OTRA persona: liquidaciones, cobros y ajustes.",
    "roles_audit.view": "Consulta el historial de asignaciones, revocaciones y autorizaciones de permisos.",
    "store_finance.adjust": "Consulta los ajustes por reembolso y el saldo a favor de cada colaborador.",
    "store_finance.receipts": "Abre los justificantes privados (cada consulta queda auditada).",
    "store_finance.export": "Exporta los reportes de la tienda a PDF y Excel (sin teléfonos de compradores).",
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

  const state = { users: [], superadmins: [], roles: [], perms: {}, assignments: [], overrideCounts: {}, picked: [], vinculos: {}, ready: false };
  let sheet = null; // { kind: 'assign' | 'role' | 'overrides', ... }
  // Rol fijo del portal de colaboradores: lo asigna la invitación; no se elige aquí (el servidor lo impone igualmente).
  const COLAB_ROLE = "00000000-0000-4000-8000-00000000c01a";
  const esColab = (userId) => Boolean(state.vinculos[userId]) || state.assignments.some((a) => a.user_id === userId && a.role_id === COLAB_ROLE);

  async function rpc(name, args) {
    const { data, error } = await client().rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
  }
  async function refresh() {
    const c = client();
    const [{ data: users, error: ue }, roles, rp, asg, overrides] = await Promise.all([
      c.functions.invoke("manage-users", { body: { action: "list" } }),
      c.from("admin_roles").select("id,name,description,view_only").order("name"),
      c.from("admin_role_permissions").select("role_id,permission_key"),
      c.from("admin_role_assignments").select("user_id,role_id"),
      readAllOverrides(c),
    ]);
    if (ue) throw new Error(ue.message);
    [roles, rp, asg].forEach((r) => { if (r.error) throw new Error(r.error.message); });
    state.users = (users?.users || []).filter((u) => !u.isSuperAdmin && !u.isRevoked);
    state.superadmins = (users?.users || []).filter((u) => u.isSuperAdmin && !u.isRevoked);
    state.roles = roles.data || [];
    state.perms = {};
    (rp.data || []).forEach((row) => { (state.perms[row.role_id] ||= []).push(row.permission_key); });
    state.assignments = asg.data || [];
    try { state.vinculos = Object.fromEntries(((await rpc("tienda_admin_vinculos_usuarios")) || []).map((x) => [x.user_id, x])); }
    catch (_) { state.vinculos = {}; } // Sin permiso para ver colaboradores: no se expone el vínculo.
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
    const [quien, hist, me] = await Promise.all([rpc("admin_permisos_financieros_resumen"),
      client().from("admin_permisos_historial").select("id,created_at,evento,resultado,actor,autorizador,afectado,rol_id,permisos_antes,permisos_despues,motivo,origen").order("id", { ascending: false }).limit(300),
      client().auth.getUser()]);
    const yo = me?.data?.user?.id;
    const nombre = (id) => { const u = state.users.find((x) => x.userId === id); return u ? (u.nombre || u.email) : (id === yo ? "tú" : (id ? "otra persona" : "sistema")); };
    const porPersona = {};
    (quien || []).forEach((q) => { (porPersona[q.email] ||= { nombre: q.nombre || q.email, permisos: [] }).permisos.push(FIN_LABEL(q.permiso)); });
    box.innerHTML = `<p class="rp-mini">Quién tiene permisos financieros (efectivos)</p>
      ${Object.keys(porPersona).length ? Object.entries(porPersona).map(([email, p]) => `<div class="rp-assigned"><span class="rp-person-text"><strong>${esc(p.nombre)}</strong><span>${esc(email)} · ${esc(p.permisos.join(", "))}</span></span></div>`).join("")
        : '<div class="admin-empty">Nadie tiene permisos financieros.</div>'}
      <p class="rp-hint">Se asignan con un rol o una excepción individual, como cualquier permiso. Para separar funciones, quien prepara liquidaciones y quien las valida deben ser personas distintas (el sistema impide validar lo propio).</p>
      ${superadminsFinHtml(quien || [], yo)}
      <div class="rp-log-head"><p class="rp-mini">Historial de cambios en roles y permisos</p><span>Lo más reciente primero</span></div>
      <div class="rp-log" id="rpLog">${historialHtml(hist.data || [], yo)}</div>`;
    const log = $("rpLog");
    log?.addEventListener("click", (e) => {
      if (!e.target.closest("[data-rp-log-more]")) return;
      log.querySelectorAll(".rp-log-day[hidden], .rp-log-item[hidden]").forEach((el, i) => { if (i < 40) el.hidden = false; });
      if (!log.querySelector(".rp-log-item[hidden]")) e.target.closest("[data-rp-log-more]").remove();
    });
  }

  // ---------- Historial legible: agrupa los cambios hechos a la vez y los cuenta en frases ----------
  const PERM_LABEL = (k) => { const c = CATALOG.find((x) => x.key === k); const m = MODULES.find((x) => x.key === c?.module); return c ? `${m?.label || ""} · ${c.label}` : k; };
  const listaPermisos = (x) => Array.isArray(x) ? x : (x && Array.isArray(x.permisos) ? x.permisos : []);
  const ORIGEN = (o) => {
    if (!o || o === "sistema" || o === "service_role" || o === "api_directa") return "";
    if (o.startsWith("migracion:")) return "Actualización del sistema";
    if (o.startsWith("demo:")) return "Ajuste de datos Demo";
    if (o === "rpc:admin_duplicar_rol") return "Duplicar rol";
    if (o.startsWith("rpc:") || o.startsWith("web") || o.startsWith("app")) return "";
    return "";
  };
  function historialHtml(rows, yo) {
    if (!rows.length) return '<div class="admin-empty">Todavía no hay cambios registrados.</div>';
    const persona = (id) => { if (!id) return null; if (id === yo) return "ti"; const u = state.users.find((x) => x.userId === id) || state.superadmins.find((x) => x.userId === id); return u ? (u.nombre || u.email) : "una persona"; };
    const quien = (id) => { if (!id) return "Sistema"; if (id === yo) return "Tú"; const u = state.users.find((x) => x.userId === id) || state.superadmins.find((x) => x.userId === id); return u ? (u.nombre || u.email) : "Otra persona"; };
    const rolNombre = (h) => h.permisos_despues?.name || h.permisos_antes?.name || state.roles.find((r) => r.id === h.rol_id)?.name || "un rol ya eliminado";
    const rolDe = (id) => state.roles.find((r) => r.id === id)?.name || "un rol ya eliminado";
    // 1) Agrupar: mismo segundo + misma persona + mismo origen/motivo = una sola acción.
    const grupos = [];
    for (const h of rows) {
      const k = `${h.created_at.slice(0, 19)}|${h.actor || ""}|${h.origen || ""}|${h.motivo || ""}`;
      const g = grupos[grupos.length - 1];
      if (g && g.k === k) g.rows.push(h); else grupos.push({ k, rows: [h], at: new Date(h.created_at), actor: h.actor, origen: h.origen, motivo: h.motivo });
    }
    // 2) Cada grupo: una frase por rol / persona afectada, con el detalle de permisos.
    const frases = (g) => {
      const out = [];
      const porRol = new Map(); const sueltos = [];
      g.rows.forEach((h) => { if (/^(rol|plantilla)\.(creado|modificado|eliminado|permiso_anadido|permiso_retirado)$/.test(h.evento) && h.rol_id) { if (!porRol.has(h.rol_id)) porRol.set(h.rol_id, []); porRol.get(h.rol_id).push(h); } else sueltos.push(h); });
      for (const hs of porRol.values()) {
        const ev = (e) => hs.find((h) => h.evento.endsWith(e));
        const nombreRol = rolNombre(ev(".creado") || ev(".modificado") || ev(".eliminado") || hs[0]);
        const tipo = hs[0].evento.startsWith("plantilla.") ? "la plantilla" : "el rol";
        const mas = hs.filter((h) => h.evento.endsWith("permiso_anadido")).flatMap((h) => listaPermisos(h.permisos_despues));
        const menos = hs.filter((h) => h.evento.endsWith("permiso_retirado")).flatMap((h) => listaPermisos(h.permisos_antes));
        let t;
        if (ev(".creado")) t = `Creó ${tipo} «${nombreRol}»${mas.length ? ` con ${plural(mas.length, "permiso", "permisos")}` : ""}`;
        else if (ev(".eliminado")) t = `Eliminó ${tipo} «${nombreRol}»`;
        else if (ev(".modificado")) {
          const a = ev(".modificado").permisos_antes || {}; const d = ev(".modificado").permisos_despues || {}; const partes = [];
          if (a.name !== d.name) partes.push(`renombró «${a.name}» a «${d.name}»`);
          if ((a.description || "") !== (d.description || "")) partes.push(partes.length ? "cambió su descripción" : `cambió la descripción de «${d.name}»`);
          if (Boolean(a.view_only) !== Boolean(d.view_only)) partes.push(partes.length ? (d.view_only ? "lo marcó como solo lectura" : "le quitó solo lectura") : (d.view_only ? `marcó «${d.name}» como solo lectura` : `quitó solo lectura a «${d.name}»`));
          t = partes.length ? partes.join(partes.length > 2 ? ", " : " y ").replace(/, ([^,]*)$/, " y $1") : `Actualizó ${tipo} «${d.name || nombreRol}»`;
          t = t.charAt(0).toUpperCase() + t.slice(1);
          if (mas.length || menos.length) t += `; ajustó sus permisos`;
        } else t = `Cambió los permisos de «${nombreRol}»`;
        out.push({ t, mas: ev(".eliminado") ? [] : mas, menos: ev(".eliminado") || ev(".creado") ? [] : menos });
      }
      sueltos.forEach((h) => {
        const p = persona(h.afectado) || "alguien"; const perms = listaPermisos(h.permisos_despues).length ? listaPermisos(h.permisos_despues) : listaPermisos(h.permisos_antes);
        const permTxt = perms.length ? `: ${perms.map(PERM_LABEL).join(", ")}` : "";
        let t;
        switch (h.evento) {
          case "rol.asignado": t = `Asignó el rol «${rolDe(h.permisos_despues?.rol || h.rol_id)}» a ${p}`; break;
          case "rol.cambiado": t = `Cambió el rol de ${p}: de «${rolDe(h.permisos_antes?.rol)}» a «${rolDe(h.permisos_despues?.rol)}»`; break;
          case "rol.quitado": t = `Quitó el rol «${rolDe(h.permisos_antes?.rol || h.rol_id)}» a ${p}`; break;
          case "excepcion.insert": case "excepcion.update": {
            const [k, v] = Object.entries(h.permisos_despues || {})[0] || []; t = `Excepción para ${p}: ${v ? "permitir" : "denegar"} «${PERM_LABEL(k)}»`; break; }
          case "excepcion.delete": { const [k] = Object.keys(h.permisos_antes || {}); t = `Quitó la excepción de ${p} sobre «${PERM_LABEL(k)}»`; break; }
          case "usuario.alta": t = `Dio de alta a ${p} en el panel`; break;
          case "usuario.baja": t = `Dio de baja a ${p} del panel`; break;
          case "financiero.solicitado": t = `Solicitud de permiso financiero para ${p}${permTxt}`; break;
          case "financiero.aprobado": t = `Aprobó el permiso financiero de ${p}${permTxt}`; break;
          case "financiero.rechazado": t = `Rechazó el permiso financiero de ${p}${permTxt}`; break;
          case "financiero.cancelado": t = `Canceló la solicitud financiera de ${p}${permTxt}`; break;
          case "financiero.concedido": t = `Concedió a ${p} el permiso financiero${permTxt}`; break;
          case "financiero.revocado": t = `Retiró a ${p} el permiso financiero${permTxt}`; break;
          default: t = `${EVENTO_HIST[h.evento] || "Cambio de permisos"}${h.afectado ? ` · ${p}` : ""}`;
        }
        out.push({ t, mas: [], menos: [], rechazado: h.resultado === "rechazado" });
      });
      return out;
    };
    const dia = (d) => { const hoy = new Date(); const ay = new Date(); ay.setDate(hoy.getDate() - 1);
      const mismo = (a, b) => a.toDateString() === b.toDateString();
      return mismo(d, hoy) ? "Hoy" : mismo(d, ay) ? "Ayer" : d.toLocaleDateString("es-DO", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); };
    const hora = (d) => d.toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" });
    const VISIBLES = 12; let n = 0; let ultimoDia = ""; let html = "";
    for (const g of grupos) {
      const fs = frases(g); if (!fs.length) continue;
      const oculto = n >= VISIBLES ? " hidden" : ""; const d = dia(g.at);
      if (d !== ultimoDia) { html += `<p class="rp-log-day"${oculto}>${esc(d.charAt(0).toUpperCase() + d.slice(1))}</p>`; ultimoDia = d; }
      const visibles = fs.slice(0, 4); const resto = fs.length - visibles.length;
      const orden = (a, b) => PERM_LABEL(a).localeCompare(PERM_LABEL(b), "es"); const mas = fs.flatMap((f) => f.mas).sort(orden); const menos = fs.flatMap((f) => f.menos).sort(orden);
      const origen = ORIGEN(g.origen); const motivo = g.motivo && !/^Asignación de rol desde/.test(g.motivo) ? g.motivo : "";
      html += `<div class="rp-log-item"${oculto}>
        <span class="rp-log-dot${fs.some((f) => f.rechazado) ? " is-rejected" : ""}"></span>
        <div class="rp-log-body">
          ${visibles.map((f) => `<p class="rp-log-title">${esc(f.t)}${f.rechazado ? ' <span class="rp-log-badge">Rechazado</span>' : ""}</p>`).join("")}${resto > 0 ? `<p class="rp-log-title is-more">y ${plural(resto, "cambio más", "cambios más")}</p>` : ""}
          <p class="rp-log-meta">${esc(quien(g.actor))} · ${esc(hora(g.at))}${origen ? ` · ${esc(origen)}` : ""}${motivo ? ` · «${esc(motivo)}»` : ""}</p>
          ${mas.length || menos.length ? `<details class="rp-log-perms"><summary>${[mas.length ? `+${mas.length} añadido${mas.length === 1 ? "" : "s"}` : "", menos.length ? `−${menos.length} retirado${menos.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}</summary>
            <ul>${mas.map((k) => `<li class="is-add">${esc(PERM_LABEL(k))}</li>`).join("")}${menos.map((k) => `<li class="is-del">${esc(PERM_LABEL(k))}</li>`).join("")}</ul></details>` : ""}
        </div></div>`;
      n += 1;
    }
    if (n > VISIBLES) html += '<button type="button" class="rp-log-more" data-rp-log-more>Ver cambios anteriores</button>';
    return html;
  }

  // RC8.1: permisos financieros explícitos de OTRAS superadministradoras (nunca de una misma). Ser Super Admin no concede ninguno.
  function superadminsFinHtml(quien, yo) {
    const otras = state.superadmins.filter((u) => u.userId !== yo);
    if (!otras.length) return '<p class="rp-hint">Superadministradoras: ser Super Admin no concede permisos financieros. Si una superadministradora debe operar dinero, se lo concede otra superadministradora; con una sola, no es posible.</p>';
    return `<p class="rp-mini" style="margin-top:14px">Superadministradoras · permisos financieros explícitos</p>
      <p class="rp-hint">Ser Super Admin no concede ningún permiso financiero. Aquí otra superadministradora los concede o retira, uno a uno; nadie se los concede a sí misma y la doble validación se mantiene (quien prepara nunca valida).</p>
      ${otras.map((u) => { const tiene = new Set(quien.filter((q) => q.user_id === u.userId).map((q) => q.permiso)); return `<div class="rp-module" data-rp-safin="${esc(u.userId)}">
        <h4>${esc(u.nombre || u.email)} <small>${esc(u.email)}</small></h4>
        ${[...FIN].map((k) => `<label class="rp-toggle is-fin"><input type="checkbox" value="${esc(k)}" ${tiene.has(k) ? "checked" : ""}><span class="rp-toggle-copy"><strong>${esc(FIN_LABEL(k))}</strong><small>${esc(PERMISSION_DESCRIPTIONS[k] || "")}</small></span></label>`).join("")}
        <label class="rp-hint">Motivo (queda en el historial)<input type="text" class="rp-input" data-rp-safin-motivo maxlength="300" placeholder="Designación del propietario"></label>
        <button type="button" class="btn" style="margin-top:8px" data-rp-safin-save="${esc(u.userId)}">Guardar permisos financieros</button>
      </div>`; }).join("")}`;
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
        if (esColab(u.userId)) return `<div class="rp-person is-locked" aria-disabled="true">
          <span class="rp-avatar">${esc((u.nombre || u.email).charAt(0).toUpperCase())}</span>
          <span class="rp-person-text"><strong>${esc(u.nombre || "Sin nombre")}</strong><span>${esc(u.email)}</span><em>Colaborador · ${esc(state.vinculos[u.userId]?.nombre || "Tienda Solidaria")}: su acceso se gestiona desde su ficha</em></span>
          <i class="fa-solid fa-lock rp-check" aria-hidden="true"></i></div>`;
        return `<button type="button" class="rp-person${on ? " is-on" : ""}" data-rp-pick="${esc(u.userId)}" aria-pressed="${on}">
          <span class="rp-avatar">${esc((u.nombre || u.email).charAt(0).toUpperCase())}</span>
          <span class="rp-person-text"><strong>${esc(u.nombre || "Sin nombre")}</strong><span>${esc(u.email)}</span><em>${r ? `Rol actual: ${esc(r.name)}` : "Sin rol"}</em></span>
          <i class="fa-${on ? "solid fa-circle-check" : "regular fa-circle"} rp-check" aria-hidden="true"></i></button>`;
      }).join("");
    $("rpChips").innerHTML = picked.map((u) => `<button type="button" class="rp-chip" data-rp-pick="${esc(u.userId)}">${esc(u.nombre || u.email)} <i class="fa-solid fa-xmark"></i></button>`).join("");
    const btn = $("rpAssignBtn");
    btn.disabled = !picked.length;
    btn.innerHTML = `<i class="fa-solid fa-shield-halved"></i> ${picked.length ? `Asignar rol a ${plural(picked.length, "persona", "personas")}` : "Selecciona personas para asignar"}`;

    const equipo = withRole.filter((u) => !esColab(u.userId));
    const colabs = withRole.filter((u) => esColab(u.userId));
    const persona = (u, extra) => `<span class="rp-avatar">${esc((u.nombre || u.email).charAt(0).toUpperCase())}</span>
        <span class="rp-person-text"><strong>${esc(u.nombre || "Sin nombre")}</strong><span class="rp-email">${esc(u.email)}</span>${extra || ""}</span>`;
    $("rpWithRoleCount").textContent = equipo.length;
    $("rpWithRole").innerHTML = equipo.length ? equipo.map((u) => {
      const r = roleOf(u.userId);
      return `<div class="rp-assigned">
        ${persona(u)}
        <span class="rp-role-badges"><span class="rp-role-pill${r.view_only ? " is-read" : ""}">${esc(r.name)}</span>${state.overrideCounts[u.userId] ? `<span class="rp-exception-badge">Excepción (${state.overrideCounts[u.userId]})</span>` : ""}</span>
        <span class="rp-actions">
          <button type="button" data-rp-change="${esc(u.userId)}"><i class="fa-solid fa-right-left"></i> Cambiar rol</button>
          <button type="button" data-rp-overrides="${esc(u.userId)}"><i class="fa-solid fa-sliders"></i> Excepciones${state.overrideCounts[u.userId] ? ` (${state.overrideCounts[u.userId]})` : ""}</button>
          <button type="button" class="danger" data-rp-remove="${esc(u.userId)}"><i class="fa-regular fa-circle-xmark"></i> Quitar</button>
        </span></div>`;
    }).join("") : '<div class="admin-empty">Todavía nadie del equipo tiene un rol asignado.</div>';

    // Colaboradores agrupados por tienda: su único rol es el del portal y se gestiona desde la ficha (suspender/reactivar).
    const tiendas = {};
    colabs.forEach((u) => { const v = state.vinculos[u.userId]; const k = v?.vendedor_id || "sin-ficha"; (tiendas[k] ||= { v, personas: [] }).personas.push(u); });
    const grupos = Object.values(tiendas).sort((a, b) => (a.v?.nombre || "~").localeCompare(b.v?.nombre || "~", "es"));
    const caja = $("rpColabs");
    if (caja) {
      $("rpColabsCount").textContent = grupos.length;
      caja.innerHTML = grupos.length ? grupos.map(({ v, personas }) => `<div class="rp-store">
        <div class="rp-store-head"><span class="rp-role-icon"><i class="fa-solid fa-store"></i></span>
          <span class="rp-person-text"><strong>${esc(v?.nombre || "Sin ficha vinculada")}</strong><span>${v?.codigo ? `${esc(v.codigo)} · ` : ""}${plural(personas.length, "cuenta", "cuentas")} · rol Colaborador · Tienda Solidaria</span></span>
          ${v ? `<a class="rp-store-link" href="tienda-admin.html?vendedor=${encodeURIComponent(v.vendedor_id)}">Ver ficha <i class="fa-solid fa-chevron-right"></i></a>` : ""}</div>
        ${personas.map((u) => `<div class="rp-assigned is-colab">${persona(u)}</div>`).join("")}
      </div>`).join("") + '<p class="rp-hint">Cada colaborador solo accede a Mi Tienda Solidaria con sus propios datos. No admite otro rol ni excepciones; su acceso se suspende o reactiva desde su ficha.</p>'
        : '<div class="admin-empty">Ningún colaborador tiene todavía una cuenta vinculada.</div>';
    }

    $("rpRoles").innerHTML = state.roles.map((r) => {
      const assigned = state.assignments.filter((a) => a.role_id === r.id);
      const n = assigned.length; const p = (state.perms[r.id] || []).length;
      const exceptions = assigned.reduce((sum, assignment) => sum + (state.overrideCounts[assignment.user_id] || 0), 0);
      return `<button type="button" class="rp-role-row" data-rp-role="${esc(r.id)}">
        <span class="rp-role-icon"><i class="fa-solid ${r.view_only ? "fa-eye" : "fa-shield-halved"}"></i></span>
        <span class="rp-person-text"><strong>${esc(r.name)}</strong>${r.description ? `<span class="rp-role-desc">${esc(r.description)}</span>` : ""}<span>${plural(n, "persona", "personas")} · ${p ? plural(p, "permiso", "permisos") : "sin configurar"}${r.view_only ? " · solo lectura" : ""}</span></span>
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
        if (FIN.has(key)) return `<label class="rp-toggle is-fin"><span class="rp-toggle-copy"><strong>${esc(label)} <em>Financiero</em></strong><small>${esc(PERMISSION_DESCRIPTIONS[key] || "")} Solo para cuentas que no son Super Admin; nadie puede asignárselo a sí mismo.</small></span><input type="checkbox" data-rp-perm="${key}" aria-label="${esc(label)}" ${value.includes(key) ? "checked" : ""}></label>`;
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
        <div class="rp-card">${state.roles.filter((r) => r.id !== COLAB_ROLE).map((r) => `<label class="rp-radio"><input type="radio" name="rpRole" value="${esc(r.id)}" ${role?.id === r.id ? "checked" : ""}>
          <span class="rp-person-text"><strong>${esc(r.name)}</strong>${r.description ? `<span class="rp-role-desc">${esc(r.description)}</span>` : ""}<span>${(state.perms[r.id] || []).length ? plural((state.perms[r.id] || []).length, "permiso", "permisos") : "Sin permisos: configúralo antes de asignarlo"}${r.view_only ? " · solo lectura" : ""}</span></span></label>`).join("")}</div>
        ${role ? `<p class="rp-mini" style="margin-top:16px">Permisos de ${esc(role.name)}</p><p class="rp-hint">Los cambios se aplican a todas las personas con el rol ${esc(role.name)}.</p><div id="rpEditor">${editorHtml(Boolean(role.view_only), value)}</div>` : '<p class="rp-hint">Elige un rol para ver y ajustar sus permisos.</p>'}`;
    };
    openSheet("", async () => {
      if (!role) return toast("error", "Elige un rol", "Selecciona el rol que quieres asignar.");
      const next = readEditor($("rpSheetBody"));
      if (!next.length && !window.confirm(`«${role.name}» no tiene ningún permiso: estas personas no verán ningún módulo. ¿Asignarlo igualmente?`)) return;
      if (!confirmSensitive(role, next)) return;
      const before = state.perms[role.id] || [];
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

  function openRole(roleId) {
    const role = roleId ? state.roles.find((r) => r.id === roleId) : null;

    const initial = JSON.stringify({ name: role?.name || "", description: role?.description || "", permissions: [...(role ? state.perms[role.id] || [] : [])].sort() });
    openSheet(`<p class="rp-mini">Nombre</p><input class="rp-input" id="rpRoleName" maxlength="80" value="${esc(role?.name || "")}" placeholder="Ej. Coordinadora Europa">
      <p class="rp-mini" style="margin-top:12px">Descripción</p><textarea class="rp-input" id="rpRoleDesc" maxlength="300" rows="3" placeholder="Qué hace quien tenga este rol (se muestra al asignarlo)">${esc(role?.description || "")}</textarea>${role && role.id !== COLAB_ROLE ? `<button type="button" class="rp-duplicate" data-rp-duplicate="${esc(role.id)}"><i class="fa-regular fa-copy"></i> Duplicar rol</button>
      <p class="rp-hint" style="text-align:center">Crea un rol nuevo con estos permisos, sin personas, para ajustarlo sin tocar este.</p>` : ""}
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

  // Duplicar: copia el rol guardado en «Nombre (copia)» (sin personas) y abre la copia para ajustarla.
  function nombreCopia(base) {
    const usados = new Set(state.roles.map((r) => r.name.toLocaleLowerCase("es")));
    let n = `${base} (copia)`; let i = 2;
    while (usados.has(n.toLocaleLowerCase("es"))) n = `${base} (copia ${i++})`;
    return n.slice(0, 80);
  }
  async function duplicateRole(roleId) {
    const role = state.roles.find((r) => r.id === roleId); if (!role) return;
    const nombre = nombreCopia(role.name);
    if (!window.confirm(`Se crea «${nombre}» con los permisos guardados de «${role.name}» y sin personas asignadas. Después podrás cambiarle el nombre y ajustar sus permisos.`)) return;
    try {
      const id = await rpc("admin_duplicar_rol", { p_role_id: role.id, p_nombre: nombre });
      closeSheet(); await refresh(); openRole(id);
      toast("success", "Rol duplicado", `${nombre}: cámbiale el nombre y ajusta sus permisos.`);
    } catch (err) { toast("error", "No se pudo duplicar", err.message); }
  }

  async function openOverrides(userId) {
    const u = userById(userId); const role = roleOf(userId);
    if (!u || !role) return;
    const { data, error } = await client().from("admin_user_permission_overrides").select("permission_key,allowed").eq("user_id", userId);
    if (error) return toast("error", "No se pudieron leer las excepciones", error.message);
    const state2 = Object.fromEntries(CATALOG.map((p) => [p.key, null]));
    (data || []).forEach((row) => { state2[row.permission_key] = row.allowed; });
    const inherited = state.perms[role.id] || [];
    const initialOverrides = JSON.stringify(state2);
    const draw = () => {
      $("rpSheetBody").innerHTML = `<div class="rp-person-text"><strong>${esc(u.nombre || "Sin nombre")}</strong><span>${esc(u.email)} · ${esc(role.name)}</span></div>
        <p class="rp-hint" style="margin-top:10px">Toca un permiso para cambiarlo solo para esta persona: Heredar (lo que diga su rol) → Permitir → Denegar.${role.view_only ? " Su rol es de solo lectura: solo puedes ajustar qué puede ver." : ""}</p>
        ${MODULES.map((m) => `<div class="rp-module"><h4>${esc(m.label)}</h4>${m.perms.filter(([a]) => !role.view_only || a === "view").map(([a, label]) => {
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
      const safin = e.target.closest("[data-rp-safin-save]");
      if (safin) {
        const box = safin.closest("[data-rp-safin]"); const u = state.superadmins.find((x) => x.userId === safin.dataset.rpSafinSave);
        const claves = Object.fromEntries([...box.querySelectorAll("input[type=checkbox]:checked")].map((i) => [i.value, true]));
        const motivo = (box.querySelector("[data-rp-safin-motivo]")?.value || "").trim();
        if (motivo.length < 5) return toast("error", "Indica el motivo", "El motivo queda en el historial de permisos (mínimo 5 caracteres).");
        safin.disabled = true;
        try { await rpc("admin_guardar_excepciones", { p_user_id: safin.dataset.rpSafinSave, p_overrides: claves, p_motivo: motivo }); await refresh(); toast("success", "Permisos financieros guardados", u?.nombre || u?.email || ""); }
        catch (err) { toast("error", "No se pudieron guardar", err.message); }
        finally { safin.disabled = false; }
        return;
      }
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
      const dup = e.target.closest("[data-rp-duplicate]"); if (dup) { void duplicateRole(dup.dataset.rpDuplicate); return; }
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
