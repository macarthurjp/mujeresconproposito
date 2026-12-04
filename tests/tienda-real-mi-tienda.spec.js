// Mi Tienda Solidaria (DR-UX01..08) contra Supabase LOCAL REAL: invitación y activación con el sistema central de cuentas,
// aislamiento entre colaboradores a nivel de API, revisión selectiva, protección del acuerdo, avisos por evento, perfil,
// pedidos con avisos operativos y aportes informados. Datos 100 % sintéticos.
//   MCP_E2E_REAL=1 SB_URL=http://127.0.0.1:58321 SB_ANON=… SB_SERVICE=… npx playwright test tests/tienda-real-mi-tienda.spec.js --workers=1
const { test, expect } = require("@playwright/test");
const { REAL, API, ANON, svc, http, token, crearUsuario, prepararPagina, PNG } = require("./real-comun");

test.describe.configure({ mode: "serial", timeout: 120000 });
test.skip(!REAL, "Solo con MCP_E2E_REAL=1 contra Supabase local real");

const RUN = Date.now().toString(36);
const PASS = `Mt-${RUN}-k7!`;
const TEL = String(Date.now()).slice(-4);
const U = Object.fromEntries(["SA", "REV", "FIN1", "FIN2", "CA", "CB", "X"].map((k) => [k, { email: `mt-${k.toLowerCase()}-${RUN}@test.local`, password: PASS }]));
const ctx = { tok: {}, uid: {}, v: {} };
const tk = async (k) => (ctx.tok[k] = ctx.tok[k] || await token(U[k].email, U[k].password));
const call = async (k, fn, args) => http("POST", `/rest/v1/rpc/${fn}`, args || {}, { apikey: ANON, Authorization: `Bearer ${await tk(k)}` });
const rest = async (k, method, p, body) => http(method, p, body, { apikey: ANON, Authorization: `Bearer ${await tk(k)}`, Prefer: "return=representation" });
async function subir(k, bucket, ruta, tipo = "image/png") {
  const r = await fetch(`${API}/storage/v1/object/${bucket}/${ruta}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${await tk(k)}`, "Content-Type": tipo }, body: PNG });
  return r.status;
}
async function invitar(k, body) {
  const r = await fetch(`${API}/functions/v1/manage-users`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${await tk(k)}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "invite_collaborator", ...body }) });
  return { status: r.status, ...(await r.json()) };
}
const imgUrl = (vid, n) => `${API}/storage/v1/object/public/mcp930-images/tienda/colaboradores/${vid}/${n}`;

test("PREP: personal con roles centrales, dos fichas de colaborador y una categoría", async () => {
  ctx.uid.SA = await crearUsuario({ ...U.SA, nombre: "MT Superadmin", superadmin: true });
  ctx.uid.REV = await crearUsuario({ ...U.REV, nombre: "MT Revisión", rol: `MT REV ${RUN}`, permisos: ["store_articles.view", "store_articles.edit", "store_articles.publish", "store_articles.review",
    "store_vendors.view", "store_vendors.manage", "store_agreements.manage", "store_orders.view", "store_settings.recipients"] });
  ctx.uid.FIN1 = await crearUsuario({ ...U.FIN1, nombre: "MT Tesorería prepara", rol: `MT F1 ${RUN}`, permisos: ["store_orders.view", "store_orders.confirm_payment", "store_orders.deliver", "store_finance.view", "store_finance.contributions", "store_finance.prepare", "store_finance.receipts"] });
  ctx.uid.FIN2 = await crearUsuario({ ...U.FIN2, nombre: "MT Tesorería valida", rol: `MT F2 ${RUN}`, permisos: ["store_orders.view", "store_finance.view", "store_finance.contributions", "store_finance.settle", "store_finance.receipts"] });
  ctx.uid.X = await crearUsuario({ ...U.X, nombre: "MT Cuenta ajena" });
  const suf = String(Date.now()).slice(-4);
  for (const [k, n] of [["A", "Atelier Aurora"], ["B", "Barro Bonito"]]) {
    const [v] = await svc("POST", "/rest/v1/tienda_vendedores", { codigo: `V8${k === "A" ? 1 : 2}${suf}`, nombre_comercial: `${n} ${RUN}`, pais: "DO", activo: true, aporte_modo: "por_articulo", contacto_email: `${k.toLowerCase()}-${RUN}@test.local`, contacto_telefono: `+1809555${String(k === "A" ? 1000 : 2000 + Number(suf)).slice(-4)}` });
    ctx.v[k] = v.id;
  }
  const [cat] = await svc("POST", "/rest/v1/tienda_categorias", { nombre: `MT ${RUN}`, activa: true }); ctx.cat = cat.id;
  // Destinatario interno del evento «artículo pendiente»: el revisor (usuario con el permiso del evento).
  expect((await call("REV", "tienda_destinatario_evento_guardar", { p_evento: "articulo_pendiente", p_user: ctx.uid.REV, p_email: null, p_activo: true })).ok).toBe(true);
  // Un usuario sin el permiso del evento no se puede elegir.
  const sinPerm = await call("REV", "tienda_destinatario_evento_guardar", { p_evento: "liquidacion_preparada", p_user: ctx.uid.REV, p_email: null, p_activo: true });
  expect(sinPerm.ok).toBe(false); expect(sinPerm.txt).toContain("no tiene el permiso");
});

