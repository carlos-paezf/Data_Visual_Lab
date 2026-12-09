# Informe final · Fase 6: Arquitectura Medallion

- **Fecha:** 8/12/2026.
- **Base:** `a07b949`, cierre de la Fase 5 con GO CONDICIONAL.
- **Rama:** `main` local. La publicación (push) requiere autorización del director y no se ha hecho.
- **Estado posterior (2026-12-08):** la Fase 6 está publicada en GitHub; `origin/main` y el HEAD de partida de la Fase 7 son `e0caf08`. Las afirmaciones de este informe describen el cierre de la Fase 6 (commit `079e93a`) y se conservan.

## 1. Veredicto

**GO CONDICIONAL.**

El simulador Medallion está completo:
- Dominio, 16 capítulos, laboratorio, 4 modos, candado de evaluación, accesibilidad y documentación.
- Las revisiones independientes R1–R4 no dejan hallazgos críticos ni altos abiertos.
- La regresión de los cinco simuladores pasa en Chromium y WebKit.

Las condiciones de la sección 9 no bloquean el uso docente, pero deben quedar a la vista del director antes de publicar.

## 2. Alcance entregado

| Elemento | Estado | Referencia |
|---|---|---|
| Quinto simulador `medallion` sobre el núcleo compartido, sin importaciones cruzadas | Entregado | [arquitectura.md](arquitectura.md) |
| Escenario determinista: 8 ventas, 4 válidas, 3 rechazadas, 1 duplicada | Entregado | [escenarios.md](escenarios.md) |
| Gold `ventas_por_ciudad`: Bogotá 175.000, Medellín 50.000, Cali 55.000; total 280.000 (resumen derivado); promedio 70.000 | Entregado | [dominio.md](dominio.md) |
| Reproceso v2 = 400.000 (R06 con fecha 2026-11-30, catálogo v2 con C99 → Barranquilla) | Entregado | [reprocesamiento.md](reprocesamiento.md) |
| Incremental T008 = 420.000; reintento idempotente = 420.000; no idempotente = 440.000, con incidente | Entregado | [reprocesamiento.md](reprocesamiento.md) |
| Contratos v1/v2, quality gates (6 estados de check, 5 políticas) y cuarentena | Entregado | [contratos.md](contratos.md), [gates.md](gates.md), [cuarentena.md](cuarentena.md) |
| Evolución de esquemas (migración como vista derivada, sin tocar Bronze) | Entregado | [contratos.md](contratos.md) |
| Versionado, Time Travel, rollback, restore y Backfill | Entregado | [versionado.md](versionado.md) |
| Linaje por registro (contribuyente y relacionado) | Entregado | [linaje.md](linaje.md) |
| Gobernanza: roles, clasificación, minimización, seudonimización y retención | Entregado | [gobernanza.md](gobernanza.md) |
| Observabilidad: métricas de ejecución y de lago; los valores no disponibles son `null` con motivo | Entregado | [observabilidad.md](observabilidad.md) |
| Incidentes I01–I18 | Entregado | [incidentes.md](incidentes.md) |
| 16 capítulos, laboratorio y 4 modos docentes | Entregado | [guia-docente.md](guia-docente.md), [preguntas.md](preguntas.md) |
| Candado de evidencias y revelaciones (VC-01, R4-02, R4-03, R4-04) | Entregado | [guia-docente.md](guia-docente.md) |
| Accesibilidad y resoluciones de 720p, 1080p y 4K | Entregado, verificado por E2E y axe | [pruebas.md](pruebas.md) |
| Benchmarks de 100 a 10.000 registros | Entregado | [benchmarks.md](benchmarks.md) |
| Cobertura académica y secuencia de 5 sesiones | Entregado; la relación con los módulos es **inferida** | [cobertura-academica.md](cobertura-academica.md) |

## 3. Invariante normativa

Una ejecución APPEND equivale a reconstruir desde Bronze, en frío, con la misma configuración.

La única excepción deliberada es un duplicado de negocio entre lotes en el que la base conserva el ganador (escenario no idempotente, 440.000). Esa excepción emite el incidente `cross-batch-business-duplicate` y la métrica `crossBatchDuplicates`.

La verificación independiente de los lotes D2 y D3 la ejecutó un arnés diferencial:
- Unas 120.000 comparaciones APPEND frente a la ejecución desde cero.
- 352 ataques deterministas.
- 4.000 configuraciones del laboratorio.
- 4.486 cadenas comparadas contra el oráculo.

No encontró ninguna divergencia fuera de la excepción declarada.

## 4. Revisiones y hallazgos

| Revisión | Veredicto inicial | Estado al cierre |
|---|---|---|
| R1 Ingeniería de datos | Aprobado con observaciones | Cerrada |
| R2 Sistemas distribuidos y gobernanza | Aprobado con reservas (R2-01, alta) | Cerrada; R2-01 con verificación independiente |
| R3 Frontend, pedagogía y rendimiento | Aprobado con reservas | Cerrada |
| R4 QA adversarial | Condicionado | Cerrada; R4-01b con verificación independiente |

