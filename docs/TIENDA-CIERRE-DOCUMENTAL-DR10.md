# Tienda Solidaria · Cierre documental de las decisiones operativas (DR-10) y compatibilidad con RC8

Fecha: 2026-12-03. Alcance: **solo documentación**. RC8 congelada (commit funcional `10a0186`, sin cambios); no se ha modificado
código, migraciones, fórmulas ni base de datos, ni se han ejecutado pruebas. **DR-10 abierto. Producción: NO-GO.**

## 1. Qué se ha hecho
1. **Seis decisiones del propietario registradas** como decisiones de gestión, no como dictámenes: DEC-Q5, DEC-Q6, DEC-Q4,
   DEC-Q3, DEC-Q7 y DEC-RC8-2 (`TIENDA-DECISIONES-APROBADAS.md`).
2. **Documentación contable** actualizada en `TIENDA-RESUMEN-CONTABLE.md` y `TIENDA-MATRIZ-FORMULAS.md` (nota DEC-Q6).
3. **Documentación operativa:**
   - procedimientos P-MON, P-COB, P-CRE, P-REE, P-AJU y P-CUS y contenido del acuerdo con los vendedores
     (`TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md` §RC8);
   - UAT RC8, pasos 10, 11 y 13 alineados con DEC-Q6 y DEC-RC8-2.
4. **Documentación de continuidad** actualizada (`TIENDA-CONTINUIDAD.md`).
5. **Lista de acciones del propietario** O-1…O-14, con decisión y ejecución separadas (`TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`).
6. **Dossier profesional bilingüe:** `TIENDA-DOSSIER-CONTABLE-DEFINITIVO-ES.md` y `-FR.md`. Incluye:
   - contexto Luxemburgo / República Dominicana y modelo económico;
   - fórmulas y 8 ejemplos en DOP;
   - decisiones del propietario, separadas de lo que debe validar el profesional;
   - 13 cuestiones: Q1-Q7, RC8-1…3, H-1…3;
   - espacios de respuesta y firma para las dos jurisdicciones.
7. El dossier anterior (`TIENDA-DOSSIER-CONTABLE.md`) queda marcado como histórico.

## 2. Compatibilidad de las decisiones con RC8 (verificación documental sobre el código del commit `10a0186`)

| Decisión | Comportamiento de RC8 (código) | Resultado |
|---|---|---|
| DEC-Q5 DOP | `tienda_config.moneda` ∈ {DOP, EUR} con DOP por defecto; cobros en otra moneda o con tipo de cambio ≠ 1 rechazados (`tienda_conciliacion_registrar`); cambio de moneda bloqueado con operaciones pendientes | **Compatible.** Comprobar `moneda = DOP` en el despliegue |
| DEC-Q6 comisiones a cargo del vendedor; aporte íntegro | «Recibido» = Σ `importe_bruto` («Importe recibido») de los cobros validados (`tienda_liquidacion_recibido` → `equivalente_dop = importe_bruto`); la comisión se guarda aparte (`comision`, `importe_neto = bruto − comisión`) y **no reduce** lo recibido; formularios web y móvil con «Comisión bancaria (opcional)» | **Compatible solo con regla de operación** → incompatibilidad **I-1** |
| DEC-Q4 revisión mensual, 90 días, sin caducidad, manual con doble validación | Créditos sin caducidad; aplicación solo por ajuste `credito_aplicado` de dos personas; saldo por vendedor en el informe «vendedores»; fecha y saldo de cada crédito en «Ajustes por vendedor»; sin alertas automáticas | **Compatible** (aviso manual, como decidió el propietario), con el límite **I-2** |
| DEC-Q3 reembolsos totales; parciales excepcionales con revisión previa | Reembolso total en web y app; parcial (por línea) solo en web; motivo obligatorio (≥ 5 caracteres); el sistema no registra ni exige una revisión previa | **Compatible con control de procedimiento** (P-REE) → límite **I-3** |
| DEC-Q7 custodia privada, acceso restringido, auditoría, plazos diferenciados | Bucket privado, acceso por permiso, URL firmada de 60 s (JUS-1), exportaciones auditadas; justificantes no borrables desde la app | **Compatible** con la custodia; el borrado al final del plazo no existe → límite **I-4** |
| DEC-RC8-2 acuerdo escrito + evidencia (ajustes por diferencia), doble validación | Justificación ≥ 15 caracteres y evidencia adjunta obligatorias (salvo `credito_aplicado`); aprobación por otra persona; auditoría | **Compatible con control de procedimiento**: el sistema no distingue un «acuerdo escrito» de otra evidencia (P-AJU) |