test("DR-UX08: invitación central con permiso granular y cuenta existente con confirmación", async () => {
  expect((await invitar("X", { vendedorId: ctx.v.A, email: U.CA.email })).status).toBe(403);     // sin store_vendors.manage
  const a = await invitar("REV", { vendedorId: ctx.v.A, email: U.CA.email, nombre: "Ana Aurora" }); // permiso central suficiente

  expect(a).toMatchObject({ ok: true, cuentaExistente: false });
  // La cuenta invitada es una cuenta normal de MCP930 (Auth + user_roles), sin rol todavía.
  const [ur] = await svc("GET", `/rest/v1/user_roles?email=eq.${encodeURIComponent(U.CA.email)}&select=user_id,is_super_admin`);
  expect(ur.is_super_admin).toBe(false); ctx.uid.CA = ur.user_id;
  await svc("PUT", `/auth/v1/admin/users/${ctx.uid.CA}`, { password: PASS, email_confirm: true });   // la persona fija su contraseña (reset-password)
  ctx.uid.CB = await crearUsuario({ ...U.CB, nombre: "Berta Barro" });
  const b0 = await invitar("SA", { vendedorId: ctx.v.B, email: U.CB.email });
  expect(b0).toMatchObject({ status: 409, needsConfirmation: true });                               // cuenta existente: se confirma
  expect(await invitar("SA", { vendedorId: ctx.v.B, email: U.CB.email, confirmExisting: true })).toMatchObject({ ok: true, cuentaExistente: true });
  const acc = (await call("REV", "tienda_colab_acceso_admin", { p_vendedor: ctx.v.A })).data;
  expect(acc.acceso_estado).toBe("invitado"); expect(acc.invitaciones[0]).toMatchObject({ estado: "pendiente", email: U.CA.email });
});

