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
