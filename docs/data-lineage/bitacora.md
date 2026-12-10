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
