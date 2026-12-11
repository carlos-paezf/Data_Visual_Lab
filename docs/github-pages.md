# Publicación en GitHub Pages y enlaces profundos

Aplicación publicada: **https://carlos-paezf.github.io/Data_Visual_Lab/**

Este documento describe cómo se publica Data Visual Lab, el contrato de URL que pueden usar otros proyectos
educativos y el catálogo público `catalog.json`.

## 1. Configuración de publicación

| Elemento | Valor |
|---|---|
| Mecanismo | GitHub Actions: `.github/workflows/pages.yml` (único mecanismo) |
| Fuente en *Settings → Pages* | **GitHub Actions**. No usar «Deploy from a branch»: publicaría el `index.html` fuente, que apunta a `/src/platform/main.tsx`, y el sitio quedaría en blanco |
| Rama que publica | `main` (push o ejecución manual). Desde otra rama el workflow compila y verifica, pero no despliega |
| Directorio publicado | `dist/` (build de Vite y `catalog.json`). Nada más |
| `base` de Vite | `'./'`, rutas relativas: el mismo build funciona en `/Data_Visual_Lab/`, en otro subdirectorio o en local |
| Enrutamiento | Fragmento (`#/...`): no necesita reescritura de URL en el servidor ni `404.html` |
| Permisos del workflow | `contents: read` global; solo el job `deploy` tiene `pages: write` e `id-token: write` |
| Entorno | `github-pages` (reglas de protección de despliegue de GitHub) |

Pasos del workflow (job `build`): `npm ci` → `npm run typecheck` → `npm test` (Vitest completo) → `npm run build`
(incluye `catalog.json`) → `npm run pages:check` → Playwright en Chromium y WebKit contra el build servido bajo
`/Data_Visual_Lab/` (`e2e-pages/pages.spec.ts`) → subida del artefacto `dist/`. Job `deploy`: `actions/deploy-pages`.

El job `deploy` tiene su propio grupo de concurrencia (`pages-deploy`), así que una verificación lanzada desde otra
rama no cancela un despliegue de `main` pendiente.

`npm run pages:check` (`scripts/pages-check.mjs`) falla si `dist/` contiene algo que no debe publicarse:

- archivos fuera de `index.html`, `catalog.json` y `assets/` (mapas de fuente, fixtures, harness, benchmarks, configuración);
- `index.html` con una CSP distinta de la de producción (comparación exacta: cualquier cambio obliga a revisarla), con más de una CSP, con scripts en línea o con recursos no relativos;
- ganchos de pruebas o benchmarks (`__dvl`, `__dvl_*`), referencias a `/src/`, mapas de fuente, patrones de credenciales conocidos o correos de proveedores reales;
- un `catalog.json` inválido, distinto del que generan las fuentes canónicas, con una versión distinta de `package.json` o, en Actions, con un commit distinto de `GITHUB_SHA`.

## 2. Procedimiento de despliegue

0. **Una sola vez:** en GitHub, *Settings → Pages → Build and deployment → Source* = **GitHub Actions**. Mientras siga
   en «Deploy from a branch», el despliegue heredado `pages-build-deployment` vuelve a publicar el `index.html` fuente
   en cada push a `main` y el sitio queda en blanco. Es un cambio de configuración del repositorio que hace su
   propietario.
1. Integrar en `main` solo cambios completos y verificados (ver «Aislamiento» más abajo).
2. `git push origin main` (requiere autorización del director del proyecto) o, en GitHub, *Actions → Publicar en
   GitHub Pages → Run workflow* sobre `main`.
3. Comprobar en *Actions* que `build` y `deploy` terminan en verde y abrir la URL del entorno `github-pages`.
4. Verificación posterior: la misma suite de publicación contra la URL real (sin servidor local; la consulta CORS
   sale desde una página de un origen ficticio servida por la propia prueba):

   ```powershell
   $env:DVL_PAGES_URL = 'https://carlos-paezf.github.io/Data_Visual_Lab/'; npm run e2e:pages; Remove-Item Env:DVL_PAGES_URL
   ```

Verificación local equivalente:

```powershell
npm ci
npm run build
npm run pages:check
npm run e2e:pages
```

