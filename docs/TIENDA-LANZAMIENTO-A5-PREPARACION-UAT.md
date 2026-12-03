# A5 · Preparación de la aceptación de usuario (UAT) de RC8.1

**Preparación solamente. El UAT no se ha ejecutado.** El guion detallado y único es `TIENDA-RC8-UAT.md`:
- pasos 1-22 y móviles M1-M5 (RC8);
- restricciones R1-R12;
- pasos S1-S10 (RC8.1).

Este documento reúne lo necesario para ejecutarlo y el acta para firmarlo.

## 1. Requisitos previos

| # | Requisito | Responsable | Hecho |
|---|---|---|---|
| P1 | Entorno **local** desechable de RC8.1 (`~/mcp930-rc8`, solo 127.0.0.1); nunca producción ni Staging con datos que conservar | Responsable técnico | ☐ |
| P2 | Funciones Edge con `EMAIL_ALLOWLIST` en un dominio `.invalid` (ningún correo real) y Turnstile de prueba | Responsable técnico | ☐ |
| P3 | Web local servida en 127.0.0.1 y apuntando a la instancia local | Responsable técnico | ☐ |
| P4 | Cuentas sintéticas del §2 creadas (Auth local) con fila en `user_roles` | Responsable técnico | ☐ |
| P5 | Tienda en **DOP**, activa **solo en el entorno local** | Responsable técnico | ☐ |
| P6 | Personas del propietario que harán de cada perfil, una por cuenta (O-15 también en el UAT) | Propietario | ☐ |
| P7 | Opcional, pasos M1-M5: compilación de desarrollo local en un dispositivo, **sin OTA ni publicación** (requiere autorización) | Propietario | ☐ |
| P8 | Copia impresa o digital de este documento y del guion | Propietario | ☐ |

## 2. Usuarios sintéticos

| Cuenta | Superadministradora | Perfil (A3 §2) | Permisos financieros que se le conceden en el UAT | Quién los concede |
|---|---|---|---|---|
| `uat-sa1@test.local` | Sí | Administración | Ninguno (R1) | — |
| `uat-sa2@test.local` | Sí | Administración / validación explícita (S1-S8) | Los de S2 y S6, retirados en S7 | uat-sa1 |
| `uat-tienda@test.local` | No | Catálogo y vendedores | Ninguno | — |
| `uat-pedidos@test.local` | No | Pedidos | Confirmar pagos | uat-sa1 |
| `uat-tp@test.local` | No | Tesorería · preparación + reembolsos | Preparar, Registrar reembolsos, Justificantes | uat-sa1 |
| `uat-tv@test.local` | No | Tesorería · validación | Confirmar liquidaciones, Justificantes | uat-sa1 |
| `uat-aud@test.local` | No | Auditoría / consulta | Exportar (y consulta) | uat-sa1 |

**Dos superadministradoras solo para estos escenarios de prueba** (R4 y S1-S10). **No** es un requisito general de funcionamiento de
MCP930: la plataforma funciona con una sola superadministradora. Con una sola, ella no puede recibir permisos financieros (nadie se
los concede a sí misma), y la operación financiera la hacen otras personas con permisos granulares.

Contraseñas: solo locales, generadas al preparar el entorno y nunca escritas en documentos. Vendedores sintéticos: A (con correo
`taller-a@test.local`) y B (sin correo), según el §1 del guion.

## 3. Escenarios, resultado esperado y referencia

| Escenario | Pasos del guion | Resultado esperado (resumen) |
|---|---|---|
| E1 Permisos centrales y separación administración/dinero | 1-2, 6, R1-R4, R10-R11 | Roles y excepciones asignados por otra persona; la superadministradora sin permisos no opera dinero; nadie se concede nada |
| E2 Vendedores, catálogo y pedido multivendedor | 3-5 | Dos operaciones con los importes del §1; avisos: A «fallida» por la lista de Staging, B «omitida · contacto manual» |
| E3 Pago, entrega y liquidación con cobro parcial | 7-12 | Esperado 10 000,00; cobro acreditado 9 500,00 (comisión solo en observaciones); pendiente 500,00; cierre rechazado |
| E4 Ajuste con acuerdo escrito y cierre | 13-14, R5-R8 | Ajuste propuesto por uat-tp con acuerdo escrito y aprobado por uat-tv; cierre por otra persona |
| E5 Reembolso tras liquidar y crédito aplicado | 15-19 | Crédito 10 000,00; aplicado 5 000,00 por dos personas; queda 5 000,00; cierre sin justificante bancario |
| E6 Moneda única | 20, R9, R12 | Cambio a EUR bloqueado con operaciones pendientes; ningún cobro en otra moneda |
| E7 Informes y trazabilidad | 21-22 | Liquidaciones con Preparó/Validó/Cerró; historial con autores |
| E8 Superadministradoras con permisos explícitos (RC8.1) | S1-S10 | Concesión por otra superadministradora con motivo e identidad verificada; validación propia rechazada; retirada efectiva |
| E9 App (opcional) | M1-M5 | Mismas reglas que la web; sin permisos ni exportaciones en la app |

## 4. Registro de incidencias

| # | Paso | Descripción | Gravedad (bloqueante / mayor / menor) | Captura | Responsable | Estado |
|---|---|---|---|---|---|---|
| | | | | | | |

## 5. Acta de aceptación

| Escenario | Resultado (Acepta / Acepta con observaciones / No acepta) | Observaciones |
|---|---|---|
| E1 | | |
| E2 | | |
| E3 | | |
| E4 | | |
| E5 | | |
| E6 | | |
| E7 | | |
| E8 | | |
| E9 (opcional) | | |

**Criterio:** todos los escenarios obligatorios (E1-E8) aceptados sin incidencias bloqueantes ni mayores abiertas.

**Alcance de la firma:** aceptar el UAT **no** autoriza la producción ni la apertura de la tienda, que siguen pendientes de DR-10, del
respaldo de producción y de la autorización expresa de despliegue.

| Fecha de ejecución | Versión probada (SHA funcional) | Entorno | Responsable técnico | Propietario / persona autorizada | Firma |
|---|---|---|---|---|---|
| | `b0040195df678d596239405c12c2677fde3f593c` | Local (127.0.0.1) | | | |
