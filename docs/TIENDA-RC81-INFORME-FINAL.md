# Tienda Solidaria · RC8.1 · Informe final consolidado

Fecha: 2026-12-03 · Ejecución local (Docker aislado de MCP930, solo 127.0.0.1, datos sintéticos).
**Estado:** RC8.1 congelada en local, **sin commit ni push** (pendiente de autorización, O-16).

| Elemento | Valor |
|---|---|
| Base RC8 | `10a0186`, intacta; último commit de documentación `ff47209` |
| DR-10 | Abierto |
| Producción | **NO-GO** |

## 1. Resumen
RC8.1 sustituye la prohibición absoluta de operaciones financieras para superadministradoras por una **autorización granular
explícita**:
- Ser superadministradora **no concede nada**.
- Otra persona puede conceder a una superadministradora claves financieras concretas, como excepción individual desde la web, con
  motivo y registro en el historial.
- Siguen prohibidas la autoasignación (directa e indirecta) y la autoaprobación, y no hay excepciones a la doble validación.

Alcance técnico:
- Una migración incremental (solo funciones).
- Una sección nueva en la pantalla web de permisos.
- Comentarios y pruebas actualizados en la app.

No cambia nada de lo siguiente: fórmulas, moneda única, comisiones, créditos, reembolsos, conservación, ajustes, ni otros módulos de
MCP930.

## 2. Implementación y archivos

| Archivo | Cambio |
|---|---|
| `supabase/migrations/20261208100000_tienda_rc81_superadmin_financiero.sql` (nuevo) | (1) `admin_permiso_financiero_vigente` sin exclusión de superadministradoras, contando solo lo concedido explícitamente; (2) guardas `admin_guardia_fin_*` solo contra la autoasignación, con bloqueo de la fila del rol (corrige una carrera); (3) `admin_guardar_excepciones` admite superadministradoras como destino **solo** para claves financieras; (4) `admin_permisos_financieros_resumen` añade vía, autor de la concesión, superadministración y alta de la cuenta |
| `assets/js/roles-admin.js`, `admin.html` (`?v=20261208-rc81-1`) | Sección «Superadministradoras · permisos financieros explícitos»: solo **otras** superadministradoras, las seis claves, motivo obligatorio |
| `assets/js/tienda-admin.js`, `mobile/src/lib/admin.ts`, `mobile/src/lib/permisos-financieros.ts` | Solo comentarios: los clientes ya mostraban exactamente las claves que devuelve el servidor |
| `supabase/rollbacks/tienda_rc81.down.sql` + `supabase/scripts/generar_rollback_rc81.py` (nuevos) | Rollback generado; se niega si una superadministradora tiene permisos explícitos |
| `supabase/scripts/recuperacion_rc81_docker.sh` (nuevo) | Actualización, fallo atómico, respaldo/restauración, rollback, auditoría RC8 |
| `supabase/tests/store_audit_rc81.py` (nuevo), `tests/roles-financieros.spec.js` (nuevo) | Pruebas RC81-01…16 y de la interfaz web |
| `supabase/tests/store_audit.py`, `store_audit_rc7.py` (P02, P03, L01), `permisos_financieros_prueba.py`, `tests/tienda-real-rc7.spec.js`, `tests/real-comun.js`, `mobile/tests/permisos-financieros.test.ts` | Adaptadas a la nueva regla; ninguna para ocultar un fallo (§9) |
| `supabase/scripts/validar_todo.py` | Paso «rollback-rc81» |
| `supabase/scripts/generar_rollback_rc8.py` | Corrección del filtro de archivos (defecto D-2) |
| `supabase/scripts/campana_estabilidad_rc8.sh` | Carpeta de salida configurable (`OUT_EST`); valor por defecto igual |
| Documentación (14 archivos) | Decisiones DEC-CTA, DEC-O2/O3, DEC-SA y O-15; matriz y seguridad; UAT (S1-S10); dossier ES/FR (cuenta en RD, DOP); P-PER; acciones; continuidad; guías antiguas marcadas como históricas |