`npm run pages:serve` sirve `dist/` en `http://127.0.0.1:4180/Data_Visual_Lab/` imitando GitHub Pages: 404 fuera
del prefijo y la cabecera `Access-Control-Allow-Origin: *`.

**Aislamiento.** El `main` local puede contener trabajo de una fase en curso (hoy, la Fase 10, Data Governance, que no
está disponible). Publicar es empujar `main`, así que no se empuja `main` con una fase incompleta. Los cambios de
publicación se desarrollaron en la rama `feat/gh-pages-deeplink`, a partir del último commit estable; Data Lineage (Fase 9)
se integró después y ya está publicado.

## 3. Contrato de URL

Todas las rutas van en el fragmento, relativas al documento publicado:

| Ruta | Abre |
|---|---|
| `#/` | Biblioteca |
| `#/sim/<simulación>` | Simulador, en el estado en que esté en esta pestaña |
| `#/sim/<simulación>?chapter=<capítulo>` | Capítulo |
| `#/sim/<simulación>?chapter=<capítulo>&variant=<variante>` | Capítulo y variante |
| `#/sim/<simulación>?chapter=<capítulo>&mode=<modo>` | Capítulo y modo docente |
| `#/sim/<simulación>?chapter=<capítulo>&variant=<variante>&mode=<modo>` | Todo lo anterior |

- **Identificadores estables.** `<simulación>` es el `id` del catálogo, que coincide con la carpeta de `src/simulations/`. `<capítulo>` es el `id` declarado en el contenido del capítulo, no su posición en el selector. `<variante>` es el `id` de la variante dentro de ese capítulo. `catalog.json` publica todos los valores válidos.
- **Modos:** `presentation`, `exploration`, `laboratory` (se acepta el alias `lab`) y `evaluation`. El campo `modes` del catálogo es **por simulador** y puede ser un subconjunto ordenado de esos cuatro: Data Lineage es el primer módulo sin «laboratorio» (`presentation`, `exploration`, `evaluation`; su laboratorio es el capítulo 16). Un enlace a un modo que el simulador no ofrece se rechaza sin cambiar el estado (`tests/links-modules.test.ts`, `e2e-pages/pages.spec.ts`).
- **Codificación:** los valores se codifican como componentes de URL. Por ejemplo, la variante `R05|INT-01` se escribe `R05%7CINT-01`. Valores admitidos: `[A-Za-z0-9._|:-]`, de 1 a 64 caracteres.
- **Compatibilidad:** los enlaces existentes `#/sim/<id>` y `#/sim/<id>/` siguen funcionando igual.
- **Parámetros inválidos:** un parámetro desconocido, repetido o mal formado, un capítulo o una variante inexistentes o un modo no admitido se ignoran uno a uno. El simulador se abre y un aviso explica qué se ignoró, con un botón para volver a la biblioteca. Una ruta que no existe (`#/otra-cosa`, `#/sim/<id inexistente>`) muestra la biblioteca con un mensaje.
- **Orden de aplicación:** capítulo, después variante (depende del capítulo) y después modo. Se usan las mismas acciones que la interfaz, con sus validaciones.
- **Sincronización sin bucles:** la URL se aplica una vez por navegación real (enlace, barra de direcciones, atrás o adelante). Cuando el usuario cambia de capítulo, variante o modo dentro del simulador, la URL se sustituye con `history.replaceState`, que no añade historial ni dispara `hashchange`. Recargar conserva el lugar. «Atrás» vuelve al destino anterior, no a cada capítulo visitado.
- **URL explícita:** la barra de direcciones siempre lleva el capítulo y el modo, y la variante cuando el capítulo ofrece selector de variantes y no hay candado (por ejemplo `#/sim/etl-vs-elt?chapter=8&variant=validated&mode=exploration`). Así cada entrada del historial describe un estado completo y «atrás» o «adelante» lo restauran: un parámetro ausente significa «conservar lo que haya en la pestaña», y una URL que omitiera el modo heredaría el de la pestaña.
- **Navegación concurrente:** el destino se toma del propio evento (`HashChangeEvent.newURL`) y la aplicación nunca sustituye una URL que no conoce. Una navegación que llega mientras el simulador refleja su estado no se pierde; en WebKit `hashchange` se despacha en una tarea posterior.

