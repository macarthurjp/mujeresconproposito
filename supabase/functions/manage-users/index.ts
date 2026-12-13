import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { corsHeaders, jsonResponse, requiredEnv } from "../_shared/http.ts";
import { sendEmail } from "../_shared/email.ts";
import { invitacionColaboradorEmail } from "./invitacion.ts";

// Module access now comes from roles (Roles y permisos). Only personal preferences remain here.
const ASSIGNABLE_PERMISSIONS = new Set(["birthday_calendar"]);
const RETIRED_PERMISSIONS = new Set(["editor", "read_export", "reviewer", "crud"]);

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function normalizeNombre(value: unknown) {
  return String(value || "").trim().slice(0, 120);
}

function parsePermissions(value: unknown): string[] | null {
  // Older app/web versions may still send retired toggles: ignore them instead of failing.
  const requested = (Array.isArray(value) ? value : []).filter((p) => !(typeof p === "string" && RETIRED_PERMISSIONS.has(p)));
  if (!requested.every((p) => typeof p === "string" && ASSIGNABLE_PERMISSIONS.has(p))) return null;
  return Array.from(new Set<string>(["read_only", ...requested]));
}

const ROL_COLABORADOR = "00000000-0000-4000-8000-00000000c01a"; // public.tienda_rol_colaborador()

