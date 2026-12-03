# Tienda Solidaria · Fase A · Preparación administrativa del lanzamiento

Paquete **solo documental** para organizar la apertura sin nuevas funcionalidades.
- Versión del sistema: RC8.1, SHA funcional `b0040195df678d596239405c12c2677fde3f593c`.
- Nada de lo aquí preparado registra vendedores ni personas reales, asigna permisos, envía correos ni toca producción.
- **DR-10: ABIERTO · Producción: NO-GO.**

## 1. Contenido

| # | Documento | Para qué | Pendiente de validación |
|---|---|---|---|
| A1 | `TIENDA-LANZAMIENTO-A1-ACUERDO-VENDEDOR.md` | Modelo editable de acuerdo de colaboración (13 cláusulas, anexos, firmas) | **Legal** (cláusulas 1, 2, 3, 5, 10, 11 y 12) y **contable** (2, 4, 5, 7, 8 y 9), marcadas en el texto |
| A2 | `TIENDA-LANZAMIENTO-A2-INCORPORACION-VENDEDORES.md` | Ficha de incorporación (con el campo del sistema de cada dato) y checklist de 11 requisitos | — |
| A3 | `TIENDA-LANZAMIENTO-A3-RESPONSABLES-FINANCIEROS.md` | Permisos existentes, perfiles de función, matriz de designación, concesión, revocación y revisión mensual | — |
| A4 | `TIENDA-LANZAMIENTO-A4-GUIA-FINANCIERA.md` | **Guía financiera vigente** con plantillas V, L, C, N, J, R y K | Tratamiento contable (DR-10) |
| A5 | `TIENDA-LANZAMIENTO-A5-PREPARACION-UAT.md` | Requisitos previos, usuarios sintéticos, escenarios E1-E9 y acta; el guion sigue en `TIENDA-RC8-UAT.md` | — |
| A6 | `TIENDA-CONTINUIDAD.md` | Reorganizado: RC8.1 como único estado vigente (§1-§2) y todo lo anterior marcado como histórico (§3) | — |

## 2. Acciones que debe ejecutar personalmente el propietario (en este orden)

| # | Acción | Material | Acción O | Hecho |
|---|---|---|---|---|
| 1 | Enviar el dossier contable ES/FR al profesional de República Dominicana (y al de Luxemburgo si procede), con los datos de la cuenta receptora por un canal privado | Dossier ES/FR | O-1 | ☐ |
| 2 | Encargar la revisión jurídica del modelo de acuerdo A1 (cláusulas marcadas) | A1 | O-11 | ☐ |
| 3 | Designar a los responsables y su función (al menos dos personas distintas para preparar y validar) y rellenar la matriz | A3 §2-§3 | O-2, O-3 | ☐ |
| 4 | Verificar la identidad de cada responsable y confirmar que usa una cuenta personal única | A3 §4 | O-15 | ☐ |
| 5 | Designar al responsable de la revisión mensual de créditos y de los avisos a 90 días, y al revisor contable de los reembolsos parciales | A4 §4, §5, §7 | O-12, O-14 | ☐ |
| 6 | Aprobar el modelo de acuerdo escrito de ajustes por diferencia (plantilla J), tras el dictamen RC8-2 | A4 §6 | O-13 | ☐ |
| 7 | Con el dictamen: fijar los plazos de conservación por tipo de documento y aprobar la política escrita | A4 §8, dossier Q7 | O-8 | ☐ |
| 8 | Seleccionar a los primeros vendedores, firmar el acuerdo validado y completar ficha y checklist | A1, A2 | O-4 | ☐ |
| 9 | Organizar y firmar el UAT en el entorno local, con las personas designadas | A5 + guion | O-5 | ☐ |
| 10 | Designar al responsable de Brevo y revocar la clave de Staging | — | O-6, O-7 | ☐ |
| 11 | Tras el UAT y el dictamen: respaldo verificado de producción y, después, autorización expresa del despliegue | Plan de despliegue §RC8 | O-9, O-10 | ☐ |
| 12 | Autorizar (o no) el commit y push de estos documentos de la Fase A al repositorio privado | Este paquete | — | ☐ |

Las acciones 3-5 y 8 solo pueden ejecutarse en el sistema real cuando exista autorización de lanzamiento. Hasta entonces se preparan
en papel o en documentos privados.

## 3. Lo que esta fase no hace
- No valida jurídica ni contablemente nada.
- No crea roles ni asigna permisos.
- No registra vendedores ni personas.
- No ejecuta el UAT.
- No modifica código ni migraciones.
- No hace commit ni push sin autorización.

## 4. Estado
**Completada documentalmente y preservada** (2026-12-03):
- aceptación documental del propietario registrada en `TIENDA-DECISIONES-APROBADAS.md`;
- commit `65020a733d2f1a04848e4f81d1728bd803be0cc6` subido sin forzar al repositorio privado (`feature/tienda-solidaria`);
- respaldo en `~/MCP930-respaldos-tienda/20261203-221857-fase-a/`.

El código funcional sigue siendo RC8.1 (`b0040195`). Las acciones del §2 siguen **pendientes**.

## 5. Actualización de la Fase C (2026-12-03)
- **Decisiones definitivas aprobadas:** O-2/O-3 (dos superadministradoras, cada una concede a la otra), O-6, O-12, O-14 (reembolsos
  parciales no autorizados sin un contable externo) y O-15 (se mantiene). Detalle en `TIENDA-DECISIONES-APROBADAS.md`. **Ninguna
  está ejecutada.**
- **O-7 (clave Brevo Staging):** **ejecutada y verificada**. La eliminaste en el panel, la verificación responde 401 y se retiraron
  las referencias locales (`TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` §O-7).
- **UAT local ejecutado:** `TIENDA-UAT-LOCAL-RC81-INFORME.md`; acta pendiente de tu revisión y firma.
