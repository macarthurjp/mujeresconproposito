# Checklist de validación móvil (iPhone y Android) · para la sesión con dispositivos

Estado: **NOT TESTED en dispositivo**. Lo verificado sin dispositivo: `tsc`, lint, 24 pruebas de lógica, 8 de componente, `expo export` Android. Una compilación no es una prueba funcional.
Preparación: app apuntando a Supabase **local** o **staging** (nunca producción); datos sintéticos; sin publicar builds (EAS interno o Expo Go/dev build).

| # | Área | Prueba | iPhone | Android |
|---|---|---|---|---|
| 1 | Catálogo | La lista carga, búsqueda y categorías funcionan; solo artículos publicados | ☐ | ☐ |
| 2 | Detalle | Galería de imágenes, talla/color, precio con descuento, agotado | ☐ | ☐ |
| 3 | Carrito | Agregar/quitar, cantidades, persistencia al cerrar la app | ☐ | ☐ |
| 4 | Orden | Datos del comprador, validación de teléfono/correo, orden sin correo | ☐ | ☐ |
| 5 | Verificación | WebView de verificación (`app-verify.html`): completa y devuelve token; fallo y reintento | ☐ | ☐ |
| 6 | Reserva | Orden creada con plazo de 72 h visible; doble toque no duplica | ☐ | ☐ |
| 7 | PDF | Se genera y se comparte (hoja de compartir) sin ser «factura» | ☐ | ☐ |
| 8 | Seguimiento | Pantalla de orden por enlace seguro | ☐ | ☐ |
| 9 | Admin permisos | Cada pestaña/acción visible solo con su permiso (16 permisos) | ☐ | ☐ |
| 10 | Admin órdenes | Cambiar estado, confirmar pago, cancelar con motivo, prórroga | ☐ | ☐ |
| 11 | WhatsApp | Botón abre `wa.me` con el mensaje exacto; sin número válido no aparece | ☐ | ☐ |
| 12 | Admin artículos | Crear/editar, variantes, inventario, publicar/desactivar | ☐ | ☐ |
| 13 | Imágenes | Elegir de galería (permiso de fotos), máx. 10, principal, reordenar, quitar; sin cámara (no implementada) | ☐ | ☐ |
| 14 | Imágenes huérfanas | Cerrar el editor sin guardar: la imagen subida se borra de Storage | ☐ | ☐ |
| 15 | Reportes | Se ven resúmenes; **no** hay exportación (DR-09) ni configuración (DR-11) | ☐ | ☐ |
| 16 | Errores de red | Modo avión durante carrito/orden/guardado: mensaje claro y sin duplicados | ☐ | ☐ |
| 17 | Accesibilidad | Tamaño de letra grande, VoiceOver/TalkBack en flujo de compra | ☐ | ☐ |
Criterio de aceptación: todas las filas en ambos sistemas, sin defectos críticos.
