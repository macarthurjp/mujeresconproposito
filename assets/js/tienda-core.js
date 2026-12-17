/* Tienda Solidaria — utilidades compartidas (tienda pública, página de orden y administración).
 * Los importes que se muestran aquí son informativos: el servidor recalcula y valida todo. */
(function () {
  "use strict";

  const S = window.McpSupabase;
  const SITE_FALLBACK_CONTACT = "mcp930.org";

  async function rpc(name, args, accessToken) {
    if (!S || !S.hasSupabaseConfig()) throw new Error("La tienda no está disponible en este momento.");
    const response = await fetch(`${S.SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: S.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${accessToken || S.SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args || {}),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error((data && (data.message || data.error)) || "No se pudo completar la operación.");
    return data;
  }

  async function callFunction(name, body) {
    if (!S || !S.hasSupabaseConfig()) throw new Error("La tienda no está disponible en este momento.");
    const response = await fetch(`${S.SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      headers: { apikey: S.SUPABASE_ANON_KEY, Authorization: `Bearer ${S.SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || "No se pudo completar la operación.");
    return data;
  }

  const cents = (value) => Math.round(Number(value) * 100);

  function money(value, config) {
    const symbol = (config && config.simbolo) || "RD$";
    return `${symbol} ${Number(value).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  /** Misma fórmula que el servidor (redondeo por línea a 2 decimales). Devuelve importes en unidades. */
  function calcLine(articulo, cantidad) {
    const sub = cents(articulo.precio) * cantidad;
    const des = Math.round((sub * Number(articulo.descuento_pct)) / 100);
    const net = sub - des;
    const itb = Math.round((net * Number(articulo.itbis_pct)) / 100);
    return { subtotal: sub / 100, descuento: des / 100, neta: net / 100, itbis: itb / 100, total: (net + itb) / 100 };
  }

  /** 2026-12-18 · Impuesto por país: nombre del impuesto de un artículo, línea u operación (antes todo era «ITBIS»). */
  function impuestoNombre(x) { return (x && x.impuesto_nombre) || "ITBIS"; }
  /** Desglose de impuestos de una orden: [{nombre, importe}]. Sin desglose (orden anterior), una fila con su nombre o «ITBIS».
   *  Con varios impuestos se omiten los que suman 0 (p. ej. un artículo exento junto a otro con impuesto). */
  function desgloseImpuestos(o) {
    const l = Array.isArray(o && o.impuestos) ? o.impuestos.map((i) => ({ nombre: i.nombre || "ITBIS", importe: Number(i.importe || 0) })) : [];
    const conImporte = l.filter((i) => i.importe !== 0);
    if (conImporte.length) return conImporte;
    if (l.length) return [l[0]];
    return [{ nombre: (o && o.impuesto_nombre) || "ITBIS", importe: Number((o && (o.itbis_total ?? o.itbis)) || 0) }];
  }
  /** Una etiqueta para una columna o fila de impuesto: el nombre si es uno solo, «Impuesto» si hay varios. */
  function etiquetaImpuesto(lista) {
    const n = [...new Set((lista || []).map(impuestoNombre))];
    return n.length === 1 ? n[0] : n.length ? "Impuesto" : "ITBIS";
  }

  /** Precio unitario con descuento aplicado (sin impuestos), solo para mostrar. */
  function precioConDescuento(articulo) {
    return Math.round(cents(articulo.precio) * (1 - Number(articulo.descuento_pct) / 100)) / 100;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
      if (value === false || value === null || value === undefined) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : value);
    });
    [].concat(children || []).forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  // ----- PDF de la orden (jsPDF + autotable, los mismos que usa el dashboard) -----
  async function loadPdfLibs() {
    if (!window.McpScripts) throw new Error("No se pudo preparar el PDF.");
    await window.McpScripts.load("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    await window.McpScripts.load("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.4/jspdf.plugin.autotable.min.js");
    if (!window.jspdf || typeof window.jspdf.jsPDF?.API?.autoTable !== "function") throw new Error("Las librerías PDF no se cargaron correctamente.");
  }

  // Logotipo reducido (el original es de 1536×1024 y 2 MB: el PDF pesaba unos 6 MB). Se conserva su proporción 3:2.
  async function logoDataUrl() {
    try {
      const blob = await (await fetch("assets/images/logo.png")).blob();
      const bmp = await createImageBitmap(blob);
      const w = 300, h = Math.round(w * bmp.height / bmp.width);
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      c.getContext("2d").drawImage(bmp, 0, 0, w, h);
      return { url: c.toDataURL("image/png"), ratio: bmp.width / bmp.height };
    } catch (_) { return null; }
  }

  /** Reembolsos que muestra el PDF (de la orden o de sus operaciones) y el total final tras descontarlos. */
  function reembolsosPdf(o) {
    const lista = (o.reembolsos || (o.operaciones || []).flatMap((op) => op.reembolsos || [])).filter((r) => Number(r.total) > 0)
      .map((r) => ({ fecha: r.fecha, total: Number(r.total), aporte: Number(r.aporte || 0) })).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    const reembolsado = Math.round(lista.reduce((t, r) => t + r.total, 0) * 100) / 100;
    const aporteReembolsado = Math.round(lista.reduce((t, r) => t + r.aporte, 0) * 100) / 100;   // solo uso interno
    return { lista, reembolsado, aporteReembolsado, final: Math.round((Number(o.total) - reembolsado) * 100) / 100 };
  }
  function fechaCorta(iso) {
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso);
    return isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString("es-DO", { dateStyle: "medium" });
  }
  function formatDate(iso) {
    return new Date(iso).toLocaleString("es-DO", { dateStyle: "long", timeStyle: "short" });
  }

  /** Operaciones (una por colaborador) con sus líneas. Admite la forma pública (línea.operacion = referencia) y la administrativa
   *  (línea.orden_vendedor_id = operación.id). Sin operaciones → un único grupo con todas las líneas. */
  function vendorGroups(orden) {
    const ops = (orden.operaciones || []).slice().sort((a, b) => String(a.referencia).localeCompare(String(b.referencia)));
    const lineas = orden.lineas || [];
    if (!ops.length) return [{ op: null, lineas }];
    return ops.map((op) => ({ op: { ...op, vendedor: op.vendedor !== undefined ? op.vendedor : op.vendedor_nombre, instrucciones_pago: op.instrucciones_pago !== undefined ? op.instrucciones_pago : op.vendedor_instrucciones, telefono: op.telefono !== undefined ? op.telefono : op.vendedor_telefono },
      lineas: lineas.filter((l) => (l.operacion !== undefined ? l.operacion === op.referencia : l.orden_vendedor_id === op.id)) }));
  }

  /** orden: respuesta de tienda_orden_publica / tienda_orden_admin. interno=true añade el aporte (solo administración). */
  async function buildOrderPdf(orden, config, opciones) {
    await loadPdfLibs();
    const interno = !!(opciones && opciones.interno);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const wine = [166, 75, 67];
    const ink = [63, 38, 35];
    const width = doc.internal.pageSize.getWidth();
    const m = (n) => money(n, config);

    const logo = await logoDataUrl();
    if (logo) { const lh = 56, lw = Math.min(84, Math.round(lh * logo.ratio)); doc.addImage(logo.url, "PNG", 40, 30 + (56 - lh) / 2, lw, lh); }
    doc.setTextColor(...wine); doc.setFont("times", "bold"); doc.setFontSize(22);
    doc.text("Mujeres con Propósito", logo ? 136 : 40, 56);
    doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(122, 96, 93);
    doc.text("Tienda Solidaria", logo ? 136 : 40, 74);

    doc.setTextColor(...ink); doc.setFont("times", "bold"); doc.setFontSize(26);
    doc.text("Orden de compra", 40, 130);
    doc.setFont("helvetica", "normal"); doc.setFontSize(11);
    doc.text(`Número: ${orden.numero}`, 40, 152);
    doc.text(`Fecha: ${formatDate(orden.fecha)}`, 40, 168);

    const c = orden.comprador || {};
    doc.setFont("helvetica", "bold"); doc.text("Comprador", width - 250, 130);
    doc.setFont("helvetica", "normal");
    const lines = [`${c.nombre || ""} ${c.apellido || ""}`.trim(), `Tel.: ${c.telefono || ""}${c.whatsapp ? " (WhatsApp)" : ""}`];
    if (c.email) lines.push(c.email);
    doc.text(lines, width - 250, 148);

    const head = [["Artículo", "Talla / Color", "Cant.", "Precio unit.", "Desc.", etiquetaImpuesto(orden.lineas), "Total"]];
    const bodyOf = (lineas) => lineas.map((l) => [
      `${l.nombre}${l.sku ? `\n${l.sku}` : ""}`, [l.talla, l.color].filter(Boolean).join(" / ") || "—", String(l.cantidad),
      m(l.precio_unitario), Number(l.descuento) > 0 ? `- ${m(l.descuento)}` : "—", m(l.itbis), m(l.total),
    ]);
    const pageH = doc.internal.pageSize.getHeight();
    let y = 200;
    const room = (h) => { if (y + h > pageH - 140) { doc.addPage(); y = 50; } };
    const row = (label, value, bold) => {
      doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(bold ? 13 : 11);
      doc.text(label, width - 250, y); doc.text(value, width - 40, y, { align: "right" }); y += bold ? 24 : 18;
    };
    const table = (lineas) => {
      doc.autoTable({
        startY: y, head, body: bodyOf(lineas), theme: "striped", styles: { fontSize: 9, cellPadding: 6, textColor: ink },
        headStyles: { fillColor: wine, textColor: 255 }, alternateRowStyles: { fillColor: [250, 245, 244] },
        columnStyles: { 2: { halign: "center" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } },
      });
      y = doc.lastAutoTable.finalY + 16;
    };
    // RC6 (DR-47): un pedido con varios colaboradores se presenta por operación, cada una con su importe y forma de pago.
    const grupos = vendorGroups(orden);
    const porVendedor = grupos.length > 1 || (grupos.length === 1 && grupos[0].op && grupos[0].op.vendedor);
    if (!porVendedor) table(orden.lineas || []);
    else grupos.forEach(({ op, lineas }) => {
      room(90);
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...wine);
      doc.text(`${(op && op.vendedor) || "Artículos"}${op ? `  ·  ${op.referencia}` : ""}`, 40, y); y += 10; doc.setTextColor(...ink);
      table(lineas);
      if (op) {
        doc.setFont("helvetica", "bold"); doc.setFontSize(10);
        doc.text(`Importe de este colaborador: ${m(op.total)}`, 40, y); y += 14;
        doc.setFont("helvetica", "normal"); doc.setFontSize(9);
        if (!interno && op.instrucciones_pago) { const t = doc.splitTextToSize(`Cómo pagar: ${op.instrucciones_pago}`, width - 80); room(12 * t.length); doc.text(t, 40, y); y += 12 * t.length; }
        if (!interno && op.telefono) { doc.text(`Contacto del colaborador: ${op.telefono}`, 40, y); y += 12; }
        if (interno && op.aporte !== undefined) { doc.text(`Aporte de la operación: ${m(op.aporte)}`, 40, y); y += 12; }
        y += 12;
      }
    });

    const reemb = reembolsosPdf(orden);
    y += 6; room(110 + 18 * (reemb.lista.length ? reemb.lista.length + 1 : 0));
    row("Subtotal", m(orden.subtotal));
    if (Number(orden.descuento_total) > 0) row("Descuentos", `- ${m(orden.descuento_total)}`);
    desgloseImpuestos(orden).forEach((i) => row(i.nombre, m(i.importe)));
    if (reemb.lista.length) {
      // Con reembolsos: el total original, cada devolución y lo que queda (igual que la app).
      row("Total del pedido", m(orden.total));
      reemb.lista.forEach((r) => row(`Reembolsado · ${fechaCorta(r.fecha)}`, `- ${m(r.total)}`));
      doc.setTextColor(...wine); row("Total final", m(reemb.final), true); doc.setTextColor(...ink);
    } else { doc.setTextColor(...wine); row("Total a pagar", m(orden.total), true); doc.setTextColor(...ink); }
    if (interno && orden.aporte_total !== undefined) { doc.setFontSize(10); row(reemb.aporteReembolsado > 0 ? "Aporte a la comunidad (tras reembolsos)" : "Aporte a la comunidad", m(Number(orden.aporte_total) - reemb.aporteReembolsado)); }

    if (orden.observaciones) {
      room(60);
      y += 6; doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.text("Observaciones", 40, y);
      doc.setFont("helvetica", "normal"); doc.text(doc.splitTextToSize(orden.observaciones, width - 80), 40, y + 14); y += 14 + 12 * Math.ceil(orden.observaciones.length / 90);
    }

    doc.setDrawColor(239, 227, 224); doc.line(40, pageH - 120, width - 40, pageH - 120);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...wine);
    doc.text("Este documento no constituye una factura fiscal ni un comprobante de pago.", 40, pageH - 100);
    doc.setFont("helvetica", "normal"); doc.setTextColor(122, 96, 93);
    // El sitio solo se añade una vez: sin correo ni teléfono configurados, antes salía «mcp930.org · mcp930.org».
    const contacto = [config && config.contacto_email, config && config.contacto_telefono, SITE_FALLBACK_CONTACT].filter(Boolean).join("  ·  ");
    doc.text(porVendedor && grupos.length > 1 ? "Cada colaborador coordinará contigo el pago y la entrega de su parte por separado." : "Nuestro equipo se pondrá en contacto contigo para coordinar el pago y la entrega.", 40, pageH - 84);
    doc.text(`Contacto: ${contacto}`, 40, pageH - 70);
    return doc;
  }

  async function downloadOrderPdf(orden, config, opciones) {
    const doc = await buildOrderPdf(orden, config, opciones);
    doc.save(`orden-${orden.numero}.pdf`);
  }


  /** Teléfono listo para wa.me: solo dígitos; «00» inicial se quita; un número dominicano de 10 dígitos (809/829/849) recibe el prefijo 1. */
  function whatsappNumber(telefono) {
    let d = String(telefono || "").replace(/\D/g, "").replace(/^00/, "");
    if (/^(809|829|849)\d{7}$/.test(d)) d = `1${d}`;
    return d.length >= 8 && d.length <= 15 ? d : "";
  }
  /** Enlace wa.me con el mensaje predefinido; el mensaje se abre para revisarlo y enviarlo a mano (sin API ni automatizaciones). */
  function whatsappUrl(nombre, numeroOrden, telefono) {
    const n = whatsappNumber(telefono);
    if (!n) return null;
    const text = `Hola, ${nombre}. Te contactamos de Mujeres con Propósito en relación con tu orden ${numeroOrden} de nuestra Tienda Solidaria. Nos gustaría coordinar contigo la forma de pago y entrega. Muchas gracias por apoyar nuestra comunidad.`;
    return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
  }

  /** Texto de búsqueda: los números de pedido, liquidación y SKU pueden llegar copiados con guiones Unicode (la app muestra
   *  «MCP‑2026‑000027» con guion no separable U+2011), espacios especiales o caracteres invisibles (WhatsApp, PDF). */
  const textoBusqueda = (s) => String(s ?? "").normalize("NFKC")
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[\u00A0\u2007\u2009\u200A\u202F]/g, " ").replace(/\s+/g, " ").trim();

  window.McpTienda = { impuestoNombre, desgloseImpuestos, etiquetaImpuesto, textoBusqueda, rpc, callFunction, vendorGroups, loadPdfLibs, money, calcLine, precioConDescuento, el, buildOrderPdf, downloadOrderPdf, reembolsosPdf, formatDate, whatsappNumber, whatsappUrl };
})();