## 3. Matriz de autorización antes y después
Detalle completo y las 11 rutas evaluadas: `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`.

| Caso | RC8 | RC8.1 |
|---|---|---|
| Superadministradora sin concesión | No opera | No opera |
| Superadministradora con concesión explícita de otra persona | Imposible | Opera **solo** con esas claves |
| Autoasignación (cualquier vía) | No | No |
| Autoaprobación / validar lo propio | No | No |
| Cuentas no superadministradoras | Sin cambios | Sin cambios (418 pares persona·clave idénticos en la actualización) |

## 4. Evidencias de seguridad (pruebas obligatorias 1-16)
Todas **PASS** en Supabase real local y sobre el baseline real de producción. En la base emulada se **omiten** porque no tiene el
esquema central de roles.

| # | Prueba | Evidencia |
|---|---|---|
| 1 | Superadministradora sin permiso: denegado | RC81-01 (pago, preparar, reembolsar, validar, exportar; servidor devuelve 0 claves) |
| 2 | Con permiso de preparación: permitido | RC81-02 (prepara; no valida) |
| 3 | Con permiso de aprobación sobre ajenas: permitido | RC81-03 (valida, valida cobro y cierra lo preparado por otra cuenta) |
| 4 | Autoasignación directa | RC81-04 (RPC web, RPC heredada, API directa, cuenta normal) |
| 5 | Autoasignación indirecta | RC81-05 (asignarse rol financiero, clave en rol propio, reasignar filas ajenas de asignación y excepción, mover claves entre roles) |
| 6 | Escalada por roles o heredados | RC81-06 (RPC heredada, grupos, ascenso, solo lectura, permisos no financieros protegidos, rol protegido) |
| 7 | Autoaprobación | RC81-07 (liquidación, devolución, cobro, ajuste, cierre) |
| 8 | Dos personas distintas autorizadas | RC81-08 (ciclo completo entre dos superadministradoras) |
| 9 | Eludir por API/RPC | RC81-09 (funciones internas, escritura directa, intervención excepcional, anónimo, sin permiso de administración) |
| 10 | Revocación efectiva | RC81-10 (retirada y acceso revocado; 3 eventos en el historial con autor) |
| 11 | Modificación material invalida la aprobación | RC81-11 (reembolso tras validar → «devuelta»; cierre rechazado) |
| 12 | Compatibilidad de permisos existentes | RC81-12 (0 diferencias con la regla RC8 para todas las cuentas no superadministradoras) |
| 13 | Trazabilidad | RC81-13 (historial con autor, afectado y motivo; auditoría de la operación; resumen con vía y autor) |
| 14 | Interfaces web y móvil | RC81-14 + `roles-financieros.spec.js` (2) + prueba móvil RC8.1 + E2E real rc7 (concesión cruzada y retirada) |
| 15 | Concurrencia | RC81-15 (§5) |
| 16 | Sin privilegios implícitos | RC81-16 (cuatro funciones de permiso, Storage, justificantes) + integridad de la campaña |

## 5. Concurrencia
1. Carrera «añadir clave a un rol libre» + «asignarse el rol»: la segunda se **rechaza**; 0 claves propias.
2. Orden inverso: la segunda se **rechaza**; 0 claves en el rol propio.
3. Cuatro autoconcesiones simultáneas: 0 aceptadas.
4. Concesión y revocación simultáneas: ambas aplicadas en serie; el estado final es coherente con el permiso efectivo.
5. Dos superadministradoras autorizadas aprueban a la vez la misma liquidación: **1** éxito y **1** registro de auditoría.
- **Control negativo:** la carrera 1 sobre una copia de RC8 sin la corrección terminó con **1** clave autoasignada (defecto D-1).

## 6. Regresión completa (instalación limpia: baseline + 18 migraciones)