## 3. Incompatibilidades y límites identificados (sin modificar el código)

| ID | Descripción | Riesgo | Mitigación documental (vigente) | Corrección técnica (no autorizada; fuera del alcance congelado) |
|---|---|---|---|---|
| **I-1** | **Comisiones (DEC-Q6).** Si se anota como recibido el importe enviado por el vendedor y la comisión en su campo, el sistema da el aporte por cubierto aunque MCP930 haya recibido menos: MCP930 asumiría la comisión, al contrario de DEC-Q6. El campo «Comisión bancaria» de web y app invita a ese uso, y el UAT anterior lo usaba así. | Medio: pérdida silenciosa de la parte de la comisión | P-COB: «Importe recibido» = lo acreditado según el extracto; el campo de comisión no se usa; la comisión se describe en observaciones; el resto queda pendiente y lo completa el vendedor; el validador lo comprueba. UAT corregido | Ocultar o retirar el campo de comisión, o contar como recibido `importe_neto` |
| **I-2** | **Créditos nacidos de un exceso.** No aparecen en el informe «Ajustes por vendedor» (une créditos con su operación y estos no tienen operación); sí cuentan en el saldo del informe «vendedores». No hay alerta de 90 días. | Bajo: un crédito antiguo podría pasar inadvertido en la revisión por fecha | P-CRE: revisar los dos informes; la fecha de esos créditos se consulta en la regularización de origen; aviso manual | Incluir esos créditos en el informe y añadir su antigüedad |
| **I-3** | **Reembolsos parciales.** El sistema no exige la revisión contable previa (DEC-Q3). | Bajo | P-REE: revisión escrita previa; el motivo remite al documento | Campo o estado de aprobación previa |
| **I-4** | **Fin de conservación.** No existe borrado controlado de justificantes al final del plazo legal (DEC-Q7). | Bajo hasta que venza el primer plazo | Conservar hasta el dictamen; el procedimiento de retirada será técnico, autorizado y auditado | Procedimiento de retirada auditado |
| I-5 | **Comisiones residuales.** Con DEC-Q6, si el banco cobra una comisión, cada transferencia de reposición puede generar otra comisión pequeña. | Bajo (operativo) | El acuerdo puede exigir que el vendedor transfiera con gastos a su cargo; un residuo solo se cierra con un ajuste aprobado por escrito por el propietario (DEC-RC8-2) | — |

**Conclusión:** ninguna decisión es incompatible con las **fórmulas** de RC8. DEC-Q6 requiere una regla de registro (I-1) para no
contradecirse en la práctica. Las demás decisiones dependen de controles de procedimiento ya documentados. Ninguna corrección
técnica está autorizada: si el propietario quisiera alguna, exigiría levantar expresamente la congelación.

## 4. Observación sobre fechas
Los documentos de RC8 llevan la fecha **2026-12-07**, que coincide con la versión de su migración (`20261207100000`). La ejecución
y estas decisiones son del **2026-12-03**. No afecta al contenido.

## 5. Estado
- **DR-10:** abierto. Dossier preparado y **no enviado**; el envío lo hace el propietario.
- **Código y base de datos:** sin cambios.
- **Producción:** NO-GO.
