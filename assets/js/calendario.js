// 2026-12-14 · Calendario de la casa en toda la web, igual que en la app: tarjeta de cristal, semana desde el lunes,
// día elegido en un círculo vino, banda para los rangos Desde/Hasta, fila «Hora» en los campos de fecha y hora,
// «Restablecer» y el botón redondo ✓. Mejora cada <input type="date"> y <input type="datetime-local">, también los que se
// crean después (MutationObserver). El campo original se queda en la página (oculto) con su mismo valor, sus eventos
// «input»/«change» y su validación: el resto del código no cambia. Sin dependencias.
(function () {
  if (window.__calendarioMCP) return; window.__calendarioMCP = true;
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  var CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
  var DIAS = ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"];
  var SVG_CAL = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
  var SVG_IZQ = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  var SVG_DER = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';
  var SVG_OK = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  var css = [
    ".cal-campo{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;box-sizing:border-box;padding:0 12px;border:1px solid rgba(41,37,36,.16);border-radius:12px;background:#fff;color:#292524;font:inherit;font-size:15px;text-align:left;cursor:pointer;transition:border-color .15s,box-shadow .15s}",
    ".cal-campo:hover{border-color:rgba(164,72,64,.45)}",
    ".cal-campo:focus-visible{outline:none;border-color:#a44840;box-shadow:0 0 0 3px rgba(164,72,64,.18)}",
    ".cal-campo[disabled]{opacity:.55;cursor:not-allowed}",
    ".cal-campo .cal-ico{color:#a44840;display:grid;place-items:center;flex:none}",
    ".cal-campo .cal-txt{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}",
    ".cal-campo .cal-txt.vacio{color:#a99a97}",
    ".cal-oculto{position:absolute!important;width:1px!important;height:1px!important;opacity:0!important;pointer-events:none!important;margin:0!important;padding:0!important;border:0!important}",
    ".cal-capa{position:fixed;inset:0;z-index:2147483000;background:rgba(25,14,16,.22);display:flex;align-items:center;justify-content:center;padding:20px;animation:calFade .16s ease}",
    ".cal-capa.anclada{background:transparent;display:block;padding:0}",
    "@keyframes calFade{from{opacity:0}to{opacity:1}}",
    "@keyframes calPop{from{opacity:0;transform:translateY(6px) scale(.98)}to{opacity:1;transform:none}}",
    ".cal-tarjeta{position:relative;width:100%;max-width:360px;box-sizing:border-box;padding:18px 18px 16px;border-radius:28px;background:rgba(255,255,255,.76);-webkit-backdrop-filter:blur(28px) saturate(170%);backdrop-filter:blur(28px) saturate(170%);border:1px solid rgba(255,255,255,.7);box-shadow:0 24px 60px rgba(41,37,36,.26),0 2px 8px rgba(41,37,36,.08);color:#292524;font-family:Manrope,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;animation:calPop .18s ease}",
    ".cal-capa.anclada .cal-tarjeta{position:absolute}",
    ".cal-titulo{margin:0 0 6px;text-align:center;font-size:13px;font-weight:600;color:#78716c}",
    ".cal-cab{display:flex;align-items:center;justify-content:space-between;margin:0 2px 10px}",
    ".cal-mes{display:inline-flex;align-items:center;gap:6px;border:0;background:none;padding:4px 2px;font:inherit;font-size:18px;font-weight:700;letter-spacing:-.02em;color:#292524;cursor:pointer;border-radius:8px}",
    ".cal-mes svg{color:#a44840;width:16px;height:16px;transition:transform .15s}",
    ".cal-mes[aria-expanded=true] svg{transform:rotate(90deg)}",
    ".cal-flechas{display:flex;gap:14px}",
    ".cal-flecha{width:34px;height:34px;border:0;border-radius:50%;background:none;color:#a44840;display:grid;place-items:center;cursor:pointer}",
    ".cal-flecha:hover{background:rgba(164,72,64,.08)}",
    ".cal-flecha[disabled]{color:#d6cbc9;cursor:default;background:none}",
    ".cal-semana,.cal-grid{display:grid;grid-template-columns:repeat(7,1fr)}",
    ".cal-semana span{text-align:center;font-size:11.5px;font-weight:600;color:#a8a29e;letter-spacing:.03em;padding-bottom:4px}",
    ".cal-dia{position:relative;height:44px;border:0;background:none;padding:0;cursor:pointer;display:grid;place-items:center;font:inherit}",
    ".cal-dia span{position:relative;z-index:1;width:38px;height:38px;border-radius:50%;display:grid;place-items:center;font-size:16.5px;color:#292524;font-variant-numeric:tabular-nums;transition:background .12s}",
    ".cal-dia:hover span{background:rgba(164,72,64,.08)}",
    ".cal-dia:focus-visible{outline:none}.cal-dia:focus-visible span{box-shadow:0 0 0 2px #a44840}",
    ".cal-dia.hoy span{color:#a44840;font-weight:700;box-shadow:inset 0 0 0 1.5px rgba(164,72,64,.45)}",
    ".cal-dia.on span,.cal-dia.extremo span{background:#a44840;color:#fff;font-weight:700;box-shadow:0 4px 12px rgba(164,72,64,.35)}",
    ".cal-dia[disabled]{cursor:default}.cal-dia[disabled] span{color:#d6cbc9;background:none;box-shadow:none}",
    ".cal-dia.rango::before{content:'';position:absolute;top:4px;bottom:4px;left:0;right:0;background:rgba(164,72,64,.12)}",
    ".cal-dia.rango.ini::before{left:50%}.cal-dia.rango.fin::before{right:50%}",
    ".cal-dia.rango.c0:not(.ini)::before{border-radius:19px 0 0 19px}.cal-dia.rango.c6:not(.fin)::before{border-radius:0 19px 19px 0}",
    ".cal-anios{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-height:264px;overflow:auto;padding:2px 2px 6px;scrollbar-width:none}",
    ".cal-anio{border:0;border-radius:999px;padding:10px 0;background:rgba(41,37,36,.05);font:inherit;font-size:15.5px;font-weight:600;color:#292524;cursor:pointer;font-variant-numeric:tabular-nums}",
    ".cal-anio:hover{background:rgba(164,72,64,.1)}.cal-anio.on{background:#a44840;color:#fff}",
    ".cal-fila{display:flex;align-items:center;justify-content:space-between;margin-top:10px;padding-top:12px;border-top:1px solid rgba(41,37,36,.12)}",
    ".cal-fila b{font-size:17px;font-weight:600}",
    ".cal-hora{border:0;border-radius:999px;background:rgba(41,37,36,.07);padding:7px 12px;font:inherit;font-size:16px;font-weight:600;color:#292524;font-variant-numeric:tabular-nums;min-height:0;width:auto}",
    ".cal-hora:focus{outline:2px solid #a44840;outline-offset:1px}",
    ".cal-pie{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px}",
    ".cal-pie .izq{display:flex;gap:8px;align-items:center}",
    ".cal-reset{border:0;border-radius:999px;background:rgba(41,37,36,.07);padding:11px 18px;font:inherit;font-size:15px;font-weight:600;color:#292524;cursor:pointer}",
    ".cal-reset:hover{background:rgba(41,37,36,.11)}",
    ".cal-borrar{border:0;background:none;padding:8px 4px;font:inherit;font-size:14.5px;font-weight:600;color:#8f3a33;cursor:pointer}",
    ".cal-ok{width:50px;height:50px;border:0;border-radius:50%;background:#a44840;color:#fff;display:grid;place-items:center;cursor:pointer;box-shadow:0 6px 16px rgba(164,72,64,.38);transition:transform .12s}",
    ".cal-ok:hover{background:#8f3a33}.cal-ok:active{transform:scale(.95)}.cal-ok[disabled]{opacity:.4;cursor:default}",
    "@media (max-width:560px){.cal-capa.anclada{background:rgba(25,14,16,.22);display:flex;align-items:center;justify-content:center;padding:20px}.cal-capa.anclada .cal-tarjeta{position:relative;left:auto!important;top:auto!important}}"
  ].join("\n");
  var estilo = document.createElement("style"); estilo.textContent = css; document.head.appendChild(estilo);

  var pad = function (n) { return String(n).padStart(2, "0"); };
  var iso = function (d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  var dia = function (d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  var mismo = function (a, b) { return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); };
  function leer(v) {   // "YYYY-MM-DD" o "YYYY-MM-DDTHH:MM" → Date local (sin desfase de zona)
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v || "");
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null;
  }
  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { var v = attrs[k]; if (v == null || v === false) return; if (k === "class") n.className = v; else if (k === "html") n.innerHTML = v; else if (k === "text") n.textContent = v; else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? "" : v); });
    [].concat(kids || []).forEach(function (c) { if (c != null && c !== false) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function etiqueta(input) {
    if (input.__calNombre) return input.__calNombre;
    if (input.id) { var l = document.querySelector('label[for="' + (window.CSS && CSS.escape ? CSS.escape(input.id) : input.id) + '"]'); if (l && l.textContent.trim()) return l.textContent.replace(/\(opcional\)|\*/gi, "").trim(); }
    var w = input.closest("label"); if (w && w.textContent.trim()) return w.textContent.replace(/\(opcional\)|\*/gi, "").trim();
    return input.getAttribute("aria-label") || input.getAttribute("title") || "Fecha";
  }
  function texto(input) {
    var d = leer(input.value); if (!d) return "";
    var t = d.getDate() + " " + CORTOS[d.getMonth()] + " " + d.getFullYear();
    return input.type === "datetime-local" ? t + ", " + pad(d.getHours()) + ":" + pad(d.getMinutes()) : t;
  }
  // El otro extremo de un par Desde/Hasta (mismo bloque de filtros o formulario).
  function pareja(input) {
    var nombre = etiqueta(input).toLowerCase(), esDesde = /desde|inicio|from/.test(nombre), esHasta = /hasta|fin\b|final|to\b/.test(nombre);
    if (!esDesde && !esHasta) return null;
    var cont = input.parentElement;
    for (var i = 0; i < 4 && cont; i++, cont = cont.parentElement) {
      var otros = Array.prototype.filter.call(cont.querySelectorAll('input[type="date"],input[type="datetime-local"]'), function (x) { return x !== input; });
      var p = otros.find(function (x) { var n = etiqueta(x).toLowerCase(); return esDesde ? /hasta|fin\b|final|to\b/.test(n) : /desde|inicio|from/.test(n); });
      if (p) return p;
    }
    return null;
  }

  var proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  function mejorar(input) {
    if (input.__cal || !/^(date|datetime-local)$/.test(input.type) || input.closest(".cal-tarjeta") || input.hasAttribute("data-sin-calendario")) return;
    input.__cal = true; input.__calNombre = etiqueta(input);   // antes de insertar el botón (su texto no debe entrar en la etiqueta)
    var conHora = input.type === "datetime-local";
    var btn = h("button", { type: "button", class: "cal-campo" + (input.className ? " " + input.className : ""), "aria-haspopup": "dialog" }, [h("span", { class: "cal-ico", html: SVG_CAL }), h("span", { class: "cal-txt" })]);
    var cs = getComputedStyle(input);
    if (input.offsetWidth && input.parentElement && input.offsetWidth < input.parentElement.clientWidth - 4) { btn.style.width = input.offsetWidth + "px"; btn.style.flex = cs.flex; }
    if (cs.borderRadius && cs.borderRadius !== "0px") btn.style.borderRadius = cs.borderRadius;
    if (parseFloat(cs.height) >= 36) btn.style.minHeight = cs.height;
    if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)") btn.style.backgroundColor = cs.backgroundColor;
    input.parentNode.insertBefore(btn, input.nextSibling);
    input.classList.add("cal-oculto"); input.tabIndex = -1; input.setAttribute("aria-hidden", "true");
    var pintar = function () {
      var t = texto(input), span = btn.querySelector(".cal-txt");
      span.textContent = t || input.getAttribute("placeholder") || (conHora ? "Elegir fecha y hora" : "Elegir fecha");
      span.classList.toggle("vacio", !t);
      btn.disabled = input.disabled || input.readOnly;
      btn.setAttribute("aria-label", etiqueta(input) + ": " + (t || "sin fecha") + ". Abrir calendario");
    };
    // Si el código cambia el valor (input.value = …), el texto visible se actualiza.
    Object.defineProperty(input, "value", { configurable: true, get: function () { return proto.get.call(this); }, set: function (v) { proto.set.call(this, v); pintar(); } });
    input.addEventListener("change", pintar); input.addEventListener("input", pintar);
    if (input.form) input.form.addEventListener("reset", function () { setTimeout(pintar, 0); });
    new MutationObserver(pintar).observe(input, { attributes: true, attributeFilter: ["disabled", "readonly", "min", "max"] });
    input.addEventListener("invalid", function () { btn.style.borderColor = "#c0392b"; setTimeout(function () { btn.style.borderColor = ""; }, 2500); });
    btn.addEventListener("click", function () { abrir(input, btn, conHora); });
    input.addEventListener("focus", function () { btn.focus(); });   // label[for] o un foco automático llevan al botón visible
    input.__calPintar = pintar; pintar();
  }

  function abrir(input, btn, conHora) {
    var inicial = input.value, base = leer(inicial);
    var minD = leer(input.min), maxD = leer(input.max), hoy = dia(new Date());
    var sel = base || (function () { var n = new Date(); n.setSeconds(0, 0); if (maxD && n > maxD) return new Date(maxD); if (minD && n < minD) return new Date(minD); return n; })();
    if (!base && conHora) { sel.setMinutes(0); }
    var tieneValor = !!base;
    var mes = new Date(sel.getFullYear(), sel.getMonth(), 1), anios = false;
    var otro = pareja(input), otroD = otro ? leer(otro.value) : null;
    var fuera = function (d) { return (minD && dia(d) < dia(minD)) || (maxD && dia(d) > dia(maxD)); };
    var previo = document.activeElement;

    var titulo = h("p", { class: "cal-titulo", text: etiqueta(input) });
    var mesBtn = h("button", { type: "button", class: "cal-mes", "aria-expanded": "false" });
    var atras = h("button", { type: "button", class: "cal-flecha", "aria-label": "Mes anterior", html: SVG_IZQ });
    var adelante = h("button", { type: "button", class: "cal-flecha", "aria-label": "Mes siguiente", html: SVG_DER });
    var cuerpo = h("div", {});
    var hora = conHora ? h("input", { type: "time", class: "cal-hora", "aria-label": "Hora", "data-sin-calendario": "" }) : null;
    var ok = h("button", { type: "button", class: "cal-ok", "aria-label": "Confirmar", html: SVG_OK });
    var reset = h("button", { type: "button", class: "cal-reset", text: "Restablecer" });
    var borrar = !input.required && tieneValor ? h("button", { type: "button", class: "cal-borrar", text: "Borrar" }) : null;
    var tarjeta = h("div", { class: "cal-tarjeta", role: "dialog", "aria-modal": "true", "aria-label": etiqueta(input) }, [
      titulo, h("div", { class: "cal-cab" }, [mesBtn, h("div", { class: "cal-flechas" }, [atras, adelante])]), cuerpo,
      conHora ? h("div", { class: "cal-fila" }, [h("b", { text: "Hora" }), hora]) : null,
      h("div", { class: "cal-pie" }, [h("div", { class: "izq" }, [reset, borrar]), ok])]);
    var capa = h("div", { class: "cal-capa" + (window.innerWidth > 560 ? " anclada" : "") }, [tarjeta]);

    function dibujar() {
      mesBtn.innerHTML = ""; mesBtn.appendChild(document.createTextNode(MESES[mes.getMonth()].replace(/^./, function (c) { return c.toUpperCase(); }) + " " + mes.getFullYear()));
      mesBtn.insertAdjacentHTML("beforeend", SVG_DER); mesBtn.setAttribute("aria-expanded", String(anios)); mesBtn.setAttribute("aria-label", anios ? "Volver al mes" : "Elegir año");
      atras.hidden = adelante.hidden = anios;
      atras.disabled = !!minD && new Date(mes.getFullYear(), mes.getMonth(), 0) < dia(minD);
      adelante.disabled = !!maxD && new Date(mes.getFullYear(), mes.getMonth() + 1, 1) > dia(maxD);
      ok.disabled = fuera(sel);
      if (hora) hora.value = pad(sel.getHours()) + ":" + pad(sel.getMinutes());
      if (anios) {
        var a0 = (minD || new Date(1920, 0, 1)).getFullYear(), a1 = (maxD || new Date(hoy.getFullYear() + 10, 0, 1)).getFullYear(), lista = h("div", { class: "cal-anios" });
        for (var a = a1; a >= a0; a--) (function (a) {
          lista.appendChild(h("button", { type: "button", class: "cal-anio" + (a === mes.getFullYear() ? " on" : ""), "aria-pressed": String(a === mes.getFullYear()), text: String(a), onclick: function () { mes = new Date(a, mes.getMonth(), 1); anios = false; dibujar(); enfocarDia(); } }));
        })(a);
        cuerpo.replaceChildren(lista);
        var on = lista.querySelector(".on"); if (on) { lista.scrollTop = on.offsetTop - 110; on.focus(); }
        return;
      }
      var r0 = null, r1 = null;
      if (otroD) { var x = dia(otroD), y = dia(sel); r0 = x < y ? x : y; r1 = x < y ? y : x; if (r0.getTime() === r1.getTime()) r0 = r1 = null; }
      var grid = h("div", { class: "cal-grid", role: "grid" });
      var desplaza = (new Date(mes.getFullYear(), mes.getMonth(), 1).getDay() + 6) % 7, total = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
      for (var i = 0; i < desplaza; i++) grid.appendChild(h("span"));
      for (var d = 1; d <= total; d++) (function (d) {
        var f = new Date(mes.getFullYear(), mes.getMonth(), d), col = (desplaza + d - 1) % 7, on = mismo(f, sel);
        var cls = ["cal-dia", "c" + col];
        if (on) cls.push("on"); else if (mismo(f, otroD) && r0) cls.push("extremo");
        if (mismo(f, hoy)) cls.push("hoy");
        if (r0 && f >= r0 && f <= r1) { cls.push("rango"); if (mismo(f, r0)) cls.push("ini"); if (mismo(f, r1)) cls.push("fin"); }
        grid.appendChild(h("button", { type: "button", class: cls.join(" "), role: "gridcell", tabindex: on ? "0" : "-1", "aria-selected": String(on), disabled: fuera(f),
          "aria-label": d + " de " + MESES[f.getMonth()] + " de " + f.getFullYear(), "data-dia": String(d),
          onclick: function () { sel = new Date(f.getFullYear(), f.getMonth(), f.getDate(), sel.getHours(), sel.getMinutes()); dibujar(); enfocarDia(); } }, [h("span", { text: String(d) })]));
      })(d);
      cuerpo.replaceChildren(h("div", { class: "cal-semana", "aria-hidden": "true" }, DIAS.map(function (t) { return h("span", { text: t }); })), grid);
    }
    function enfocarDia() {
      var b = cuerpo.querySelector('.cal-dia[tabindex="0"]') || cuerpo.querySelector(".cal-dia:not([disabled])"); if (b) b.focus();
    }
    function mover(n) {
      var nd = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + n, sel.getHours(), sel.getMinutes());
      if (fuera(nd)) return; sel = nd; mes = new Date(sel.getFullYear(), sel.getMonth(), 1); dibujar(); enfocarDia();
    }
    function cerrar() { document.removeEventListener("keydown", teclas, true); window.removeEventListener("resize", colocar); capa.remove(); (btn.isConnected ? btn : previo || document.body).focus(); }
    function fijar(v) {
      proto.set.call(input, v); input.__calPintar && input.__calPintar();
      input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function teclas(e) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrar(); return; }
      if (e.key === "Tab") {   // el foco no sale de la tarjeta
        var f = Array.prototype.filter.call(tarjeta.querySelectorAll("button,input"), function (x) { return !x.disabled && !x.hidden && x.tabIndex !== -1 && x.offsetParent; });
        if (!f.length) return; var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        return;
      }
      if (!document.activeElement || !document.activeElement.classList.contains("cal-dia")) return;
      var paso = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (paso) { e.preventDefault(); mover(paso); }
      else if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); var dd = new Date(sel); dd.setMonth(dd.getMonth() + (e.key === "PageUp" ? -1 : 1)); if (!fuera(dd)) { sel = dd; mes = new Date(dd.getFullYear(), dd.getMonth(), 1); dibujar(); enfocarDia(); } }
    }
    function colocar() {
      if (!capa.classList.contains("anclada") || window.innerWidth <= 560) return;
      var r = btn.getBoundingClientRect(), w = tarjeta.offsetWidth, hh = tarjeta.offsetHeight;
      var left = Math.min(Math.max(12, r.left), window.innerWidth - w - 12);
      var top = r.bottom + 8 + hh > window.innerHeight - 12 ? Math.max(12, r.top - hh - 8) : r.bottom + 8;
      tarjeta.style.left = left + "px"; tarjeta.style.top = top + "px";
    }
    mesBtn.addEventListener("click", function () { anios = !anios; dibujar(); if (!anios) enfocarDia(); });
    atras.addEventListener("click", function () { mes = new Date(mes.getFullYear(), mes.getMonth() - 1, 1); dibujar(); });
    adelante.addEventListener("click", function () { mes = new Date(mes.getFullYear(), mes.getMonth() + 1, 1); dibujar(); });
    if (hora) hora.addEventListener("change", function () { var m = /^(\d{2}):(\d{2})/.exec(hora.value); if (m) sel = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate(), +m[1], +m[2]); });
    reset.addEventListener("click", function () { var b = leer(inicial); if (b) sel = b; mes = new Date(sel.getFullYear(), sel.getMonth(), 1); anios = false; dibujar(); enfocarDia(); });
    if (borrar) borrar.addEventListener("click", function () { fijar(""); cerrar(); });
    ok.addEventListener("click", function () {
      if (hora) { var m = /^(\d{2}):(\d{2})/.exec(hora.value); if (m) sel = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate(), +m[1], +m[2]); }
      fijar(conHora ? iso(sel) + "T" + pad(sel.getHours()) + ":" + pad(sel.getMinutes()) : iso(sel)); cerrar();
    });
    capa.addEventListener("mousedown", function (e) { if (e.target === capa) cerrar(); });
    document.addEventListener("keydown", teclas, true);
    window.addEventListener("resize", colocar);
    // Dentro de un <dialog> abierto la capa va en el mismo diálogo (si no, quedaría detrás de la capa superior).
    var dlg = btn.closest("dialog[open]");
    (dlg || document.body).appendChild(capa);
    dibujar(); colocar(); enfocarDia();
  }

  function recorrer(raiz) {
    if (!raiz || raiz.nodeType !== 1) return;
    if (raiz.matches && raiz.matches('input[type="date"],input[type="datetime-local"]')) mejorar(raiz);
    if (raiz.querySelectorAll) Array.prototype.forEach.call(raiz.querySelectorAll('input[type="date"],input[type="datetime-local"]'), mejorar);
  }
  function iniciar() {
    recorrer(document.body);
    new MutationObserver(function (ms) { ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, recorrer); }); }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
