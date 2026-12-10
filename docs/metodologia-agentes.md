# Metodología de trabajo con agentes (Opus–Sonnet–Haiku)

Protocolo vigente desde la Fase 6. Sustituye la dependencia de memorias externas: el repositorio (documentos,
historial Git y pruebas) es la fuente de verdad. Cada fase mantiene su bitácora en `docs/<simulador>/bitacora.md`
con el estado recuperable.

## Roles

| Rol | Modelo | Responsabilidad | No hace |
|---|---|---|---|
| Director técnico | Opus (sesión principal) | Objetivos, arquitectura, modelo de dominio, contratos, invariantes, riesgos, planes, criterios de aceptación, causa raíz de defectos complejos, validación técnica, integración, commits y veredicto | Codificación convencional (solo por excepción registrada en la bitácora); lecturas masivas o tareas mecánicas |
| Ingeniero senior | Sonnet | Implementa dominio, motores, interfaz, pruebas y documentación técnica según el plan. Resuelve defectos convencionales dentro del plan | Ampliar el alcance; cambiar la estrategia sin informar a Opus |
| Analista operativo | Haiku | Inventarios, lectura y resumen de documentos y código, referencias, recuento de pruebas, logs, enlaces, matrices de evidencias | Decisiones de arquitectura, invariantes, funcionalidades críticas, aceptación de hallazgos altos o críticos, veredictos |
| Revisor independiente | Sonnet (u Opus para casos adversariales complejos), distinto del implementador | Revisiones especializadas y verificación posterior de correcciones críticas y altas | Revisar su propio trabajo |

Escalamiento: director del proyecto → Opus → Sonnet y Haiku. Solo Opus eleva al director: cambios de alcance,
contradicciones irreconciliables, cambios arquitectónicos de alto impacto, riesgo de pérdida de información,
dependencias externas, publicación del repositorio, cambios del objetivo pedagógico y bloqueos reales.

## Flujo por funcionalidad

1. **Análisis** (Haiku): evidencias del código y la documentación.
2. **Planificación** (Opus): objetivo, alcance, archivos, contratos, invariantes, casos límite, pruebas y criterios.
3. **Implementación** (Sonnet): código y pruebas.
4. **Verificación dirigida** (Sonnet; Haiku recopila).
5. **Validación técnica** (Opus): inspecciona el diff, no solo el resumen, cuando hay decisiones críticas.
6. **Integración** solo si se cumplen los criterios.
7. **Registro**: bitácora y commit local coherente. La publicación (`git push`) requiere autorización del director.

## Defectos

Haiku recopila; Opus determina la causa raíz o una hipótesis verificable y el plan; Sonnet corrige y añade una
prueba de regresión; Opus valida; un revisor independiente verifica si la severidad lo exige. Prohibido: cambios
aleatorios para que una prueba pase, aumentar tiempos de espera sin causa, relajar aserciones. Se distingue defecto
del producto, defecto de prueba, inestabilidad, fallo del entorno y requisito mal interpretado.

## Paralelismo

Tareas paralelas solo con archivos disjuntos y propietario temporal. Los agentes no hacen commits: integra y
registra Opus. Cuando el entorno no permite confirmar el modelo de un agente, la bitácora lo indica.

## Registro de modelos

La bitácora anota para cada tarea delegada el modelo **solicitado** al lanzar el agente. El entorno (Claude Code,
herramienta Agent con parámetro `model`) no devuelve una confirmación independiente del modelo efectivo; por eso se
registra como «solicitado», no como «confirmado».

## Congelación de la revisión (desde la Fase 8)

Origen: en la Fase 7 la regresión integral corrió mientras un agente editaba archivos de CDC con el servidor de
desarrollo recargando en caliente; cinco fallos de WebKit no pudieron atribuirse al código final sin repetirlos.

1. Las pruebas dirigidas pueden ejecutarse durante el desarrollo.
2. La regresión integral se ejecuta sobre código estable: un commit identificado o un worktree aislado cuyo estado
   (commit, dependencias, configuración, navegadores, servidor y entorno) queda registrado en la bitácora.
