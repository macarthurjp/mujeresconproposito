/* Tienda Solidaria · administración (artículos, órdenes, finanzas y configuración).
 * Esta pantalla solo adapta lo que se ve: cada regla y permiso lo valida la base de datos. */
(function () {
  "use strict";
  const S = window.McpSupabase;
  const T = window.McpTienda;
  const el = T.el;
  const $ = (id) => document.getElementById(id);
  const client = () => S.getSupabaseBrowserClient();

  const state = { superAdmin: false, perms: new Set(), tab: "", config: null, categorias: [], articulos: [], busy: false };
  const can = (module, action) => state.superAdmin || state.perms.has(`${module}.${action}`);
  const money = (n) => T.money(n, state.config || {});
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "—");

  function toast(message) { const n = $("toast"); n.textContent = message; n.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { n.hidden = true; }, 3200); }
  const fail = (e) => toast((e && e.message) || "No se pudo completar la acción.");
  async function run(fn) { // evita dobles clics y muestra los errores de la base de datos tal cual
    if (state.busy) return; state.busy = true;
    try { return await fn(); } catch (e) { fail(e); } finally { state.busy = false; }
  }
  async function must(promise) { const { data, error } = await promise; if (error) throw new Error(error.message); return data; }

  // ---------- diálogos ----------
  function openModal(title, content, { wide } = {}) {
    const root = $("modalRoot");
    const close = () => { overlay.remove(); if (!root.children.length) document.body.style.overflow = ""; };
    const overlay = el("div", { class: "t-overlay", onclick: (e) => { if (e.target === overlay) close(); } }, [
      el("div", { class: `t-sheet${wide ? " ta-sheet" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title }, [
        el("button", { class: "t-close", type: "button", "aria-label": "Cerrar", text: "×", onclick: close }),
        el("h2", { class: "ta-h", style: "margin-top:0", text: title }), content]),
    ]);
    root.appendChild(overlay); document.body.style.overflow = "hidden";
    return { close, overlay };
  }
  /** Confirmación de acciones sensibles, con campos opcionales. Devuelve null si se cancela. */
  function ask({ title, text, confirmLabel, danger, fields = [] }) {
    return new Promise((resolve) => {
      const inputs = fields.map((f) => {
        const input = f.type === "textarea" ? el("textarea", { rows: "3", maxlength: f.max || 300 }) : el("input", { type: f.type || "text", maxlength: f.max || 300, value: f.value || "" });
        if (f.type === "checkbox") { input.checked = !!f.checked; return { f, input, node: el("label", { class: "ta-check" }, [input, f.label]) }; }
        return { f, input, node: el("label", { class: "ta-field" }, [f.label, input]) };
      });
      const err = el("p", { class: "t-error", hidden: true, role: "alert" });
      const ok = el("button", { class: `ta-btn${danger ? " danger" : ""}`, type: "button", text: confirmLabel || "Confirmar" });
      const cancel = el("button", { class: "ta-btn ghost", type: "button", text: "Cancelar" });
      const m = openModal(title, el("div", { class: "t-form" }, [text ? el("p", { class: "muted", text }) : null, ...inputs.map((i) => i.node), err, el("div", { class: "ta-dialog-actions" }, [cancel, ok])]));
      cancel.addEventListener("click", () => { m.close(); resolve(null); });
      ok.addEventListener("click", () => {
        const values = {}; let bad = "";
        inputs.forEach(({ f, input }) => { const v = f.type === "checkbox" ? input.checked : input.value.trim(); if (f.required && !v) bad = `${f.label}: campo obligatorio.`; values[f.key] = v; });
        if (bad) { err.textContent = bad; err.hidden = false; return; }
        m.close(); resolve(values);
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
    state.superAdmin = !!role.is_super_admin;
    state.perms = new Set();
    if (!state.superAdmin) { (await must(client().rpc("admin_current_module_permissions"))).filter((r) => r.allowed).forEach((r) => state.perms.add(r.permission_key)); }
    return true;
  }
  function tabsAllowed() {
    return [
      can("store_articles", "view") && ["articulos", "Artículos"],
      can("store_orders", "view") && ["ordenes", "Órdenes"],
      (can("store_finance", "view") || can("store_finance", "contributions")) && ["finanzas", "Aportes y reportes"],
      (can("store_settings", "params") || can("store_settings", "recipients")) && ["config", "Configuración"],
    ].filter(Boolean);
  }
  async function loadShared() {
    state.config = (await must(client().from("tienda_config").select("*").maybeSingle())) || {};
    state.categorias = (await must(client().from("tienda_categorias").select("*").order("orden").order("nombre"))) || [];
  }
  function showTabs() {
    const tabs = tabsAllowed();
    const nav = $("tabs"); nav.replaceChildren();
    tabs.forEach(([key, label]) => nav.appendChild(el("button", { class: "ta-tab", type: "button", role: "tab", "aria-selected": String(state.tab === key), text: label, onclick: () => selectTab(key) })));
  }
  function selectTab(key) { state.tab = key; showTabs(); const render = { articulos: renderArticulos, ordenes: renderOrdenes, finanzas: renderFinanzas, config: renderConfig }[key]; $("panel").replaceChildren(el("p", { class: "muted", text: "Cargando…" })); Promise.resolve().then(render).catch(fail); }

  // ---------- campos reutilizables ----------
  function field(label, input, hint) { return el("label", { class: "ta-field" }, [label, input, hint ? el("span", { class: "muted", style: "font-weight:400", text: hint }) : null]); }
  function pill(text, cls) { return el("span", { class: `pill ${cls || ""}`, text }); }
  const ESTADO_ART = { borrador: ["Borrador", "warn"], publicado: ["Publicado", "ok"], agotado: ["Agotado", "bad"], desactivado: ["Desactivado", ""] };
  const ESTADO_ORD = { recibida: ["Recibida", "info"], en_proceso: ["En proceso", "warn"], completada: ["Completada", "ok"], entregada: ["Entregada", "ok"], cancelada: ["Cancelada", "bad"], expirada: ["Expirada", "bad"] };
  const ESTADO_PAGO = { pendiente: ["Pago pendiente", "warn"], pagado: ["Pagado", "ok"], reembolsado: ["Reembolsado", "bad"] };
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
          el("div", {}, [el("h3", { text: a.nombre }), el("small", { text: `${a.sku} · ${money(a.precio)} · aporte ${Number(a.aporte_pct)}%` }),
            el("small", { text: `Existencias ${stock}${reserved ? ` (${reserved} reservadas)` : ""} · ${imgs.length} ${imgs.length === 1 ? "imagen" : "imágenes"}` }), badge(ESTADO_ART, a.estado)]),
          el("div", { class: "acts" }, acts),
        ]));
      });
    };
    q.addEventListener("input", draw); est.addEventListener("change", draw);
    $("panel").replaceChildren(el("div", { class: "ta-bar" }, [q, est, can("store_articles", "create") ? el("button", { class: "ta-btn", type: "button", text: "Nuevo artículo", onclick: () => openArticleEditor(null) }) : null]), list);
    draw();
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
    };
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
      field("Descripción", f.descripcion), field("Categoría", f.categoria),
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
      try { await persistArticle(a, isNew, f, model); dlg.close(); toast(isNew ? "Artículo creado" : "Cambios guardados"); await renderArticulos(); }
      catch (e) { err.textContent = e.message; err.hidden = false; save.disabled = false; save.textContent = isNew ? "Crear artículo" : "Guardar cambios"; }
    }));
  }

  function validateArticle(f, model) {
    const p = []; const num = (v) => (v === "" ? NaN : Number(v));
    if (!f.nombre.value.trim()) p.push("El nombre es obligatorio.");
    if (!f.descripcion.value.trim()) p.push("La descripción es obligatoria.");
    if (!f.sku.value.trim()) p.push("El SKU es obligatorio.");
    if (!f.categoria.value) p.push("Elige una categoría.");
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
      precio: Number(f.precio.value), descuento_pct: Number(f.descuento.value), itbis_pct: Number(f.itbis.value), aporte_pct: Number(f.aporte.value), usa_variantes: model.usa };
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
    const q = el("input", { type: "search", class: "grow", placeholder: "Buscar por número, nombre o teléfono…", "aria-label": "Buscar órdenes" });
    const est = el("select", { "aria-label": "Estado" }, [el("option", { value: "", text: "Todos los estados" }), ...Object.entries(ESTADO_ORD).map(([k, [t]]) => el("option", { value: k, text: t }))]);
    const pago = el("select", { "aria-label": "Pago" }, [el("option", { value: "", text: "Todos los pagos" }), ...Object.entries(ESTADO_PAGO).map(([k, [t]]) => el("option", { value: k, text: t }))]);
    const desde = el("input", { type: "date", "aria-label": "Desde" }), hasta = el("input", { type: "date", "aria-label": "Hasta" });
    const list = el("div", { class: "ta-list" });
    const load = async () => {
      let query = client().from("tienda_ordenes").select("id,numero,nombre,apellido,telefono,whatsapp,email,estado,estado_pago,total,aporte_total,created_at,reserva_vence_at,expirada_at,tienda_orden_lineas(nombre,cantidad)").order("created_at", { ascending: false }).limit(200);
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
        el("div", {}, [el("h3", { text: o.numero }), el("small", { text: `${o.nombre} ${o.apellido} · ${o.telefono}${o.whatsapp ? " · WhatsApp" : ""}${o.email ? ` · ${o.email}` : ""}` }), el("small", { text: (o.tienda_orden_lineas || []).map((l) => `${l.cantidad}× ${l.nombre}`).join(", ") }), el("small", { text: `${fmtDate(o.created_at)} · ${money(o.total)} · aporte ${money(o.aporte_total)}` }),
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
    $("panel").replaceChildren(resumen, el("div", { class: "ta-bar" }, [q, est, pago, field("Desde", desde), field("Hasta", hasta)]), list);
    await loadAll();
  }

  const digits = (s) => String(s || "").replace(/\D/g, "");

  async function openOrder(id, onChange) {
    const o = await must(client().rpc("tienda_orden_admin", { p_orden: id }));
    const notifs = await must(client().from("tienda_notificaciones").select("*").eq("orden_id", id).order("created_at"));
    const c = o.comprador || {};
    const lines = el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, ["Artículo", "Cant.", "P. unit.", "Desc.", "ITBIS", "Total", "Aporte"].map((h) => el("th", { text: h })))]),
      el("tbody", {}, (o.lineas || []).map((l) => el("tr", {}, [
        el("td", { text: `${l.nombre}${l.talla ? ` · ${l.talla}` : ""}${l.color ? ` · ${l.color}` : ""}` }), el("td", { text: String(l.cantidad) }), el("td", { text: money(l.precio_unitario) }),
        el("td", { text: money(l.descuento) }), el("td", { text: money(l.itbis) }), el("td", { text: money(l.total) }), el("td", { text: money(l.aporte) })])))]);
    const waUrl = c.whatsapp ? T.whatsappUrl(c.nombre, o.numero, c.telefono) : null;
    const contact = el("div", { class: "ta-contact" }, [
      el("p", {}, [`${c.nombre} ${c.apellido} · ${c.telefono}`, c.whatsapp ? " · tiene WhatsApp" : ""]),
      c.email ? el("p", {}, [el("a", { href: `mailto:${c.email}?subject=${encodeURIComponent(`Tu orden ${o.numero}`)}`, text: c.email })]) : el("p", { class: "muted", text: "No indicó correo." }),
      waUrl ? el("a", { class: "ta-btn small", href: waUrl, target: "_blank", rel: "noopener noreferrer", text: "Contactar por WhatsApp" }) : (c.whatsapp ? el("p", { class: "muted", text: "El teléfono no tiene un formato válido para WhatsApp." }) : null)]);
    const sums = el("p", { class: "muted", text: `Subtotal ${money(o.subtotal)} · Descuentos ${money(o.descuento_total)} · ITBIS ${money(o.itbis_total)} · Total ${money(o.total)} · Aporte ${money(o.aporte_total)}` });
    const actions = el("div", { class: "ta-dialog-actions", style: "flex-wrap:wrap" });
    let dlg;
    // F-RC4-2: el aviso sale cuando la lista ya está recargada; antes, un clic durante la recarga se descartaba sin respuesta.
    const after = async () => { dlg.close(); await onChange(); toast("Orden actualizada"); };
    const reservaViva = o.estado_pago === "pendiente" && ["recibida", "en_proceso"].includes(o.estado);
    const act = (label, fn, cls) => actions.appendChild(el("button", { class: `ta-btn small ${cls || "soft"}`, type: "button", text: label, onclick: () => run(async () => { const done = await fn(); if (done !== false) await after(); }) }));
    const call = (fn, args) => must(client().rpc(fn, args));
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
    if (can("store_orders", "cancel") && can("store_orders", "confirm_payment") && o.estado_pago === "pagado") act("Reembolsar", async () => {
      const r = await ask({ title: "Reembolsar orden", text: "La orden queda cancelada y reembolsada. Si su aporte ya se entregó, se registra un ajuste negativo.", confirmLabel: "Reembolsar", danger: true,
        fields: [{ key: "nota", label: "Nota del reembolso", type: "textarea", required: true }, { key: "reponer", type: "checkbox", label: "Devolver los artículos al inventario" }] });
      if (!r) return false; await call("tienda_reembolsar_orden", { p_orden: id, p_nota: r.nota, p_reponer_inventario: !!r.reponer });
    }, "danger");
    if (can("store_orders", "status") && reservaViva && o.reserva_vence_at && new Date(o.reserva_vence_at) > new Date()) act("Prorrogar reserva", async () => {
      const nueva = (h) => fmtDate(new Date(new Date(o.reserva_vence_at).getTime() + h * 3600000).toISOString());
      const r = await ask({ title: "Prorrogar reserva", text: `Orden ${o.numero} · creada ${fmtDate(o.fecha)} · vence ${fmtDate(o.reserva_vence_at)} (restan ${restante(o.reserva_vence_at)}). La prórroga se suma al vencimiento actual (24 h → nuevo vencimiento ${nueva(24)}).`, confirmLabel: "Prorrogar",
        fields: [{ key: "horas", label: "Horas a añadir (1 a 720)", type: "number", required: true, value: "24" }, { key: "motivo", label: "Motivo de la prórroga", type: "textarea", required: true }] });
      if (!r) return false; await call("tienda_prorrogar_reserva", { p_orden: id, p_horas: Number(r.horas), p_motivo: r.motivo });
    });
    act("Descargar PDF", async () => { await T.downloadOrderPdf(o, state.config, { interno: true }); return false; }, "ghost");

    const nBox = el("div", {}, [el("h3", { text: "Notificaciones" }), notifs.length ? el("ul", { class: "muted" }, notifs.map((n) => el("li", { text: `${n.tipo === "comprador" ? "Comprador" : "Administración"} · ${n.destinatario} · ${{ pendiente: "pendiente", enviando: "enviando", enviada: "aceptada por Brevo", fallida: "fallida" }[n.estado]}${n.ultimo_error ? ` (${n.ultimo_error})` : ""}` }))) : el("p", { class: "muted", text: "Sin notificaciones registradas." }),
      // DR-30: «aceptada» no es «entregada». La entrega se confirma en los registros de Brevo (procedimiento operativo).
      notifs.some((n) => n.estado === "enviada") ? el("p", { class: "muted", text: "«Aceptada por Brevo» no confirma la entrega: compruébala en los registros de Brevo (Transactional → Logs)." }) : null]);
    if (can("store_orders", "status") && notifs.some((n) => n.estado !== "enviada")) {
      nBox.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Reintentar envío", onclick: () => run(async () => {
        await must(client().rpc("tienda_reintentar_notificaciones", { p_orden: id }));
        const { data: s } = await client().auth.getSession();
        const res = await fetch(`${S.SUPABASE_URL}/functions/v1/send-store-notifications`, { method: "POST", headers: { "Content-Type": "application/json", apikey: S.SUPABASE_ANON_KEY, Authorization: `Bearer ${s.session.access_token}` }, body: JSON.stringify({ orden_id: id }) });
        if (!res.ok) throw new Error("No se pudo reenviar. Verifica la configuración de correo.");
        dlg.close(); await openOrder(id, onChange); toast("Reintento solicitado");
      }) }));
    }
    const reservaBox = (reservaViva && o.reserva_vence_at) || o.estado === "expirada" || (o.prorrogas || []).length ? el("div", { class: "ta-contact" }, [
      el("h3", { text: "Reserva de inventario" }),
      reservaViva && o.reserva_vence_at ? el("p", { text: `Creada ${fmtDate(o.fecha)} · vence ${fmtDate(o.reserva_vence_at)} · tiempo restante: ${restante(o.reserva_vence_at)}` }) : null,
      o.estado === "expirada" ? el("p", { text: `La reserva expiró el ${fmtDate(o.expirada_at)} y el inventario fue liberado. Si el comprador sigue interesado, debe generar una orden nueva.` }) : null,
      ...(o.prorrogas || []).map((p) => el("p", { class: "muted", text: `Prórroga ${fmtDate(p.fecha)}: ${fmtDate(p.anterior)} → ${fmtDate(p.nueva)} · ${p.motivo}` }))]) : null;
    dlg = openModal(`Orden ${o.numero}`, el("div", {}, [el("p", {}, [badge(ESTADO_ORD, o.estado), " ", badge(ESTADO_PAGO, o.estado_pago), ` · ${fmtDate(o.fecha)}`]), contact, reservaBox,
      o.observaciones ? el("p", { class: "muted", text: `Observaciones: ${o.observaciones}` }) : null, el("div", { style: "overflow-x:auto" }, [lines]), sums, actions, nBox]), { wide: true });
  }

  // ====================================================================================
  // FINANZAS
  // ====================================================================================
  const finState = { desde: "", hasta: "", estado: "", pago: "", categoria: "" };
  function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("No se pudo cargar la librería de Excel.")); document.head.appendChild(s); }); }

  async function renderFinanzas() {
    const panel = $("panel"); panel.replaceChildren();
    const canView = can("store_finance", "view");
    const wrap = el("div", {});
    if (canView) {
      const inp = (key, type) => { const i = el("input", { type, value: finState[key] }); i.addEventListener("change", () => { finState[key] = i.value; }); return i; };
      const sel = (key, opts) => { const s = el("select", {}, opts.map(([v, t]) => el("option", { value: v, text: t }))); s.value = finState[key]; s.addEventListener("change", () => { finState[key] = s.value; }); return s; };
      const apply = el("button", { class: "ta-btn small", type: "button", text: "Aplicar", onclick: () => run(() => renderFinanzas()) });
      wrap.appendChild(el("div", { class: "ta-bar" }, [field("Desde", inp("desde", "date")), field("Hasta", inp("hasta", "date")),
        field("Estado", sel("estado", [["", "Todos"], ...Object.entries(ESTADO_ORD).map(([k, [t]]) => [k, t])])), field("Pago", sel("pago", [["", "Todos"], ...Object.entries(ESTADO_PAGO).map(([k, [t]]) => [k, t])])),
        field("Categoría", sel("categoria", [["", "Todas"], ...state.categorias.map((x) => [x.id, x.nombre])])), apply]));
      const args = { p_desde: finState.desde || null, p_hasta: finState.hasta || null, p_estado: finState.estado || null, p_pago: finState.pago || null, p_articulo: null, p_categoria: finState.categoria || null };
      const d = await must(client().rpc("tienda_dashboard", args)); const ap = d.aportes;
      const stat = (label, value) => el("div", { class: "ta-stat" }, [el("span", { text: label }), el("strong", { text: value })]);
      wrap.appendChild(el("div", { class: "ta-cards" }, [
        stat("Órdenes", String(d.ordenes.total)), stat("Recibidas", String(d.ordenes.recibidas)), stat("En proceso", String(d.ordenes.en_proceso)), stat("Completadas", String(d.ordenes.completadas)), stat("Entregadas", String(d.ordenes.entregadas)), stat("Canceladas", String(d.ordenes.canceladas)),
        stat("Ventas pagadas", money(d.ventas_pagadas)), stat("Ventas pendientes de pago", money(d.ventas_pendientes_pago)), stat("Descuentos", money(d.total_descuentos)), stat("ITBIS", money(d.total_itbis)),
        stat("Aporte estimado (sin pagar)", money(ap.estimado)), stat("Aporte confirmado (pagado)", money(ap.confirmado)), stat("Aporte pendiente de entregar", money(ap.pendiente_entrega)), stat("Aporte entregado", money(ap.entregado)), stat("Ajustes por reembolso", money(ap.ajustes_por_reembolso))]));
      const rows = await must(client().rpc("tienda_reporte", { ...args, p_para_exportar: false }));
      const exp = el("div", { class: "ta-bar" });
      if (can("store_finance", "export")) {
        exp.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Exportar Excel", onclick: () => run(() => exportReport(args, "xlsx")) }));
        exp.appendChild(el("button", { class: "ta-btn small soft", type: "button", text: "Exportar PDF", onclick: () => run(() => exportReport(args, "pdf")) }));
      }
      wrap.appendChild(el("h3", { text: "Detalle de órdenes" })); wrap.appendChild(exp);
      wrap.appendChild(el("div", { style: "overflow-x:auto" }, [reportTable(rows)]));
    }
    if (can("store_finance", "contributions") || canView) wrap.appendChild(await contributionsBlock());
    panel.replaceChildren(wrap);
  }

  const TIPO_APORTE = { estimado: "Estimado", confirmado: "Confirmado", entregado: "Entregado", "sin aporte": "Sin aporte" };
  function reportTable(rows) {
    const heads = ["Orden", "Fecha", "Comprador", "Estado", "Pago", "Subtotal", "Desc.", "ITBIS", "Total", "Aporte", "Tipo"];
    return el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, heads.map((h) => el("th", { text: h })))]),
      el("tbody", {}, rows.length ? rows.map((r) => el("tr", {}, [r.numero, fmtDate(r.fecha), r.comprador, (ESTADO_ORD[r.estado] || [r.estado])[0], (ESTADO_PAGO[r.estado_pago] || [r.estado_pago])[0],
        money(r.subtotal), money(r.descuento), money(r.itbis), money(r.total), money(r.aporte), TIPO_APORTE[r.aporte_tipo] || r.aporte_tipo].map((t) => el("td", { text: String(t) }))))
        : [el("tr", {}, [el("td", { colspan: String(heads.length), text: "Sin datos para estos filtros." })])])]);
  }

  async function exportReport(args, kind) {
    // Pide de nuevo los datos como «exportación»: el servidor exige el permiso store_finance.export.
    const rows = await must(client().rpc("tienda_reporte", { ...args, p_para_exportar: true }));
    const head = ["Orden", "Fecha", "Comprador", "Teléfono", "Estado", "Pago", "Subtotal", "Descuento", "ITBIS", "Total", "Aporte", "Tipo de aporte"];
    const body = rows.map((r) => [r.numero, fmtDate(r.fecha), r.comprador, r.telefono, (ESTADO_ORD[r.estado] || [r.estado])[0], (ESTADO_PAGO[r.estado_pago] || [r.estado_pago])[0], Number(r.subtotal), Number(r.descuento), Number(r.itbis), Number(r.total), Number(r.aporte), TIPO_APORTE[r.aporte_tipo] || r.aporte_tipo]);
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === "xlsx") {
      // Escritor .xlsx local y fijado (write-excel-file 4.1.1, MIT) en lugar de SheetJS desde CDN.
      if (!window.writeXlsxFile) await loadScript("assets/vendor/write-excel-file-4.1.1.min.js");
      const hdr = head.map((h) => ({ value: h, fontWeight: "bold" }));
      const data = [hdr, ...body.map((r) => r.map((v) => (typeof v === "number" ? { value: v, type: Number } : { value: v == null ? "" : String(v), type: String })))];
      await window.writeXlsxFile(data, { sheet: "Tienda", columns: head.map(() => ({ width: 16 })) }).toFile(`tienda-solidaria-${stamp}.xlsx`);
    } else {
      await T.loadPdfLibs(); const { jsPDF } = window.jspdf; const doc = new jsPDF({ orientation: "landscape" });
      doc.setFontSize(14); doc.text("Tienda Solidaria · Reporte de ventas y aportes", 14, 14); doc.setFontSize(9); doc.text(`Generado ${new Date().toLocaleString("es-DO")}`, 14, 20);
      doc.autoTable({ head: [head], body: body.map((r) => r.map((v, i) => (i >= 6 && i <= 10 ? money(v) : v))), startY: 25, styles: { fontSize: 7 }, headStyles: { fillColor: [166, 75, 67] } });
      doc.save(`tienda-solidaria-${stamp}.pdf`);
    }
    toast("Exportación lista");
  }

  async function contributionsBlock() {
    const box = el("div", {}, [el("h3", { text: "Aportes pendientes de entregar" })]);
    const pend = await must(client().rpc("tienda_aportes_pendientes"));
    const checks = [];
    const sumEl = el("strong", { text: money(0) });
    const recompute = () => { sumEl.textContent = money(checks.filter((c) => c.input.checked).reduce((s, c) => s + Number(c.row.aporte), 0)); };
    if (!pend.length) box.appendChild(el("p", { class: "muted", text: "No hay aportes confirmados por entregar. Solo cuentan órdenes pagadas y no canceladas." }));
    else {
      const tb = el("tbody", {});
      pend.forEach((r) => { const input = el("input", { type: "checkbox", "aria-label": `Incluir ${r.numero}` }); input.addEventListener("change", recompute); checks.push({ row: r, input });
        tb.appendChild(el("tr", {}, [el("td", {}, [input]), el("td", { text: r.numero }), el("td", { text: fmtDate(r.fecha) }), el("td", { text: r.comprador }), el("td", { text: money(r.total) }), el("td", { text: money(r.aporte) })])); });
      box.appendChild(el("div", { style: "overflow-x:auto" }, [el("table", { class: "ta-table" }, [el("thead", {}, [el("tr", {}, ["", "Orden", "Fecha", "Comprador", "Total", "Aporte"].map((h) => el("th", { text: h })))]), tb])]));
      if (can("store_finance", "settle")) {
        const all = el("input", { type: "checkbox" }); all.addEventListener("change", () => { checks.forEach((c) => { c.input.checked = all.checked; }); recompute(); });
        box.appendChild(el("div", { class: "ta-bar" }, [el("label", { class: "ta-check" }, [all, "Seleccionar todas"]), el("span", {}, ["Seleccionado: ", sumEl]),
          el("button", { class: "ta-btn small", type: "button", text: "Registrar entrega", onclick: () => run(async () => {
            const ids = checks.filter((c) => c.input.checked).map((c) => c.row.orden_id);
            if (!ids.length) throw new Error("Selecciona al menos una orden.");
            const total = checks.filter((c) => c.input.checked).reduce((s, c) => s + Number(c.row.aporte), 0);
            const r = await ask({ title: "Registrar entrega de aportes", text: `Se registra la entrega de ${money(total)} correspondiente a ${ids.length} ${ids.length === 1 ? "orden" : "órdenes"}. Una orden entregada no puede incluirse otra vez.`, confirmLabel: "Registrar entrega",
              fields: [{ key: "fecha", type: "date", label: "Fecha de entrega", required: true, value: new Date().toISOString().slice(0, 10) }, { key: "ref", label: "Referencia (opcional)", max: 300 }] });
            if (!r) return; await must(client().rpc("tienda_liquidar", { p_ordenes: ids, p_fecha: r.fecha, p_referencia: r.ref || null }));
            await renderFinanzas(); toast("Entrega registrada");
          }) })]));
      }
    }
    const [liqs, ajs] = await Promise.all([must(client().from("tienda_liquidaciones").select("*").order("fecha_entrega", { ascending: false }).limit(50)), must(client().from("tienda_ajustes").select("*").order("created_at", { ascending: false }).limit(50))]);
    box.appendChild(el("h3", { text: "Historial de entregas" }));
    box.appendChild(liqs.length ? el("ul", { class: "muted" }, liqs.map((l) => el("li", { text: `${l.fecha_entrega} · ${money(l.importe_total)}${l.referencia ? ` · ${l.referencia}` : ""}` }))) : el("p", { class: "muted", text: "Todavía no hay entregas registradas." }));
    if (ajs.length) { box.appendChild(el("h3", { text: "Ajustes por reembolso" })); box.appendChild(el("ul", { class: "muted" }, ajs.map((a) => el("li", { text: `${fmtDate(a.created_at)} · ${money(a.importe)} · ${a.motivo}` })))); }
    return box;
  }

  // ====================================================================================
  // CONFIGURACIÓN
  // ====================================================================================
  async function renderConfig() {
    const wrap = el("div", {});
    if (can("store_settings", "params")) {
      const cfg = state.config;
      const f = { activa: el("input", { type: "checkbox" }), simbolo: el("input", { type: "text", maxlength: "6", value: cfg.simbolo || "RD$" }), moneda: el("input", { type: "text", maxlength: "3", value: cfg.moneda || "DOP" }),
        itbis: el("input", { type: "number", min: "0", max: "100", step: "0.01", value: cfg.itbis_pct_default ?? 18 }), email: el("input", { type: "email", value: cfg.contacto_email || "" }), tel: el("input", { type: "text", maxlength: "40", value: cfg.contacto_telefono || "" }), reserva: el("input", { type: "number", min: "1", max: "720", step: "1", value: cfg.reserva_horas ?? 72 }), msg: el("textarea", { rows: "6", maxlength: "2000" }) };
      f.activa.checked = !!cfg.activa; f.msg.value = cfg.mensaje_confirmacion || "";
      wrap.appendChild(el("h3", { text: "Parámetros de la tienda" }));
      wrap.appendChild(el("div", { class: "t-form" }, [el("label", { class: "ta-check" }, [f.activa, "Tienda activa (visible al público)"]),
        el("div", { class: "ta-grid2" }, [field("Moneda (código)", f.moneda), field("Símbolo", f.simbolo), field("ITBIS por defecto (%)", f.itbis, "Los precios se registran sin ITBIS; el impuesto se suma encima."), field("Correo de contacto", f.email), field("Teléfono de contacto", f.tel), field("Duración de la reserva (horas)", f.reserva, "Por defecto 72. Solo se aplica a órdenes nuevas; las existentes conservan su fecha.")]),
        field("Mensaje de confirmación de la orden", f.msg),
        el("button", { class: "ta-btn", type: "button", text: "Guardar parámetros", onclick: () => run(async () => {
          await must(client().from("tienda_config").update({ activa: f.activa.checked, moneda: f.moneda.value.trim().toUpperCase(), simbolo: f.simbolo.value.trim(), itbis_pct_default: Number(f.itbis.value), contacto_email: f.email.value.trim() || null, contacto_telefono: f.tel.value.trim() || null, mensaje_confirmacion: f.msg.value.trim(), reserva_horas: Number(f.reserva.value) }).eq("id", true));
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
    $("panel").replaceChildren(wrap);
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