### Candado de evaluación

Una URL **no puede** desactivar el candado, revelar respuestas ni saltarse restricciones pedagógicas:

- No existen parámetros para desbloquear (`unlock`, `answersUnlocked`, `code`… se ignoran y se informan).
- Si la pestaña tiene una evaluación en curso, el enlace no cambia el modo. Salir sigue exigiendo el código del docente en la interfaz, y recargar no la abandona.
- `mode=evaluation` entra en evaluación sin código y con el candado puesto. El docente puede protegerla después desde la interfaz.
- Con el candado puesto, ni la URL ni el enlace copiado incluyen la variante, porque su identificador puede nombrar la respuesta. El selector del armazón también la oculta. Los mensajes de error tampoco repiten el identificador de variante pedido.
- El modo evaluación es un control pedagógico de aula, no una medida de seguridad: el código de la aplicación y `catalog.json` son públicos. En particular, `catalog.json` publica las variantes de cada capítulo en el orden del selector, con su identificador y su título, igual que el modo exploración. Un estudiante que lo consulte puede saber qué hay detrás de «Variante B». Si una evaluación depende de no reconocer la variante, el docente no debe presentarla con un enlace que la seleccione ni con el catálogo a la vista.

### Copiar enlace

La cabecera de cada simulador tiene el botón **Copiar enlace**. Ofrece tres alcances: *Simulación*, *Capítulo N* y
*Capítulo, variante y modo*. Con el candado puesto, el tercero pasa a *Capítulo y modo*. La URL se construye con
`location.origin + location.pathname` del documento, sin ningún dominio fijo, así que funciona igual en localhost, en
una vista previa o en GitHub Pages. Si el portapapeles no está disponible, el panel muestra la URL seleccionada para
copiarla a mano. Las URL no contienen respuestas, códigos ni estado interno: solo simulación, capítulo, variante y modo.

## 4. Enlaces disponibles

`catalog.json` es la lista completa y siempre actualizada. Ejemplos con la base publicada:

| Simulación | Biblioteca → simulador | Capítulo de ejemplo |
|---|---|---|
| Batch vs. Stream Processing | `#/sim/batch-vs-streaming` | `#/sim/batch-vs-streaming?chapter=9` |
| ETL vs. ELT | `#/sim/etl-vs-elt` | `#/sim/etl-vs-elt?chapter=8&variant=inner` |
| Data Quality & Integrity | `#/sim/data-quality` | `#/sim/data-quality?chapter=15&variant=R05%7CINT-01` |
| Integración vs. Federación | `#/sim/integration-vs-federation` | `#/sim/integration-vs-federation?chapter=6&mode=presentation` |
| Arquitectura Medallion | `#/sim/medallion` | `#/sim/medallion?chapter=7` |
| Carga completa, incremental y CDC | `#/sim/change-data-capture` | `#/sim/change-data-capture?chapter=10&variant=reorder` |
| Data Warehouse vs. Data Lake vs. Lakehouse | `#/sim/warehouse-lake-lakehouse` | `#/sim/warehouse-lake-lakehouse?chapter=16&mode=laboratory` |
| Data Lineage | `#/sim/data-lineage` | `#/sim/data-lineage?chapter=2&mode=exploration` (sin `mode=laboratory`: no se ofrece) |
| Data Governance (en el código; aún sin publicar) | `#/sim/data-governance` | `#/sim/data-governance?chapter=16&mode=exploration` (sin `mode=laboratory`: no se ofrece) |

URL completa = `https://carlos-paezf.github.io/Data_Visual_Lab/` + fragmento, por ejemplo
`https://carlos-paezf.github.io/Data_Visual_Lab/#/sim/etl-vs-elt?chapter=8`.

