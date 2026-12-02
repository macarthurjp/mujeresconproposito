// Integración con el siteverify REAL de Cloudflare usando las claves de PRUEBA oficiales (gratuitas, deterministas).
// No usa ningún widget del propietario. Solo con red: TURNSTILE_RED=1 deno test --allow-env --allow-net functions/_shared/turnstile.cloudflare.test.ts
// No equivale a validar un widget real (hostname/acción reales): eso requiere un widget de Staging del propietario.
import { assertEquals } from "jsr:@std/assert@1";
import { verifyHumanToken } from "./turnstile.ts";

const RED = Deno.env.get("TURNSTILE_RED") === "1";
const caso = (nombre: string, secreto: string, esperado: boolean, codigo?: string) =>
  Deno.test({ name: nombre, ignore: !RED, fn: async () => {
    Deno.env.set("TURNSTILE_SECRET", secreto);
    const r = await verifyHumanToken("XXXX.DUMMY.TOKEN.XXXX", "127.0.0.1", "store-order");
    assertEquals(r.success, esperado, JSON.stringify(r));
    if (codigo) assertEquals((r.errorCodes ?? []).includes(codigo), true, JSON.stringify(r));
  } });

caso("clave de prueba que siempre acepta → success (hostname de prueba, que el servidor rechaza fuera de local)", "1x0000000000000000000000000000000AA", true);
caso("clave de prueba que siempre rechaza → token inválido", "2x0000000000000000000000000000000AA", false, "invalid-input-response");
caso("clave de prueba de token ya usado → rechazado (reutilización)", "3x0000000000000000000000000000000AA", false, "timeout-or-duplicate");
