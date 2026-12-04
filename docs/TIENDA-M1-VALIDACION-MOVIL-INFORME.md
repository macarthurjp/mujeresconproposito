# Tienda Solidaria · Fase M1 · Informe de validación móvil de RC8.1

Fecha: 2026-12-03 (23:00-23:40 CET). Versión: RC8.1, SHA funcional `b0040195df678d596239405c12c2677fde3f593c`, **intacto**.
HEAD `14324330a13aac9f55ecb3bf9bddebd9fc3a88bd`. **Resultado: M1 documentada y cerrada administrativamente (2026-12-04); validación móvil incompleta y NO aceptada.**
Cierre por decisión del propietario. DR-10 abierto. Producción: **NO-GO**.

## 1. Resumen ejecutivo
- **Pruebas automatizadas: PASS** (TypeScript, lint, node 37/37, Jest 13/13).
- **Compilaciones nativas: BLOCKED por espacio en disco.**
  - Android: detenida tras 435 tareas al llegar a 911 MiB libres.
  - iOS: no se inició, porque necesita unos 6 GB.
- **UAT funcional en emulador, simulador y dispositivos físicos: BLOCKED o pendiente.** No se declara ningún PASS móvil funcional.
- **Incidente operativo grave.** La actividad de M1 llevó el disco al 100 %. Después, **Docker Desktop dejó de arrancar**, lo que
  detiene también los servicios de **MatMax**. El propietario debe reiniciarlo (§10).

## 2. Entorno (M1.1)
| Elemento | Valor |
|---|---|
| Equipo | Apple M3, 16 GB de RAM, macOS 27.2.1; disco de 460 GB al 99 % de uso (8,5 GiB libres al inicio) |
| Herramientas | Node 24.13.1, npm 11.8.0; Xcode 27.2; runtimes de iOS 18.3, 18.5, 26.5 y 27.0; Android SDK (emuladores MCP930_Small, MCP930_Large y Pixel_8); JDK 25 de Android Studio (no hay Java del sistema); Maestro y CocoaPods instalados |
| App | Expo SDK 58, React Native 0.88.1, `org.mcp930.app` 1.0.0. `ios/` y `android/` se generan (`prebuild`) y no se versionan |
| Backend en la app | `EXPO_PUBLIC_SUPABASE_URL` y `EXPO_PUBLIC_SUPABASE_ANON_KEY` se fijan al empaquetar (Metro): la app apuntó al Supabase **local**, sin cambiar código |
| Backend local | PostgreSQL 17.6, 18 migraciones (última `20261208100000`), solo en 127.0.0.1; respaldo previo `pre-m1.dump` |
| Dispositivos físicos | iPhone del propietario: *offline*. Ningún dispositivo Android conectado |

## 3. Resultados por bloque

| Bloque | Resultado | Clase |
|---|---|---|
| M1.3 TypeScript | 0 errores | **PASS automatizado** |
| M1.3 Lint | 0 errores (1 aviso antiguo en `ui.tsx`) | **PASS automatizado** |
| M1.3 Lógica (node) | 37/37 (4 archivos: permisos financieros, gestión, artículos, utilidades) | **PASS automatizado** |
| M1.3 Componentes (Jest) | 13/13 (pantalla de artículo, componentes de gestión) | **PASS automatizado** |
| M1.3 Integración, autenticación y permisos (servidor) | No se repitieron (ya aprobados en la Fase C: base 101/101; sin cambios de código) | — |
| M1.4 Compilación nativa iOS | No iniciada: unos 6 GB necesarios y no disponibles junto al simulador y el backend | **BLOCKED** |
| M1.5 Compilación nativa Android | `prebuild` correcto; Gradle detenido tras 435 tareas por falta de disco (911 MiB libres) | **BLOCKED** |
| M1.5 UAT en emulador Android | La app instalada en el emulador es una compilación *release* (versionCode 2) que apunta a **producción**: no se abrió | **BLOCKED** |
| M1.6 UAT en simulador iOS (Expo Go, sin compilación nativa) | El paquete se compiló contra el backend local (2 301 módulos) y se abrió el proyecto. El disco se llenó antes de ejecutar los flujos | **BLOCKED** |
| M1.7 Seguridad móvil (interfaz) | Sin ejecución en dispositivo. La lógica de permisos de la app está cubierta por pruebas automatizadas (superadministradora sin claves; solo las que devuelve el servidor); el servidor ya está validado en la Fase C | Parcial (automatizado) |
| M1.8 UX/UI y accesibilidad | No evaluadas en dispositivo | **SKIP** |
| M1.9 Resiliencia y rendimiento | No medidas; no se inventan métricas | **SKIP** |
| M1.10 Dispositivos físicos | No disponibles | **PENDIENTE** |

**Matriz: 4 PASS automatizados · 0 PASS en simulador · 0 PASS en emulador · 0 PASS en dispositivo físico · 0 FAIL · 5 BLOCKED ·
2 SKIP · 1 PENDIENTE.** No se ha encontrado ningún defecto de producto, pero tampoco se ha podido ejercitar la app.

## 4. Seguridad e integridad
- **Ninguna conexión a producción.** No se abrió la app *release* del emulador.
- **Sin exposición de servicios.** Metro escuchó solo en 127.0.0.1:8081; Supabase, solo en 127.0.0.1.
- **Sin secretos en los artefactos.** Las contraseñas sintéticas se generaron al momento y solo quedaron en el directorio temporal de
  la sesión.