Hay ocho simulaciones disponibles, con 125 capítulos (13 en Batch vs. Stream y 16 en cada uno de los otros siete).
Las planificadas (MDM, DataOps) aparecen en la biblioteca y en `catalog.json` como `planned`, sin enlace ni capítulos.
Data Governance (Fase 10) está `available` en el código con 16 capítulos y los modos `presentation`, `exploration` y
`evaluation`, pero el despliegue verificado arriba (`b66b6c0`) es anterior: en ese catálogo en vivo figura `planned`, y
publicarlo es decisión del propietario. En el Incremento E1 `e2e-pages/pages.spec.ts` dejó de enumerar identificadores
(A.8): lo que espera de `modes` se deriva de lo que publica cada simulador. `npm run build`, `npm run pages:check` y
`npm run e2e:pages` con la base `/Data_Visual_Lab/` y la CSP de producción pasan con los nueve simuladores (resultados en
[data-governance/bitacora.md](data-governance/bitacora.md)).

## 5. Esquema de `catalog.json`

URL: `https://carlos-paezf.github.io/Data_Visual_Lab/catalog.json`. Se genera en cada build
(`scripts/build-catalog.mjs`) desde `src/platform/catalog.ts` y el manifiesto de enlaces de cada módulo
(`src/simulations/<id>/links.ts`, derivado de sus capítulos). No existe ningún catálogo paralelo mantenido a mano.
Tipos y validador: `src/platform/public-catalog.ts`.

```jsonc
{
  "schemaVersion": 1,                       // cambia solo con cambios incompatibles
  "app": { "name": "Data Visual Lab", "version": "1.0.0", "commit": "<sha de 40 caracteres> | null" },
  "routes": {                               // plantillas informativas
    "library": "./#/",
    "simulation": "./#/sim/{simulation}",
    "chapter": "./#/sim/{simulation}?chapter={chapter}",
    "variant": "./#/sim/{simulation}?chapter={chapter}&variant={variant}",
    "mode": "./#/sim/{simulation}?chapter={chapter}&mode={mode}"
  },
  "modes": ["presentation", "exploration", "laboratory", "evaluation"],   // conjunto global; cada simulador publica el suyo
  "simulations": [
    {
      "id": "etl-vs-elt", "title": "ETL frente a ELT", "term": "ETL vs. ELT",
      "summary": "…", "topics": ["Extracción", "…"],
      "status": "available",
      "href": "./#/sim/etl-vs-elt",
      "modes": ["presentation", "exploration", "laboratory", "evaluation"],
      "chapters": [
        {
          "id": "8", "title": "Integración y enriquecimiento",
          "objectives": ["…"],
          "href": "./#/sim/etl-vs-elt?chapter=8",
          "variants": [ { "id": "validated", "title": "…", "href": "./#/sim/etl-vs-elt?chapter=8&variant=validated" } ]
        }
      ]
    },
    { "id": "data-governance", "title": "…", "term": "Data Governance", "summary": "…", "topics": ["…"], "status": "planned" }
  ]
}
```

Reglas que garantiza el validador (en el build, en `pages:check` y en las pruebas):

- `schemaVersion` = 1. Los `id` de simulación son únicos, los de capítulo únicos dentro de su simulación y los de variante únicos dentro de su capítulo.
- Cada `href` corresponde exactamente a su simulación, capítulo o variante. Los capítulos y variantes son los reales del contenido: las pruebas `tests/links-modules.test.ts` comparan cada manifiesto con los capítulos canónicos y aplican cada enlace al almacén del simulador.
- Las simulaciones `planned` no publican `href`, `modes` ni `chapters`.
- `modes` de una simulación disponible es un subconjunto ordenado, sin repetidos, de los modos globales: no todos los simuladores ofrecen todos (Data Lineage publica `presentation`, `exploration` y `evaluation`). Quien consuma el catálogo debe construir los enlaces de modo solo con los modos que cada simulación declara.
- No hay claves de evaluación (`answer`, `why`, `misconceptions`, `questions`, `evalCode`…). Los manifiestos tampoco contienen el texto de ninguna respuesta.
- Los `href` son **relativos al directorio del sitio**. La URL absoluta se obtiene con `new URL(href, urlDeCatalogJson)`. No se resuelven contra la página que consume el catálogo.
- Sin fecha de generación: el archivo es reproducible para un mismo commit.

## 6. Integración externa

**CORS.** GitHub Pages responde con `Access-Control-Allow-Origin: *` (comprobado en la URL publicada), así que
`catalog.json` puede pedirse con `fetch` desde otro origen sin backend. Ejemplo para una página de un curso:

