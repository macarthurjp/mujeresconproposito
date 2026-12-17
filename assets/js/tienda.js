/* Tienda Solidaria — tienda pública (sin cuenta): catálogo, carrito y orden. */
(function () {
  "use strict";
  const T = window.McpTienda;
  const el = T.el;
  const UI = window.McpTiendaUI;
  // En localhost/127.0.0.1 (Staging Docker) se usa el widget «MCP930 Staging»; en mcp930.org, siempre el de producción.
  const ES_LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const TURNSTILE_SITEKEY = ES_LOCAL ? "0x4AAAAAAGds1Wwbw9-jhIXH" : "0x4AAAAAAEh_oJLzQvnRIJsH";
  const CART_KEY = "mcp930.tienda.carrito";
  const LAST_ORDER_KEY = "mcp930.tienda.ultimaOrden";
  const $ = (id) => document.getElementById(id);

  const state = {
    config: null, catalog: [], busqueda: "", categoria: "",
    cart: [], step: "cart", idemKey: null, idemSig: "", turnstileId: null, turnstileToken: "", submitting: false,
    ultima: null,
  };

  // ---------- utilidades ----------
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const byId = (id) => state.catalog.find((a) => a.id === id);
  const variantOf = (a, vid) => a.variantes.find((v) => v.id === vid);
  function mainImage(a) { return (a.imagenes && a.imagenes[0] && a.imagenes[0].url) || ""; }
  function productImage(url, alt, cls, loading = "lazy") {
    const vacio = () => el("div", { class: `${cls} t-image-empty`, role: "img", "aria-label": alt ? `${alt}: imagen no disponible` : "Imagen no disponible", text: "Imagen no disponible" });
    if (!url) return vacio();
    const img = el("img", { class: cls, src: url, alt, loading, decoding: "async" });
    // Fotos que no llenan el marco cuadrado (tarjeta y foto principal): detrás, la misma imagen ampliada y difuminada,
    // para que el espacio libre tome los colores de la propia foto.
    const conFondo = cls === "t-card-img" || cls === "t-gallery-main";
    const nodo = conFondo ? el("div", { class: `t-imgfill t-imgfill-${cls}` }, [el("img", { class: "t-imgfill-bg", src: url, alt: "", "aria-hidden": "true", loading, decoding: "async" }), img]) : img;
    img.addEventListener("error", () => nodo.replaceWith(vacio()), { once: true });
    // Los datos sintéticos de QA pueden contener un GIF de 1×1 que carga sin error,
    // pero no es una fotografía. Trátalo igual que una imagen ausente.
    img.addEventListener("load", () => { if (img.naturalWidth <= 1 || img.naturalHeight <= 1) img.dispatchEvent(new Event("error")); }, { once: true });
    return nodo;
  }
  function toast(message) {
    const node = $("toast"); node.textContent = message; node.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { node.hidden = true; }, 2600);
  }
  function loadCart() { try { const raw = JSON.parse(localStorage.getItem(CART_KEY) || "[]"); return Array.isArray(raw) ? raw : []; } catch (_) { return []; } }
  function saveCart() { try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch (_) { /* almacenamiento bloqueado */ } updateCartBadge(); }
  function updateCartBadge() {
    const n = state.cart.reduce((sum, l) => sum + l.cantidad, 0);
    const badge = $("cartCount"); badge.textContent = String(n); badge.hidden = n === 0;
  }
  function openOverlay(id) { $(id).hidden = false; document.body.style.overflow = "hidden"; }
  function closeOverlay(id) { $(id).hidden = true; if ($("productOverlay").hidden && $("cartOverlay").hidden) document.body.style.overflow = ""; }
  function maxFor(a, vid, excludeCart) {
    const v = variantOf(a, vid); if (!v) return 0;
    const inCart = excludeCart ? 0 : (state.cart.find((l) => l.variante_id === vid) || { cantidad: 0 }).cantidad;
    return Math.max(0, v.disponible - inCart);
  }
  // El carrito solo guarda variante y cantidad; precios y existencias se releen del catálogo y los valida el servidor.
  function reconcileCart() {
    const before = state.cart.length;
    state.cart = state.cart.filter((l) => { const a = byId(l.articulo_id); return a && !a.agotado && variantOf(a, l.variante_id) && variantOf(a, l.variante_id).disponible > 0; })
      .map((l) => ({ ...l, cantidad: Math.min(l.cantidad, variantOf(byId(l.articulo_id), l.variante_id).disponible) }));
    if (state.cart.length !== before) toast("Actualizamos tu carrito: algunos artículos ya no están disponibles.");
    saveCart();
  }

  // ---------- catálogo ----------
  function renderChips() {
    const wrap = $("categoryChips"); wrap.replaceChildren();
    const make = (id, label) => el("button", { class: "t-chip", type: "button", role: "tab", "aria-selected": String(state.categoria === id), text: label, onclick: () => { state.categoria = id; renderChips(); renderGrid(); } });
    wrap.appendChild(make("", "Todo"));
    (state.config.categorias || []).forEach((c) => wrap.appendChild(make(c.id, c.nombre)));
  }
  function visible() {
    const q = norm(state.busqueda.trim());
    return state.catalog.filter((a) => (!state.categoria || a.categoria_id === state.categoria) && (!q || norm(a.nombre).includes(q)));
  }
  function renderGrid() {
    const grid = $("productGrid"); grid.replaceChildren();
    const list = visible();
    $("gridStatus").textContent = state.catalog.length === 0 ? "" : `${list.length} ${list.length === 1 ? "artículo" : "artículos"}`;
    if (!list.length) {
      grid.appendChild(el("div", { class: "t-empty", style: "grid-column:1/-1" }, [el("h2", { text: state.catalog.length ? "No encontramos artículos" : "Pronto habrá artículos" }),
        el("p", { text: state.catalog.length ? "Prueba con otra búsqueda o categoría." : "Estamos preparando la tienda. ¡Vuelve pronto!" })]));
      return;
    }
    list.forEach((a) => {
      const final = T.precioConDescuento(a);
      const card = el("button", { class: `t-card${a.agotado ? " is-soldout" : ""}`, type: "button", "aria-label": `${a.nombre}${a.agotado ? ", agotado" : ""}`, onclick: () => openProduct(a.id) }, [
        a.agotado ? el("span", { class: "t-badge soldout", text: "Agotado" }) : (Number(a.descuento_pct) > 0 ? el("span", { class: "t-badge", text: `-${Number(a.descuento_pct)}%` }) : null),
        productImage(mainImage(a), `Fotografía de ${a.nombre}`, "t-card-img"),
        el("div", { class: "t-card-body" }, [
          el("span", { class: "t-card-name", text: a.nombre }),
          a.vendedor && a.vendedor.nombre ? el("span", { class: "t-card-vendor", text: a.vendedor.nombre }) : null,
          el("span", { class: "t-price" }, [el("strong", { text: T.money(final, state.config) }), Number(a.descuento_pct) > 0 ? el("s", { text: T.money(a.precio, state.config) }) : null]),
          el("span", { class: "t-tax", text: Number(a.itbis_pct) > 0 ? `+ ${T.impuestoNombre(a)}` : `Exento de ${T.impuestoNombre(a)}` }),
        ]),
      ]);
      grid.appendChild(card);
    });
  }

  // ---------- compartir (tienda y artículo) ----------
  const SHARE_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 15V3m0 0L8 7m4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
  function botonCompartir(label, onclick) {
    const b = el("button", { class: "t-icon-btn", type: "button", "aria-label": label, title: label, onclick });
    b.innerHTML = SHARE_ICON; return b;
  }
  const enlaceTienda = () => `${location.origin}${location.pathname}`;
  const enlaceArticulo = (id) => `${enlaceTienda()}#articulo=${encodeURIComponent(id)}`;
  async function compartir(title, text, url) {
    if (navigator.share) { try { await navigator.share({ title, text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(url); toast("Enlace copiado"); } catch (_) { window.prompt("Copia este enlace:", url); }
  }
  /** Abre el artículo enlazado (tienda.html#articulo=<id>) si existe en el catálogo publicado. */
  function abrirArticuloEnlazado() {
    const m = /^#articulo=([\w-]+)$/.exec(location.hash || "");
    if (m && byId(decodeURIComponent(m[1]))) openProduct(decodeURIComponent(m[1]));
  }

  // ---------- detalle ----------
  function openProduct(id) {
    const a = byId(id); if (!a) return;
    const sel = { talla: "", color: "", qty: 1, img: 0 };
    const ordenTallas = Object.values(UI.SISTEMAS_TALLA).flatMap((x) => x.tallas);
    const tallas = [...new Set(a.variantes.map((v) => v.talla).filter(Boolean))].sort((x, y) => (ordenTallas.indexOf(x) + 1 || 999) - (ordenTallas.indexOf(y) + 1 || 999));
    const colores = [...new Set(a.variantes.map((v) => v.color).filter(Boolean))];
    if (tallas.length === 1 && !colores.length) sel.talla = tallas[0];
    if (colores.length === 1 && !tallas.length) sel.color = colores[0];
    const content = $("productContent");

    const current = () => a.variantes.find((v) => v.talla === sel.talla && v.color === sel.color);
    const optionAvailable = (dim, value) => a.variantes.some((v) => v[dim] === value && v.disponible > 0 && (dim === "talla" ? (!sel.color || v.color === sel.color) : (!sel.talla || v.talla === sel.talla)));

    function draw() {
      const v = current();
      const needTalla = tallas.length > 0 && !sel.talla; const needColor = colores.length > 0 && !sel.color;
      const max = v ? maxFor(a, v.id) : 0;
      if (sel.qty > Math.max(max, 1)) sel.qty = Math.max(max, 1);
      const imgs = a.imagenes || [];
      const optionGroup = (label, dim, values) => el("div", { class: "t-field" }, [el("span", { class: "lbl", text: label }),
        el("div", { class: "t-opts", role: "group", "aria-label": label }, values.map((val) => el("button", { class: "t-opt", type: "button", "aria-pressed": String(sel[dim] === val), disabled: !optionAvailable(dim, val),
          onclick: () => { sel[dim] = sel[dim] === val ? "" : val; sel.qty = 1; draw(); } }, [dim === "color" ? UI.swatch(val, 18) : null, el("span", { text: val })])))]);
      let status = "";
      if (a.agotado) status = "Este artículo está agotado.";
      else if (needTalla || needColor) status = `Elige ${[needTalla && "una talla", needColor && "un color"].filter(Boolean).join(" y ")}.`;
      else if (!v || v.disponible < 1) status = "Esta combinación no está disponible.";
      else if (max < 1) status = `Solo hay ${v.disponible} ${v.disponible === 1 ? "unidad" : "unidades"} de esta opción y ya ${v.disponible === 1 ? "está" : "están"} en tu carrito.`;
      else if (v.disponible <= 5) status = `Quedan ${v.disponible} disponibles.`;

      content.replaceChildren(el("div", { class: "t-detail" }, [
        el("div", {}, [
          el("div", { class: "t-gallery" }, [
            productImage(imgs[sel.img] && imgs[sel.img].url, `Fotografía de ${a.nombre}`, "t-gallery-main", "eager"),
            imgs.length > 1 ? el("div", { class: "t-gallery-controls", "aria-label": "Navegación de fotografías" }, [
              el("button", { class: "t-gallery-arrow", type: "button", "aria-label": "Fotografía anterior", disabled: sel.img === 0, text: "‹", onclick: () => { sel.img = (sel.img + imgs.length - 1) % imgs.length; draw(); } }),
              el("span", { class: "t-gallery-count", "aria-live": "polite", text: `${sel.img + 1} / ${imgs.length}` }),
              el("button", { class: "t-gallery-arrow", type: "button", "aria-label": "Fotografía siguiente", disabled: sel.img === imgs.length - 1, text: "›", onclick: () => { sel.img = (sel.img + 1) % imgs.length; draw(); } }),
            ]) : null,
            imgs[sel.img] ? el("button", { class: "t-gallery-zoom", type: "button", "aria-label": "Ampliar fotografía", title: "Ampliar fotografía", onclick: () => ampliarImagen(imgs[sel.img].url, a.nombre) }) : null,
          ]),
          imgs.length > 1 ? el("div", { class: "t-thumbs", role:"group", "aria-label":"Elegir fotografía" }, imgs.map((im, i) => el("button", { class: "t-thumb", type: "button", "aria-label": `Foto ${i + 1}`, "aria-current": String(i === sel.img), onclick: () => { sel.img = i; draw(); } }, [productImage(im.url, "", "t-thumb-img")]))) : null,
        ]),
        el("div", {}, [
          el("div", { class: "t-detail-head" }, [el("h2", { id: "productTitle", text: a.nombre }),
            botonCompartir("Compartir este artículo", () => compartir(`${a.nombre} · ${T.money(T.precioConDescuento(a), state.config)}`, "Tienda Solidaria · Mujeres con Propósito", enlaceArticulo(a.id)))]),
          a.vendedor && a.vendedor.nombre ? el("p", { class: "t-vendor", text: `Ofrecido por ${a.vendedor.nombre}` }) : null,
          el("div", { class: "t-price" }, [el("strong", { style: "font-size:24px", text: T.money(T.precioConDescuento(a), state.config) }),
            Number(a.descuento_pct) > 0 ? el("s", { text: T.money(a.precio, state.config) }) : null,
            Number(a.descuento_pct) > 0 ? el("span", { class: "t-badge", style: "position:static", text: `-${Number(a.descuento_pct)}%` }) : null]),
          el("div", { class: "t-tax", text: Number(a.itbis_pct) > 0 ? `+ ${T.impuestoNombre(a)} ${UI.pct(a.itbis_pct)}` : `Exento de ${T.impuestoNombre(a)}` }),
          el("p", { class: "desc", text: a.descripcion }),
          tallas.length ? optionGroup("Talla", "talla", tallas) : null,
          colores.length ? optionGroup("Color", "color", colores) : null,
          a.agotado ? null : el("div", { class: "t-field t-qty-block" }, [el("span", { class: "lbl", text: "Cantidad" }),
            el("div", { class: "t-qty" }, [
              el("button", { type: "button", "aria-label": "Menos", disabled: sel.qty <= 1, text: "−", onclick: () => { sel.qty--; draw(); } }),
              el("span", { "aria-live": "polite", text: String(sel.qty) }),
              el("button", { type: "button", "aria-label": "Más", disabled: sel.qty >= max, text: "+", onclick: () => { sel.qty++; draw(); } })]),
            v && max > 0 && !status ? el("p", { class: "t-qty-left", text: `${max} disponibles` }) : null,
            status ? el("p", { class: "t-hint t-qty-left", role: "status", text: status }) : null]),
          a.agotado && status ? el("p", { class: "t-hint", role: "status", text: status }) : null,
          el("div", { style: "margin-top:16px" }, [el("button", { class: "t-btn", type: "button", disabled: a.agotado || !v || max < 1, text: a.agotado ? "Agotado" : "Agregar al carrito",
            onclick: () => { addToCart(a, v, sel.qty); closeOverlay("productOverlay"); } })]),
        ]),
      ]));
    }
    draw();
    openOverlay("productOverlay");
  }
  function ampliarImagen(url, nombre) {
    const box = el("div", { class: "t-image-zoom", role: "dialog", "aria-modal": "true", "aria-label": `Fotografía ampliada de ${nombre}`, onclick: (ev) => { if (ev.target === box) box.remove(); } }, [
      el("button", { class: "t-image-zoom-close", type: "button", "aria-label": "Cerrar fotografía", text: "×", onclick: () => box.remove() }),
      productImage(url, `Fotografía ampliada de ${nombre}`, "t-image-zoom-photo", "eager")]);
    document.body.appendChild(box); box.querySelector("button")?.focus();
  }
  function addToCart(a, v, qty) {
    const existing = state.cart.find((l) => l.variante_id === v.id);
    if (existing) existing.cantidad = Math.min(existing.cantidad + qty, v.disponible);
    else state.cart.push({ variante_id: v.id, articulo_id: a.id, cantidad: qty });
    saveCart(); toast("Agregado al carrito");
  }

  // ---------- carrito y compra ----------
  function cartTotals() {
    const t = { subtotal: 0, descuento: 0, itbis: 0, total: 0 }; const imp = {};
    state.cart.forEach((l) => { const a = byId(l.articulo_id); const c = T.calcLine(a, l.cantidad); t.subtotal += c.subtotal; t.descuento += c.descuento; t.itbis += c.itbis; t.total += c.total;
      const n = T.impuestoNombre(a); imp[n] = (imp[n] || 0) + c.itbis; });
    Object.keys(t).forEach((k) => { t[k] = Math.round(t[k] * 100) / 100; });
    // Impuesto por país: una fila por impuesto (ITBIS, MwSt…); los que suman 0 se omiten si hay otro con importe.
    t.impuestos = T.desgloseImpuestos({ impuestos: Object.entries(imp).map(([nombre, importe]) => ({ nombre, importe: Math.round(importe * 100) / 100 })), itbis_total: t.itbis });
    return t;
  }
  function renderCart() {
    const box = $("cartContent"); box.replaceChildren();
    if (state.step === "done") return renderDone(box);
    if (!state.cart.length) {
      box.appendChild(el("div", { class: "t-empty" }, [el("h2", { text: "Tu carrito está vacío" }), el("p", { text: "Agrega artículos para continuar." }),
        el("button", { class: "t-btn secondary", type: "button", text: "Ver artículos", onclick: () => closeOverlay("cartOverlay") })]));
      return;
    }
    if (state.step === "form") return renderForm(box);
    // RC6 (DR-47): un solo carrito; los artículos se agrupan por colaborador porque cada uno cobra y entrega por separado.
    const grupos = cartGroups();
    if (grupos.length > 1) box.appendChild(el("div", { class: "t-notice t-notice-one", role: "note", id: "multiVendedor" }, [el("span", { class: "t-notice-icon", "aria-hidden": "true", text: "✓" }),
      el("div", {}, [el("strong", { text: "Una sola orden" }), el("span", { text: "Te contactaremos para coordinar el pago y la entrega." })])]));
    grupos.forEach((g) => {
      if (grupos.length > 1) box.appendChild(el("h3", { class: "t-vendor-head" }, [g.nombre, el("span", { text: T.money(g.total, state.config) })]));
      g.lineas.forEach((l) => drawLine(box, l));
    });
    renderCartTotals(box, cartTotals());
  }
  function cartGroups() {
    const map = new Map();
    state.cart.forEach((l) => {
      const a = byId(l.articulo_id); const key = (a.vendedor && a.vendedor.id) || "";
      if (!map.has(key)) map.set(key, { nombre: (a.vendedor && a.vendedor.nombre) || "Tienda Solidaria", lineas: [], total: 0 });
      const g = map.get(key); g.lineas.push(l); g.total += T.calcLine(a, l.cantidad).total;
    });
    return [...map.values()].sort((x, y) => x.nombre.localeCompare(y.nombre, "es"));
  }
  function drawLine(box, l) {
    {
      const a = byId(l.articulo_id); const v = variantOf(a, l.variante_id); const c = T.calcLine(a, l.cantidad);
      const max = v.disponible;
      box.appendChild(el("div", { class: "t-line" }, [
        mainImage(a) ? el("img", { src: mainImage(a), alt: "" }) : el("div", {}),
        el("div", {}, [el("h3", { text: a.nombre }), el("small", { text: [v.talla && `Talla ${v.talla}`, v.color].filter(Boolean).join(" · ") || " " }),
          el("div", { class: "t-qty", style: "margin-top:6px" }, [
            el("button", { type: "button", "aria-label": "Menos", disabled: l.cantidad <= 1, text: "−", onclick: () => { l.cantidad--; saveCart(); renderCart(); } }),
            el("span", { text: String(l.cantidad) }),
            el("button", { type: "button", "aria-label": "Más", disabled: l.cantidad >= max, text: "+", onclick: () => { l.cantidad++; saveCart(); renderCart(); } })]),
          el("div", {}, [el("button", { class: "t-remove", type: "button", text: "Quitar", onclick: () => { state.cart = state.cart.filter((x) => x !== l); saveCart(); renderCart(); } })])]),
        el("strong", { text: T.money(c.neta, state.config) }),
      ]));
    }
  }
  function renderCartTotals(box, t) {
    box.appendChild(el("div", { class: "t-totals" }, [
      el("div", {}, [el("span", { text: "Subtotal" }), el("span", { text: T.money(t.subtotal, state.config) })]),
      t.descuento > 0 ? el("div", {}, [el("span", { text: "Descuentos" }), el("span", { text: `− ${T.money(t.descuento, state.config)}` })]) : null,
      ...t.impuestos.map((i) => el("div", {}, [el("span", { text: i.nombre }), el("span", { text: T.money(i.importe, state.config) })])),
      el("div", { class: "total" }, [el("span", { text: "Total" }), el("span", { text: T.money(t.total, state.config) })]),
    ]));
    box.appendChild(el("button", { class: "t-btn", type: "button", text: "Procesar orden", onclick: () => { state.step = "form"; renderCart(); } }));
    box.appendChild(el("div", { style: "margin-top:10px" }, [el("button", { class: "t-btn secondary", type: "button", text: "Continuar comprando", onclick: () => closeOverlay("cartOverlay") })]));
  }

  function renderForm(box) {
    const t = cartTotals();
    const inp = (name, type, extra) => el("input", { type, name, id: `f_${name}`, autocomplete: extra.ac, maxlength: extra.max, inputmode: extra.mode || null, autocapitalize: extra.cap || null, spellcheck: extra.spell === false ? "false" : null, ...(extra.req ? { required: true } : {}) });
    const nombre = inp("nombre", "text", { ac: "given-name", max: 80, req: true, cap: "words" }); const apellido = inp("apellido", "text", { ac: "family-name", max: 80, req: true, cap: "words" });
    nombre.placeholder = "Ej.: María"; apellido.placeholder = "Ej.: Pérez";
    const email = inp("email", "email", { ac: "email", max: 120, mode: "email", cap: "off", spell: false }); email.placeholder = "nombre@ejemplo.com";
    const telBox = UI.telefono({ pais: "DO", required: true, ariaLabel: "Teléfono" }); telBox.input.id = "f_telefono"; telBox.input.name = "telefono";
    const wa = el("input", { type: "checkbox", id: "f_whatsapp" }); const obs = el("textarea", { id: "f_obs", maxlength: "1000", rows: "3" });
    const priv = el("input", { type: "checkbox", id: "f_priv" });
    const fail = el("p", { class: "t-error", id: "formError", role: "alert", hidden: true });
    const submit = el("button", { class: "t-btn", type: "submit", id: "submitOrder", text: `Confirmar orden · ${T.money(t.total, state.config)}` });
    const turn = el("div", { id: "orderTurnstile" });
    const falta = el("p", { class: "t-falta", id: "faltaOrden", "aria-live": "polite" });
    const C = { nombre: UI.campo("Nombre", nombre, { required: true }), apellido: UI.campo("Apellido", apellido, { required: true }),
      email: UI.campo("Correo electrónico", email, { optional: true, hint: "Te enviaremos una copia de la orden." }),
      tel: UI.campo("Teléfono", telBox, { required: true, hint: "Elige el país del número. Para otro país también puedes escribirlo con «+»." }),
      obs: UI.campo("Observaciones", obs, { optional: true }) };
    const n = state.cart.reduce((x, l) => x + l.cantidad, 0);
    const form = el("form", { class: "t-form", novalidate: true, onsubmit: (e) => { e.preventDefault(); submitOrder({ nombre, apellido, email, telBox, wa, obs, priv, fail, submit, C }); } }, [
      el("div", { class: "t-summary", "aria-label": "Resumen del pedido" }, [el("div", {}, [el("span", { text: `${n} ${n === 1 ? "artículo" : "artículos"}` }), el("span", { text: T.money(t.subtotal, state.config) })]),
        t.descuento > 0 ? el("div", {}, [el("span", { text: "Descuentos" }), el("span", { text: `− ${T.money(t.descuento, state.config)}` })]) : null,
        ...t.impuestos.map((i) => el("div", {}, [el("span", { text: i.nombre }), el("span", { text: T.money(i.importe, state.config) })])), el("div", { class: "total" }, [el("span", { text: "Total" }), el("span", { text: T.money(t.total, state.config) })])]),
      el("div", { class: "t-notice", role: "note" }, [el("strong", { text: "Importante: " }), `esta orden no constituye una confirmación de pago. Nuestro equipo te contactará para coordinar el pago y la entrega. Tus artículos quedan reservados por ${state.config.reserva_horas || 72} horas; pasado ese plazo sin coordinar el pago, la reserva se libera.`]),
      C.nombre, C.apellido, C.tel, el("label", { class: "t-check" }, [wa, "Este número tiene WhatsApp"]), C.email, C.obs,
      el("label", { class: "t-check" }, [priv, el("span", {}, ["He leído y acepto la ", el("a", { href: "privacidad.html", target: "_blank", rel: "noopener", text: "política de privacidad" }), "."])]),
      el("span", { class: "t-error", id: "e_priv", hidden: true }),
      turn, fail, falta, submit,
      el("button", { class: "t-btn secondary", type: "button", text: "← Volver al carrito", onclick: () => { state.step = "cart"; renderCart(); } }),
      el("p", { class: "t-hint", text: "No te pedimos datos bancarios ni de tarjeta." }),
    ]);
    email.addEventListener("blur", () => { email.value = UI.normalizarEmail(email.value); if (email.value) C.email.setError(UI.errorEmail(email.value)); });
    // Lo que falta para poder enviar (mismas reglas que validate): el botón queda desactivado hasta completarlo, como en la app.
    const revisar = () => {
      const tel = telBox.analizar();
      const faltan = [!nombre.value.trim() && "nombre", !apellido.value.trim() && "apellido", tel.empty && "teléfono", !priv.checked && "privacidad"].filter(Boolean);
      const revisa = [!tel.empty && tel.error && "teléfono", email.value.trim() && UI.errorEmail(UI.normalizarEmail(email.value), false) && "correo"].filter(Boolean);
      falta.textContent = [faltan.length ? `Falta: ${faltan.join(", ")}` : "", revisa.length ? `Revisa: ${revisa.join(", ")}` : ""].filter(Boolean).join(" · ");
      falta.hidden = !falta.textContent;
      if (!state.submitting) submit.disabled = faltan.length + revisa.length > 0;
      // Teléfono: se explica en cuanto el número está completo (sin esperar a enviar).
      const dig = telBox.input.value.replace(/\D/g, "").length, intl = telBox.input.value.trim().startsWith("+");
      if (!tel.empty && tel.error && (dig >= 10 || (intl && dig >= 8))) C.tel.setError(`${tel.error}${telBox.pais && telBox.pais() === "DO" && !intl ? " En la República Dominicana empieza por 809, 829 u 849." : ""}`);
      else if (!tel.error) C.tel.setError("");
    };
    form.addEventListener("input", revisar); form.addEventListener("change", revisar);
    revisar();

    box.appendChild(form);
    mountTurnstile();
  }
  function mountTurnstile() {
    state.turnstileToken = ""; state.turnstileId = null;
    const tryRender = (n) => {
      const target = $("orderTurnstile");
      if (!target) return;
      if (window.turnstile) {
        state.turnstileId = window.turnstile.render(target, { sitekey: TURNSTILE_SITEKEY, action: "store-order",
          callback: (tok) => { state.turnstileToken = tok; }, "expired-callback": () => { state.turnstileToken = ""; }, "error-callback": () => { state.turnstileToken = ""; } });
      } else if (n < 40) setTimeout(() => tryRender(n + 1), 250);
    };
    tryRender(0);
  }
  function resetTurnstile() { state.turnstileToken = ""; if (window.turnstile && state.turnstileId !== null) window.turnstile.reset(state.turnstileId); }

  function setErr(id, message) { const n = $(id); if (!n) return; n.textContent = message || ""; n.hidden = !message; }
  function validate(f) {
    let ok = true; const set = (k, msg) => { f.C[k].setError(msg); if (msg) ok = false; };
    set("nombre", f.nombre.value.trim() ? "" : "Este campo es obligatorio.");
    set("apellido", f.apellido.value.trim() ? "" : "Este campo es obligatorio.");
    const tel = f.telBox.analizar(); f.tel = tel;
    set("tel", tel.empty ? "Este campo es obligatorio." : tel.error);
    f.email.value = UI.normalizarEmail(f.email.value); set("email", UI.errorEmail(f.email.value, false));
    setErr("e_priv", f.priv.checked ? "" : "Debes aceptar la política de privacidad."); if (!f.priv.checked) ok = false;
    if (!ok) { const first = document.querySelector("#cartContent .ui-field.invalid input"); if (first) first.focus(); }
    return ok;
  }
  function cartSignature() { return JSON.stringify(state.cart.map((l) => [l.variante_id, l.cantidad]).sort()); }
  function newKey() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(16).slice(2)}`; }

  async function submitOrder(f) {
    if (state.submitting) return;                       // un doble clic no crea dos órdenes
    f.fail.hidden = true;
    if (!validate(f)) return;
    if (!state.turnstileToken) { f.fail.textContent = "Completa la verificación de seguridad para continuar."; f.fail.hidden = false; return; }
    // La clave de idempotencia se mantiene mientras el carrito no cambie: un reintento nunca duplica la orden.
    const sig = cartSignature(); if (!state.idemKey || state.idemSig !== sig) { state.idemKey = newKey(); state.idemSig = sig; }
    state.submitting = true; f.submit.disabled = true; f.submit.textContent = "Enviando…";
    try {
      const data = await T.callFunction("submit-store-order", {
        turnstileToken: state.turnstileToken, idempotencyKey: state.idemKey,
        comprador: { nombre: f.nombre.value.trim(), apellido: f.apellido.value.trim(), email: f.email.value.trim(), telefono: f.tel.e164, whatsapp: f.wa.checked, observaciones: f.obs.value.trim(), privacidad: f.priv.checked },
        items: state.cart.map((l) => ({ variante_id: l.variante_id, cantidad: l.cantidad })),
      });
      state.ultima = { numero: data.orden.numero, token: data.orden.token, operaciones: Array.isArray(data.operaciones) ? data.operaciones : [] };
      try { sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(state.ultima)); } catch (_) { /* opcional */ }
      state.cart = []; state.idemKey = null; saveCart(); state.step = "done"; renderCart();
      loadCatalog().catch(() => {});                     // refresca existencias
    } catch (error) {
      f.fail.textContent = error.message || "No pudimos registrar tu orden. Inténtalo de nuevo."; f.fail.hidden = false;
      f.submit.disabled = false; f.submit.textContent = "Reintentar"; resetTurnstile();
      loadCatalog().then(() => { reconcileCart(); }).catch(() => {});
    } finally { state.submitting = false; }
  }

  /** RC6: una referencia por colaborador, con su importe (el detalle de pago llega por correo y en el PDF). */
  const paso = (icono, titulo, texto) => el("div", { class: "t-next-step" }, [el("span", { class: "t-next-icon", "aria-hidden": "true", text: icono }), el("div", {}, [el("strong", { text: titulo }), el("span", { text: texto })])]);
  const totalOrden = (u) => (u && Array.isArray(u.operaciones) && u.operaciones.length ? u.operaciones.reduce((t, o) => t + Number(o.total || 0), 0) : (u && Number(u.total)) || 0);
  function opsList(ops) {
    if (!ops || ops.length < 2) return null;
    return el("div", { class: "t-ops", id: "operacionesOrden" }, [el("p", { class: "t-hint", text: `Tu orden incluye ${ops.length} colaboradores. Cada uno te contactará para su pago y entrega:` }),
      el("ul", {}, ops.map((o) => el("li", {}, [el("strong", { text: o.vendedor || "Tienda Solidaria" }), ` · ${o.referencia} · ${T.money(o.total, state.config)}`])))]);
  }
  function renderDone(box) {
    const paragraphs = String(state.config.mensaje_confirmacion || "").split(/\n\n+/);
    const dl = el("button", { class: "t-btn", type: "button", text: "Descargar mi orden" });
    const err = el("p", { class: "t-error", hidden: true });
    dl.addEventListener("click", async () => {
      dl.disabled = true; dl.textContent = "Preparando PDF…"; err.hidden = true;
      try { const order = await T.rpc("tienda_orden_publica", { p_numero: state.ultima.numero, p_token: state.ultima.token }); if (!order) throw new Error("No encontramos la orden."); await T.downloadOrderPdf(order, state.config); }
      catch (e) { err.textContent = e.message || "No se pudo generar el PDF. Inténtalo de nuevo."; err.hidden = false; }
      finally { dl.disabled = false; dl.textContent = "Descargar mi orden"; }
    });
    box.appendChild(el("div", { class: "t-done" }, [el("div", { class: "tick", "aria-hidden": "true", text: "✓" }), el("h3", { text: paragraphs[0] || "¡Gracias por comprar con propósito!" }),
      el("div", { class: "num", text: `Orden ${state.ultima.numero}` }), el("p", { text: paragraphs.slice(1).join("\n\n") }),
      el("div", { class: "t-next", "aria-label": "Próximos pasos" }, [
        paso("☎", "Te contactaremos", "Para coordinar el pago y la entrega."),
        el("div", { id: "reservaAviso" }, [paso("◷", `Reservado por ${state.config.reserva_horas || 72} horas`, "Si el pago no se coordina en ese plazo, la reserva se libera.")]),
        paso("▤", "No es un comprobante de pago", "Esta orden no es una factura ni procesa pagos.")]),
      totalOrden(state.ultima) ? el("div", { class: "t-done-total" }, [el("span", { text: "Total del pedido" }), el("strong", { text: T.money(totalOrden(state.ultima), state.config) })]) : null,
      dl, err,
      el("div", { style: "margin-top:10px" }, [el("button", { class: "t-btn secondary", type: "button", text: "Seguir en la tienda", onclick: () => { state.step = "cart"; closeOverlay("cartOverlay"); } })]),
      ]));
  }

  // ---------- carga ----------
  // Agotado también cuando ninguna variante tiene existencias, aunque siga «Publicado» (el servidor solo marca el estado manual).
  const conAgotado = (a) => Object.assign(a, { agotado: !!a.agotado || ((a.variantes || []).length > 0 && a.variantes.every((v) => !(Number(v.disponible) > 0))) });
  async function loadCatalog() { state.catalog = (await T.rpc("tienda_catalogo", { p_busqueda: null, p_categoria: null }) || []).map(conAgotado); }
  async function init() {
    // Acceso de colaboradoras (como el botón de cuenta de la app): con sesión iniciada, el icono se marca y lleva a Mi Tienda Solidaria.
    try {
      const sesion = Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k) && (() => { try { const v = JSON.parse(localStorage.getItem(k)); return v && v.expires_at && v.expires_at * 1000 > Date.now(); } catch { return false; } })());
      const acc = $("accountLink");
      if (acc && sesion) { acc.classList.add("is-signed"); acc.setAttribute("aria-label", "Mi Tienda Solidaria, sesión iniciada"); acc.title = "Mi Tienda Solidaria"; }
    } catch { /* almacenamiento no disponible */ }
    $("shareStore")?.addEventListener("click", () => compartir("Tienda Solidaria · Mujeres con Propósito", "Piezas hechas por colaboradoras de la comunidad. Cada compra apoya su crecimiento.", enlaceTienda()));
    window.addEventListener("hashchange", abrirArticuloEnlazado);
    $("openCart").addEventListener("click", () => { if (state.step === "done" && !state.ultima) state.step = "cart"; renderCart(); openOverlay("cartOverlay"); });
    $("closeCart").addEventListener("click", () => closeOverlay("cartOverlay"));
    $("closeProduct").addEventListener("click", () => closeOverlay("productOverlay"));
    ["productOverlay", "cartOverlay"].forEach((id) => $(id).addEventListener("click", (e) => { if (e.target.id === id) closeOverlay(id); }));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeOverlay("productOverlay"); closeOverlay("cartOverlay"); } });
    let timer; $("searchInput").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => { state.busqueda = e.target.value; renderGrid(); }, 150); });
    try { state.ultima = JSON.parse(sessionStorage.getItem(LAST_ORDER_KEY) || "null"); } catch (_) { state.ultima = null; }
    $("productGrid").replaceChildren(...Array.from({ length: 4 }, () => el("div", { class: "t-skeleton" })));
    $("storeBody").hidden = false;
    try {
      state.config = await T.rpc("tienda_publica_config", {});
      if (!state.config || !state.config.activa) { $("storeBody").hidden = true; $("storeClosed").hidden = false; return; }
      await loadCatalog();
      state.cart = loadCart(); reconcileCart(); updateCartBadge();
      renderChips(); renderGrid(); abrirArticuloEnlazado();
    } catch (error) {
      $("storeBody").hidden = true; $("storeClosed").hidden = false;
      $("storeClosed").querySelector("h2").textContent = "No pudimos cargar la tienda";
      $("storeClosed").querySelector("p").textContent = "Revisa tu conexión e inténtalo de nuevo en unos minutos.";
    }
  }
  init();
})();
