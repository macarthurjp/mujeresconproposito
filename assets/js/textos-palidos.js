// 2026-12-14 · Texto pálido dentro de cada campo, como en el login, en toda la web (y el mismo tono que la app: #a99a97).
// Si un campo de texto no trae su propio texto de ejemplo, se usa el nombre de su etiqueta. También para los campos que
// se crean después (formularios y diálogos), gracias a un MutationObserver. Sin dependencias.
(function () {
  var TIPOS = /^(text|email|tel|number|search|url|password)$/;
  var estilo = document.createElement("style");
  estilo.textContent = ":root body :is(input, textarea)::placeholder { color: #a99a97 !important; -webkit-text-fill-color: #a99a97 !important; opacity: 1 !important; font-weight: 400 !important; }";
  document.head.appendChild(estilo);

  function limpiar(t) {
    return String(t || "").replace(/\(opcional\)|\*/gi, "").replace(/\s+/g, " ").replace(/[:·]\s*$/, "").trim();
  }
  function textoPropio(nodo) {   // solo el texto directo de la etiqueta (sin ayudas, contadores ni el propio campo)
    var t = "";
    for (var i = 0; i < nodo.childNodes.length; i++) {
      var c = nodo.childNodes[i];
      if (c.nodeType === 3) t += c.textContent;
      else if (c.nodeType === 1 && /^(SPAN|STRONG|B|EM)$/.test(c.tagName) && !c.querySelector("input,textarea,select")) t += " " + c.textContent;
    }
    return limpiar(t);
  }
  function etiqueta(input) {
    if (input.id) {
      var l = document.querySelector('label[for="' + (window.CSS && CSS.escape ? CSS.escape(input.id) : input.id) + '"]');
      if (l) { var t = textoPropio(l); if (t) return t; }
    }
    var envolvente = input.closest("label");
    if (envolvente) { var t2 = textoPropio(envolvente); if (t2) return t2; }
    return limpiar(input.getAttribute("aria-label"));
  }
  function aplicar(input) {
    if (!input || input.dataset.textoPalido || input.getAttribute("placeholder")) return;
    if (input.tagName === "INPUT" && !TIPOS.test(input.type)) return;
    var t = etiqueta(input);
    input.dataset.textoPalido = "1";
    if (t && t.length <= 60) input.setAttribute("placeholder", t);
  }
  function recorrer(raiz) {
    if (!raiz || !raiz.querySelectorAll) return;
    if (raiz.matches && raiz.matches("input,textarea")) aplicar(raiz);
    raiz.querySelectorAll("input,textarea").forEach(aplicar);
  }
  function iniciar() {
    recorrer(document.body);
    new MutationObserver(function (cambios) {
      cambios.forEach(function (c) { c.addedNodes.forEach(function (n) { if (n.nodeType === 1) setTimeout(function () { recorrer(n); }, 0); }); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
