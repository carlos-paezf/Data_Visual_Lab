# Fase 3 (ETL vs. ELT): registro de avance

Sirve para reanudar el trabajo si se interrumpe. Commit de partida: `79b4080` (cierre de la Fase 2.2).
Última actualización: 6 de diciembre de 2026, sesión interrumpida por límite de uso durante las revisiones.

## Estado por incremento

| Incremento | Estado | Evidencia |
|---|---|---|
| A. Especificación y dominio | Hecho | `07b4d20` |
| B. Experiencia vertical | Hecho | `4e5faff`, `1f7496c` |
| C y D. Vistas, capítulos, laboratorio, panel docente | Hecho | `4587a2c`, `77cf2b2` |
| E. Pruebas, benchmark, regresión | Hecho | `a72980b`, `f9b7a31`; Vitest 242/242; E2E completo 628/628 (Chromium y WebKit); build con CSP, sin ganchos; `npm audit` 0 |
| Revisiones independientes | **En curso** | Frontend/pedagógica recibida; faltan Data Engineering, Arquitectura/Rendimiento y QA adversarial |
| Documentación | Parcial | `benchmarks.md`, `nucleo-compartido.md`, `arquitectura.md` hechos; el resto de `docs/etl-vs-elt/` delegado |
| Informe final y veredicto | Pendiente | — |

## Hallazgos de la revisión Frontend/pedagógica: ninguno corregido todavía

| Sev. | Hallazgo | Dónde |
|---|---|---|
| Crítico | En Evaluación solo `FlowLens` y `ExtractionLens` respetan `locked`; el resto muestra veredictos que responden preguntas (`LOAD_TEXT`, nota de Zonas, veredicto de Agregación, clasificación y «Posible corrección» en Cuarentena e inspector, clase `orphan` y `title` en Extracción, `title` en Flow, nombre de la variante) | `components/lenses/*`, `SidePanel.tsx` |
| Alto | Cap. 13: notas y preguntas citan escenarios de costo que no existen como variantes | `content/notes.ts`, `questions.ts`, `chapters.ts` |
| Alto | Cap. 7: cifras de `q-imputar-promedio` y `q-duplicado-eliminar` no reproducibles con las variantes actuales | `content/chapters.ts`, `questions.ts` |
| Alto | A 720p los carriles dejan poco alto a la vista del capítulo | `styles/etl.css` |
| Alto | El panel docente tapa parte del escenario (política del armazón compartido: decidir corregir o documentar) | `shared/simulation-shell` |
| Alto | `.halted` recorta con elipsis también los `role="alert"` | `styles/etl.css:69` |
| Alto | Campos numéricos saneados en cada pulsación (borrar «24» deja «4») | `TeacherDrawer.tsx`, `GovernanceLenses.tsx` |
| Medio | `joinType` no se sincroniza con la variante; textos < 10,5 px; estados solo por color en linaje y celdas cambiadas; `active` de linaje obsoleto; reglas recalculadas en componentes; recuentos confusos («publicados 4» y «8 filas») | varios |

## Otros pendientes

- Renombrar el gancho `window.__etl` a `window.__dvl_etl` (convención de `docs/arquitectura.md`): `state/store.ts`,
  `e2e/etl*.spec.ts`, `scripts/bench-etl-ui.mjs`, `docs/etl-vs-elt/benchmarks.md`.
- La regresión regeneró capturas en `docs/capturas/` (sin commit): decidir si se confirman.
- Tras corregir: segunda comprobación focalizada de críticos y altos, `registro-hallazgos-fase-3.md`,
  `limitaciones.md`, `pruebas.md`, README, y repetir Vitest y E2E.