- **Ningún correo real** (lista de Staging en un dominio `.invalid`).
- **Sin cambios de producto.** No se modificó código funcional, migraciones ni dependencias versionadas; tampoco se hizo commit ni
  push.
- **Integridad financiera:** sin operaciones móviles ejecutadas. Los datos sintéticos de M1 se crearon con las RPC reales; las
  concesiones las hizo otra persona.

## 5. Incidencias

| ID | Clase | Descripción | Estado |
|---|---|---|---|
| M1-I1 | **P0 operativa (entorno; no es un defecto de producto)** | Disco lleno: la compilación Gradle (unos 7,6 GB) y varios simuladores arrancados a la vez (memoria de intercambio) agotaron un disco ya al 99 %. Consecuencia: **Docker Desktop no arranca** y los servicios de **MatMax** y de MCP930 quedan detenidos | **Resuelta el 2026-12-04.** El propietario reinició Docker Desktop. Los contenedores, volúmenes e imágenes se conservaron, y los 6 contenedores de MatMax volvieron a estar en marcha y sanos. La causa fue la actividad de esta fase |
| M1-I2 | P2 (entorno) | Expo CLI eligió automáticamente un simulador ya arrancado de **otro proyecto** («CatchOnTime»), instaló en él Expo Go 58.0.7 e intentó abrir MCP930 (sin inicio de sesión ni datos) | Detenido al instante. Se **conserva** Expo Go mientras no haya pruebas de su estado anterior |
| M1-I3 | P3 (entorno) | `prebuild --clean` regeneró `android/` y eliminó el APK de depuración del 18-nov (generado, no versionado) | Documentado |
| M1-I4 | P3 (proceso) | Al arrancar el simulador también se encendieron simuladores de otros proyectos («MatMax isolated QA», «CatchOnTime», «MCP930 QA»), probablemente por la app Simulator | **Resuelta:** el 2026-12-04 los cuatro simuladores estaban apagados, ninguno eliminado (UDID en la continuidad, §0) |
| M1-B1 | Bloqueo | Espacio en disco insuficiente para compilaciones nativas | Requiere liberar espacio (se recomiendan 25 GB o más libres) |

**Limpieza hecha:** solo `~/.gradle` (3,7 GB, creado por esta sesión), **con autorización expresa** del propietario. No se ha borrado
nada de Docker, Xcode, Android Studio, MatMax ni de otros proyectos.

## 6. Evidencias y respaldo
- Evidencias en `~/mcp930-rc8/informe/m1/`: registros de tsc, lint, node, Jest, prebuild, Gradle, Metro y Maestro; captura del
  simulador; `pre-m1.dump`; UDID del simulador.
- Respaldo independiente en `~/MCP930-respaldos-tienda/<fecha>-m1/` (ver la continuidad). Los respaldos anteriores se conservan.

## 7. Archivos nuevos (sin commit)
- `tests/m1/semilla-m1.mjs`: datos sintéticos para la validación móvil.
- `tests/m1/maestro/00-abrir.yaml`: flujo Maestro de apertura.
- Este informe.
- Actualización de `TIENDA-CONTINUIDAD.md`.

## 8. Recomendación
- **iOS: NO-GO para la aceptación móvil.** No validado en simulador ni en dispositivo.
- **Android: NO-GO para la aceptación móvil.** Sin compilación local ni UAT.
- La web local sigue aceptada (Fase C). Repetir M1 requiere disco libre suficiente y Docker operativo.

## 9. Acta de aceptación móvil — NO PROCEDE TODAVÍA
| Plataforma | Resultado técnico | Decisión del propietario |
|---|---|---|
| iOS (simulador / físico) | BLOCKED / PENDIENTE | — |
| Android (emulador / físico) | BLOCKED / PENDIENTE | — |
No hay resultados funcionales que aceptar. Se firmará tras repetir M1.

## 10. Acciones del propietario
1. ~~Reiniciar Docker Desktop.~~ **Hecho el 2026-12-04.**
2. ~~Simuladores de otros proyectos.~~ **Resuelto:** todos apagados. Expo Go se conserva en «CatchOnTime».
3. Antes de repetir M1 (requiere una autorización nueva): conectar el iPhone y, si es posible, un Android físico.
4. ~~Commit de los archivos de M1.~~ **Autorizado y ejecutado el 2026-12-04.**

## 11. Reglas preventivas para futuras compilaciones
- **Espacio inicial:** al menos 25 GiB libres, sujeto a una estimación realista del consumo máximo.
- **Parada preventiva:** interrumpir antes de bajar de 10 GiB libres, dejando margen para detener los procesos.
- **Una sola compilación nativa a la vez.**
- **Un solo simulador de pruebas activo** cuando sea suficiente.
- **Dispositivos por identificador:** seleccionarlos explícitamente (`--device <UDID>`); nunca dejar que la herramienta elija.
- **Supervisión continua** del almacenamiento durante la compilación.
- **Recursos de otros proyectos:** prohibido modificar los de MatMax, CatchOnTime u otros.
- **Limpieza:** prohibido eliminar cachés, archivos o volúmenes sin autorización específica.