/** Motivo por el que una cuenta EXISTENTE no puede vincularse como colaborador (mismas reglas que tienda_colab_aceptar), o null. */
// deno-lint-ignore no-explicit-any
async function conflictoCuentaColaborador(admin: any, userId: string, vendedorId: string): Promise<string | null> {
  const { data: ur } = await admin.from("user_roles").select("is_super_admin,is_revoked").eq("user_id", userId).maybeSingle();
  if (ur?.is_revoked) return "Esa cuenta tiene el acceso revocado en MCP930. Usa otro correo para la tienda o restaura antes la cuenta.";
  if (ur?.is_super_admin) return "Esa cuenta es de Super Admin en MCP930 y no puede ser colaborador. Usa otro correo para la tienda.";
  const { data: asignacion } = await admin.from("admin_role_assignments").select("role_id,admin_roles(name)").eq("user_id", userId).maybeSingle();
  if (asignacion && asignacion.role_id !== ROL_COLABORADOR) {
    const rol = Array.isArray(asignacion.admin_roles) ? asignacion.admin_roles[0]?.name : asignacion.admin_roles?.name;
    return `Esa cuenta tiene el rol «${rol || "administrativo"}» en MCP930 y una cuenta solo puede tener un rol. Usa otro correo para la tienda o quita antes ese rol en Usuarios y roles.`;
  }
  const { data: permisos } = await admin.from("admin_user_permission_overrides").select("permission_key").eq("user_id", userId).eq("allowed", true).limit(1);
  if (permisos?.length) return "Esa cuenta tiene permisos administrativos individuales en MCP930. Usa otro correo para la tienda o quítale antes esos permisos en Usuarios y roles.";
  const { data: otra } = await admin.from("tienda_vendedores").select("id,nombre_comercial").eq("user_id", userId).neq("id", vendedorId).limit(1);
  if (otra?.length) return `Esa cuenta ya está vinculada al colaborador «${otra[0].nombre_comercial}». Una cuenta solo puede gestionar una ficha.`;
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ ok: false, error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) return jsonResponse({ ok: false, error: "Sesión requerida." }, 401);

    const supabaseUrl = requiredEnv("SUPABASE_URL");
    const serviceRoleKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    const { data: userData, error: userError } = await admin.auth.getUser(token);
    const requester = userData?.user;
    if (userError || !requester) return jsonResponse({ ok: false, error: "Sesión inválida." }, 401);

    const body = await req.json();
    const action = String(body.action || "list");

    if (action === "invite_collaborator") {
      // La invitación pertenece a la ficha de colaborador: respeta el permiso granular central
      // store_vendors.manage. El resto de acciones de gestión de usuarios sigue siendo Super Admin.
      const caller = createClient(supabaseUrl, requiredEnv("SUPABASE_ANON_KEY"), {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data: canManageVendors, error: permissionError } = await caller.rpc("has_admin_module_permission", {
        p_module: "store_vendors",
        p_action: "manage",
      });
      if (permissionError || canManageVendors !== true) {
        return jsonResponse({ ok: false, error: "No tienes permiso para invitar colaboradores." }, 403);
      }
    } else {
      const { data: requesterRole } = await admin
        .from("user_roles")
        .select("is_super_admin,is_revoked")
        .eq("user_id", requester.id)
        .maybeSingle();
      if (requesterRole?.is_super_admin !== true || requesterRole.is_revoked === true) {
        return jsonResponse({ ok: false, error: "Solo el Super Admin puede gestionar usuarios." }, 403);
      }
    }

    if (action === "list") {
      const { data: authData, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (listError) throw listError;
      const { data: roles, error: rolesError } = await admin.from("user_roles").select("user_id,email,nombre,is_super_admin,permissions,is_revoked,created_at");
      if (rolesError) throw rolesError;
      const rolesByUser = new Map((roles || []).map((entry) => [entry.user_id, entry]));
      const users = (authData?.users || []).map((user) => {
        const access = rolesByUser.get(user.id);
        return {
          userId: user.id,
          email: user.email || access?.email || "",
          nombre: access?.nombre || "",
          isSuperAdmin: access?.is_super_admin ?? false,
          permissions: access?.permissions ?? ["read_only"],
          isRevoked: access?.is_revoked ?? false,
          createdAt: user.created_at,
          lastSignInAt: user.last_sign_in_at,
          isCurrentUser: user.id === requester.id
        };
      });
      return jsonResponse({ ok: true, users });
    }

    // Read-only: the CONTACT_EMAIL backup address(es) that receive a form when
    // its group in "Destinatarios de correo" has no active recipient.
    if (action === "form_recipients_fallback") {
      const fallback = Array.from(new Set(
        String(Deno.env.get("CONTACT_EMAIL") || "").split(",").map(normalizeEmail).filter(Boolean),
      ));
      return jsonResponse({ ok: true, fallback });
    }

    if (action === "invite") {
      const email = normalizeEmail(body.email);
      const nombre = normalizeNombre(body.nombre);
      const isSuperAdmin = Boolean(body.isSuperAdmin);
      const permissions = parsePermissions(body.permissions);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ ok: false, error: "Escribe un correo válido." }, 400);
      }
      if (!permissions) return jsonResponse({ ok: false, error: "Permisos inválidos." }, 400);

      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: "https://mcp930.org/reset-password.html"
      });
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);
      const userId = data.user?.id;
      if (!userId) throw new Error("Supabase no devolvió el usuario invitado.");
      const { error: roleError } = await admin.from("user_roles").upsert({
        user_id: userId,
        email,
        nombre,
        is_super_admin: isSuperAdmin,
        permissions,
        updated_at: new Date().toISOString()
      });
      if (roleError) throw roleError;
      return jsonResponse({ ok: true, message: "Invitación enviada." });
    }

    // Tienda Solidaria (DR-UX08): «Invitar colaborador» desde su ficha. Usa este mismo servicio de invitaciones y cuentas
    // (sin registro público ni autenticación paralela). La cuenta queda fijada por su identificador al invitar: si el correo
    // ya tiene una cuenta, la vinculación exige confirmarlo expresamente y que la persona la acepte al iniciar sesión.
    if (action === "invite_collaborator") {
      const email = normalizeEmail(body.email);
      const nombre = normalizeNombre(body.nombre);
      const vendedorId = String(body.vendedorId || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ ok: false, error: "Escribe un correo válido." }, 400);
      if (!/^[0-9a-f-]{36}$/i.test(vendedorId)) return jsonResponse({ ok: false, error: "Colaborador no válido." }, 400);
      const { data: vend } = await admin.from("tienda_vendedores").select("id,activo,user_id,nombre_comercial,contacto_email,contacto_telefono").eq("id", vendedorId).maybeSingle();
      if (!vend) return jsonResponse({ ok: false, error: "El colaborador no existe." }, 404);
      if (!vend.activo) return jsonResponse({ ok: false, error: "El colaborador está desactivado: actívalo antes de invitarlo." }, 400);
      if (vend.user_id) return jsonResponse({ ok: false, error: "Este colaborador ya tiene una cuenta vinculada." }, 400);
      const contactoEmail = normalizeEmail(vend.contacto_email);
      const contactoTelefono = String(vend.contacto_telefono || "").trim();
      if (!/^[^\s@"(),:;<>\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/.test(contactoEmail)) {
        return jsonResponse({ ok: false, error: "Completa un correo de contacto comercial válido en la ficha antes de invitar." }, 400);
      }
      if (!/^\+[1-9][0-9]{7,14}$/.test(contactoTelefono)) {
        return jsonResponse({ ok: false, error: "Completa un teléfono de contacto válido con prefijo internacional antes de invitar." }, 400);
      }
      const { data: existente } = await admin.from("user_roles").select("user_id,nombre,email").ilike("email", email).maybeSingle();
      let userId: string;
      let cuentaExistente = false;
      // 2026-12-13: cuenta que todavía no ha creado su contraseña (nunca inició sesión). Al invitarla de nuevo recibe otra vez
      // el enlace «Crear mi contraseña»; si la creó una invitación anterior de ESTE colaborador es un reenvío (sin confirmar).
      let sinActivar = false;
      let reenvio = false;
      const siteUrl = (Deno.env.get("SITE_URL") || "https://mcp930.org").replace(/\/$/, "");
      if (existente?.user_id) {
        // 2026-12-13: mismas reglas que tienda_colab_aceptar, ANTES de enviar nada. Una cuenta tiene un solo rol: si ya es de
        // administración, la invitación se bloquearía al aceptarla. Se avisa ahora, sin crear invitación ni enviar correo.
        const conflicto = await conflictoCuentaColaborador(admin, existente.user_id, vendedorId);
        if (conflicto) return jsonResponse({ ok: false, conflicto: true, error: conflicto }, 409);
        const { data: cuentaAuth } = await admin.auth.admin.getUserById(existente.user_id);
        sinActivar = Boolean(cuentaAuth?.user) && !cuentaAuth?.user?.last_sign_in_at;
        if (sinActivar) {
          const { data: previas } = await admin.from("tienda_colab_invitaciones").select("id").eq("vendedor_id", vendedorId).eq("user_id", existente.user_id).limit(1);
          reenvio = (previas?.length ?? 0) > 0;
        }
        if (!reenvio && body.confirmExisting !== true) {
          return jsonResponse({ ok: false, needsConfirmation: true, cuenta: { nombre: existente.nombre, email: existente.email },
            error: "Ese correo ya tiene una cuenta de MCP930. Confirma que quieres invitar a esa misma cuenta: deberá aceptarlo al iniciar sesión." }, 409);
        }
        userId = existente.user_id;
        cuentaExistente = !reenvio;
      } else {
        // 2026-12-13: correo PROPIO de la tienda (Brevo) con el enlace seguro de invitación. Si el correo propio fallara, se
        // elimina la cuenta recién creada y se recurre a la invitación estándar de Supabase: la invitación nunca se pierde.
        const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo: `${siteUrl}/reset-password.html` } });
        if (linkError) return jsonResponse({ ok: false, error: linkError.message }, 400);
        userId = link.user?.id || "";
        if (!userId) throw new Error("Supabase no devolvió el usuario invitado.");
        try {
          const correo = invitacionColaboradorEmail({ nombre: nombre || null, tienda: vend.nombre_comercial, enlace: link.properties?.action_link, site: siteUrl });
          if (!link.properties?.action_link) throw new Error("Supabase no devolvió el enlace de invitación.");
          const r = await sendEmail({ to: email, subject: correo.subject, html: correo.html });
          if ((r as { skipped?: boolean })?.skipped) throw new Error("Destinatario fuera de EMAIL_ALLOWLIST");
        } catch (e) {
          console.error("Invitación propia no enviada; se usa la estándar de Supabase", e instanceof Error ? e.message : e);
          await admin.auth.admin.deleteUser(userId);
          const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: `${siteUrl}/reset-password.html` });
          if (error) return jsonResponse({ ok: false, error: error.message }, 400);
          userId = data.user?.id || "";
          if (!userId) throw new Error("Supabase no devolvió el usuario invitado.");
        }
        const { error: roleError } = await admin.from("user_roles").upsert({ user_id: userId, email, nombre: nombre || vend.nombre_comercial, is_super_admin: false,
          permissions: ["read_only"], updated_at: new Date().toISOString() });
        if (roleError) throw roleError;
      }
      const { data: invitacion, error: invError } = await admin.rpc("tienda_colab_invitacion_crear", {
        p_vendedor: vendedorId, p_user: userId, p_email: email, p_por: requester.id, p_cuenta_existente: cuentaExistente });
      if (invError) return jsonResponse({ ok: false, error: invError.message }, 400);
      if (sinActivar) {
        // Sin contraseña todavía: enlace nuevo para crearla (invitación si la cuenta no está confirmada; si no, recuperación).
        let enlace: string | undefined;
        for (const type of ["invite", "recovery"] as const) {
          const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type, email, options: { redirectTo: `${siteUrl}/reset-password.html` } });
          if (!linkError && link.properties?.action_link) { enlace = link.properties.action_link; break; }
        }
        if (!enlace) return jsonResponse({ ok: false, error: "La invitación quedó registrada, pero no se pudo generar el enlace del correo. Inténtalo de nuevo." }, 502);
        const correo = invitacionColaboradorEmail({ nombre: existente?.nombre || nombre || null, tienda: vend.nombre_comercial, enlace, site: siteUrl });
        const r = await sendEmail({ to: email, subject: correo.subject, html: correo.html });
        if ((r as { skipped?: boolean })?.skipped) return jsonResponse({ ok: false, error: "No enviado: destinatario fuera de EMAIL_ALLOWLIST." }, 400);
      } else if (cuentaExistente) {
        // Aviso propio a la cuenta existente (no bloquea: la invitación ya está creada y se ve al iniciar sesión).
        try {
          const correo = invitacionColaboradorEmail({ nombre: existente?.nombre || null, tienda: vend.nombre_comercial, site: siteUrl });
          await sendEmail({ to: email, subject: correo.subject, html: correo.html });
        } catch (e) { console.error("Aviso de invitación a cuenta existente no enviado", e instanceof Error ? e.message : e); }
      }
      return jsonResponse({ ok: true, invitacion, cuentaExistente, reenvio,
        message: reenvio ? "Invitación reenviada: le llegará un correo nuevo para crear su contraseña."
          : cuentaExistente ? (sinActivar ? "Invitación enviada: la cuenta recibirá un enlace para crear su contraseña." : "Invitación creada: la persona la verá al iniciar sesión en Mi Tienda Solidaria.")
          : "Invitación enviada por correo." });
    }

    if (action === "change_my_email") {
      const email = normalizeEmail(body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ ok: false, error: "Escribe un correo válido." }, 400);
      }
      const { error: authError } = await admin.auth.admin.updateUserById(requester.id, {
        email,
        email_confirm: true
      });
      if (authError) return jsonResponse({ ok: false, error: authError.message }, 400);
      const { error: roleError } = await admin.from("user_roles").update({
        email,
        updated_at: new Date().toISOString()
      }).eq("user_id", requester.id);
      if (roleError) throw roleError;
      return jsonResponse({ ok: true, message: "Correo del Super Admin actualizado." });
    }

    // Super Admins can't edit their own role, but may opt in/out of the
    // birthday reminder on their own account (it grants no extra access).
    if (action === "set_my_birthday_calendar") {
      const enabled = Boolean(body.enabled);
      const { data: ownRole, error: ownError } = await admin.from("user_roles").select("permissions").eq("user_id", requester.id).single();
      if (ownError) throw ownError;
      const current: string[] = Array.isArray(ownRole?.permissions) ? ownRole.permissions : ["read_only"];
      const next = enabled
        ? Array.from(new Set([...current, "birthday_calendar"]))
        : current.filter((p) => p !== "birthday_calendar");
      const { error } = await admin.from("user_roles").update({
        permissions: next,
        updated_at: new Date().toISOString()
      }).eq("user_id", requester.id);
      if (error) throw error;
      return jsonResponse({ ok: true, message: enabled ? "Recibirás el aviso de cumpleaños." : "Ya no recibirás el aviso de cumpleaños." });
    }

    const userId = String(body.userId || "");
    if (!userId) return jsonResponse({ ok: false, error: "Usuario requerido." }, 400);

    if (action === "send_password_reset") {
      const { data: targetData, error: targetError } = await admin.auth.admin.getUserById(userId);
      const email = normalizeEmail(targetData?.user?.email);
      if (targetError || !email) {
        return jsonResponse({ ok: false, error: "No se encontró el correo de esta cuenta." }, 404);
      }
      const { error: resetError } = await admin.auth.resetPasswordForEmail(email, {
        redirectTo: "https://mcp930.org/reset-password.html"
      });
      if (resetError) return jsonResponse({ ok: false, error: resetError.message }, 400);
      return jsonResponse({ ok: true, message: "Enlace de restablecimiento enviado." });
    }

    if (action === "set_name") {
      const nombre = normalizeNombre(body.nombre);
      const { error } = await admin.from("user_roles").update({
        nombre,
        updated_at: new Date().toISOString()
      }).eq("user_id", userId);
      if (error) throw error;
      return jsonResponse({ ok: true, message: "Nombre actualizado." });
    }

    if (userId === requester.id) return jsonResponse({ ok: false, error: "No puedes modificar ni revocar tu propia cuenta." }, 400);

    if (action === "set_role") {
      const isSuperAdmin = Boolean(body.isSuperAdmin);
      const permissions = parsePermissions(body.permissions);
      if (!permissions) return jsonResponse({ ok: false, error: "Permisos inválidos." }, 400);
      const { data: targetRole, error: targetRoleError } = await admin
        .from("user_roles")
        .select("is_revoked")
        .eq("user_id", userId)
        .maybeSingle();
      if (targetRoleError) throw targetRoleError;
      if (!targetRole) return jsonResponse({ ok: false, error: "No se encontró el rol de esta cuenta." }, 404);
      if (targetRole.is_revoked) return jsonResponse({ ok: false, error: "Restaura el acceso antes de cambiar los permisos." }, 409);
      const { error: authError } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
      if (authError) throw authError;
      const { error } = await admin.from("user_roles").update({
        is_super_admin: isSuperAdmin,
        permissions,
        updated_at: new Date().toISOString()
      }).eq("user_id", userId);
      if (error) throw error;
      return jsonResponse({ ok: true, message: "Rol actualizado." });
    }

    if (action === "restore") {
      const { error: authError } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
      if (authError) throw authError;
      const { error } = await admin.from("user_roles").update({
        is_revoked: false,
        updated_at: new Date().toISOString()
      }).eq("user_id", userId);
      if (error) throw error;
      return jsonResponse({ ok: true, message: "Acceso restaurado." });
    }

    if (action === "revoke") {
      const { error: roleError } = await admin.from("user_roles").update({
        is_revoked: true,
        updated_at: new Date().toISOString()
      }).eq("user_id", userId);
      if (roleError) throw roleError;
      const { error: banError } = await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
      if (banError) throw banError;
      return jsonResponse({ ok: true, message: "Acceso revocado." });
    }

    return jsonResponse({ ok: false, error: "Acción inválida." }, 400);
  } catch (error) {
    console.error("manage-users", error);
    return jsonResponse({ ok: false, error: error instanceof Error ? error.message : "No se pudo gestionar el usuario." }, 500);
  }
});