- **Hallazgos:** 0 críticos y 1 alto (R2-01, cerrado y verificado). Unos 25 de severidad media, cerrados en los lotes C, D, D2, D3 y U.
- **Residuos de las verificaciones independientes (D3-a, D3-b):** corregidos.
- **Discrepancias detectadas al documentar (DOC-01…DOC-11):**
  - Corregidas: DOC-01 (nombre de la vista de migración) y DOC-07.
  - Las demás se declaran como desviaciones o limitaciones.

El detalle completo está en [hallazgos.md](hallazgos.md).

## 5. Regresión final

Entorno: Windows 11, Node 22.15.0, npm 10.9.2.

| Comando | Resultado |
|---|---|
| `npm run typecheck` | Limpio |
| `npm test` (Vitest) | 40 archivos, 1357/1357 pruebas |
| `npx playwright test --project=chromium --project=webkit` | 2049 pasadas, 3 omitidas, 0 fallos (25,4 min, `--workers=3`, sin reintentos) |
| `npm run build` | Correcto. Aviso de tamaño: `App-*.js` pesa 628 kB (180 kB gzip) |
| `npm audit` / `npm audit --omit=dev` | 0 vulnerabilidades |
| Build de producción con CSP | Chromium y WebKit: 16 capítulos, 0 errores de consola, 0 violaciones CSP |
| Firefox | No ejecutado: bloqueado en el entorno |

El detalle está en [regresion.md](regresion.md).

Después del commit `079e93a` se corrigió DOC-01. Sobre el árbol con esa corrección, typecheck salió limpio y Vitest dio 1357/1357. La corrección solo afecta al texto SQL de la vista de migración.

## 6. Rendimiento

Medición de `labExecute` en Node (mediana, perfil por defecto):
- 5.000 registros: 162 ms.
- 10.000 registros: 360 ms.

Todos los resultados son equivalentes a la referencia independiente.

- **Capacidad oficial:** 5.000 registros.
- **Capacidad experimental:** 10.000 registros.

Ver [benchmarks.md](benchmarks.md).

## 7. Metodología de agentes

- **Reparto de roles:** Opus dirigió el plan, las causas raíz, las decisiones y los veredictos. Sonnet implementó y Haiku hizo el análisis operativo (regresión y benchmarks).
- **Verificación independiente:** las revisiones R1–R4 y las verificaciones de D, D2 y R4-01b las hicieron agentes que no participaron en la implementación.
- **Registro:** cada decisión consta en [bitacora.md](bitacora.md).
- **Modelos:** el modelo de cada agente es el solicitado al lanzarlo; no hay otra verificación del modelo que realmente se ejecutó.
- **Excepción:** la corrección DOC-01, de un carácter, y el comentario de DOC-07 los aplicó el director directamente. Primero escribió una prueba que fallaba.

## 8. Commits de la fase (locales, sin publicar)

`813d633`, `1055693`, `3328c1a`, `75faf86`, `7d49b5f`, `1410801`, `3c286ff`, `fad1413`, `c161f50`, `f92d120`, `d04a99a`, `9fa978b`, `079e93a`, más el commit de cierre documental.

`origin/main` sigue en `a07b949`.

Estado posterior (2026-12-08): publicados; `origin/main` = `e0caf08`.

## 9. Condiciones del GO

1. **Publicación:** el push a `origin/main` requiere autorización explícita del director. Estado posterior (2026-12-08): publicado, `origin/main` = `e0caf08`.
2. **Firefox:** sin verificar, porque el navegador está bloqueado en el entorno. El soporte declarado es Chromium y WebKit.
3. **Rendimiento en navegador:** la capacidad se midió en Node. Falta medir el renderizado en el navegador con 5.000 y 10.000 registros. Estado posterior (2026-12-08, F7-G01): medido en la interfaz (Chromium, build de producción): 5.000 oficial y 10.000 experimental; ver [benchmarks.md](benchmarks.md).
4. **Módulos de la cátedra:** no constan en el repositorio. La matriz de cobertura está inferida y el director debe validarla.
5. **Documentación generada:** corregido en la Fase 7 (F7-G02, DOC-10): `tests/medallion-docs.test.ts` mantiene al día la guía por capítulo, el banco de preguntas, los capítulos y el inventario de escenarios.
6. **Tamaño del bundle principal:** 628 kB. Es un aviso de Vite, no un fallo.
7. **Atributos restringidos:** corregido en la Fase 7 (F7-G05). La eliminación controlada depura todo atributo con `classify(k) === 'restricted'`, incluidos los no declarados (fallan cerrado). Un atributo personal nuevo se declara en `ATTRIBUTE_CLASSIFICATION` con su clasificación; `RESTRICTED_ATTRIBUTES` se deriva de ella y es solo informativo. (Redacción original: «solo email y documento se depuran».)

## 10. Fuera de alcance (no realizado, según el brief)

No se hizo nada de lo siguiente:
- Backend, IA en tiempo de ejecución ni plugins globales.
- Sexto simulador, Agentic Campus ni GitHub Actions.
- Reescritura general ni refactor especulativo.
- Publicación automática de commits.