test("DR-UX08: aceptar una vez; caducidad, revocación y casos ambiguos bloqueados para el propietario", async () => {
  // Antes de aceptar: sin acceso al portal.
  expect((await call("CA", "tienda_portal_perfil")).status).toBe(403);
  const inv = (await call("CA", "tienda_colab_mi_invitacion")).data;
  expect(inv).toMatchObject({ vigente: true });
  expect((await call("CB", "tienda_colab_aceptar", { p_invitacion: inv.id })).txt).toContain("no corresponde a tu cuenta");   // otra cuenta no puede usarla
  expect((await call("CA", "tienda_colab_aceptar", { p_invitacion: inv.id })).data).toEqual({ vendedor: ctx.v.A });
  expect((await call("CA", "tienda_colab_aceptar", { p_invitacion: inv.id })).txt).toContain("ya se utilizó");               // un solo uso
  const invB = (await call("CB", "tienda_colab_mi_invitacion")).data;
  expect((await call("CB", "tienda_colab_aceptar", { p_invitacion: invB.id })).ok).toBe(true);
  // Rol central asignado (sin RBAC paralelo) y perfil accesible.
  const asg = await svc("GET", `/rest/v1/admin_role_assignments?user_id=eq.${ctx.uid.CA}&select=role_id`);
  expect(asg).toEqual([{ role_id: "00000000-0000-4000-8000-00000000c01a" }]);
  expect((await call("CA", "tienda_portal_perfil")).data).toMatchObject({ id: ctx.v.A, acceso_estado: "activo", correo_acceso: U.CA.email });
  // Caducidad: una invitación vencida no se puede aceptar. (Una invitación pendiente por ficha: cada caso usa su ficha.)
  let n = 0; const ficha = async () => { const i = ++n; return (await svc("POST", "/rest/v1/tienda_vendedores", { codigo: `V9${i}${String(Date.now()).slice(-4)}`, nombre_comercial: `Caso ${i} ${RUN}`, contacto_email: `caso-${i}-${RUN}@test.local`, contacto_telefono: `+509${String(34000000 + i)}`, activo: true }))[0].id; };
  const [iC] = await svc("POST", "/rest/v1/tienda_colab_invitaciones", { vendedor_id: await ficha(), user_id: ctx.uid.X, email: U.X.email, expira_at: new Date(Date.now() - 1000).toISOString(), created_by: ctx.uid.SA });
  expect((await call("X", "tienda_colab_aceptar", { p_invitacion: iC.id })).txt).toContain("caducó");
  // Revocación.
  const [iR] = await svc("POST", "/rest/v1/tienda_colab_invitaciones", { vendedor_id: await ficha(), user_id: ctx.uid.X, email: U.X.email, created_by: ctx.uid.SA });
  expect((await call("REV", "tienda_colab_invitacion_revocar", { p_id: iR.id, p_motivo: "Correo equivocado" })).ok).toBe(true);
  expect((await call("X", "tienda_colab_aceptar", { p_invitacion: iR.id })).txt).toContain("ya no es válida");
  // Caso ambiguo: la cuenta de una superadministradora → bloqueada (persiste) y queda para el propietario.
  const [iS] = await svc("POST", "/rest/v1/tienda_colab_invitaciones", { vendedor_id: await ficha(), user_id: ctx.uid.SA, email: U.SA.email, created_by: ctx.uid.SA });
  expect((await call("SA", "tienda_colab_aceptar", { p_invitacion: iS.id })).data).toMatchObject({ bloqueada: true });
  const [bloq] = await svc("GET", `/rest/v1/tienda_colab_invitaciones?id=eq.${iS.id}&select=estado,motivo`);
  expect(bloq).toEqual({ estado: "bloqueada", motivo: "la cuenta es de superadministradora" });
  // Caso ambiguo: una cuenta ya vinculada a otra ficha.
  const [iD] = await svc("POST", "/rest/v1/tienda_colab_invitaciones", { vendedor_id: await ficha(), user_id: ctx.uid.CA, email: U.CA.email, created_by: ctx.uid.SA });
  expect((await call("CA", "tienda_colab_aceptar", { p_invitacion: iD.id })).data).toMatchObject({ bloqueada: true });
});