```html
<ul id="dvl"></ul>
<script type="module">
  const CATALOG = 'https://carlos-paezf.github.io/Data_Visual_Lab/catalog.json';
  const data = await (await fetch(CATALOG)).json();
  if (data.schemaVersion !== 1) throw new Error('Versión de catálogo no compatible');
  const list = document.getElementById('dvl');
  for (const sim of data.simulations.filter((s) => s.status === 'available')) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = new URL(sim.href, CATALOG).href;        // https://carlos-paezf.github.io/Data_Visual_Lab/#/sim/<id>
    a.textContent = sim.title;                        // textContent, no innerHTML
    li.append(a);
    list.append(li);
  }
</script>
```

**Alternativas sin `fetch`:**

- Enlaces directos: basta con las URL de la tabla anterior, por ejemplo en un LMS (Campus Virtual), unas diapositivas o un PDF. Es la opción más robusta.
- Copia versionada del manifiesto: descargar `catalog.json`, guardarlo junto al otro proyecto y comprobar `app.commit` y `schemaVersion` al actualizarlo. Sirve si la plataforma que lo consume tiene una CSP que impide `connect-src` hacia `github.io`.
- `iframe`: posible, pero sin garantía de usabilidad en tamaños pequeños. La resolución recomendada es 1280×720 o superior.

## 7. Compatibilidad de navegadores

Verificado con Playwright sobre el build servido bajo `/Data_Visual_Lab/` en **Chromium** y **WebKit** (motor de
Safari), en local y en el workflow de publicación. La cabecera con «Copiar enlace» se comprueba también a 1280×720. Firefox figura en `playwright.config.ts` (`npm run e2e:firefox`), pero el navegador de pruebas no arranca en el equipo de desarrollo (`spawn UNKNOWN`): no está verificado, limitación aceptada. Requisitos:
navegador de escritorio actual con módulos ES, `history.replaceState` y CSS `color-mix`. El portapapeles necesita
contexto seguro (HTTPS o localhost). Si no lo hay, «Copiar enlace» muestra la URL para copiarla a mano.

## 8. Rollback

Opciones, de la menos a la más invasiva (todas requieren autorización del director):

1. **Volver a desplegar un commit anterior:** en *Actions*, abrir una ejecución correcta anterior de «Publicar en GitHub Pages» y usar *Re-run all jobs*. Publica de nuevo el artefacto de ese commit.
2. **Revertir en `main`:** `git revert <commit>` y `git push origin main`. El workflow publica el estado revertido, y el historial queda trazable.
3. **Despublicar temporalmente:** *Settings → Pages → Unpublish site*.

No se reescribe el historial de `main` para hacer un rollback.

## 9. Limitaciones

- **Sin modo offline persistente.** No hay *service worker*. La aplicación no usa servicios externos y funciona en local sin red una vez compilada, pero desde GitHub Pages cada simulador descarga su código la primera vez que se abre. Sin conexión, un simulador no visitado muestra un aviso con reintento.
- La URL solo expresa simulación, capítulo, variante y modo. No transporta la posición de la reproducción, los parámetros de laboratorio, las preferencias ni el panel abierto.
- Las preferencias locales (por ejemplo la velocidad en Batch vs. Stream) siguen en `localStorage` del navegador y no viajan en los enlaces.
- La marca de evaluación vive en `sessionStorage` de la pestaña: un enlace abierto en otra pestaña no hereda una evaluación en curso.
- Con el candado puesto la variante no se escribe en la URL. Recargar conserva el capítulo y el modo, pero la variante vuelve a la predeterminada, y «atrás» entre dos entradas que solo difieren en la variante no la restaura.
- Los capítulos con una única variante (el selector no se dibuja) no admiten `variant` en el enlace.
- Settings → Pages no se puede verificar desde el workflow sin un permiso adicional. Si la fuente vuelve a «Deploy from a branch», el sitio queda en blanco hasta que se corrija (ver §2, paso 0).
- GitHub Pages no permite cabeceras HTTP propias. La CSP va en `<meta>`, así que `frame-ancestors` no está disponible y la página puede incrustarse en un `iframe`.
- `catalog.json` se sirve con la caché de GitHub Pages (`max-age` corto). Tras un despliegue puede tardar unos minutos en verse actualizado.
- Los navegadores limitan la frecuencia de `history.replaceState` (WebKit: 100 llamadas cada 10 s). Si se supera, la URL se actualiza con hasta 1 s de retraso, sin afectar al simulador.

