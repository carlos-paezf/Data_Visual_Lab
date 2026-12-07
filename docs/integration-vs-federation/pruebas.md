# Pruebas · Integración vs. Federación

Entorno de todas las ejecuciones: Windows 11 Home, Node v22.15.0, Vitest 5.1.2, Playwright 1.65.2 (Chromium y WebKit).
Firefox no arranca en este equipo: limitación aceptada.

## Pruebas del módulo

| Archivo | Qué cubre |
|---|---|
| `tests/ivf-domain.test.ts` | Catálogo, operadores con semántica SQL, planificador, ejecutor, referencia independiente |
| `tests/ivf-semantics.test.ts` | Diferencia de colación que impide delegar; la configuración insegura cambia el resultado |
| `tests/ivf-advanced.test.ts` | Vigencia, caché, seguridad, linaje, 18 incidentes con sus políticas, costos |
| `tests/ivf-code.test.ts` | SQL, pandas y EXPLAIN ilustrativos generados desde la consulta, incluido el filtro de dimensión |
| `tests/ivf-costs-sanitize.test.ts` | Saneamiento de entradas hostiles de costos |
| `tests/ivf-review-fixes.test.ts` | Correcciones de las revisiones R1–R4 y de la verificación final |
| `tests/ivf-module.test.ts` | Contenido, preguntas compuestas con cifras del dominio, candado (evidencia y respuesta), vistas |
| `tests/ivf-docs.test.ts` | La guía docente y el banco de preguntas de `docs/` están al día con el código |
| `e2e/ivf.spec.ts` | 16 capítulos, candado de evaluación, geometría a 1280×720 y 1366×768, accesibilidad, glosario, capturas |
| `e2e/motion.spec.ts` | Preferencias de movimiento (incluye IvF) |

## Regresión final de la plataforma (cierre de la Fase 5)

Se ejecutaron tres regresiones completas. Cada ejecución se registra por separado; los resultados no se combinan. La
regresión válida para el cierre es la tercera.

| # | Commit | Typecheck | Vitest | E2E Chromium + WebKit | Build | Audit (todo / producción) |
|---|---|---|---|---|---|---|
| 1 | `e0e95da` | Limpio | 651/651 | 1535 pasan, **4 fallan**, 3 omitidas | Correcto | 0 / 0 |
| 2 | `e590628` | Limpio | **649/651** (2 timeouts) | 1539 pasan, 0 fallan, 3 omitidas | Correcto | 0 / 0 |
| 3 | `5cff12d` | Limpio | **651/651** | **1539 pasan, 0 fallan, 3 omitidas** | Correcto | 0 / 0 |

Duración de la tercera: 12 min 37 s en total, de los que 11 min 54 s son la E2E. Hubo 0 reintentos: la configuración
de Playwright no reintenta.

**Ejecución 1.** Fallaron 4 pruebas de `e2e/library.spec.ts`, 2 por navegador. La prueba seguía esperando 3
simuladores abribles e Integración vs. Federación como planificada. Ese cambio del catálogo era intencionado
(`ecf6e8c`), pero hasta entonces solo se había ejecutado la E2E de IvF. Corregido en `e590628`.

**Ejecución 2.** Dos pruebas de `tests/etl-module.test.ts` superaron el límite de 5 s. Usaban `import()` dinámicos
dentro de la prueba, que se transformaban en frío bajo la carga del suite completo; aisladas pasan. En `5cff12d` se
pasaron los 17 imports dinámicos del archivo a estáticos, sin cambiar las aserciones. Después, Vitest completo dio
651/651 en tres ejecuciones seguidas.

### E2E por navegador (ejecución 3)

| Navegador | Pasan | Fallan | Omitidas |
|---|---:|---:|---:|
| Chromium | 771 | 0 | 0 |
| WebKit | 768 | 0 | 3 |

Por archivo, sumando los dos navegadores:

| Archivo | Pasan |
|---|---:|
| `dq` | 488 |
| `ivf` | 365 |
| `legibility` | 200 |
| `etl` | 124 |
| `etl-layout` | 84 |
| `axe` | 66 |
| `layout` | 40 |
| `phase2` | 36 |
| `review2` | 30 |
| `shell` | 30 |
| `app` | 24 |
| `a11y` | 20 |
| `motion` | 16 |
| `library` | 10 |
| `evaluation` | 6 |

**Omitidas (3, todas en WebKit y deliberadas).** Son pruebas que escriben capturas de documentación y solo corren en
Chromium, para que las imágenes no dependan del navegador:

- `dq.spec.ts` «capturas del capítulo 10 · 1280×720».
- `dq.spec.ts` «capturas del capítulo 10 · 1920×1080».
- `ivf.spec.ts` «capturas de documentación (… solo Chromium)».

No verifican comportamiento y no se cuentan como aprobadas.

Salidas originales de las tres ejecuciones: carpetas `regresion-1-e0e95da`, `regresion-2` y `regresion-3` en el
directorio temporal de la sesión. No se versionan.

## Accesibilidad

axe-core (WCAG A/AA) corre en las E2E de cada simulador y del armazón:

| Archivo | Qué revisa |
|---|---|
| `axe.spec.ts` | Batch vs. Stream (66 ejecuciones con los dos navegadores) |
| `etl.spec.ts` | ETL vs. ELT |
| `dq.spec.ts` | Data Quality |
| `ivf.spec.ts` | Integración vs. Federación, con resoluciones y el glosario |
| `shell.spec.ts` | El fixture sobre el armazón |
| `a11y.spec.ts` | Comprobaciones de teclado y foco |

Todas pasan en la ejecución 3, y esas pruebas exigen 0 infracciones. No se afirma conformidad WCAG: no hubo revisión
con lector de pantalla ni con zoom real.

## Compilación de producción

Compilación normal (sin `VITE_DVL_BENCH`) servida con `vite preview` y recorrida en Chromium y WebKit:

- **Biblioteca:** 4 simuladores disponibles y 7 planificados.
- **En cada simulador:** paso, reproducción, preferencias «sin animación» y «con animación», entrada a evaluación sin
  respuestas visibles.
- **Ganchos de prueba:** ninguno `__dvl*` en `window`.
- **Red:** 0 peticiones a otros orígenes.
- **CSP:** un script en línea inyectado no se ejecuta, y el código pasado como texto a `setTimeout` se bloquea con la
  violación `script-src: eval`. Una prueba anterior con `eval` desde `page.evaluate` no era válida: ese contexto del
  depurador se salta la CSP, así que se descartó.
- **Consola:** el único error es el de la prueba deliberada de CSP.

Detalle en [benchmarks.md](benchmarks.md#producción-y-seguridad).

## Verificación independiente

Ver [hallazgos.md](hallazgos.md#verificación-independiente-final-sobre-7089c3b).