test("DR-UX02: aislamiento a nivel de API entre colaboradores y frente a funciones de MCP930", async () => {
  // Artículo de B para intentar tocarlo desde A.
  expect(await subir("CB", "mcp930-images", `tienda/colaboradores/${ctx.v.B}/b1.png`)).toBe(200);
  const rB = await call("CB", "tienda_portal_articulo_guardar", { p_id: null, p_datos: { nombre: "Jarrón B", descripcion: "Barro", categoria_id: ctx.cat, precio: 800, descuento_pct: 0 },
    p_variantes: [{ talla: "", color: "", cantidad: 4 }], p_imagenes: [{ url: imgUrl(ctx.v.B, "b1.png"), orden: 0, principal: true }] });
  expect(rB.ok).toBe(true); ctx.artB = rB.data;
  // A no ve ni modifica lo de B.
  expect((await call("CA", "tienda_portal_articulos")).data.map((x) => x.id)).not.toContain(ctx.artB);
  expect((await call("CA", "tienda_portal_articulo_guardar", { p_id: ctx.artB, p_datos: { precio: 1 }, p_variantes: null, p_imagenes: null })).txt).toContain("no es tuyo");
  expect((await call("CA", "tienda_portal_articulo_enviar", { p_id: ctx.artB })).txt).toContain("no es tuyo");
  expect((await call("CA", "tienda_portal_articulo_visible", { p_id: ctx.artB, p_visible: false })).txt).toContain("no es tuyo");
  // Storage: A no sube a la carpeta de B ni a la raíz de la tienda.
  expect(await subir("CA", "mcp930-images", `tienda/colaboradores/${ctx.v.B}/intruso.png`)).not.toBe(200);
  expect(await subir("CA", "mcp930-images", `tienda/intruso-${RUN}.png`)).not.toBe(200);
  expect(await subir("CA", "tienda-justificantes", `aportes/${ctx.v.B}/00000000-0000-4000-8000-000000000001.png`)).not.toBe(200);
  // Tablas: nada de colaboradores, operaciones, liquidaciones ni avisos de otros.
  for (const t of ["tienda_vendedores", "tienda_orden_vendedores", "tienda_liquidaciones_vendedor", "tienda_notificaciones", "tienda_colab_invitaciones", "tienda_aportes_declarados", "tienda_ordenes"]) {
    const r = await rest("CA", "GET", `/rest/v1/${t}?select=id&limit=5`);
    expect(Array.isArray(r.data) ? r.data.length : 0, t).toBe(0);
  }
  // Funciones de MCP930: denegadas (sin privilegios por ser colaborador).
  for (const [fn, args] of [["tienda_articulo_revisar", { p_id: ctx.artB, p_aprobar: true, p_motivo: null }], ["tienda_acuerdo_guardar", { p_vendedor: ctx.v.A, p_modo: "general", p_pct: 1, p_motivo: "Quiero pagar menos aporte" }],
    ["tienda_articulo_aporte_fijar", { p_articulo: ctx.artB, p_pct: 1, p_motivo: "Quiero pagar menos aporte" }], ["tienda_colab_acceso_admin", { p_vendedor: ctx.v.B }], ["tienda_destinatarios_eventos", {}],
    ["tienda_vendedor_perfil_revisar", { p_vendedor: ctx.v.A, p_aprobar: true, p_motivo: null }], ["tienda_acuerdo_historial", { p_vendedor: ctx.v.B }]]) {
    const r = await call("CA", fn, args); expect(r.ok, fn).toBe(false);
  }
  // Ni ITBIS ni aporte desde el portal; ni escritura directa en la tabla.
  expect((await call("CA", "tienda_portal_articulo_guardar", { p_id: null, p_datos: { nombre: "x", aporte_pct: 1 }, p_variantes: null, p_imagenes: null })).txt).toContain("los fija MCP930");
  expect((await call("CA", "tienda_portal_articulo_guardar", { p_id: null, p_datos: { nombre: "x", itbis_pct: 0 }, p_variantes: null, p_imagenes: null })).txt).toContain("los fija MCP930");
  const directo = await rest("CA", "PATCH", `/rest/v1/tienda_articulos?id=eq.${ctx.artB}`, { precio: 1 });
  expect(Array.isArray(directo.data) ? directo.data.length : 0).toBe(0);
  const [b] = await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.artB}&select=precio`); expect(b.precio).toBe(800);
  // Imagen ajena (no subida a su carpeta) rechazada.
  expect((await call("CA", "tienda_portal_articulo_guardar", { p_id: null, p_datos: { nombre: "x", descripcion: "y", categoria_id: ctx.cat, precio: 1 }, p_variantes: [{ cantidad: 1 }], p_imagenes: [{ url: imgUrl(ctx.v.B, "b1.png"), orden: 0, principal: true }] })).txt).toContain("Imagen no válida");
});

test("DR-UX03/04: creación compartida, revisión selectiva y aporte protegido; aviso interno sin duplicados", async () => {
  expect(await subir("CA", "mcp930-images", `tienda/colaboradores/${ctx.v.A}/a1.png`)).toBe(200);
  const r = await call("CA", "tienda_portal_articulo_guardar", { p_id: null, p_datos: { nombre: "Bolso Aurora", descripcion: "Tejido a mano", categoria_id: ctx.cat, precio: 1000, descuento_pct: 10 },
    p_variantes: [{ talla: "", color: "Rojo", cantidad: 3 }, { talla: "", color: "Azul", cantidad: 2 }], p_imagenes: [{ url: imgUrl(ctx.v.A, "a1.png"), orden: 0, principal: true }] });
  expect(r.ok).toBe(true); ctx.artA = r.data;
  let [a] = await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.artA}&select=estado,aporte_pct,itbis_pct,creado_por_colaborador,sku`);
  expect(a).toMatchObject({ estado: "borrador", aporte_pct: null, creado_por_colaborador: true });
  expect((await call("CA", "tienda_portal_articulo_enviar", { p_id: ctx.artA })).ok).toBe(true);
  expect((await call("CA", "tienda_portal_articulo_enviar", { p_id: ctx.artA })).txt).toContain("pendiente de revisión");
  // Aviso interno al revisor (una sola vez).
  const avisos = (await call("REV", "tienda_mis_avisos", { p_limite: 50 })).data.filter((x) => x.evento === "articulo_pendiente" && x.titulo.includes("Bolso Aurora"));
  expect(avisos).toHaveLength(1);
  // Aprobar sin aporte fijado: no se puede (el aporte lo fija quien tiene el permiso de acuerdos).
  expect((await call("REV", "tienda_articulo_revisar", { p_id: ctx.artA, p_aprobar: true, p_motivo: null })).txt).toContain("Fija antes el aporte");
  expect((await call("REV", "tienda_articulo_aporte_fijar", { p_articulo: ctx.artA, p_pct: 12, p_motivo: "corto" })).txt).toContain("justificación");
  expect((await call("REV", "tienda_articulo_aporte_fijar", { p_articulo: ctx.artA, p_pct: 12, p_motivo: "Aporte acordado para bolsos tejidos" })).ok).toBe(true);
  expect((await call("REV", "tienda_articulo_revisar", { p_id: ctx.artA, p_aprobar: true, p_motivo: null })).ok).toBe(true);
  [a] = await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.artA}&select=estado,aporte_pct,nombre`);
  expect(a).toEqual({ estado: "publicado", aporte_pct: 12, nombre: "Bolso Aurora" });
  // Cambio de contenido de un artículo aprobado → revisión; la versión aprobada sigue publicada. Precio y existencias directos.
  const v = (await call("CA", "tienda_portal_articulos")).data.find((x) => x.id === ctx.artA);
  expect((await call("CA", "tienda_portal_articulo_guardar", { p_id: ctx.artA, p_datos: { nombre: "Bolso Aurora XL", precio: 1100 }, p_variantes: v.variantes.map((x) => ({ id: x.id, talla: x.talla, color: x.color, cantidad: x.cantidad + 1 })), p_imagenes: null })).ok).toBe(true);
  [a] = await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.artA}&select=estado,nombre,precio,revision_estado,contenido_pendiente`);
  expect(a).toMatchObject({ estado: "publicado", nombre: "Bolso Aurora", precio: 1100, revision_estado: "pendiente", contenido_pendiente: { nombre: "Bolso Aurora XL" } });
  // Rechazo con motivo → el colaborador recibe el aviso; la versión aprobada se mantiene.
  expect((await call("REV", "tienda_articulo_revisar", { p_id: ctx.artA, p_aprobar: false, p_motivo: "corto" })).txt).toContain("mínimo 10");
  expect((await call("REV", "tienda_articulo_revisar", { p_id: ctx.artA, p_aprobar: false, p_motivo: "El nombre debe describir el tamaño real" })).ok).toBe(true);
  [a] = await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.artA}&select=estado,nombre,revision_estado,revision_motivo`);
  expect(a).toMatchObject({ estado: "publicado", nombre: "Bolso Aurora", revision_estado: "rechazada" });
  const misA = (await call("CA", "tienda_mis_avisos", { p_limite: 50 })).data;
  expect(misA.some((x) => x.evento === "articulo_rechazado" && x.cuerpo.includes("El nombre debe describir"))).toBe(true);
  // Retirada temporal y reactivación por el colaborador.
  for (const vis of [false, true]) { const r = await call("CA", "tienda_portal_articulo_visible", { p_id: ctx.artA, p_visible: vis }); expect(r.ok, r.txt).toBe(true); }
});

test("DR-UX04: acuerdo general con justificación, historial y aviso; solo pedidos nuevos", async () => {
  expect((await call("REV", "tienda_acuerdo_guardar", { p_vendedor: ctx.v.A, p_modo: "general", p_pct: 15, p_motivo: "Renovación anual del acuerdo" })).ok).toBe(true);
  const [a] = await svc("GET", `/rest/v1/tienda_articulos?id=eq.${ctx.artA}&select=aporte_pct`); expect(a.aporte_pct).toBe(15);
  const hist = (await call("REV", "tienda_acuerdo_historial", { p_vendedor: ctx.v.A })).data;
  expect(hist[0]).toMatchObject({ accion: "acuerdo.modificado", responsable: "MT Revisión", detalle: { antes: { modo: "por_articulo" }, despues: { modo: "general", pct: 15 }, motivo: "Renovación anual del acuerdo" } });
  expect((await call("CA", "tienda_acuerdo_historial", { p_vendedor: ctx.v.A })).ok).toBe(true);                  // el propio colaborador lo consulta
  expect((await call("CA", "tienda_mis_avisos", { p_limite: 50 })).data.some((x) => x.evento === "acuerdo_modificado" && x.cuerpo.includes("15"))).toBe(true);
  // Correo al colaborador encolado en la cola existente (no se envía en local sin proveedor).
  const cola = await svc("GET", `/rest/v1/tienda_notificaciones?tipo=eq.vendedor&evento=eq.acuerdo_modificado&vendedor_id=eq.${ctx.v.A}&select=id`);
  expect(cola.length).toBeGreaterThan(0);
});

test("DR-UX07: pedido, avisos operativos sin efecto financiero, liquidación y aporte informado con justificante", async () => {
  const [vr] = await svc("GET", `/rest/v1/tienda_variantes?articulo_id=eq.${ctx.artA}&color=eq.Rojo&select=id`);
  const res = await fetch(`${API}/functions/v1/submit-store-order`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Origin: "https://mcp930.org" },
    body: JSON.stringify({ turnstileToken: "XXXX.DUMMY.TOKEN.XXXX", idempotencyKey: `mt-${RUN}`, comprador: { nombre: "Clara", apellido: `MT ${RUN}`, email: "", telefono: `+1809555${TEL}`, whatsapp: true, observaciones: "", privacidad: true },
      items: [{ variante_id: vr.id, cantidad: 1 }] }) });
  expect(res.status).toBe(200);
  const body = await res.json(); ctx.ref = body.operaciones[0].referencia;
  const ops = (await call("CA", "tienda_portal_pedidos")).data; const op = ops.find((x) => x.referencia === ctx.ref); ctx.op = op.id;
  expect(op).toMatchObject({ estado_pago: "pendiente", comprador: { nombre: "Clara" } }); expect(op.lineas[0].aporte_pct).toBe(15);
  expect((await call("CB", "tienda_portal_pedidos")).data.map((x) => x.id)).not.toContain(ctx.op);             // B no lo ve
  expect((await call("CB", "tienda_portal_operacion_declarar", { p_operacion: ctx.op, p_tipo: "pago", p_texto: null })).txt).toContain("no es tuya");
  // Aviso de pago: queda registrado, NO cambia el estado oficial.
  expect((await call("CA", "tienda_portal_operacion_declarar", { p_operacion: ctx.op, p_tipo: "pago", p_texto: "Transferencia 4471" })).ok).toBe(true);
  let [s] = await svc("GET", `/rest/v1/tienda_orden_vendedores?id=eq.${ctx.op}&select=estado_pago,colab_pago_referencia`);
  expect(s).toEqual({ estado_pago: "pendiente", colab_pago_referencia: "Transferencia 4471" });
  expect((await call("CA", "tienda_portal_operacion_declarar", { p_operacion: ctx.op, p_tipo: "cancelacion", p_texto: "corto" })).txt).toContain("mínimo 10");
  // MCP930 confirma oficialmente (permisos financieros explícitos) y entrega.
  expect((await call("FIN1", "tienda_op_confirmar_pago", { p_operacion: ctx.op, p_referencia: "4471" })).ok).toBe(true);
  expect((await call("FIN1", "tienda_op_entregar", { p_operacion: ctx.op })).ok).toBe(true);
  // Liquidación con doble validación y pago de aporte informado con justificante en su carpeta privada.
  const prep = await call("FIN1", "tienda_liquidacion_preparar", { p_vendedor: ctx.v.A, p_operaciones: [ctx.op], p_desde: null, p_hasta: null, p_notas: null, p_excepcion: null });
  expect(prep.ok).toBe(true); ctx.liq = prep.data.id || prep.data;
  expect((await call("FIN2", "tienda_liquidacion_validar", { p_liquidacion: ctx.liq, p_aprobar: true, p_motivo: null })).ok).toBe(true);
  const liqs = (await call("CA", "tienda_portal_liquidaciones")).data; expect(liqs[0]).toMatchObject({ id: ctx.liq, estado: "validada" });
  expect((await call("CB", "tienda_portal_liquidaciones")).data).toEqual([]);
  const ruta = `aportes/${ctx.v.A}/${crypto.randomUUID()}.png`;
  expect(await subir("CA", "tienda-justificantes", ruta)).toBe(200);
  const d = await call("CA", "tienda_portal_aporte_declarar", { p_liquidacion: ctx.liq, p_importe: 135, p_fecha: new Date().toISOString().slice(0, 10), p_referencia: "Depósito 88", p_ruta: ruta, p_nombre: "deposito.png" });
  expect(d.ok).toBe(true);
  expect((await call("CB", "tienda_portal_aporte_declarar", { p_liquidacion: ctx.liq, p_importe: 1, p_fecha: null, p_referencia: null, p_ruta: ruta, p_nombre: "x" })).txt).toContain("no es tuya");
  // El colaborador no lee justificantes ajenos; MCP930 rechaza con motivo y el colaborador lo ve.
  expect((await call("FIN1", "tienda_aporte_declarado_resolver", { p_declaracion: d.data, p_conciliacion: null, p_motivo: "El importe no coincide con el banco" })).ok).toBe(true);
  expect((await call("CA", "tienda_portal_liquidaciones")).data[0].declarados[0]).toMatchObject({ estado: "rechazado", motivo: "El importe no coincide con el banco" });
  // El resumen del colaborador sale de las mismas fuentes que los informes de MCP930.
  const r = (await call("CA", "tienda_portal_resumen", { p_desde: null, p_hasta: null })).data;
  expect(r.ventas_completadas).toBeGreaterThan(0); expect(r.completados).toBe(1);
});

test("DR-UX06: perfil directo vs. en revisión; acuerdo de solo lectura", async () => {
  expect((await call("CA", "tienda_portal_perfil_guardar", { p_datos: { nombre_comercial: `Atelier Aurora Studio ${RUN}`, pais: "HT", datos_bancarios: "IBAN DO00 0000" } })).data)
    .toEqual({ aplicados: ["nombre_comercial"], en_revision: ["pais", "datos_bancarios"] });
  expect((await call("CA", "tienda_portal_perfil_guardar", { p_datos: { aporte_pct: 1 } })).txt).toContain("no lo modifica el colaborador");
  expect((await call("CA", "tienda_portal_perfil_guardar", { p_datos: { moneda: "EUR" } })).ok).toBe(false);
  expect((await call("CA", "tienda_portal_perfil_guardar", { p_datos: { contacto_email: "no-es-correo" } })).ok).toBe(false);
  let [v] = await svc("GET", `/rest/v1/tienda_vendedores?id=eq.${ctx.v.A}&select=nombre_comercial,pais,perfil_pendiente`);
  expect(v).toMatchObject({ nombre_comercial: `Atelier Aurora Studio ${RUN}`, pais: "DO", perfil_pendiente: { pais: "HT" } });
  expect((await call("REV", "tienda_vendedor_perfil_revisar", { p_vendedor: ctx.v.A, p_aprobar: true, p_motivo: null })).ok).toBe(true);
  [v] = await svc("GET", `/rest/v1/tienda_vendedores?id=eq.${ctx.v.A}&select=pais,perfil_pendiente`);
  expect(v).toEqual({ pais: "HT", perfil_pendiente: null });
});

test("DR-UX05/08: suspensión revoca el portal y las suscripciones sin permiso se desactivan", async () => {
  expect((await call("REV", "tienda_colab_acceso", { p_vendedor: ctx.v.B, p_activo: false, p_motivo: "corto" })).txt).toContain("mínimo 10");
  expect((await call("REV", "tienda_colab_acceso", { p_vendedor: ctx.v.B, p_activo: false, p_motivo: "Pausa acordada con la colaboradora" })).ok).toBe(true);
  expect((await call("CB", "tienda_portal_perfil")).ok).toBe(false);
  expect((await call("CB", "tienda_portal_articulos")).ok).toBe(false);
  expect((await call("REV", "tienda_colab_acceso", { p_vendedor: ctx.v.B, p_activo: true, p_motivo: "Fin de la pausa acordada" })).ok).toBe(true);
  expect((await call("CB", "tienda_portal_perfil")).ok).toBe(true);
  // Quitar a REV el permiso de revisión → su suscripción al evento se desactiva en el siguiente aviso.
  const [rol] = await svc("GET", `/rest/v1/admin_roles?name=eq.${encodeURIComponent(`MT REV ${RUN}`)}&select=id`);
  await svc("DELETE", `/rest/v1/admin_role_permissions?role_id=eq.${rol.id}&permission_key=eq.store_articles.review`, undefined, { Prefer: "return=minimal" });
  const r = await call("CB", "tienda_portal_articulo_enviar", { p_id: ctx.artB }); expect(r.ok).toBe(true);
  const [dest] = await svc("GET", `/rest/v1/notification_recipients?form=eq.store&evento=eq.articulo_pendiente&user_id=eq.${ctx.uid.REV}&select=active`);
  expect(dest.active).toBe(false);
  expect((await call("REV", "tienda_mis_avisos", { p_limite: 50 })).data.filter((x) => x.titulo.includes("Jarrón B"))).toHaveLength(0);
});

test("web: Mi Tienda Solidaria muestra solo lo propio y el revisor ve la cola de revisión", async ({ browser }) => {
  const cx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1280, height: 900 } });
  const p = await cx.newPage(); await prepararPagina(p);
  await p.goto("/mi-tienda.html");
  await p.locator("#loginEmail").fill(U.CA.email); await p.locator("#loginPass").fill(U.CA.password);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.locator("#hero")).toContainText(`Atelier Aurora Studio ${RUN}`, { timeout: 20000 });
  await expect(p.getByRole("heading", { name: "Tu acuerdo solidario" })).toBeVisible();
  await expect(p.locator(".mt-acuerdo")).toContainText("15 %");
  await p.getByRole("tab", { name: "Mis artículos" }).click();
  await expect(p.locator(".ta-row", { hasText: "Bolso Aurora" })).toBeVisible();
  await expect(p.locator(".ta-row", { hasText: "Jarrón B" })).toHaveCount(0);
  await p.getByRole("tab", { name: "Pedidos y ventas" }).click();
  await expect(p.locator(".ta-row", { hasText: ctx.ref })).toContainText("Pago informado");
  await p.getByRole("tab", { name: "Perfil" }).click();
  await expect(p.getByRole("heading", { name: "Acuerdo con MCP930 (solo lectura)" })).toBeVisible();
  const scroll = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(scroll).toBeLessThanOrEqual(1);
  await cx.close();
});

test("web móvil: filtros de período completos y sin desbordamiento horizontal", async ({ browser }) => {
  const cx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 390, height: 844 } });
  const p = await cx.newPage(); await prepararPagina(p);
  await p.goto("/mi-tienda.html");
  await p.locator("#loginEmail").fill(U.CA.email); await p.locator("#loginPass").fill(U.CA.password);
  await p.getByRole("button", { name: "Entrar" }).click();
  await expect(p.getByRole("heading", { name: "Resumen" })).toBeVisible({ timeout: 20000 });
  for (const label of ["Este mes", "Últimos 3 meses", "Este año", "Todo"]) await expect(p.getByRole("radio", { name: label })).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await cx.close();
});
