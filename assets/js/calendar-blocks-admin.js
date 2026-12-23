(function () {
  "use strict";
  var form = document.getElementById("calendarBlockForm");
  if (!form) return;
  var list = document.getElementById("calendarBlocksList");
  var msg = document.getElementById("calendarBlockMsg");
  var client = window.McpSupabase && window.McpSupabase.getSupabaseBrowserClient && window.McpSupabase.getSupabaseBrowserClient();
  if (!client) return;
  var esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  var date = function (v) { return new Date(v + "T12:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }); };
  // Supabase/RLS errors arrive in English; show a clear Spanish message instead.
  function friendly(error) {
    var m = String((error && error.message) || "");
    if (/row-level security|permission denied|42501/i.test(m + " " + (error && error.code))) return "Tu rol no tiene permiso para gestionar periodos del calendario (módulo Eventos).";
    if (/calendario_bloqueos_rango_check/.test(m)) return "La fecha final debe ser igual o posterior a la inicial.";
    return "No se pudo guardar. Inténtalo de nuevo.";
  }
  function notice(text, error) { msg.textContent = text; msg.className = "form-message" + (error ? " error" : " success"); msg.style.display = "block"; }
  async function load() {
    var res = await client.from("calendario_bloqueos").select("id,titulo,mensaje,fecha_inicio,fecha_fin,activa").order("fecha_inicio", { ascending: true });
    if (res.error) { list.innerHTML = '<div class="admin-empty">No se pudieron cargar los periodos.</div>'; console.warn("calendario_bloqueos", res.error); return; }
    list.innerHTML = res.data.length ? res.data.map(function (b) { return '<div class="admin-content-row"><div><strong>' + esc(b.titulo) + (b.activa ? "" : ' <span style="font-size:12px;font-weight:600;color:#8a7773">· Pausado</span>') + '</strong><small>' + esc(date(b.fecha_inicio) + " — " + date(b.fecha_fin)) + (b.mensaje ? " · " + esc(b.mensaje) : "") + '</small></div><div class="admin-content-actions"><button type="button" class="admin-import-btn" data-block-toggle="' + esc(b.id) + '" data-active="' + b.activa + '">' + (b.activa ? "Pausar" : "Publicar") + '</button><button type="button" class="admin-import-btn" data-block-delete="' + esc(b.id) + '" data-title="' + esc(b.titulo) + '">Eliminar</button></div></div>'; }).join("") : '<div class="admin-empty">No hay periodos bloqueados.</div>';
  }
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    var start = document.getElementById("calendarBlockStart").value, end = document.getElementById("calendarBlockEnd").value;
    if (end < start) { notice("La fecha final debe ser igual o posterior a la inicial.", true); return; }
    var result = await client.from("calendario_bloqueos").insert({ titulo: document.getElementById("calendarBlockTitle").value.trim(), mensaje: document.getElementById("calendarBlockMessage").value.trim() || null, fecha_inicio: start, fecha_fin: end });
    if (result.error) { notice(friendly(result.error), true); return; }
    form.reset(); notice("Periodo publicado en el calendario."); await load();
  });
  list.addEventListener("click", async function (event) {
    var toggle = event.target.closest("[data-block-toggle]"), del = event.target.closest("[data-block-delete]");
    if (toggle) { var r = await client.from("calendario_bloqueos").update({ activa: toggle.dataset.active !== "true" }).eq("id", toggle.dataset.blockToggle); if (r.error) notice(friendly(r.error), true); await load(); }
    if (del && !window.confirm("¿Eliminar el periodo «" + (del.dataset.title || "") + "»? Dejará de mostrarse en la web y en la app, y los avisos de reuniones volverán a enviarse esas fechas. Esta acción no se puede deshacer.")) return;
    if (del) { var d = await client.from("calendario_bloqueos").delete().eq("id", del.dataset.blockDelete); if (d.error) notice(friendly(d.error), true); await load(); }
  });
  load();
})();
