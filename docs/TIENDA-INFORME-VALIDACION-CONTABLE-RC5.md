# Tienda Solidaria · Informe ejecutivo: validación contable y financiera de RC5 (2026-12-03)

**Código funcional:** RC5 `260816978aae1f0f436e3e668f5e43e2145cf03b`, congelada; **sin cambios funcionales** en esta fase.
**Repositorio:** privado `mcp930-development`, rama `feature/tienda-solidaria` (solo documentación y un script de pruebas).
**Producción: NO-GO.** Esta fase **no** es una validación fiscal ni contable profesional: DR-10 sigue **PENDIENTE**.

## 1. Resumen
- Se contrastaron las 17 reglas de negocio aprobadas por el propietario (P01-P17) con el código real de RC5: esquema, migraciones, RPC,
  RLS y permisos, Edge, web de administración, tienda pública, app móvil, exportaciones Excel/PDF y auditoría.
- **El cálculo es correcto:** 28 órdenes sintéticas coinciden al céntimo con un cálculo decimal independiente.
- **Los controles de permisos son sólidos:** ningún usuario sin `store_finance.settle` liquida, y nadie (ni super admin) modifica ni anula
  liquidaciones por API directa.
- **RC5 no modela algunas reglas nuevas:**
  - vendedores externos (P03, P04, P06, P11);
  - exigibilidad con entrega (P10);
  - reembolso parcial y compensación de ajustes (P12);
  - recepción en EUR (P16);
  - verificación del justificante (P17).
- Para todas ellas se proponen **procedimientos administrativos externos**. Solo el modelo de vendedor requiere una **decisión del
  propietario** (DR-44 propuesta) antes del lanzamiento web.

## 2. Estado de las 17 decisiones
| Estado | Decisiones |
|---|---|
| COMPATIBLE | P05, P07, P08, P13, P14, P15 |
| PARCIAL | P04, P06, P10, P11, P16, P17; P12 (reembolso total) |
| NO COMPATIBLE | P03; P12 (reembolso parcial y compensación) |
| NO APLICA (no es regla de software) | P01, P02, P09 |
| NO VERIFICADO | ninguna |

Detalle, evidencia, riesgo y acción por decisión: `TIENDA-DECISIONES-FINANCIERAS-P01-P17.md` §2.

## 3. Pruebas ejecutadas (resultados reales)
| Suite | Entorno | Resultado |
|---|---|---|
| `casos_decisiones_rc5.py` (nuevo, solo pruebas) | Docker local desechable, 127.0.0.1, sintético, ROLLBACK | **39/39** (1.ª ejecución 38/39: error del modelo independiente, no del sistema) |
| `casos_financieros.py` | ídem | **20/20** casos, **9/9** indicadores; idénticos a la evidencia anterior |
| Limpieza | ídem | 0 órdenes sintéticas tras las ejecuciones |

Total: **68 comprobaciones, 0 discrepancias**.

**No se repitió la regresión de 723 pruebas:** no hay cambio funcional; la de RC5 (19/19, 723) sigue vigente.

## 4. Incompatibilidades y riesgos
Clasificación:
- **BW:** bloqueante para el lanzamiento web.
- **NM:** necesario antes del lanzamiento móvil.
- **PE:** gestionable mediante un procedimiento externo.
- **MF:** mejora futura, no bloqueante.

| ID | Hallazgo | Clasificación |
|---|---|---|
| I-01 | Sin modelo de vendedor ni liquidación por vendedor | **BW** hasta decidir DR-44; PE con DR-44 A |
| I-02 | Liquidación sin entrega; no existe estado «exigible» | PE (procedimiento E) · MF |
| I-03 | Sin reembolso parcial | PE (R) · MF |
| I-04 | Ajustes no compensados automáticamente | PE (C) |
| I-05 | Sin conciliación EUR | PE (M) |
| I-06 | Justificante no adjunto; super admin puede liquidar | PE (L) |
| I-07 | Ambigüedad «entregado» | PE (glosario) · MF |
| I-08 | Exportación sin líneas, vendedor ni liquidaciones | PE · MF |
| I-09 | La app hereda I-02…I-06 | **NM** |
| I-10 | DR-40…DR-43 no registradas en el repositorio | PE (documental) |
| I-11 | Validación fiscal profesional (DR-10) | **BW** (ya lo era: A1) |

## 5. Documentación modificada
- **Nuevos:**
  - `TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`
  - `TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md`
  - este informe
  - `supabase/tests/store/casos_decisiones_rc5.py`
- **Actualizados**, sin borrar historial:
  - `TIENDA-DOSSIER-CONTABLE.md` (§9);
  - `TIENDA-MATRIZ-FORMULAS.md` (§7, F24-F28 externas);
  - `TIENDA-CASOS-FINANCIEROS.md` (anexo P01-P17);
  - `TIENDA-CUESTIONARIO-CONTABLE.md` (anexo R-01…R-16; las preguntas P-01…P-17 se mantienen intactas);
  - `TIENDA-DECISIONES-APROBADAS.md`, `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`, `TIENDA-CONTINUIDAD.md`,
    `TIENDA-INFORME-CIERRE-TECNICO.md` (§6) y `TIENDA-RELEASE-CANDIDATE.md`.

## 6. Acciones pendientes
**Propietario:**
- O-1: aportar el texto de DR-40…DR-43.
- O-2: decidir DR-44 (vendedor). Recomendación: opción A + un solo vendedor, o liquidar las órdenes multivendedor solo cuando todos
  hayan pagado.
- O-3: decidir DR-45 y DR-46. Recomendación: A (procedimiento).
- O-4: adoptar los procedimientos A, V, E, R, C, M, L y F y designar responsables.
- O-5: restringir `store_finance.settle` y el número de super administradores.
- A1 (ampliada): enviar al profesional el dossier completo, con el anexo.

**Profesional contable:**
- Responder y firmar P-01…P-17.
- Responder y firmar el anexo R-01…R-16, que cubre:
  - la clasificación del aporte;
  - la actividad económica;
  - las obligaciones en Luxemburgo y en la República Dominicana;
  - las obligaciones del vendedor y el ITBIS;
  - el redondeo y el reconocimiento del ingreso;
  - reembolsos y ajustes;
  - transferencias, cambio y comisiones;
  - la documentación y la conservación de registros.

## 7. Veredictos
| Ámbito | Veredicto |
|---|---|
| Técnico (cálculo, integridad, permisos de RC5) | **GO CON SALVEDADES**: sin defectos. Hay diferencias funcionales con P03/P10/P12/P16/P17, cubiertas por procedimientos o por DR propuestas |
| Preparación financiera para el lanzamiento web | **NO LISTA (BLOCKED)**: faltan DR-10 (firma profesional), la decisión DR-44 y la adopción de los procedimientos |
| Producción | **NO-GO**: no autorizada. La aprobación de las reglas de negocio **no** equivale a una validación fiscal profesional |

> **Histórico.** Este informe describe RC5 y se conserva sin cambios de contenido. El estado vigente es
> `TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` (I-01…I-10 resueltos en RC6; I-11 / DR-10 pendiente).
