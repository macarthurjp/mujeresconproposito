const isLocalResetOrigin = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
let resetLocalConfig = null;
if (isLocalResetOrigin) {
  try { resetLocalConfig = JSON.parse(window.localStorage.getItem("mcp930.localSupabase") || "null"); } catch (_) {}
}
const SUPABASE_URL = isLocalResetOrigin ? String(resetLocalConfig?.url || "").trim() : "https://jkunywiyiyidhyodsbfh.supabase.co";
const SUPABASE_ANON_KEY = isLocalResetOrigin ? String(resetLocalConfig?.anonKey || "").trim() : "sb_publishable_To7eDo0ZnOqm9AjlkJ7u6A_pNMFvRjX";

const hasResetConfig = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)
  && (!isLocalResetOrigin || SUPABASE_URL.startsWith("http://127.0.0.1:") || SUPABASE_URL.startsWith("http://localhost:"));
const resetClient = hasResetConfig ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const newPasswordInput = document.getElementById("newPassword");
const confirmPasswordInput = document.getElementById("confirmPassword");
const savePasswordBtn = document.getElementById("savePasswordBtn");
const resetPasswordMsg = document.getElementById("resetPasswordMsg");

function showResetMessage(text, ok = false) {
  if (!resetPasswordMsg) return;
  resetPasswordMsg.style.display = "block";
  resetPasswordMsg.className = `form-message ${ok ? "ok" : "err"}`;
  resetPasswordMsg.textContent = text;
}

if (!resetClient) {
  showResetMessage("Configura primero el Supabase local desde la página de administración.");
  if (savePasswordBtn) savePasswordBtn.disabled = true;
}

function getLinkErrorDescription() {
  const params = new URLSearchParams((window.location.hash || "").replace(/^#/, ""));
  const description = params.get("error_description");
  return description ? description.replace(/\+/g, " ") : "";
}

const HOME_URL = "index.html";
const REDIRECT_SECONDS = 4;

/** Replaces the form with a success state and takes the user to the home page (or to Mi Tienda Solidaria for collaborators). */
function showResetSuccess(colaborador = false) {
  const destino = colaborador ? "mi-tienda.html" : HOME_URL;
  const card = document.querySelector(".private-access-card");
  if (!card) { window.location.replace(destino); return; }
  card.classList.add("reset-done");
  card.innerHTML = `
    <img class="private-access-brand" src="assets/images/logo.webp?v=2" alt="Mujeres con Propósito" />
    <div class="reset-check" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
    <span class="private-access-eyebrow">Listo</span>
    <h3>Contraseña creada</h3>
    <p role="status">${colaborador ? "Tu cuenta está lista. Te llevamos a Mi Tienda Solidaria" : "Ya puedes iniciar sesión con tu nueva contraseña. Te llevamos a la página principal"} en <strong id="resetCountdown">${REDIRECT_SECONDS}</strong> s.</p>
    ${colaborador
      ? `<a class="btn reset-home-btn" href="mi-tienda.html">Entrar en Mi Tienda</a>`
      : `<a class="btn reset-home-btn" href="${HOME_URL}">Ir a la página principal</a>
    <a class="reset-panel-link" href="admin.html">Entrar al panel</a>`}
    <div class="reset-bar"><span></span></div>`;
  let left = REDIRECT_SECONDS;
  const counter = document.getElementById("resetCountdown");
  const tick = setInterval(() => {
    left -= 1;
    if (counter) counter.textContent = String(Math.max(left, 0));
    if (left <= 0) { clearInterval(tick); window.location.replace(destino); }
  }, 1000);
}

async function ensureRecoverySession() {
  const { data } = await resetClient.auth.getSession();
  if (data?.session) return true;

  return new Promise((resolve) => {
    const timeout = setTimeout(async () => {
      subscription.unsubscribe();
      const refreshed = await resetClient.auth.getSession();
      resolve(Boolean(refreshed.data?.session));
    }, 4000);

    const { data: { subscription } } = resetClient.auth.onAuthStateChange((event, session) => {
      if (session) {
        clearTimeout(timeout);
        subscription.unsubscribe();
        resolve(true);
      }
    });
  });
}

savePasswordBtn?.addEventListener("click", async function () {
  if (!resetClient) return;
  const password = newPasswordInput?.value || "";
  const confirmPassword = confirmPasswordInput?.value || "";

  if (password.length < 8) {
    showResetMessage("La contraseña debe tener al menos 8 caracteres.");
    newPasswordInput?.focus();
    return;
  }

  if (password !== confirmPassword) {
    showResetMessage("Las contraseñas no coinciden.");
    confirmPasswordInput?.focus();
    return;
  }

  savePasswordBtn.disabled = true;
  savePasswordBtn.textContent = "Guardando...";

  try {
    const hasSession = await ensureRecoverySession();
    if (!hasSession) {
      throw new Error("No hay una sesión de recuperación activa.");
    }

    const { error } = await resetClient.auth.updateUser({ password });
    if (error) throw error;

    newPasswordInput.value = "";
    confirmPasswordInput.value = "";
    // Tienda Solidaria: si la cuenta tiene una invitación de colaborador pendiente (o ya es colaborador), va a Mi Tienda.
    let colaborador = false;
    try {
      const inv = await resetClient.rpc("tienda_colab_mi_invitacion");
      colaborador = Boolean(!inv.error && inv.data);
      // Solo quien tiene una tienda de colaborador vinculada. No basta el permiso «store_portal.access»: el superadministrador
      // también lo tiene y acabaría en Mi Tienda con «Sin acceso».
      if (!colaborador) {
        const p = await resetClient.rpc("tienda_portal_perfil");
        colaborador = !p.error && Boolean(p.data);
      }
    } catch (_) { colaborador = false; }
    // 2026-12-13: el colaborador CONSERVA la sesión recién creada y entra directo en Mi Tienda (misma sesión del navegador):
    // solo tiene que pulsar «Aceptar y entrar», sin volver a escribir correo y contraseña. El resto cierra sesión como antes.
    if (!colaborador) await resetClient.auth.signOut({ scope: "local" }).catch(() => {});
    showResetSuccess(colaborador);
    return;
  } catch (error) {
    console.error(error);
    showResetMessage("No se pudo cambiar la contraseña. Abre de nuevo el enlace del correo.");
  } finally {
    savePasswordBtn.disabled = false;
    savePasswordBtn.textContent = "Guardar";
  }
});

newPasswordInput?.addEventListener("keydown", function (event) {
  if (event.key === "Enter") {
    event.preventDefault();
    confirmPasswordInput?.focus();
  }
});

confirmPasswordInput?.addEventListener("keydown", function (event) {
  if (event.key === "Enter") {
    event.preventDefault();
    savePasswordBtn?.click();
  }
});

const linkError = getLinkErrorDescription();
if (linkError) {
  showResetMessage(`El enlace no es válido: ${linkError}. Pide que te envíen uno nuevo y ábrelo directo (sin vista previa de un escáner de correo) apenas te llegue.`);
} else {
  newPasswordInput?.focus();
}