| Suite | RC8 (`10a0186`) | RC8.1 |
|---|---|---|
| `validar_todo --modo todo` | 22/22 pasos · 906 | **23/23 pasos · 942** (0 FAIL, 0 BLOCKED) |
| store_audit Supabase real / baseline real | 85 / 85 | **101 / 101** (+16 RC81) |
| store_audit emulada | 80 + 5 omitidas | 80 + 21 omitidas (sin esquema central de roles) |
| RBAC emulada / baseline / real | 107 × 3 | 107 × 3 |
| Playwright red simulada | 80 | **82** (+2) |
| Móvil node / jest / tsc / lint | 36 / 13 / OK / 0 errores | **37** / 13 / OK / 0 errores |
| Deno, escenario B, RC5→RC6, casos financieros, suite real | 35, 18, 41, 20, 33 | 35, 18, 41, 20, 33 |
| Rollbacks versionados = generados | RC7, RC8 | RC7, RC8, **RC8.1** |

La primera ejecución de RC8.1 dio 22/23: falló la comprobación del rollback de RC8 (D-2). Corregida la causa, la segunda ejecución
dio 23/23. Los totales son pruebas superadas por ejecución, no casos únicos: los 942 incluyen las suites que se ejecutan en varios
entornos.

## 7. Estabilidad (20 recorridos consecutivos, sin reintentos)
- **20/20 recorridos y 540/540 pruebas E2E reales** (27 por recorrido), 0 fallos.
- 5 arranques en frío: recorridos 1, 5, 9, 13 y 17, de 34-41 s, siempre solo en 127.0.0.1.
- Duración por recorrido: 81-131 s.
- Datos acumulados: 140 pedidos, 100 liquidaciones cerradas, 100 cobros validados, 20 créditos aplicados, 780 avisos.
- **13/13 comprobaciones de integridad a 0:** sin envíos reales, sin duplicados, sin cierres por quien preparó, sin autoconcesiones,
  sin superadministradoras con claves residuales, etc.
- RC8 dio el mismo resultado (540/540).

## 8. Respaldo y recuperación
- **Recuperación RC8→RC8.1** (`recuperacion_rc81_docker.sh`, con el respaldo RC8 con datos): **20/20**.
  - Datos, permisos e historial intactos.
  - 418 pares de cuentas no superadministradoras idénticos y 0 claves implícitas.
  - Fallo inyectado atómico y reaplicación.
  - Respaldo y restauración en uso.
  - Rollback **negado** con permisos explícitos de superadministradoras y aplicado sin ellos, con esquema **idéntico** a RC8
    (0 diferencias).
  - Auditoría de RC8 (`10a0186`) sobre la base devuelta: 85/85.
- **Respaldo independiente RC8.1:** `~/MCP930-respaldos-tienda/20261203-215846-rc81/` (47 MB). Contiene:
  - copia de la rama (`git bundle`, `ff47209`), parche binario de los cambios y archivo de los 7 archivos nuevos;
  - volcado de la instancia tras la campaña y volcado previo a RC8.1;
  - evidencias.
- **Verificación del respaldo:**
  - `SHA256SUMS` 64/64.
  - Reconstrucción del código desde el respaldo: los 33 archivos cambiados son idénticos al árbol de trabajo y `fsck` está limpio.
  - Restauración del volcado en una base temporal: recuentos y lógica RC8.1 idénticos.
- **RC8 preservada:** commit `10a0186`, documentación `ff47209` y respaldo `20261203-195745-rc8` intacto (61/61 sumas).

## 9. Defectos encontrados y corregidos

| # | Defecto | Causa raíz | Corrección | Prueba |
|---|---|---|---|---|
| D-1 | Carrera (TOCTOU) que permitía autoasignarse una clave financiera con dos transacciones simultáneas | Las guardas comprobaban con instantáneas distintas, sin serialización (existía en RC8; sin efecto allí porque se ignoraban las claves de superadministradoras) | Bloqueo `for update` de la fila del rol en ambas guardas | RC81-15 + control negativo |
| D-2 | La comprobación del rollback de RC8 fallaba al existir la migración RC8.1 | El generador elegía archivos con «rc8» en el nombre, que también coincide con «rc81» | Filtro `_rc8_`; el archivo de rollback de RC8 no cambia | `validar_todo` 23/23 |
| — | Cuatro fallos en la primera versión de las propias pruebas RC81 (expectativas mal planteadas, no de la aplicación) | Diseño de las pruebas | Corregidas las pruebas; detalle en la evidencia | RC81-03/05/08/09 |

