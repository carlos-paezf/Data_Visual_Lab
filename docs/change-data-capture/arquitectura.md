# Arquitectura del simulador CDC

Resumen para quien añada capítulos. El contrato detallado está en la cabecera de `src/simulations/change-data-capture/content/chapters.ts`.

## Capas

- `domain/`: motor puro (`runScenario` → `Run` inmutable de operaciones), oráculo independiente (`reference.ts`) y listados ilustrativos (`code.ts`).
- `state/`: `scenario.ts` (ejecución memoizada por variante), `view.ts` (`viewAt(capítulo, variante, posición)`, función pura) y `store.ts` (zustand, reproducción por operaciones, modos).
- `content/`: un archivo por capítulo (`chapters/chNN.ts`), agregadores (`chapters.ts`, `questions.ts`) y `format.ts`/`narrative.ts`.
- `components/`: diagrama, narrativa, métricas, panel lateral, panel docente, controles y `views/` (vistas del escenario).

## Puntos de extensión (sin editar archivos compartidos)

| Qué | Dónde | Registro |
|---|---|---|
| Capítulo | `content/chapters/chNN.ts` (cambia `status` a `available`) | ya listado en `chapters.ts` |
| Vista | `components/views/lN/` | `views/lN/index.ts` exporta `lNViews`; `views/index.ts` los combina |
| Estilos | `styles/lN.css`, todo bajo `.cdc` | importado por `app/App.tsx` |
| Código ilustrativo | `domain/code/lN.ts` exporta `lNCode` (`ListingExtension`: `append` o `listings`) | combinado en `domain/code.ts` |
| Guía docente | `guide`, `notes`, preguntas y `elementKeys` del propio capítulo | `docs/change-data-capture/*.md` se generan con `UPDATE_CDC_DOCS=1` |
| Glosario | central (`src/shared/glossary/glossary.ts`): las líneas **no** lo editan; informan los términos nuevos en su reporte | lo añade quien integra |

## Líneas de trabajo

L1 caps. 3, 4, 5, 9 · L2 caps. 6, 7, 8 · L3 caps. 10, 11, 12 · L4 caps. 13, 14 · L5 caps. 15, 16. Cada una agrega su `e2e/cdc-lN.spec.ts`.

## Pruebas automáticas

`tests/cdc-module.test.ts` y `e2e/cdc.spec.ts` recorren todos los capítulos disponibles × variantes × vistas (contrato de reproducción, candado sin filtrar respuestas, axe a 1280×720, cinco resoluciones sin desbordes ni solapes). Comprueban además que los identificadores de vistas y de líneas de código sean únicos y que cada `codeRef` del motor sea resaltable.

## Candado: enmascarado de veredictos

Cada pregunta declara `reveals` (elementos que contienen su respuesta) y `leaks` (textos que no pueden aparecer). `concealedKeys` calcula las claves ocultas del capítulo. Toda superficie textual (narrativa, explicación, historial, métricas, código, línea de progreso, diagrama y las vistas que muestran operaciones) obtiene rótulos y efectos de `content/narrative.ts`, que delega en `content/mask.ts`:

- `MASK_RULES` es la tabla de reglas: cada una declara las claves de elemento que la activan (`keys`), la operación a la que aplica (`test`), un rótulo neutro («Decisión del consumidor») y un efecto neutro que conserva la evidencia (ids, posiciones, offsets) sin el desenlace.
- Una operación enmascarada también oculta su nota, su «por qué», su línea de código activa y su listado automático. Sin regla, el efecto solo pierde el nombre del desenlace (COMMIT, ROLLBACK) cuando `op:outcome` o `log:outcome` están ocultos.
- El estado de los nodos del diagrama (bloqueado, recuperación requerida) y el rótulo de una estrategia (`lockedLabel`) tienen el mismo tratamiento.
- Para añadir un veredicto nuevo: una regla en `MASK_RULES`. `tests/cdc-leaks.test.ts` (un `it` por capítulo) renderiza las superficies con el candado para cada variante y posición muestreada y comprueba que no aparezcan los `leaks` ni el texto original de una operación enmascarada.

## Reglas

- Ningún módulo importa de otro simulador. Los capítulos no se importan entre sí: lo común va en `content/chapters/common.ts`.
- El dominio no se calcula en el renderizado; las cifras de conclusiones salen del motor y del oráculo.
