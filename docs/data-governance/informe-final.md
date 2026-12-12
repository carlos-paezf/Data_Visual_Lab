# Informe final · Fase 10: Data Governance

Fecha: 2026-12-11. Dirección técnica: Opus. Sin push: todos los commits de la fase son locales.

## Veredicto

**GO CONDICIONAL.** El noveno simulador (`data-governance`) está completo, verificado y documentado, y se puede usar en clase. Dos condiciones quedan abiertas y documentadas, y ninguna bloquea el uso docente:

1. **Rendimiento.** No se alcanza el objetivo oficial de §18 (lote de 1 000 titulares, 50 reglas y 5 000 solicitudes en menos de 1 s). El motor tarda una mediana de 4,3 s. Se optimizó 5,5× sin cambiar el comportamiento (A.17), y la interfaz solo ofrece lotes medidos (400 × 500 × 50).
2. **Animación por fases.** Solo el motor de políticas y el comparador se animan con la línea de tiempo. Las demás vistas muestran el estado en el instante de la variante y lo avisan. Es una desviación aceptada de §9–17 (A.18).

Estado de la fase:
- El gate G01–G04 quedó cerrado.
- Cuatro revisiones independientes (R1–R4) encontraron 3 hallazgos críticos y 11 altos. Todos se corrigieron en `375192b` (A.18).
- La regresión integral N5 de los nueve simuladores pasó (§ Calidad).

**Preparación para la Fase 11 (MDM): lista, con cuatro recomendaciones** (ver al final). La Fase 11 y Agentic Campus no se han iniciado.

## Qué se entregó

- **Especificación normativa** ([especificacion.md](especificacion.md)):
  - escenario sintético con políticas v1 y v2, 10 escenarios y una matriz normativa de 71 casos (M01–M28 y sus variantes), con resultados fijados antes de implementar;
  - invariantes I1–I19, 10 incidentes y las decisiones A.1–A.18.
- **Motor determinista y local** (`domain/`):
  - PDP puro con lógica trivalente, denegación por defecto, «la denegación prevalece», permiso con obligaciones, excepciones con `overrides`, finalidad (D-FINALIDAD) y uso indirecto (D-USO-INDIRECTO);
  - PEP que aplica obligaciones (enmascarar, seudonimizar, suprimir grupos pequeños, redactar metadatos) y detecta diferenciación entre pares de consultas;
  - ciclo de vida con unidades de supresión (`contacto`, `resto`, `fila`), retención legal y cuarentena;
  - auditoría encadenada por hash, análisis de impacto entre versiones de política y métricas de gobierno.
- **Oráculo independiente** (`domain/reference.ts`, máscaras de bits, sin importar el motor):
  - prueba tripartita matriz ↔ motor ↔ oráculo;
  - fuzz estricto de 200 semillas (600 verificadas a mano), que compara razones completas y orden de columnas;
  - 106 huellas fijas.
- **10 incidentes reproducibles**, con evidencia de activación y de recuperación ([incidentes.md](incidentes.md), generado y verificado por `tests/dg-docs.test.ts`).
- **Interfaz:**
  - 16 capítulos en 3 modos (presentación, exploración y evaluación);
  - 12 vistas: motor de políticas, comparador, catálogo, permisos, autorizaciones, contrato, RACI, ciclo de vida, auditoría, impacto, indicadores y laboratorio;
  - laboratorio experimental con lotes configurables, estimador de costo y contraste con el oráculo;
  - candado de evaluación con rótulos neutros y variante oculta en el enlace profundo (`hideVariantWhenLocked`, opción opcional del enlace compartido);
  - glosario ampliado.
- **Integración con la plataforma:**
  - catálogo `available`, enlaces profundos y `catalog.json` con `schemaVersion` 1 sin cambios;
  - los modos de `e2e-pages` se derivan según A.8, parcialmente (ver Limitaciones).
- **Documentación** en `docs/data-governance/`:
  - especificación, arquitectura, bitácora, limitaciones, pruebas y este informe;
  - guía docente, banco de preguntas (69) e incidentes, estos tres generados desde el código.

  Se actualizaron también el README, `docs/arquitectura.md`, `docs/guia-docente.md`, `docs/pruebas.md`, `docs/github-pages.md` y el glosario.
- **Marco normativo.** Se cita la Ley Estatutaria 1581 de 2012 (art. 4, literales b y f), con la fuente oficial de la Secretaría del Senado, como **analogía pedagógica** rotulada. Las políticas del simulador son ficticias y se distinguen de la ley. No se afirma cumplimiento legal ni seguridad real.

