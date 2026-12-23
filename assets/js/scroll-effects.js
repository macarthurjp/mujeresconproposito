// Scroll effects for the public pages (Apple-style, subtle):
//  1. Reading progress bar at the top.
//  2. Sections appear with a soft rise + fade (one single effect; elements that
//     premium.js already reveals are skipped, so nothing animates twice).
//  3. Parallax on the home hero photo.
//  4. Photos enter with a gentle zoom + fade (also photos loaded later).
// With "Reduce motion" enabled only the progress bar remains.
(function () {
  "use strict";
  var root = document.documentElement;
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ease = "cubic-bezier(.22,1,.36,1)";

  var css = [
    "#mcpScrollProgress{position:fixed;top:0;left:0;right:0;height:3px;z-index:3000;pointer-events:none;transform-origin:0 50%;transform:scaleX(0);",
    "background:linear-gradient(90deg,#a64b43,#c99a5b);box-shadow:0 0 8px rgba(166,75,67,.35);will-change:transform}",
    ".mcp-rise{opacity:0;transform:translate3d(0,26px,0);transition:opacity .9s " + ease + ",transform .9s " + ease + ";transition-delay:var(--mcp-delay,0ms)}",
    ".mcp-rise.mcp-in{opacity:1;transform:none}",
    ".mcp-zoom{opacity:0;transform:scale(.94);transition:opacity .8s " + ease + ",transform 1.1s " + ease + "}",
    ".mcp-zoom.mcp-in{opacity:1;transform:none}",
    "@media(prefers-reduced-motion:reduce){.mcp-rise,.mcp-zoom{opacity:1!important;transform:none!important;transition:none!important}}"
  ].join("");
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  /* 1. Progress bar --------------------------------------------------- */
  var bar = document.createElement("div");
  bar.id = "mcpScrollProgress";
  bar.setAttribute("aria-hidden", "true");
  document.body.appendChild(bar);

  /* 3. Parallax targets ---------------------------------------------- */
  var hero = document.querySelector(".hero-premium");
  // The whole card moves (photo + decorative frame + seal), so they never separate.
  var heroPhoto = hero && hero.querySelector(".hero-logo-card");
  var heroSeal = hero && hero.querySelector(".p-hero-seal");
  var heroCopy = hero && hero.querySelector(".hero-premium-content");
  if (!reduceMotion && heroPhoto) {
    [heroPhoto, heroSeal, heroCopy].forEach(function (n) { if (n) n.style.willChange = "translate"; });
  }

  var ticking = false;
  function onFrame() {
    ticking = false;
    var max = root.scrollHeight - window.innerHeight;
    var y = window.scrollY || window.pageYOffset || 0;
    bar.style.transform = "scaleX(" + (max > 0 ? Math.min(1, Math.max(0, y / max)) : 0) + ")";

    if (!reduceMotion && heroPhoto) {
      var h = hero.offsetHeight || 1;
      if (y <= h * 1.2) {
        var small = window.innerWidth < 760;
        // `translate` (not `transform`) so it combines with the seal's floating animation.
        heroPhoto.style.translate = "0 " + (-y * (small ? 0.05 : 0.09)).toFixed(1) + "px";
        if (heroSeal) heroSeal.style.translate = "0 " + (-y * (small ? 0.04 : 0.07)).toFixed(1) + "px";
        if (heroCopy) {
          heroCopy.style.translate = "0 " + (y * 0.04).toFixed(1) + "px";
          heroCopy.style.opacity = String(Math.max(0.6, 1 - y / (h * 2)).toFixed(3));
        }
      }
    }
  }
  function requestFrame() { if (!ticking) { ticking = true; window.requestAnimationFrame(onFrame); } }
  window.addEventListener("scroll", requestFrame, { passive: true });
  window.addEventListener("resize", requestFrame, { passive: true });
  onFrame();

  if (reduceMotion || !("IntersectionObserver" in window)) return;

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add("mcp-in");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.06, rootMargin: "0px 0px -6% 0px" });

  /* 2. Soft rise ----------------------------------------------------- */
  var RISE = "main > section, main > article, .page-card, .store-section, .store-card, .auth-card";
  function addRise(node, i) {
    if (node.classList.contains("mcp-rise") || node.classList.contains("hero-premium")) return;
    // premium.js already animates these (or their children): never animate twice.
    if (node.classList.contains("p-reveal") || node.querySelector(".p-reveal") || node.closest(".p-reveal")) return;
    if (node.closest(".mcp-rise")) return;
    node.style.setProperty("--mcp-delay", Math.min(i % 4, 3) * 70 + "ms");
    node.classList.add("mcp-rise");
    observer.observe(node);
  }

  /* 4. Photo zoom ---------------------------------------------------- */
  var SKIP_IMG = "header, nav, footer, dialog, .modal, [role=dialog], .hero-premium, button, .btn, .calendar-card, #mcpDateCalendar, .mt-live-banner, .poster-media";
  function addZoom(img) {
    if (img.classList.contains("mcp-zoom") || img.closest(SKIP_IMG)) return;
    var w = img.getAttribute("width");
    if (w && Number(w) < 96) return; // icons and avatars stay as they are
    img.classList.add("mcp-zoom");
    observer.observe(img);
  }

  function scan(scope) {
    Array.prototype.forEach.call(scope.querySelectorAll(RISE), addRise);
    Array.prototype.forEach.call(scope.querySelectorAll("main img"), addZoom);
  }

  // premium.js (also deferred) runs first on the home page; wait a tick to see its marks.
  window.setTimeout(function () {
    scan(document);
    var main = document.querySelector("main");
    if (!main || !("MutationObserver" in window)) return;
    // Photos and cards that arrive later (gallery, posters, store products).
    new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes, function (n) {
          if (n.nodeType !== 1) return;
          if (n.matches && n.matches("img")) addZoom(n);
          if (n.matches && n.matches(".store-card")) addRise(n, 0);
          if (n.querySelectorAll) {
            Array.prototype.forEach.call(n.querySelectorAll("img"), addZoom);
            Array.prototype.forEach.call(n.querySelectorAll(".store-card"), addRise);
          }
        });
      });
    }).observe(main, { childList: true, subtree: true });
  }, 0);
})();
