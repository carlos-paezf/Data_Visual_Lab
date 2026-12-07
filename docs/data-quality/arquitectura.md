# Arquitectura — Data Quality & Integrity

```
src/simulations/data-quality/
  index.ts            módulo perezoso registrado en el catálogo (estado «available»)
  domain/             lógica pura y determinista (ver dominio.md); sin React, sin reloj, sin azar sin semilla
  content/            capítulos, variantes, preguntas, notas, programas (banda de 10 campos) y código ilustrativo
  state/store.ts      almacén zustand: capítulo, variante, selección, configuración de laboratorio saneada
  state/view.ts       viewAt(): función pura (estado + posición) → vista; la interfaz no calcula verdades
  components/         SimulationShell compartido + vistas por programa (matriz, perfil, integridad, índice,
                      causa raíz, remediación, gobernanza, modelo, laboratorio)
  styles/dq.css       todo bajo .dq; colores de estado como alias de los tokens globales
```

## Flujo

1. El capítulo declara un **programa** (`rules`, `profile`, `integrity`, `cause`, `remediation`, `governance`,
   `ml`, `generator`) y la variante sus parámetros.
2. El programa produce una lista de **pasos** a partir del dominio (p. ej. `checkpoints(ev, 'rule'|'cell')`).
3. `createStepPlayback` (núcleo compartido) mueve la posición; `viewAt` deriva la banda de 10 campos, la vista,
   las métricas y la línea activa del código. Las animaciones solo marcan lo que cambió entre dos posiciones.
4. `createModeSession` gestiona los cuatro modos; con candado (`answersLocked`) las vistas omiten los campos
   marcados como secretos, los resultados, las clasificaciones y los rótulos que responden preguntas.

## Reutilización del núcleo compartido

Se reutilizan sin cambios: `SimulationShell`, `ShellHeader`, `ShellControls`, `createStepPlayback`,
`createModeSession`, `QuestionCard`, `InspectorPanel`, `CodeListing`, `TeacherPanel`, `useMedia`, glosario.
`PlaybackController` no se tocó (ARQ4-01).

Cambios en el núcleo durante la fase, con regresión de los tres simuladores:

| Cambio | Motivo | Regresión |
|---|---|---|
| `CodeListing`: `role="group"` en el bloque de variables | axe `aria-prohibited-attr` cuando no hay variables | unitaria + E2E completa 826 |
| Glosario: 24 términos propios de calidad de datos y 5 compartidos con ETL | definición única por término | `docs/glosario.md` sincronizado |

`NumberField` con confirmación diferida existe en ETL y en Data Quality como copias locales: extraerlo al núcleo
queda como propuesta (ARQ4-02 exige dos consumidores y regresión de ambos; no se hizo en esta fase para no
reabrir ETL).

## Decisiones (Opus / Sonnet)

| Id | Decisión | Autor |
|---|---|---|
| ARQ4-01 | `PlaybackController` sin cambios; el reloj muestra la unidad del programa («Regla k de N», «Celda», «Acción», «Etapa») | Opus |
| ARQ4-02 | Sin importaciones de otros simuladores; al núcleo solo piezas sin dominio con dos consumidores | Opus |
| ARQ4-03 | Volumen lógico separado del dibujado: la matriz evalúa todo y dibuja 50 filas por página | Opus (decisión), Sonnet (implementación) |
| ARQ4-04 | Reglas declarativas con operadores cerrados; sin `eval` ni SQL del usuario | Opus |
| ARQ4-05 | Ninguna exclusión silenciosa en el índice: cada dimensión excluida figura en las razones | Opus |
| ARQ4-06 | Banda de 10 campos con campos `secret` que el candado omite, generada por programa | Sonnet (propuesta), Opus (aprobada) |
| ARQ4-07 | Los límites de entrada del laboratorio los acota el dominio y los informa como ajustes (pedido/aplicado/motivo), no el campo | Sonnet (propuesta), Opus (aprobada) |
| ARQ4-08 | Gancho de pruebas `window.__dvl_dq` solo con `import.meta.env.DEV` o `VITE_DVL_BENCH` | Opus |