## Calidad y verificación

- **Revisiones independientes** sobre `b4561cb`:

  | Revisión | Ámbito | Crít. | Altos | Medios | Bajos |
  |---|---|---:|---:|---:|---:|
  | R1 | Motor y oráculo | 1 | 4 | 2 | 4 |
  | R2 | Fugas y candado | 1 | 1 | 1 | 4 |
  | R3 | Pedagogía y marco legal | 1 | 6 | 9 | varios |
  | R4 | Accesibilidad e integración | 0 | 0 | 6 | 6 |

  - Las correcciones van en `375192b` y se resolvieron en tres frentes (motor, contenido e interfaz). Las decisiones quedaron fijadas en A.18.
  - El fuzz se había relajado durante la corrección del motor. Se restituyó la comparación estricta, que destapó seis divergencias más: cinco en el oráculo y una en el motor (`out-of-scope`).
  - 24 de las 106 huellas cambiaron, todas por el catálogo de Gold y el texto seudonimizado del ciclo de vida.
  - R2 no encontró fugas de datos originales ni de la población. R3 verificó la Ley 1581 de 2012 en la fuente oficial y no halló afirmaciones de cumplimiento. El Decreto 1377 de 2013 no se pudo consultar en una fuente oficial y no se cita.
- **Regresión** ([pruebas.md](pruebas.md)):
  - N5 sobre `5cc9792`, con servidor aislado: `tsc` limpio, Vitest 5141 aprobadas y 2 omitidas (208 archivos), y Playwright en Chromium y WebKit con 4520 aprobadas, 3 omitidas y 1 fallida.
  - La fallida fue en WebKit (`dl.spec.ts`, «cap 8 agregaciones», timeout esperando el estado de listo). Se clasificó como de entorno: el grupo «DL 1080p» pasó aislado (31/31).
  - Un primer intento de N5 sobre `375192b` dio 2553 fallos de Playwright, todos en specs de otros módulos (CDC, Medallion, WLL) salvo uno: 1934 timeouts y 538 «Could not connect to server». La causa fue el servidor de desarrollo compartido en el puerto 5173. Con el servidor aislado (`DVL_E2E_PORT=5183`), los specs reejecutados pasaron.
  - Ese intento destapó un defecto real de la prueba: el smoke N1 suponía que siempre se puede avanzar, y el capítulo 1 de Data Governance se abre en la última fase (`opens: 'end'`). Se corrigió en `5cc9792`.
  - Data Governance dentro de la N5: `e2e/dg*` 218/218 y `tests/dg-*` 1066/1067 (42 archivos; el restante es el `it.todo` del mutante `sortOriginal`).
- **Rendimiento** sin aciertos de caché, con una semilla nueva por repetición:
  - **Motor en Node** (`bench-results/dg-engine.txt`):
    - lote oficial de §18: mediana de 4 269 ms, **NO CUMPLE** el objetivo de menos de 1 s;
    - 0,43–0,52 ms por solicitud hasta 200 titulares.
  - **Interfaz en producción** (`bench-results/dg-ui-produccion.json`):
    - cambiar de capítulo, paso o modo: mediana de 100 ms o menos en Chromium y WebKit;
    - laboratorio limitado a lo medido, con aviso a 1 s y rechazo a 3 s.

## Limitaciones vigentes

Detalle en [limitaciones.md](limitaciones.md).

- **Alcance:** no es una plataforma de cumplimiento, no implementa XACML ni ODRL, y los datos, la clave del seudónimo y las políticas viajan en el paquete. El candado es un control de aula.
- **Privacidad:** enmascarar no es anonimizar; el umbral k no basta; la diferenciación solo detecta pares de consultas; `hash53` no es criptográfico.
- **Rendimiento:** no se alcanza §18; el laboratorio es síncrono y su estimador es grueso.
- **Interfaz:**
  - solo el motor y el comparador se animan por fases;
  - el incidente 9 no se activa desde la interfaz;
  - el catálogo de Gold queda vacío con v2 (k = 5);
  - `exceptionsToReview` queda vacío con los datos canónicos;
  - el TTL de la caché del PEP es fijo.
