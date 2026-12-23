(function () {
  "use strict";
  // Días sin reunión: vacaciones (todas las reuniones) o reuniones concretas canceladas en días sueltos.
  // dias = fechas exactas; eventos = ids de las reuniones (null = todas). La base de datos calcula
  // fecha_inicio/fecha_fin a partir de los días.
  var form = document.getElementById("calendarBlockForm");
  if (!form) return;
  var list = document.getElementById("calendarBlocksList");
  var msg = document.getElementById("calendarBlockMsg");
  var daysBox = document.getElementById("calendarBlockDays");
  var allBox = document.getElementById("calendarBlockAll");
  var meetingsBox = document.getElementById("calendarBlockMeetings");
  var client = window.McpSupabase && window.McpSupabase.getSupabaseBrowserClient && window.McpSupabase.getSupabaseBrowserClient();
  if (!client) return;

  var css = document.createElement("style");
  // Scoped with the card id + !important: the admin's general form styles turn every button into a big pill.
  var R = "#calendarBlockAdmin ";
  css.textContent = [
    R + ".cb-split{grid-column:1/-1 !important;display:grid !important;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr) !important;gap:24px !important;margin:16px 0 6px !important;align-items:start !important}",
    "@media(max-width:860px){" + R + ".cb-split{grid-template-columns:1fr !important}}",
    R + ".cb-label{display:block !important;font-weight:700 !important;font-size:13px !important;letter-spacing:.04em !important;text-transform:uppercase !important;margin:0 0 8px 4px !important;color:#8a7773 !important}",
    R + ".cb-label small{font-weight:500 !important;text-transform:none !important;letter-spacing:0 !important}",
    // Premium wine card, same as the app.
    R + ".cb-days{position:relative !important;border-radius:26px !important;padding:18px 16px 14px !important;color:#fff !important;overflow:hidden !important;background:linear-gradient(135deg,#8f3f38 0%,#6e2c27 55%,#4f201c 100%) !important;box-shadow:0 14px 32px rgba(79,32,28,.30),0 2px 6px rgba(79,32,28,.18) !important}",
    R + ".cb-days::before{content:'' !important;position:absolute !important;inset:0 0 55% 0 !important;background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,0)) !important;pointer-events:none !important}",
    R + ".cb-head{position:relative !important;display:flex !important;align-items:flex-end !important;gap:10px !important;margin:0 4px 14px !important}",
    R + ".cb-head .cb-title{flex:1 !important;line-height:1.1 !important}",
    R + ".cb-year{display:block !important;font-size:13px !important;font-weight:500 !important;color:rgba(255,255,255,.62) !important}",
    R + ".cb-month{display:block !important;font-size:28px !important;font-weight:700 !important;letter-spacing:-.02em !important;color:#fff !important}",
    R + "button.cb-nav{all:unset !important;box-sizing:border-box !important;width:42px !important;height:42px !important;border-radius:14px !important;display:grid !important;place-items:center !important;cursor:pointer !important;background:rgba(255,255,255,.12) !important;border:1px solid rgba(255,255,255,.18) !important;color:#fff !important;font-size:20px !important;transition:background .15s !important}",
    R + "button.cb-nav:hover{background:rgba(255,255,255,.24) !important}",
    R + ".cb-grid{position:relative !important;display:grid !important;grid-template-columns:repeat(7,1fr) !important;row-gap:4px !important;text-align:center !important}",
    R + ".cb-grid > span{font-size:11px !important;font-weight:600 !important;letter-spacing:.06em !important;color:rgba(255,255,255,.55) !important;padding:2px 0 6px !important}",
    R + ".cb-cell{position:relative !important;display:grid !important;place-items:center !important;height:48px !important}",
    R + ".cb-cell.join::after{content:'' !important;position:absolute !important;top:6px !important;bottom:6px !important;left:50% !important;width:100% !important;background:rgba(255,255,255,.16) !important;z-index:0 !important}",
    R + "button.cb-day{all:unset !important;box-sizing:border-box !important;position:relative !important;z-index:1 !important;width:42px !important;height:42px !important;border-radius:14px !important;display:grid !important;place-items:center !important;cursor:pointer !important;font:600 16px/1 inherit !important;color:#fff !important;font-variant-numeric:tabular-nums !important;transition:transform .18s cubic-bezier(.2,.9,.3,1.4),background .15s !important}",
    R + "button.cb-day:hover{background:rgba(255,255,255,.12) !important}",
    R + "button.cb-day.is-out{color:rgba(255,255,255,.3) !important}",
    R + "button.cb-day.is-past{color:rgba(255,255,255,.45) !important}",
    R + "button.cb-day.is-today{box-shadow:inset 0 0 0 1.5px rgba(230,196,141,.85) !important;color:#e6c48d !important;font-weight:700 !important}",
    R + "button.cb-day.is-on{background:#fff !important;color:#a44840 !important;font-weight:800 !important;box-shadow:0 6px 14px rgba(0,0,0,.25) !important;transform:scale(1.02) !important}",
    R + "button.cb-day:active{transform:scale(.9) !important}",
    R + ".cb-summary{position:relative !important;margin:12px 4px 0 !important;padding-top:12px !important;border-top:1px solid rgba(255,255,255,.16) !important;display:flex !important;flex-wrap:wrap !important;align-items:center !important;gap:8px 10px !important;font-size:14px !important;color:rgba(255,255,255,.8) !important}",
    R + ".cb-pill{display:inline-flex !important;align-items:center !important;gap:7px !important;padding:5px 11px !important;border-radius:999px !important;background:rgba(255,255,255,.14) !important;font-weight:700 !important;color:#fff !important;font-size:13px !important}",
    R + ".cb-pill i{width:7px !important;height:7px !important;border-radius:50% !important;background:#e6c48d !important;display:inline-block !important}",
    R + ".cb-days-text{flex-basis:100% !important;font-weight:600 !important;color:#fff !important;font-size:15px !important}",
    R + "button.cb-clear{all:unset !important;margin-left:auto !important;cursor:pointer !important;padding:5px 11px !important;border-radius:999px !important;background:rgba(255,255,255,.1) !important;color:rgba(255,255,255,.88) !important;font-size:13px !important;font-weight:600 !important}",
    R + "button.cb-clear:hover{background:rgba(255,255,255,.2) !important}",
    R + ".cb-check{display:flex !important;gap:12px !important;align-items:center !important;padding:12px 14px !important;border-radius:16px !important;border:1px solid #efdcd8 !important;background:#fff !important;margin:0 0 8px !important;cursor:pointer !important;font-weight:500 !important;transition:border-color .15s,box-shadow .15s !important}",
    R + ".cb-check:has(input:checked){border-color:#a44840 !important;box-shadow:0 0 0 3px rgba(164,72,64,.12) !important}",
    R + ".cb-check input{width:20px !important;height:20px !important;margin:0 !important;accent-color:#a44840 !important;flex:none !important}",
    R + ".cb-check span{display:flex !important;flex-direction:column !important;gap:2px !important}",
    R + ".cb-check small{color:#8a7773 !important;font-size:13px !important}",
    R + ".cb-meetings{max-height:360px !important;overflow:auto !important}"
  ].join("\n");
  document.head.appendChild(css);

  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  var iso = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  var parse = function (v) { var p = v.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  var gap = function (a, b) { return Math.round((parse(b) - parse(a)) / 86400000); };
  var monthShort = function (v) { return parse(v).toLocaleDateString("es-ES", { month: "short" }).replace(/\./g, ""); };

  // Same wording as the app: «24–28 dic 2026», «24, 25 y 31 dic 2026 · 1, 2 y 4 ene 2027».
  function summary(input) {
    var days = Array.from(new Set(input)).sort();
    if (!days.length) return "";
    var allRun = days.every(function (d, i) { return i === 0 || gap(days[i - 1], d) === 1; });
    if (days.length > 1 && allRun) {
      var a = days[0], b = days[days.length - 1];
      if (a.slice(0, 7) === b.slice(0, 7)) return Number(a.slice(8)) + "–" + Number(b.slice(8)) + " " + monthShort(b) + " " + b.slice(0, 4);
      return Number(a.slice(8)) + " " + monthShort(a) + (a.slice(0, 4) !== b.slice(0, 4) ? " " + a.slice(0, 4) : "") + " – " + Number(b.slice(8)) + " " + monthShort(b) + " " + b.slice(0, 4);
    }
    var groups = [];
    days.forEach(function (d) { var g = groups[groups.length - 1]; if (g && g[0].slice(0, 7) === d.slice(0, 7)) g.push(d); else groups.push([d]); });
    var oneYear = days[0].slice(0, 4) === days[days.length - 1].slice(0, 4);
    return groups.map(function (g, gi) {
      var parts = [];
      for (var i = 0; i < g.length;) {
        var j = i;
        while (j + 1 < g.length && gap(g[j], g[j + 1]) === 1) j++;
        if (j - i >= 2) parts.push(Number(g[i].slice(8)) + "–" + Number(g[j].slice(8)));
        else for (var k = i; k <= j; k++) parts.push(String(Number(g[k].slice(8))));
        i = j + 1;
      }
      var text = parts.length > 1 ? parts.slice(0, -1).join(", ") + " y " + parts[parts.length - 1] : parts[0];
      return text + " " + monthShort(g[0]) + (!oneYear || gi === groups.length - 1 ? " " + g[0].slice(0, 4) : "");
    }).join(" · ");
  }
  var daysOf = function (b) {
    if (Array.isArray(b.dias) && b.dias.length) return b.dias.slice().sort();
    var out = [];
    for (var d = parse(b.fecha_inicio); iso(d) <= b.fecha_fin && out.length < 400; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(iso(d));
    return out;
  };

  // Supabase/RLS errors arrive in English; show a clear Spanish message instead.
  function friendly(error) {
    var m = String((error && error.message) || "") + " " + String((error && error.code) || "");
    if (/row-level security|permission denied|42501/i.test(m)) return "Tu rol no tiene permiso para gestionar los días sin reunión (módulo Eventos).";
    if (/calendario_bloqueos_dias_check|Elige al menos un día|rango_check/.test(m)) return "Toca en el calendario al menos un día sin reunión.";
    if (/column .*(dias|eventos)|PGRST204/i.test(m)) return "El servidor aún no admite días sueltos. Inténtalo más tarde.";
    return "No se pudo guardar. Inténtalo de nuevo.";
  }
  function notice(text, error) { msg.textContent = text; msg.className = "form-message" + (error ? " error" : " success"); msg.style.display = "block"; }

  // Notice written from the days and meetings when the message is empty (same text as the app's avisoAutomatico).
  var autoNotice = (lista, reuniones, titulo) => {
    var dias = Array.from(new Set((lista || []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
    if (!dias.length) return "";
    var toDate = d => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8));
    var next = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000) === 1;
    var y = xs => xs.length > 1 ? xs.slice(0, -1).join(", ") + " y " + xs[xs.length - 1] : xs[0];
    var grupos = [];
    dias.forEach(d => { var g = grupos[grupos.length - 1]; if (g && g[0].slice(0, 7) === d.slice(0, 7)) g.push(d); else grupos.push([d]); });
    var textos = grupos.map(g => {
      var partes = [];
      for (var i = 0; i < g.length;) {
        var j = i; while (j + 1 < g.length && next(g[j], g[j + 1])) j++;
        if (j - i >= 2) partes.push("del " + +g[i].slice(8) + " al " + +g[j].slice(8)); else for (var k = i; k <= j; k++) partes.push(String(+g[k].slice(8)));
        i = j + 1;
      }
      return (partes[0].startsWith("del ") ? "" : "el ") + y(partes) + " de " + toDate(g[0]).toLocaleDateString("es-ES", { month: "long" });
    });
    var t = String(titulo || "").trim();
    var quien = !(reuniones && reuniones.length) ? "reuniones" : reuniones.length === 1 && t && String(reuniones[0]).trim().toLowerCase().startsWith(t.toLowerCase()) ? t : reuniones.map(r => String(r).trim()).join(" ni ");
    return "No tendremos " + quien + " " + textos.join(", ni ") + ".";
  };
  // Empty message → the placeholder shows the notice that will be written automatically.
  function updateHint() {
    var input = document.getElementById("calendarBlockMessage"); if (!input) return;
    var days = Array.from(selected).sort();
    var ids = allBox.checked ? [] : Array.from(meetingsBox.querySelectorAll("input:checked")).map(function (i) { return i.value; });
    input.placeholder = days.length ? autoNotice(days, typeof namesOf === "function" ? namesOf(ids) : [], document.getElementById("calendarBlockTitle").value) : "Se escribe solo al elegir los días";
  }

  // ---------- Day picker (loose days) ----------
  var selected = new Set();
  var month = new Date(); month = new Date(month.getFullYear(), month.getMonth(), 1);
  function paintDays() {
    var offset = (month.getDay() + 6) % 7, count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(), today = iso(new Date());
    var name = month.toLocaleDateString("es-ES", { month: "long" });
    var html = '<div class="cb-head"><div class="cb-title"><span class="cb-year">' + month.getFullYear() + '</span><span class="cb-month">' + esc(name.charAt(0).toUpperCase() + name.slice(1)) + '</span></div>' +
      '<button type="button" class="cb-nav" data-step="-1" aria-label="Mes anterior">‹</button><button type="button" class="cb-nav" data-step="1" aria-label="Mes siguiente">›</button></div>' +
      '<div class="cb-grid"><span>LUN</span><span>MAR</span><span>MIÉ</span><span>JUE</span><span>VIE</span><span>SÁB</span><span>DOM</span>';
    // Full weeks; neighbouring months' days shown lighter (and selectable).
    var cells = Math.ceil((offset + count) / 7) * 7;
    for (var i = 0; i < cells; i++) {
      var d = new Date(month.getFullYear(), month.getMonth(), i - offset + 1), key = iso(d), on = selected.has(key);
      var nextKey = iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
      var join = on && i % 7 < 6 && selected.has(nextKey);
      var cls = "cb-day" + (on ? " is-on" : "") + (key === today ? " is-today" : "") + (d.getMonth() !== month.getMonth() ? " is-out" : (key < today ? " is-past" : ""));
      html += '<div class="cb-cell' + (join ? " join" : "") + '"><button type="button" class="' + cls + '" data-day="' + key + '" aria-pressed="' + on + '" aria-label="' +
        esc(d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })) + '">' + d.getDate() + "</button></div>";
    }
    html += "</div>";
    var days = Array.from(selected).sort(), months = new Set(days.map(function (x) { return x.slice(0, 7); })).size;
    html += '<div class="cb-summary">' + (days.length
      ? '<span class="cb-pill"><i></i>' + days.length + (days.length === 1 ? " día" : " días") + (months > 1 ? " · " + months + " meses" : "") + '</span><button type="button" class="cb-clear" data-clear>✕ Quitar</button><span class="cb-days-text">' + esc(summary(days)) + "</span>"
      : "Toca los días sin reunión.") + "</div>";
    daysBox.innerHTML = html;
    updateHint();
  }
  daysBox.addEventListener("click", function (event) {
    var step = event.target.closest("[data-step]"), day = event.target.closest("[data-day]"), clear = event.target.closest("[data-clear]");
    if (step) month = new Date(month.getFullYear(), month.getMonth() + Number(step.dataset.step), 1);
    if (day) { if (selected.has(day.dataset.day)) selected.delete(day.dataset.day); else selected.add(day.dataset.day); }
    if (clear) selected.clear();
    if (step || day || clear) paintDays();
  });

  // ---------- Meetings ----------
  var meetings = [];
  async function loadMeetings() {
    var res = await client.from("eventos").select("id,titulo,horario,activa").order("orden", { ascending: true });
    meetings = res.error ? [] : (res.data || []);
    meetingsBox.innerHTML = meetings.length ? meetings.map(function (e) {
      return '<label class="cb-check"><input type="checkbox" value="' + esc(e.id) + '" /> <span><strong>' + esc(e.titulo) + "</strong><small>" + esc(e.horario || "") + (e.activa ? "" : " · oculta") + "</small></span></label>";
    }).join("") : '<div class="admin-empty">No se pudieron cargar las reuniones.</div>';
  }
  allBox.addEventListener("change", function () { meetingsBox.hidden = allBox.checked; updateHint(); });
  meetingsBox.addEventListener("change", updateHint);
  document.getElementById("calendarBlockTitle").addEventListener("input", updateHint);
  var namesOf = function (ids) { return meetings.filter(function (e) { return ids.some(function (id) { return String(id) === String(e.id); }); }).map(function (e) { return e.titulo; }); };

  // ---------- List ----------
  async function load() {
    var res = await client.from("calendario_bloqueos").select("*").order("fecha_inicio", { ascending: true });
    if (res.error) { list.innerHTML = '<div class="admin-empty">No se pudieron cargar.</div>'; console.warn("calendario_bloqueos", res.error); return; }
    list.innerHTML = res.data.length ? res.data.map(function (b) {
      var days = daysOf(b), ids = Array.isArray(b.eventos) ? b.eventos : [];
      var scope = ids.length ? (namesOf(ids).join(", ") || ids.length + (ids.length === 1 ? " reunión" : " reuniones")) : "Todas las reuniones";
      return '<div class="admin-content-row"><div><strong>' + esc(b.titulo) + (b.activa ? "" : ' <span style="font-size:12px;font-weight:600;color:#8a7773">· Pausado</span>') + "</strong><small>" +
        esc(summary(days) + " · " + days.length + (days.length === 1 ? " día" : " días") + " · " + scope) + (b.mensaje ? " · " + esc(b.mensaje) : "") +
        '</small></div><div class="admin-content-actions"><button type="button" class="admin-import-btn" data-block-toggle="' + esc(b.id) + '" data-active="' + b.activa + '">' + (b.activa ? "Pausar" : "Publicar") +
        '</button><button type="button" class="admin-import-btn" data-block-delete="' + esc(b.id) + '" data-title="' + esc(b.titulo) + '">Eliminar</button></div></div>';
    }).join("") : '<div class="admin-empty">Nada programado.</div>';
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    var days = Array.from(selected).sort();
    if (!days.length) { notice("Toca en el calendario al menos un día sin reunión.", true); return; }
    var ids = allBox.checked ? null : Array.from(meetingsBox.querySelectorAll("input:checked")).map(function (i) { return Number(i.value); });
    if (ids && !ids.length) { notice("Elige al menos una reunión, o marca «Todas las reuniones».", true); return; }
    var result = await client.from("calendario_bloqueos").insert({
      titulo: document.getElementById("calendarBlockTitle").value.trim(),
      mensaje: document.getElementById("calendarBlockMessage").value.trim() || null,
      fecha_inicio: days[0], fecha_fin: days[days.length - 1], dias: days, eventos: ids
    });
    if (result.error) { notice(friendly(result.error), true); return; }
    form.reset(); selected.clear(); meetingsBox.hidden = true; paintDays();
    notice("Publicado en el calendario de la web y la app."); await load();
  });
  list.addEventListener("click", async function (event) {
    var toggle = event.target.closest("[data-block-toggle]"), del = event.target.closest("[data-block-delete]");
    if (toggle) { var r = await client.from("calendario_bloqueos").update({ activa: toggle.dataset.active !== "true" }).eq("id", toggle.dataset.blockToggle); if (r.error) notice(friendly(r.error), true); await load(); }
    if (del && !window.confirm("¿Eliminar «" + (del.dataset.title || "") + "»? Esas reuniones volverán a mostrarse en la web y la app y a avisarse esos días. Esta acción no se puede deshacer.")) return;
    if (del) { var d = await client.from("calendario_bloqueos").delete().eq("id", del.dataset.blockDelete); if (d.error) notice(friendly(d.error), true); await load(); }
  });

  paintDays();
  loadMeetings().then(load);
})();
