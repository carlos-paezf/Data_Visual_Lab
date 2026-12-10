# Bitácora — Fase 9 (gate F9 + Data Lineage)

Estado recuperable de la fase. Los modelos se registran tal como se **solicitaron** al lanzar cada agente. El entorno no confirma el modelo efectivo; ver `docs/metodologia-agentes.md`.

## Contexto inicial (2026-12-10)

- Rama `main`, HEAD `2e4410e`, que coincide con `origin/main` (push de la Fase 8 autorizado y realizado). Árbol limpio y sin cambios posteriores al commit de referencia.
- Un único worktree antes de la fase.
- El catálogo reserva el identificador `data-lineage` en `src/platform/catalog.ts`, como entrada `planned`.
- No se hace push en esta fase sin una nueva autorización.

## Gate F9 — reparto

| Punto | Responsable (modelo solicitado) | Archivos / entorno | Estado |
|---|---|---|---|
| G01 verificación independiente de R5 (N3 prioritario, N1, N2) | Opus, revisor independiente | worktree congelado `../dvl-g01-f9` en `2e4410e`, con `node_modules` enlazado por junction; solo temporales propios | en curso |
| G02 estrategia de regresión por niveles | Opus (diseño), a partir del inventario de Haiku | `docs/metodologia-agentes.md`, `docs/pruebas.md` | inventario en curso |
| G03 división del bundle | Sonnet (análisis y medición, sin cambios) y Opus (decisión) | compilaciones en el scratchpad | análisis en curso |
| Inventario documental y de pruebas | Haiku | solo lectura | en curso |

## Gate F9: resultados parciales

- **G01** (Opus, solicitado; worktree `dvl-g01-f9` en `2e4410e`, ya retirado):
  - **N3** cerrado para el overwrite: 62 casos dirigidos y un fuzz de 400 semillas contra el modelo serial, sin estados divergentes ni falsos positivos.
  - **N2** cerrado.
  - **N1** parcial.
  - Defectos nuevos de severidad media:
    - **D1:** con retry, un borrado o update afecta filas llegadas por un append concurrente.
    - **D2:** las rutas restringidas aparecen sin redactar en los errores y en la auditoría.
  - Corrección: Sonnet (solicitado).
- **G03** (análisis de Sonnet, solicitado; decisión de Opus):
  - `App-*.js` de 791 kB es el chunk del propio WLL. Rolldown llama «App» a los 7 chunks de simulador, y no hay fugas entre simuladores.
  - El glosario completo (≈ 29 kB gz) viaja en el entry de todas las rutas.
  - **Decisión:**
    - Opción A: glosario diferido con precarga en reposo y mensaje si falla.
    - Frontera de error al cargar un simulador; hoy, abrir uno no visitado sin conexión deja la página vacía.
    - Se rechazan B (vistas de WLL diferidas: −7,8 % en una sola ruta y peor uso sin conexión), C (vendor: no reduce la descarga inicial), D y E (costo).
  - Implementación: Sonnet (solicitado), con medición antes y después.
- **G02** (diseño de Opus, en `docs/metodologia-agentes.md` → «Regresión por niveles»): soporte con `e2e/smoke.spec.ts` y `scripts/regresion.mjs`, por Sonnet (solicitado).
- **Incremento A:** borrador de `especificacion.md` (Opus); coplanificación de Sonnet (solicitado) en curso.

## Gate F9: cierre (2026-12-10)

**Commits locales, sin push:**
- `f563a80`: G01 D1/D2, G02, G03 e Incremento A.
- `22ff9fb`: asignación de `g03-bundle`. La validación del ejecutor detectó que el spec nuevo no tenía grupo y abortó antes de ejecutar.

**G01, decisión de Opus sobre D1:** `merge` también aborta. Se reescribió la expectativa de R2-02, que codificaba el defecto. Vitest de WLL: 1271/1271.

**G03, corrección de Opus:**
- CDC, Medallion y WLL importan el glosario de forma estática, así que su ruta crítica no mejora.
- El ahorro real es de unos 27 kB gzip, en la biblioteca y en BvS, ETL, DQ e IvF.
- En `g03-bundle (a)` se sustituyó la espera fija por la señal `html[data-glossary-ready]`. Resultado: 36/36 con `--repeat-each=3`, en Chromium y WebKit.

**Regresión sobre `22ff9fb`** (árbol limpio, workers 2, retries 0, sin carga concurrente):

| Nivel | Vitest | Playwright | Omitidas | Fallidas | Repetidas |
|---|---|---|---|---|---|
| N1 | 3118/3118 (126 archivos) | 26/26 (smoke, library) | 0 | 0 | 0 |
| N2 | 3118/3118 | 268/268 (shell, motion, library, legibility, g03-bundle) | 0 | 0 | 0 |

Evidencia: `regresion-out/n1-22ff9fb9-*` y `regresion-out/n2-22ff9fb9-*`, sin versionar.

**Veredicto del gate: CERRADO.** La regresión integral (N5) queda para el cierre de la fase.

## Incrementos B–E (2026-12-10)

| Incremento | Commit | Responsable (modelo solicitado) | Contenido |
|---|---|---|---|
| B0 | `2d97d48` | Sonnet | contratos y tipos congelados del dominio |
| B1–B3 | `1ea6ce8` | Sonnet (tres agentes) | motor, grafo y consultas, oráculo y laboratorio |
| B-int | `e51db9a` | Sonnet; integración de Opus | dominio integrado y matriz escenarios × invariantes |
| C | `b3086fb` | Sonnet | porción vertical de la interfaz (capítulos 1–3) |
| D, tramos 1–3 | `196c751`, `ecef294`, `67ec30d` | Sonnet (el agente de C, continuado); integración de Opus | capítulos 4–16 y laboratorio |
| E, ronda 1 | `7d3a660` | revisores R1–R4 (heredado, Opus); correcciones F-dom y F-ui (Sonnet) | correcciones de las revisiones |
| E, ronda 2 | `4039438` | re-verificación V1/V2 (heredado, Opus); correcciones F-dom y F-ui continuados (Sonnet) | cierres parciales de I7, `rootCause` y candado |
| E, ronda 3 | `68fd498` | re-verificación V3 (heredado, Opus); correcciones F-dom y F-ui continuados (Sonnet) | copias idénticas, alineación por posición, q5-3 y q13-2 |

Detalle de los hallazgos en [hallazgos.md](hallazgos.md).

**Cierre técnico:**
- Regresión N5 sobre `68fd498`: fallaron 2 specs de WebKit, ninguno de Data Lineage. Se clasificaron como de entorno y pasaron aislados ([regresion.md](regresion.md)).
- Build, CSP y `npm audit` limpios.
- Documentación generada por `tests/dl-docs.test.ts` (Sonnet), con benchmark de interfaz en producción ([benchmarks.md](benchmarks.md), Sonnet).
- Informe final de Opus en [informe-final.md](informe-final.md).

**Incidente de entorno:** el servidor de desarrollo del panel de vista previa murió dos veces (salida 4294967295) y dejó un bloqueo de Vite huérfano. Se reinició con `preview_start`, sin borrar archivos.

No se hizo push en esta fase.