**Pruebas adaptadas a la nueva regla:**
- RC7-P02 / P03: la concesión entre superadministradoras ahora está permitida.
- RC7-L01: el ascenso conserva lo explícito, y validar lo propio sigue rechazado.
- E2E rc7: la concesión cruzada ahora debe funcionar, y se retira después.

## 10. Servicios MatMax
- 6 contenedores de `matmax-b2-disposable-closure`, en funcionamiento sin reinicios (más de 25 h) y con 55 volúmenes.
- No se ha ejecutado ninguna orden sobre ellos; solo se han contado nombres.

## 11. Acciones del propietario O-1…O-16

| ID | Decisión | Ejecución |
|---|---|---|
| O-1 DR-10 | Parcial (DEC-Q3…Q7, RC8-2; cuenta receptora en RD) | Pendiente: dossier sin enviar; sin dictamen |
| O-2 Responsables | **Aprobada** (DEC-O2/O3) | Pendiente: nadie designado ni con permisos |
| O-3 Dos personas | **Aprobada** | Pendiente |
| O-4 Vendedores reales y acuerdo | Contenido decidido | Pendiente |
| O-5 UAT RC8 + S1-S10 | — | Pendiente |
| O-6 Responsable de Brevo | Pendiente | Pendiente |
| O-7 Revocar clave de Staging | — | Pendiente |
| O-8 Conservación | Aprobada en principio | Pendiente: plazos (profesional) |
| O-9 Respaldo de producción | — | Pendiente |
| O-10 Despliegue | DOP y cuenta en RD aprobadas | Despliegue no autorizado |
| O-11 Cláusulas del acuerdo | **Aprobada** | Pendiente de redacción |
| O-12 Revisión mensual de créditos | **Aprobada** | Pendiente |
| O-13 Modelo de acuerdo escrito | **Aprobada** | Pendiente |
| O-14 Revisor de reembolsos parciales | **Aprobada** | Pendiente |
| O-15 Cuentas personales | **Aprobada** | Pendiente (sin identidades verificadas ni revisiones mensuales) |
| O-16 Commit y push de RC8.1 | — | **Pendiente de autorización** |

## 12. Limitaciones y riesgos residuales
1. **Cuentas secundarias:** el sistema distingue cuentas, no personas. El control es organizativo (O-15, P-PER) y de detección
   (resumen con autor y alta; historial). Su ejecución está pendiente.
2. **Una sola superadministradora:** no puede obtener permisos financieros. Es intencionado: nadie se concede nada a sí misma.
3. **Intentos rechazados:** no quedan en el historial de permisos, porque se deshacen con la transacción; solo en los registros del
   servidor (mecanismo existente).
4. **Revocación:** se aplica a la siguiente operación; una operación ya en curso termina.
5. **Restaurar el acceso** devuelve los permisos explícitos. Para evitarlo, se retiran antes (P-PER, paso 5).
6. **Código de servidor con `service_role`:** no pasa por las guardas (mantenimiento). Ninguna Edge Function escribe permisos.
7. **Sin validación en dispositivo:** sin compilación ni OTA. Sin envíos reales.
8. Siguen vigentes los riesgos de RC8: DR-10 abierto, reembolsos declarados (REE-1) y URL firmada de 60 s (JUS-1).

