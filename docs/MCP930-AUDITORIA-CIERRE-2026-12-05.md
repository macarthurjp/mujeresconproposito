# MCP930 — Cierre de auditoría, continuación del 5 de diciembre de 2026

## Resultado

La continuación corrigió el catálogo sintético Demo y verificó su renderizado en la web de auditoría y en el simulador iOS autorizado. La auditoría multiplataforma completa **no queda certificada**: faltan recorridos autenticados de administración/colaboradores, varios flujos iOS y la ejecución Android, bloqueada por almacenamiento. Producción permanece **NO-GO** y DR-10 sigue abierto.

## Entorno y aislamiento

- Checkout utilizado: `/private/tmp/MCP930-audit-20261205`, rama `audit/professional-2026-12-05`, HEAD `795c7b321d731c3ae032547024ab1404d2073b32`.
- El repositorio principal MCP930 se mantuvo en `feature/tienda-solidaria`, en el mismo HEAD. No se modificó; conservó su único artefacto sin seguimiento que ya existía.
- No se modificó `lux-mobility`, CatchOnTime, RC8, producción, Build 8 de TestFlight ni la configuración de Tailscale. No se hizo commit, push ni publicación.
- La web `4181` tiene configurado `http://127.0.0.1:59321` (Demo). La web `4180` tiene configurado `http://127.0.0.1:58321` (RC8). En el momento de esta verificación, RC8 tenía 200 artículos totales, 155 publicados y 18 nombres que contienen RC6/RC7; el conteo histórico de 159 ya no es el conteo actual de RC8. La diferencia de instancias explica que las pantallas mostraran catálogos distintos.
- Expo/Metro `8081` seguía sirviendo el checkout principal. El simulador iOS mostró el catálogo Demo actualizado después de reiniciar la app, pero las dos modificaciones móviles sin commit del checkout de auditoría no quedaron cargadas desde Metro; por eso esta evidencia valida la lectura de Demo y la interfaz móvil disponible, no esas modificaciones de código específicas.

## Catálogo Demo

Antes de escribir se verificó el contenedor `supabase_db_mcp930-demo` (PostgreSQL 17.6), se hizo un respaldo recuperable y se comprobaron hashes. El respaldo previo está en `backups/demo-59321-catalog-before-2026-12-05/`; el volcado SQL tiene SHA-256 `8ccb9db5bbbbb78a5cf0daaa7d26ba09e16dd2f44bb53d68f6c209c516eb3b4a`.

Cambios controlados:

- `Producto Prueba` quedó `desactivado`; no se borró.
- Las dos portadas de devocionales se cambiaron por el icono existente de libro abierto, sin el carácter dañado.
- `Libreta de oración` dejó de reutilizar la portada de `Agenda 2027` y usa el icono de libro abierto existente.
- Quedaron exactamente **25 artículos DEMO publicados**. La consulta de Storage confirmó 26/26 referencias de imagen correspondientes a objetos existentes; las 9 cuentas sintéticas, 23 órdenes y 0 liquidaciones se conservaron.
- El catálogo web mostró 25 artículos; sus 50 elementos `<img>` (imagen principal y fondo de cada tarjeta) cargaron con anchura natural positiva. En el simulador, tras reiniciar MCP930, la tienda mostró 25 artículos y la categoría «Libros» mostró los iconos corregidos.

Límite visual pendiente: el conjunto actual usa ilustraciones planas. No hay reemplazos existentes para diferenciar el juego de dos pulseras de una pulsera, la taza de viaje de una taza corriente ni el polo de una camiseta. No inventé ni subí archivos nuevos a Storage, por lo que esas tres correspondencias necesitan imágenes aprobadas.

Capturas reales posteriores a la corrección:

- Web: `evidence/mobile-2026-12-05/web-store-after-catalog-correction.png` (3024×6926; SHA-256 `af01a3dcbc5de5ba34c80ee4d491155d2bdbb58e38b057d3212894decf8ec64b`).
- iOS MCP930 M1: `evidence/mobile-2026-12-05/ios-store-after-catalog-correction.png` (1206×2622; SHA-256 `9e2ab7fd9ab4edc0c8a4c568ee08982e9e30ed52b9700ef21809abbc6f3d18ec`).
- Evidencia anterior de catálogo iOS con 26 artículos: `evidence/mobile-2026-12-05/buyer-catalog-before.png`.

## Rendimiento web

- La medición local posterior registrada para la portada fue LCP de 404 ms y CLS 0,00 en Chrome sin limitación de red. La observación anterior de 2,76 s se atribuyó principalmente al retraso de renderizado y no se obtuvo bajo condiciones idénticas; no se presenta como comparación equivalente certificada.
- Se conservó la carga diferida de la imagen de notificación bajo el pliegue. La estimación de bytes no utilizados en la traza pasó de 570,4 KB a 108,5 KB. No se cambió la funcionalidad ni se reporta un Lighthouse nuevo.

## Pruebas y cobertura

- Preservados de la auditoría previa, sin repetir campañas: 94/94 pruebas web focalizadas, 27/27 Jest y 52/52 Node, además de resultados registrados de TypeScript, lint, export web Expo, compilación iOS y Lighthouse.
- Ejecutados en esta continuación: `npm run lint --prefix mobile` — PASS; `tsc --noEmit -p mobile/tsconfig.json` — PASS; `git diff --check` — PASS; consultas de integridad Demo; carga visual de catálogo en 4181 y en iOS.
- No se generaron pedidos de prueba, pagos, liquidaciones ni correos.
- No se revalidaron en sesión autenticada los módulos administrativos y las operaciones financieras ni el portal de colaborador. En la evidencia disponible no había credenciales utilizables del administrador sintético; no se generó acceso fuera de la autorización limitada a Atelier Aurora y Barro Bonito.
- iOS: verificados Inicio, apertura por esquema de `/tienda`, carga del catálogo, filtros y recursos gráficos. No se certificaron carrito/checkout, autenticación, paneles de administrador/colaborador, notificaciones ni accesibilidad/performance móviles en toda la app.
- Android: **BLOCKED**. El equipo tenía 16 GiB libres frente al mínimo de 25 GiB acordado; faltan al menos 9 GiB y se recomiendan 12 GiB adicionales para margen. No se inició compilación ni se eliminó almacenamiento.

## Veredictos

| Área | Veredicto | Motivo |
|---|---|---|
| Web — portada y catálogo público Demo | PASS focalizado | Catálogo final de 25, todas las imágenes de tarjeta cargaron; LCP/CLS medidos localmente. |
| Web — administración y operaciones autenticadas | PENDIENTE | No se completó el recorrido autenticado integral en esta continuación. |
| iOS — tienda pública | PASS focalizado | Catálogo real de 25 y gráficos corregidos visibles en MCP930 M1. |
| iOS — aplicación completa | NO CERTIFICADA | Flujos autenticados no ejercitados y Metro seguía sirviendo el checkout principal. |
| Android | BLOCKED | Almacenamiento bajo el umbral; sin build ni prueba funcional. |
| Producción | **NO-GO** | No se modificó ni aprobó producción; DR-10 continúa abierto. |

La demo web permanece disponible en `http://127.0.0.1:4181` y el simulador MCP930 M1 queda abierto en la categoría «Libros» de la Tienda Solidaria.
