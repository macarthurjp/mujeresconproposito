# Paridad web / móvil · Tienda Solidaria (matriz definitiva, Fase 3)

| Función | Web | App | Nota |
|---|---|---|---|
| Catálogo, detalle, carrito, crear orden, PDF, seguimiento | Sí | Sí | misma Edge Function |
| Reserva 72 h visible (plazo restante) | Sí | Sí | |
| Admin: órdenes, filtros, estados | Sí | Sí | |
| Admin: prorrogar reserva | Sí | Sí | permiso `store_orders.status` |
| Admin: WhatsApp (wa.me) | Sí | Sí | DR-08 |
| Admin: artículos (crear/editar, imágenes, variantes) | Sí | Sí | DR-07; galería sí, **cámara no** |
| Reportes / aportes (ver) | Sí | Sí | |
| Exportar Excel/PDF de reportes | Sí | **No (intencional)** | DR-09 |
| Configuración general y destinatarios | Sí | **No (intencional)** | DR-11 |

Pruebas móviles: lógica y guardado (node), componente del editor (jest), `tsc` y `lint` sin errores. **No** hay prueba en dispositivo.

## Actualización Fase 4A-FINAL (2026-12-02)
Sin cambios funcionales. Móvil: TypeScript, lint, 24 pruebas de lógica y 8 de componentes PASS. No se ejecutó en simulador ni dispositivo
(NOT TESTED); la app en desarrollo exige Supabase local (127.0.0.1), ya disponible con `local_up.sh` para la siguiente sesión.
