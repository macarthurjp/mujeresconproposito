/* Tienda Solidaria — tienda pública (sin cuenta): catálogo, carrito y orden. */
(function () {
  "use strict";
  const T = window.McpTienda;
  const el = T.el;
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
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const byId = (id) => state.catalog.find((a) => a.id === id);
  const variantOf = (a, vid) => a.variantes.find((v) => v.id === vid);
  function mainImage(a) { return (a.imagenes && a.imagenes[0] && a.imagenes[0].url) || ""; }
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
        mainImage(a) ? el("img", { class: "t-card-img", src: mainImage(a), alt: "", loading: "lazy" }) : el("div", { class: "t-card-img" }),
        el("div", { class: "t-card-body" }, [
          el("span", { class: "t-card-name", text: a.nombre }),
          a.vendedor && a.vendedor.nombre ? el("span", { class: "t-card-vendor", text: a.vendedor.nombre }) : null,
          el("span", { class: "t-price" }, [el("strong", { text: T.money(final, state.config) }), Number(a.descuento_pct) > 0 ? el("s", { text: T.money(a.precio, state.config) }) : null]),
          el("span", { class: "t-tax", text: "+ ITBIS" }),
        ]),
      ]);
      grid.appendChild(card);
    });
  }

  // ---------- detalle ----------
  function openProduct(id) {
    const a = byId(id); if (!a) return;
    const sel = { talla: "", color: "", qty: 1, img: 0 };
    const tallas = [...new Set(a.variantes.map((v) => v.talla).filter(Boolean))];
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
        el("div", { class: "t-opts" }, values.map((val) => el("button", { class: "t-opt", type: "button", "aria-pressed": String(sel[dim] === val), disabled: !optionAvailable(dim, val), text: val,
          onclick: () => { sel[dim] = sel[dim] === val ? "" : val; sel.qty = 1; draw(); } })))]);
      let status = "";
      if (a.agotado) status = "Este artículo está agotado.";
      else if (needTalla || needColor) status = `Elige ${[needTalla && "una talla", needColor && "un color"].filter(Boolean).join(" y ")}.`;
      else if (!v || v.disponible < 1) status = "Esta combinación no está disponible.";
      else if (max < 1) status = "Ya tienes en el carrito todas las unidades disponibles.";
      else if (v.disponible <= 5) status = `Quedan ${v.disponible} disponibles.`;

      content.replaceChildren(el("div", { class: "t-detail" }, [
        el("div", {}, [
          imgs[sel.img] ? el("img", { class: "t-gallery-main", src: imgs[sel.img].url, alt: a.nombre }) : el("div", { class: "t-gallery-main" }),
          imgs.length > 1 ? el("div", { class: "t-thumbs" }, imgs.map((im, i) => el("button", { class: "t-thumb", type: "button", "aria-label": `Foto ${i + 1}`, "aria-current": String(i === sel.img), onclick: () => { sel.img = i; draw(); } }, [el("img", { src: im.url, alt: "", loading: "lazy" })]))) : null,
        ]),
        el("div", {}, [
          el("h2", { id: "productTitle", text: a.nombre }),
          a.vendedor && a.vendedor.nombre ? el("p", { class: "t-vendor", text: `Vendido por ${a.vendedor.nombre}` }) : null,
          el("div", { class: "t-price" }, [el("strong", { style: "font-size:24px", text: T.money(T.precioConDescuento(a), state.config) }),
            Number(a.descuento_pct) > 0 ? el("s", { text: T.money(a.precio, state.config) }) : null,
            Number(a.descuento_pct) > 0 ? el("span", { class: "t-badge", style: "position:static", text: `-${Number(a.descuento_pct)}%` }) : null]),
          el("div", { class: "t-tax", text: `+ ITBIS ${Number(a.itbis_pct)}%` }),
          el("p", { class: "desc", text: a.descripcion }),
          tallas.length ? optionGroup("Talla", "talla", tallas) : null,
          colores.length ? optionGroup("Color", "color", colores) : null,
          a.agotado ? null : el("div", { class: "t-field" }, [el("span", { class: "lbl", text: "Cantidad" }),
            el("div", { class: "t-qty" }, [
              el("button", { type: "button", "aria-label": "Menos", disabled: sel.qty <= 1, text: "−", onclick: () => { sel.qty--; draw(); } }),
              el("span", { "aria-live": "polite", text: String(sel.qty) }),
              el("button", { type: "button", "aria-label": "Más", disabled: sel.qty >= max, text: "+", onclick: () => { sel.qty++; draw(); } })])]),
          status ? el("p", { class: "t-hint", role: "status", text: status }) : null,
          el("div", { style: "margin-top:16px" }, [el("button", { class: "t-btn", type: "button", disabled: a.agotado || !v || max < 1, text: a.agotado ? "Agotado" : "Agregar al carrito",
            onclick: () => { addToCart(a, v, sel.qty); closeOverlay("productOverlay"); } })]),
        ]),
      ]));
    }
    draw();
    openOverlay("productOverlay");
  }
  function addToCart(a, v, qty) {
    const existing = state.cart.find((l) => l.variante_id === v.id);
    if (existing) existing.cantidad = Math.min(existing.cantidad + qty, v.disponible);
    else state.cart.push({ variante_id: v.id, articulo_id: a.id, cantidad: qty });
    saveCart(); toast("Agregado al carrito");
  }

  // ---------- carrito y compra ----------
  function cartTotals() {
    const t = { subtotal: 0, descuento: 0, itbis: 0, total: 0 };
    state.cart.forEach((l) => { const c = T.calcLine(byId(l.articulo_id), l.cantidad); t.subtotal += c.subtotal; t.descuento += c.descuento; t.itbis += c.itbis; t.total += c.total; });
    Object.keys(t).forEach((k) => { t[k] = Math.round(t[k] * 100) / 100; });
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
    // RC6 (DR-47): un solo carrito; los artículos se agrupan por vendedor porque cada uno cobra y entrega por separado.
    const grupos = cartGroups();
    if (grupos.length > 1) box.appendChild(el("div", { class: "t-notice", role: "note", id: "multiVendedor" }, [el("strong", { text: `Tu compra incluye ${grupos.length} vendedores. ` }), "Harás una sola orden, pero cada vendedor coordinará contigo su pago y su entrega por separado."]));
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
      el("div", {}, [el("span", { text: "ITBIS" }), el("span", { text: T.money(t.itbis, state.config) })]),
      el("div", { class: "total" }, [el("span", { text: "Total" }), el("span", { text: T.money(t.total, state.config) })]),
    ]));
    box.appendChild(el("button", { class: "t-btn", type: "button", text: "Procesar orden", onclick: () => { state.step = "form"; renderCart(); } }));
    box.appendChild(el("div", { style: "margin-top:10px" }, [el("button", { class: "t-btn secondary", type: "button", text: "Continuar comprando", onclick: () => closeOverlay("cartOverlay") })]));
  }

  function field(label, input, errId) { return el("label", { class: "f" }, [label, input, el("span", { class: "t-error", id: errId, hidden: true })]); }
  function renderForm(box) {
    const t = cartTotals();
    const inp = (name, type, extra) => el("input", { type, name, id: `f_${name}`, autocomplete: extra.ac, maxlength: extra.max, inputmode: extra.mode, ...(extra.req ? { required: true } : {}) });
    const nombre = inp("nombre", "text", { ac: "given-name", max: 80, req: true }); const apellido = inp("apellido", "text", { ac: "family-name", max: 80, req: true });
    const email = inp("email", "email", { ac: "email", max: 120 }); const tel = inp("telefono", "tel", { ac: "tel", max: 24, mode: "tel", req: true });
    const wa = el("input", { type: "checkbox", id: "f_whatsapp" }); const obs = el("textarea", { id: "f_obs", maxlength: "1000", rows: "3" });
    const priv = el("input", { type: "checkbox", id: "f_priv" });
    const fail = el("p", { class: "t-error", id: "formError", role: "alert", hidden: true });
    const submit = el("button", { class: "t-btn", type: "submit", id: "submitOrder", text: `Confirmar orden · ${T.money(t.total, state.config)}` });
    const turn = el("div", { id: "orderTurnstile" });

    const form = el("form", { class: "t-form", novalidate: true, onsubmit: (e) => { e.preventDefault(); submitOrder({ nombre, apellido, email, tel, wa, obs, priv, fail, submit }); } }, [
      el("div", { class: "t-notice", role: "note" }, [el("strong", { text: "Importante: " }), `esta orden no constituye una confirmación de pago. Nuestro equipo te contactará para coordinar el pago y la entrega. Tus artículos quedan reservados por ${state.config.reserva_horas || 72} horas; pasado ese plazo sin coordinar el pago, la reserva se libera.`]),
      field("Nombre", nombre, "e_nombre"), field("Apellido", apellido, "e_apellido"),
      field("Correo electrónico (opcional)", email, "e_email"),
      field("Teléfono (con código de país si es internacional)", tel, "e_tel"),
      el("label", { class: "t-check" }, [wa, "Este número tiene WhatsApp"]),
      field("Observaciones (opcional)", obs, "e_obs"),
      el("label", { class: "t-check" }, [priv, el("span", {}, ["He leído y acepto la ", el("a", { href: "privacidad.html", target: "_blank", rel: "noopener", text: "política de privacidad" }), "."])]),
      el("span", { class: "t-error", id: "e_priv", hidden: true }),
      turn, fail, submit,
      el("button", { class: "t-btn secondary", type: "button", text: "← Volver al carrito", onclick: () => { state.step = "cart"; renderCart(); } }),
      el("p", { class: "t-hint", text: "No te pedimos datos bancarios ni de tarjeta." }),
    ]);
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
    let ok = true; const need = (cond, id, msg) => { setErr(id, cond ? "" : msg); if (!cond) ok = false; };
    need(f.nombre.value.trim().length > 0, "e_nombre", "Escribe tu nombre.");
    need(f.apellido.value.trim().length > 0, "e_apellido", "Escribe tu apellido.");
    const digits = f.tel.value.replace(/\D/g, "");
    need(/^\+?[0-9 ()\-.]{7,24}$/.test(f.tel.value.trim()) && digits.length >= 7 && digits.length <= 15, "e_tel", "Escribe un teléfono válido, por ejemplo +1 809 555 0100.");
    need(!f.email.value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.value.trim()), "e_email", "El correo no parece válido.");
    need(f.priv.checked, "e_priv", "Debes aceptar la política de privacidad.");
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
        comprador: { nombre: f.nombre.value.trim(), apellido: f.apellido.value.trim(), email: f.email.value.trim(), telefono: f.tel.value.trim(), whatsapp: f.wa.checked, observaciones: f.obs.value.trim(), privacidad: f.priv.checked },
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

  /** RC6: una referencia por vendedor, con su importe (el detalle de pago llega por correo y en el PDF). */
  function opsList(ops) {
    if (!ops || ops.length < 2) return null;
    return el("div", { class: "t-ops", id: "operacionesOrden" }, [el("p", { class: "t-hint", text: `Tu orden incluye ${ops.length} vendedores. Cada uno te contactará para su pago y entrega:` }),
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
      opsList(state.ultima.operaciones),
      el("p", { class: "t-hint", id: "reservaAviso", text: `Tus artículos quedan reservados por ${state.config.reserva_horas || 72} horas. Si no se coordina el pago en ese plazo, la reserva se libera y deberás hacer una nueva orden.` }), dl, err,
      el("div", { style: "margin-top:10px" }, [el("button", { class: "t-btn secondary", type: "button", text: "Seguir en la tienda", onclick: () => { state.step = "cart"; closeOverlay("cartOverlay"); } })]),
      el("p", { class: "t-hint", text: "Esta orden no es una factura fiscal ni un comprobante de pago." })]));
  }

  // ---------- carga ----------
  async function loadCatalog() { state.catalog = await T.rpc("tienda_catalogo", { p_busqueda: null, p_categoria: null }) || []; }
  async function init() {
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
      renderChips(); renderGrid();
    } catch (error) {
      $("storeBody").hidden = true; $("storeClosed").hidden = false;
      $("storeClosed").querySelector("h2").textContent = "No pudimos cargar la tienda";
      $("storeClosed").querySelector("p").textContent = "Revisa tu conexión e inténtalo de nuevo en unos minutos.";
    }
  }
  init();
})();