## 10. Registro de la intervención

Rama `feat/gh-pages-deeplink` (worktree aislado; la Fase 9 sigue en el checkout principal y no se toca). Base estable: `22ff9fb`.

| Commit | Contenido |
| --- | --- |
| `5a20388` | Enlaces profundos, «Copiar enlace», `catalog.json`, auditoría de `dist`, workflow de Pages, pruebas y documentación |
| `4827c82` | Correcciones de la revisión independiente y carreras de navegación en WebKit |
| `6f157d6` | Puerto aislado `DVL_E2E_PORT` para regresiones desde un worktree |
| `ffc5d22` | `aria-controls` de «Copiar enlace» solo con el panel abierto; `replaceState` tolerante al límite de frecuencia |

Modelos (metodología de agentes): Opus dirige e integra; Haiku hizo el inventario; Sonnet cableó los siete módulos; una revisión independiente (Opus) cubrió navegación, despliegue, seguridad y compatibilidad (hallazgos A1, M1–M4, B1–B6, todos corregidos).

Pruebas:

| Ejecución | Commit | Resultado |
| --- | --- | --- |
| N5 (Chromium + WebKit) | `6f157d6` | Vitest 3160/3239: 79 fallos por carga (78 timeouts y 1 umbral de rendimiento), repetidos aislados en verde. Playwright 4091 aprobadas y 10 fallidas: a11y por `aria-controls` → corregido en `ffc5d22` |
| Suite de Pages ×3 (Chromium + WebKit) | `ffc5d22` | 66/66 |
| N4 (todos los grupos por cambio compartido) | `ffc5d22` | Vitest 3241/3241; Playwright 4101 aprobadas, 3 omitidas, 0 fallidas, 0 flaky |
| Despliegue real (`dd76520`, workflow «Publicar en GitHub Pages» run 48685459062: `build` y `deploy` en verde) | `dd76520` | Suite de publicación contra https://carlos-paezf.github.io/Data_Visual_Lab/ en Chromium + WebKit: 22/22. `catalog.json` publicado con `commit` `dd76520…`, `Access-Control-Allow-Origin: *` y `max-age=600` |

### Estado de publicación vigente (2026-12-10)

Tras integrar Data Lineage y las correcciones de publicación en `main`, el workflow «Publicar en GitHub Pages» (`.github/workflows/pages.yml`) desplegó el commit `b66b6c0` con éxito. `https://carlos-paezf.github.io/Data_Visual_Lab/catalog.json` declara `app.commit` `b66b6c0…`, `schemaVersion` 1 y 8 simulaciones `available`; Data Lineage figura `available` con 16 capítulos, los modos `presentation`, `exploration` y `evaluation`, y variantes en sus 16 capítulos (125 capítulos en total).

| Ejecución | Commit | Resultado |
| --- | --- | --- |
| `tsc` | `b66b6c0` | Sin errores |
| Vitest | `b66b6c0` | 163 archivos / 3.978 pruebas |
| `npm run e2e:pages` (Chromium + WebKit, build local bajo `/Data_Visual_Lab/`) | `b66b6c0` | 22/22 |
| Regresión dirigida tras la fusión (Data Lineage, plataforma, armazón y smoke; Chromium + WebKit) | `b66b6c0` | 271/271 |
| Firefox | — | No arranca en este equipo (`spawn UNKNOWN`); limitación aceptada |

La última regresión integral N5 de los ocho simuladores es anterior a Pages (`68fd498`): ver [data-lineage/regresion.md](data-lineage/regresion.md).

Pendiente tras la primera publicación (`dd76520`, histórico): la fuente de Pages seguía en «Deploy from a branch» y el despliegue heredado se ejecutó en el mismo push (terminó antes que el del workflow, por eso el sitio quedó bien). Hasta cambiar la fuente a «GitHub Actions» (§2, paso 0) cada push corre los dos y el orden no está garantizado.