## 13. Estado de Git
- Rama `feature/tienda-solidaria`, HEAD `ff47209` = remoto privado. **Sin commit ni push de RC8.1.**
- Cambios en el árbol de trabajo:
  - 25 archivos modificados: 3 web, 3 móvil, 6 scripts y pruebas de base de datos, 2 E2E, 11 documentos;
  - 8 nuevos: migración, rollback, generador, recuperación, pruebas RC81, prueba web, matriz y este informe.
- Ningún archivo de credenciales, `.env`, volcado ni registro en el árbol. Escaneo de secretos de los 33 archivos: limpio;
  `git diff --check`: limpio. Se repetirá justo antes del commit autorizado.

## 14. Recomendación
**GO para la aceptación técnica local de RC8.1.**
- Regresión completa 23/23 (942), estabilidad 20/20 (540), recuperación 20/20.
- Las 16 pruebas de seguridad pasan y los 2 defectos encontrados están corregidos.
- Respaldo verificado.

Condiciones para que esta recomendación siga en pie:
- Autorización expresa para commit y push (O-16).
- Ejecución administrativa de O-15 antes de conceder cualquier permiso financiero real.

**Producción: NO-GO** (DR-10 abierto y acciones O-1…O-16 pendientes).

## 15. Aceptación técnica local y preservación (O-16)
**O-16 aprobada por el propietario (2026-12-03):** «Autorizo la aceptación técnica local de RC8.1, commit y push sin forzar al
repositorio privado, previa revisión de seguridad». **RC8.1 queda aceptada técnicamente en local** y establecida como **candidata
técnica definitiva** de la Tienda Solidaria: sin RC9 ni nuevas funcionalidades.

Resultados registrados en la aceptación:

| Indicador | Resultado |
|---|---|
| Etapas de regresión | 23/23 |
| Ejecuciones de regresión sin fallos (totales por ejecución, no casos únicos) | 942 |
| Auditoría de la tienda (real y baseline) | 101/101 |
| Pruebas específicas de seguridad | 16/16 |
| Comprobaciones de estabilidad (20 recorridos) | 540/540 |
| Recuperación | 20/20 |
| Pares persona·clave preservados en la actualización | 418/418 |
| Sumas de control del respaldo | 64/64 |

**Revisión previa al commit** (todas superadas):
- repositorio privado; rama `feature/tienda-solidaria`; local = remoto (`ff47209`) antes del commit;
- diff revisado completo: solo Tienda Solidaria. Los dos archivos compartidos con MCP930 están limitados a: `admin.html`, solo la
  versión del script; `roles-admin.js`, solo la sección financiera;
- escaneo de secretos limpio; sin `.env`, volcados, registros ni temporales;
- los 20 archivos no documentales son idénticos a los validados y respaldados;
- respaldos RC8.1 (64/64) y RC8 (61/61) íntegros.

**Migraciones con fecha futura (documentado, sin renombrar).** Las versiones `20261205…` a `20261208100000` (RC6-RC8.1) tienen
fechas posteriores a la fecha real de trabajo (2026-12-03).
- *Orden:* es correcto y estrictamente creciente. No hay versiones duplicadas y todas son posteriores a la última de producción
  (`20261130100000`).
- *Riesgo:* si antes de desplegar se crea con la CLI otra migración con fecha real anterior a `20261208100000` y se aplica primero
  en producción, `supabase db push` rechazaría después las migraciones de la tienda por ser «anteriores».
- *Mitigación en la ventana de despliegue:* aplicar las 16 migraciones de la tienda en su orden antes de cualquier migración nueva,
  o fechar las nuevas después de `20261208100000`.

**Ejecución de O-16 (verificada):**
- Commit funcional RC8.1 `b0040195df678d596239405c12c2677fde3f593c` (`b004019`) con los 33 archivos revisados.
- Push **sin forzar** a `feature/tienda-solidaria` de `macarthurjp/mcp930-development` (privado): `ff47209..b004019`.
- SHA local = SHA remoto; árbol de trabajo limpio.
- `10a0186` y `ff47209` son ancestros (historial de RC8 conservado).
- Este registro va en un commit posterior, solo de documentación.
