// M5-01-web · Campo de teléfono internacional (McpTiendaUI.telefono): escritura, borrado con retroceso, pegado e internacional.
// Pulsaciones reales del teclado en el navegador; sin red (solo archivos estáticos del sitio).
const { test, expect } = require("@playwright/test");

async function montarTelefono(page) {
  await page.goto("/assets/vendor/libphonenumber-js.LICENSE.txt");
  // Mismo orden que tienda.html (supabase.js sin configuración local: no hace ninguna llamada de red).
  for (const url of ["/assets/js/supabase.js", "/assets/vendor/libphonenumber-js-1.13.18.min.js", "/assets/js/tienda-core.js", "/assets/js/tienda-ui.js"]) {
    await page.addScriptTag({ url });
  }
  await page.evaluate(() => {
    document.body.replaceChildren();
    const t = window.McpTiendaUI.telefono({ pais: "DO" });
    document.body.append(t);
    window.__tel = t;
  });
  return page.locator(".ui-phone input[type=tel]");
}

test("M5-01-web: el retroceso borra todo el número sin quedar atascado en un separador", async ({ page }) => {
  const input = await montarTelefono(page);
  await input.click();
  await page.keyboard.type("8095550142");
  await expect(input).toHaveValue("(809) 555-0142");
  const vistos = [];
  for (let i = 0; i < 20; i++) {
    const antes = await input.inputValue();
    if (!antes) break;
    await page.keyboard.press("Backspace");
    const despues = await input.inputValue();
    expect(despues, `retroceso atascado en «${antes}»`).not.toBe(antes);
    vistos.push(despues);
  }
  await expect(input).toHaveValue("");
  expect(vistos.length).toBeGreaterThan(0);
});

test("M5-01-web: escribir de nuevo tras borrar parcialmente vuelve a dar formato; pegado e internacional intactos", async ({ page }) => {
  const input = await montarTelefono(page);
  await input.click();
  await page.keyboard.type("8095550142");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Backspace");   // «(809) 555-0142» → «(809) 555»
  await expect(input).toHaveValue("(809) 555");
  await page.keyboard.type("0142");
  await expect(input).toHaveValue("(809) 555-0142");
  expect(await page.evaluate(() => window.__tel.analizar().e164)).toBe("+18095550142");

  await input.fill("");
  await input.click();
  await page.keyboard.insertText("809 555 0142");          // pegado
  await expect(input).toHaveValue("(809) 555-0142");

  await input.fill("");
  await input.click();
  await page.keyboard.type("+352 621 123 456");            // internacional: se respeta lo escrito
  await expect(input).toHaveValue("+352 621 123 456");
  expect(await page.evaluate(() => window.__tel.analizar().valid)).toBe(true);

  await input.fill("");
  await input.click();
  await page.keyboard.type("809555");                       // incompleto: la validación existente lo rechaza
  expect(await page.evaluate(() => window.__tel.analizar().valid)).toBe(false);
});