- **Pruebas:** el mutante `sortOriginal` solo lo mata I19, y el fuzz no es exhaustivo.
- **Publicación:**
  - A.8 es parcial, porque `e2e-pages` no puede distinguir un módulo que pierda el modo `laboratory`. Cambiarlo exigiría ampliar el contrato público.
  - Data Governance aún no está en GitHub Pages; publicarlo y verificar Settings → Pages es decisión del propietario.
- **Navegadores:** Firefox no se ha verificado porque no arranca en este entorno.

## Preparación para la Fase 11 (Master Data Management)

La plataforma está lista para un décimo simulador:
- El catálogo ya reserva `mdm` como `planned` («Gestión de datos maestros», con Emparejamiento, Registro dorado y Supervivencia). El contrato de módulo está probado con nueve consumidores.
- Los modos por módulo están fijados en `tests/links-modules.test.ts`, y el smoke N1 admite capítulos que se abren al final.
- El patrón de esta fase se puede reutilizar: especificación normativa con resultados fijados, motor puro y oráculo independiente, prueba tripartita con fuzz estricto, huellas, documentos generados y revisiones R1–R4.
- Hay continuidad conceptual con MDM: custodios y RACI, contratos de datos, finalidad y seudonimización son la base del gobierno de un registro dorado.

Recomendaciones (ninguna bloquea):
1. **Aislar el servidor en la regresión.** `scripts/regresion.mjs` debería fijar `DVL_E2E_PORT` por defecto. El primer intento de N5 perdió 8 h por reutilizar el servidor de desarrollo, y un servidor de vista previa abierto bloquea el aislado (lock de Vite).
2. **Rendimiento del emparejamiento.** El emparejamiento ingenuo es cuadrático. Conviene fijar en la especificación, desde el gate, el bloqueo (*blocking*) y los índices, y medir objetivos realistas antes de implementar. En esta fase, el objetivo de §18 se fijó sin medición previa y no se alcanzó.
3. **Contrato de modos en el catálogo.** Si la Fase 11 necesita distinguir el modo laboratorio en Pages, ampliar `catalog.json` exige subir `schemaVersion`, una decisión que debe tomarse en el gate.
4. **Fuzz estricto desde el principio.** En esta fase el fuzz solo generaba lecturas hasta A.18 y no detectó los defectos que encontró R1. El generador del oráculo de MDM debería cubrir desde el principio todas las operaciones (emparejar, fusionar, separar, sobrevivir).

## Commits de la fase

| Commit | Contenido |
|---|---|
| `09750d5` | Gate F10: verificación de publicación, docs, correcciones de Data Lineage, axe en WebKit y especificación |
| `16da000`, `42ab898` | B0: contratos, tipos, escenario, políticas, matriz y unidades de supresión |
| `599dc1d` | B1–B4: PDP, PEP, oráculo y ciclo de vida |
| `5d29627` | B5 y B-int: ejecución de escenarios, auditoría, impacto, incidentes, métricas y prueba tripartita |
| `80b6746` | A.15/A.16: razones de DENY, uso indirecto y D-FINALIDAD |
| `b219e4c` | C: corte vertical (capítulo 1, vista del motor, modos, candado y enlace profundo) |
| `c69c533` | D0: andamiaje autorregistrado |
| `3943ae3` | D: capítulos 2–16, 11 vistas, laboratorio, incidentes y benchmarks |
| `627a486` | Motor 5,5× más rápido con huellas idénticas; Gold recalculado (A.17) |
| `b4561cb` | E1: modos en Pages (A.8 parcial), estimador recalibrado y documentación |
| `375192b` | E2: correcciones de R1–R4 (A.18) |
| `5cc9792` | Smoke N1 con capítulos que se abren al final |
| (este) | Cierre: regresión N5 e informe final |

## Metodología

- **Reparto de modelos** (ver [bitacora.md](bitacora.md)):
  - Opus dirigió el gate, la especificación, las decisiones A.1–A.18, la integración, el rechazo del fuzz relajado, los commits y este informe.
  - Sonnet coplanificó e implementó B–E, las correcciones de los tres frentes, la documentación generada y los benchmarks.
  - Haiku hizo el inventario del gate.
  - Las revisiones R1–R4 las hicieron agentes independientes.
- **Incidentes de entorno:**
  - la caché de módulos de Vite quedó obsoleta durante las pruebas de interfaz, y reiniciar el servidor lo resolvió;
  - el primer intento de N5 falló por el servidor compartido (ver Calidad).

  No hubo pérdida de trabajo ni acciones destructivas.