3. Mientras una regresión integral está activa, ningún agente modifica los archivos que esa regresión usa. Si se
   ejecuta en un worktree aislado, el árbol principal puede seguir cambiando, pero ningún otro proceso puede ocupar
   el puerto ni el servidor que la regresión utiliza.
4. Si el código cambia después de iniciar la regresión, su resultado no se atribuye al estado final sin verificar
   los cambios posteriores (repetición dirigida o nueva regresión).
5. Los fallos se clasifican por separado: producto, entorno, prueba y edición concurrente. Los resultados originales
   se conservan; una repetición aislada que pasa se registra como «repetido», nunca como ejecución limpia.
6. No se repite la regresión completa de forma sucesiva sin cambios relevantes entre ejecuciones.

### Enlaces de dependencias en copias de trabajo (desde la Fase 8)

Un worktree o copia que enlace `node_modules` (junction o symlink) al del proyecto se limpia retirando primero el
enlace (`cmd /c rmdir <copia>\node_modules`) y solo después la carpeta. Un borrado recursivo que siga el enlace
destruye las dependencias del proyecto principal (incidente F8-G).

## Regresión por niveles (desde la Fase 9)

Origen: la regresión integral de 7 simuladores tardó ≈ 2 h en la Fase 8 (Playwright, Chromium + WebKit, 2 workers).
La estrategia escala por niveles sin eliminar pruebas ni sustituir una regresión necesaria por un muestreo.
Cada nivel tiene un propósito, un disparador y una lista de specs **nombrados uno a uno**, porque un glob como
`e2e/wll*.spec.ts` se interpreta como expresión regular. El ejecutor `scripts/regresion.mjs` resuelve los niveles.

| Nivel | Contenido | Cuándo | Congelación |
|---|---|---|---|
| N0 dirigido | Los archivos de Vitest y los specs que cubren el cambio | durante el desarrollo, tras cada cambio | no exige commit; no cuenta como evidencia de cierre |
| N1 smoke | `e2e/smoke.spec.ts`: cada simulador disponible abre, avanza pasos, cambia de modo y no deja errores de consola; más `library.spec.ts`. Chromium + WebKit | antes de cada commit de incremento y tras tocar plataforma, `shared` o el catálogo | commit identificado |
| N2 contratos y compartido | Vitest de plataforma y núcleo (`platform`, `extensibility`, `shell-contracts`, `shared-*`, `motion`, `engine`) y E2E `shell`, `motion`, `library`, `legibility` | cuando cambia `src/platform`, `src/shared`, `src/styles` o el glosario | commit identificado |
| N3 módulo nuevo | Vitest completo del módulo y todos sus specs (axe, layout, fugas, capturas) | cierre de cada incremento del módulo nuevo y tras las correcciones de las revisiones | commit identificado, worktree aislado |
| N4 módulos afectados | Specs completos de cada simulador cuyos archivos, o los compartidos que consume, cambiaron desde la última N5 (`git diff --name-only <base>..HEAD`) | cuando un cambio sale del módulo nuevo | commit identificado, worktree aislado |
| N5 integral | `tsc`, Vitest completo y todos los specs en Chromium + WebKit | cierre de fase y antes de publicar | commit identificado, worktree aislado, sin carga concurrente |

Reglas:

1. **Vitest completo en cada nivel desde N1.** Es barato (≈ 2–5 min) y no se muestrea.
2. **Desde N2, el commit de cierre debe tener evidencia del nivel más alto que exigen sus cambios.** N5 es obligatorio al cerrar una fase y antes de publicar.
3. **Sin carga concurrente en N3–N5.** No se ejecutan dos niveles a la vez ni pruebas de otros agentes en paralelo. Los timeouts observados bajo carga se clasifican como entorno, no como «pasa».
4. **Registro.** Por ejecución se anotan nivel, commit, specs, navegadores, workers, duración y resultado, con aprobadas, omitidas, fallidas y repetidas **por separado**. Las omisiones se identifican una a una con el reporter JSON del ejecutor.
5. **N4 no sustituye a N5.** Reduce el costo entre hitos, pero no se cita como regresión integral.
