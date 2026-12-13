// Constancia de aportes: PDF válido, texto correcto, nombres con caracteres no admitidos no rompen el PDF.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { PDFDocument } from "https://esm.sh/pdf-lib@1.17.1";
import { aBase64, type Constancia, constanciaPdf, fecha, textoConstancia } from "./constancia.ts";

export const CONSTANCIA: Constancia = {
  numero: "LIQ-V0003-000020", moneda: "DOP", colaborador: "Librería Fe y Vida", codigo: "V0003",
  periodo_desde: "2026-12-01", periodo_hasta: "2026-12-31", fecha_cierre: "2026-12-13",
  aporte_bruto: 600, creditos: 100, aporte_neto: 500, recibido: 500,
  ventas: [{ referencia: "MCP-2026-000012-V0003", fecha: "2026-12-04", aporte: 283.5 }, { referencia: "MCP-2026-000013-V0003", fecha: "2026-12-09", aporte: 316.5 }],
  pagos: [{ fecha: "2026-12-13", importe: 500, moneda: "DOP", metodo: "transferencia" }],
};

Deno.test("fecha: dd/mm/aaaa sin desfase horario; vacío → guion", () => {
  assertEquals(fecha("2026-12-01"), "01/12/2026");
  assertEquals(fecha("2026-12-31T23:30:00Z"), "31/12/2026");
  assertEquals(fecha(null), "—");
});

Deno.test("textoConstancia: colaborador, periodo, importe neto y liquidación", () => {
  const t = textoConstancia(CONSTANCIA);
  assertStringIncludes(t, "Librería Fe y Vida");
  assertStringIncludes(t, "del 01/12/2026 al 31/12/2026");
  assertStringIncludes(t, "RD$ 500.00");
  assertStringIncludes(t, "LIQ-V0003-000020");
  assert(!/vendedor/i.test(t), "nunca «vendedor» en texto visible");
});

Deno.test("constanciaPdf: PDF válido de una página con metadatos; base64 decodificable", async () => {
  const bytes = await constanciaPdf(CONSTANCIA, new Date("2026-12-13T15:00:00Z"));
  assertEquals(new TextDecoder().decode(bytes.subarray(0, 5)), "%PDF-");
  const doc = await PDFDocument.load(bytes);
  assertEquals(doc.getPageCount(), 1);
  assertEquals(doc.getTitle(), "Constancia de aportes LIQ-V0003-000020");
  const b64 = aBase64(bytes);
  assertEquals(atob(b64).length, bytes.length);
});

Deno.test("constanciaPdf: emojis y muchas ventas no rompen el PDF (varias páginas)", async () => {
  const muchas = Array.from({ length: 80 }, (_, i) => ({ referencia: `MCP-2026-${String(i).padStart(6, "0")}-V0003`, fecha: "2026-12-04", aporte: 10 }));
  const bytes = await constanciaPdf({ ...CONSTANCIA, colaborador: "Taller 🌸 «Manos» Unidas", ventas: muchas });
  const doc = await PDFDocument.load(bytes);
  assert(doc.getPageCount() >= 2);
});
