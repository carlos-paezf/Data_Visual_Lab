# Bitácora · Fase 10 — Data Governance

Este documento registra cada decisión, ejecución y revisión con su commit exacto. La metodología está en `docs/metodologia-agentes.md`.

## Gate F10 (base `b66b6c0`)

| Punto | Responsable | Resultado |
|---|---|---|
| G01 Publicación | Opus | **Cerrado.** Detalle abajo. |
| G02 Documentación | Sonnet | **Cerrado.** README, `docs/github-pages.md`, `pruebas.md`, `arquitectura.md`, `limitaciones-y-evolucion.md` y `guia-docente.md` reflejan 8 simuladores y 125 capítulos, con las cifras de `b66b6c0` y el estado de publicación. |
| G03 Data Lineage | Sonnet (corrección), Opus (verificación independiente), Opus (dirección) | **Cerrado tras 4 rondas.** Detalle abajo. |
| G04 Regresión | Sonnet (investigación), Opus (revisión) | **Cerrado.** Detalle abajo. |

### G01 Publicación

- El `catalog.json` en vivo declara `app.commit` = `b66b6c0…`, `schemaVersion` 1 y 8 simuladores disponibles. Data Lineage aparece disponible con 16 capítulos y los modos presentation, exploration y evaluation.
- Los workflows «Publicar en GitHub Pages» y «pages build and deployment» terminaron con éxito.
- El sitio sirve el build con la CSP en meta.
- `e2e:pages` contra el sitio en vivo (`DVL_PAGES_URL`) dio 21/22.
  - Falló el test 8 en WebKit: un elemento se desprendió del DOM durante un clic.
  - Al repetirlo 3 veces, pasó 3/3. Lo registro como fallo de red o de entorno.
  - Riesgo menor anotado: posible carrera de re-render en el aviso de enlace.
- **Pendiente del propietario.** No puedo leer el origen configurado en Settings → Pages: la API responde 404 sin credenciales. No bloquea.

### G03 Data Lineage (verificación independiente de V3)

**Ronda 1 (verificación de V3).**
- Cerrados: I7 con copias idénticas y el rendimiento con N = 10 000.
- Se corrigió el recorte silencioso a `MAX_CANDIDATES`: ahora existen `totalCandidates` y `truncated`, y la vista lo indica.
- Hallazgos nuevos:
  - H1, medio: regresión de `68fd498` en `alignRows`. Un borrado más una edición se atribuía a la fila equivocada.
  - H2, medio: la respuesta de q5-2 era visible con el candado activo.
  - H3, bajo: el rango de diacríticos estaba escrito con caracteres literales.

**Ronda 2.** Se reordenó el emparejamiento heurístico. La verificación dio H1 parcial: hubo una regresión nueva al cambiar una clave hacia otra ya existente más adelante. H2 quedó parcial porque la regla dejó de verse en el capítulo 5.

**Ronda 3 (decisión de Opus): abandonar la heurística.**
- La alineación pasa a hacerse por **identidad física**, derivada del registro de operaciones de las épocas. Usa `domain/sourceChanges.ts`, el mismo código de resolución que usa el motor.
- Se añadió `alignment: physical | heuristic | none`.
- Con el candado, `rec:rule` muestra la definición de la regla sin el veredicto.
- Hallazgos nuevos:
  - N1, medio: `unknown` cuando la cadena mezclaba planes.
  - N2, bajo: una versión se asociaba a una época posterior.

**Ronda 4.**
- Se usa un plan de seguimiento único, el de la cadena real.
- Cada versión se asocia a la época que la creó.
- `rec:rule` toma la regla vigente al final de la ejecución.

**Veredicto final de la verificación independiente:** sin hallazgos altos ni medios introducidos o sin resolver.

| Configuración del fuzz | Errores, ronda 4 | Errores, `b66b6c0` |
|---|---|---|
| Original, 200 semillas | 0 | 47 |
| Dimensión deduplicada | 0 | 126 |

- Ninguna disposición queda en `unknown`.
- Las 17 variantes publicadas dan una salida idéntica a la de `b66b6c0`.

**Limitaciones aceptadas** (en `docs/data-lineage/limitaciones.md`):
- N3, medio y anterior al gate: falta la multiplicidad del join en el «antes» de las candidatas ausentes cuando la dimensión duplicada no se deduplica.
- N4, bajo y latente: la regla del inspector durante la reproducción paso a paso.

**Pruebas:** `dl-g03-rootcause-truncation`, `dl-g03-align` y `dl-g03-physical`. Esta última incluye un oráculo físico propio, 2 fuzz de 200 semillas y mutaciones.

### G04 Contraste en WebKit

- **Causa:** axe mide la tarjeta de pregunta a mitad de su fundido de entrada (`shell-rise`, 0,2 s). Mezcla el color con la opacidad, que en ese momento vale 0,36–0,52. En reposo no hay violaciones.
- **Corrección en la prueba, no en las aserciones:** se añadió `settleAnimations(page)` en `e2e/helpers.ts` y se usa en `e2e/dq.spec.ts` antes de `analyze()`.
- **Resultados:** WebKit con `--repeat-each=5` dio 5/5. En Chromium y WebKit, axe 3840/1280 dio 158/158.
- **Riesgo latente:** otros specs con axe usan esperas fijas. Se adoptará `settleAnimations` en `e2e/dg.spec.ts`.

### Ejecuciones del gate (árbol de trabajo sobre `b66b6c0`)

- `npx tsc --noEmit -p .`: 0 errores.
- `npx vitest run`: 166 archivos, 4060 pruebas superadas y 1 `todo` (N3).
- N3 de `data-lineage` y `data-quality` en Chromium y WebKit, con 4 workers, sobre el árbol congelado: **OK**.
  - Vitest: 4060 aprobadas y 1 `todo`.
  - Playwright: 686 aprobadas, 2 omitidas, 0 fallidas y 0 *flaky*, en 7,6 min.
  - Resumen: `regresion-out/n3-b66b6c09-20261211-031310/resumen.md`.

## Incremento A — Especificación

- **Borrador:** escrito por Opus.
- **Coplanificación:** Sonnet hizo una revisión crítica y encontró 8 defectos de la matriz y de la política. Dos de ellos fueron:
  - M09 era imposible de cumplir.
  - M19 en v2 no ejercitaba la diferenciación.
- **Resultado:** las resoluciones están en el Apéndice A de `especificacion.md`. La matriz queda en 32 casos (M01–M28, más M12b, M17a/b, M19c y M22b) y los invariantes en I1–I19.
- **Decisión de Opus:** se modela la cuarentena del titular que tiene una supresión pendiente.
- **Inventario de Haiku:** listas fijas que hay que actualizar, núcleo compartido, glosario y escenarios previos.
- **Ley 1581 de 2012:** verificada en la fuente oficial del Senado; ver §21.
- **Decreto 1377 de 2013:** no verificado (error TLS). No se cita.

## Reparto efectivo de trabajo

| Modelo | Trabajo |
|---|---|
| Opus | G01, diagnóstico y dirección de G03, verificación independiente de G03 (4 rondas), especificación y decisiones del Apéndice A |
| Sonnet | G02, correcciones de G03 (4 rondas), G04 y coplanificación |
| Haiku | Inventario para la especificación |
