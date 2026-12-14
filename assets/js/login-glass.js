// Login con cristal esmerilado (2026-12-14): botón «Ver / Ocultar» de la contraseña. Sin dependencias.
(function () {
  document.addEventListener("click", function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest("[data-glass-eye]") : null;
    if (!btn) return;
    var input = btn.parentElement && btn.parentElement.querySelector("input");
    if (!input) return;
    var mostrar = input.type === "password";
    input.type = mostrar ? "text" : "password";
    btn.textContent = mostrar ? "Ocultar" : "Ver";
    btn.setAttribute("aria-label", mostrar ? "Ocultar contraseña" : "Mostrar contraseña");
    input.focus();
  });
})();
