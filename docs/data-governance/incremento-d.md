# Incremento D · Contrato de trabajo en paralelo

Este documento fija cómo trabajan cuatro agentes (D1 a D4) sobre `data-governance` sin conflictos de registro. El andamiaje (D0) ya hizo todo el registro: quien implementa un capítulo o una vista **solo edita archivos que le pertenecen**. Ninguno toca `content/chapters.ts`, `content/stages.ts`, `components/Stage.tsx`, `state/run.ts`, `state/script.ts`, `domain/**` ni `shared/glossary/dg/index.ts`. Si algo de eso parece necesario, se detiene el trabajo y se consulta.

Fuentes: especificación (`docs/data-governance/especificacion.md`) §1 (capítulos), §9–17 (vistas) y A.10 (variantes). Ejemplo completo a imitar: `content/chapters/ch01.ts` y `components/views/EngineView.tsx`. Rutas relativas a `src/simulations/data-governance/` salvo que se indique otra cosa.

## 1. Reparto

| Agente | Vistas | Capítulos | Extra |
|---|---|---|---|
| **D1** | `raci`, `catalog`, `permissions` | 2, 3, 4, 5, 6 | |
| **D2** | `comparator`, `lifecycle`, `grants`, `contract` | 7, 8, 9, 10, 11 | |
| **D3** | `audit`, `impact`, `indicators` | 12, 13, 14, 15 | |
| **D4** | `lab` | 16 | `bench/dg-engine.bench.ts`, `scripts/bench-dg-ui.mjs` |

La vista `engine` y el capítulo 1 son del Incremento C: no se modifican (solo se puede *reutilizar* `EngineView`/`RequestCard`; un capítulo puede ofrecer `engine` en `stages`).

## 2. Archivos que posee cada agente

Para cada vista `<v>` (con `<Nombre>` en PascalCase: `Raci`, `Catalog`, `Permissions`, `Comparator`, `Lifecycle`, `Grants`, `Audit`, `Impact`, `Contract`, `Indicators`, `Lab`) y cada capítulo `NN` (dos cifras) del agente:

| Archivo | Contenido |
|---|---|
| `components/views/<Nombre>View.tsx` | Componente de la vista (hoy un marcador «Vista en preparación»). Ya importa su CSS. |
| `state/models/<v>.ts` | Modelo puro de la vista, sin React, derivado de la ejecución congelada. |
| `styles/views/<v>.css` | Estilos de la vista, todo bajo `.dg`. |
| `content/chapters/chNN.ts` | Módulo del capítulo (hoy `null`). |
| `../../shared/glossary/dg/chNN.ts` | Términos nuevos del capítulo (hoy `[]`). |
| `tests/dg-dK-*.test.ts` | Pruebas unitarias del agente `K` (1 a 4). |
| `e2e/dg-dK.spec.ts` | Prueba E2E del agente `K`. |

Un agente puede crear archivos adicionales con el prefijo de su vista (p. ej. `components/views/raci/Matrix.tsx`, `state/models/raci.helpers.ts`), siempre dentro de su territorio. Los archivos compartidos (`content/chapters/common.ts`, `state/model.ts`, `components/bits.tsx`, `styles/dg.css`, `content/format.ts`, `domain/**`) son de solo lectura para D1–D4. Si falta un token de estilo o un helper, se define dentro del propio archivo del agente.

## 3. Cómo se registra un capítulo

En `content/chapters/chNN.ts` se sustituye `null` por un `ChapterModule`. **Eso es todo**: `CHAPTER_MODULES` filtra los `null`, `CHAPTERS` aparece en el selector, `PENDING_CHAPTERS` deja de listarlo y las preguntas, la guía docente y las claves de elementos se derivan solas.

```ts
import { defineScript, runScript } from '../../state/script';
import { engineModel } from '../../state/model';
import { q, type ChapterModule, type Variant } from './common';

export const CH4_SCRIPT = defineScript({ cases: ['M03', 'M04'], incidents: [4] });   // guion del capítulo

export const CH4_VARIANTS: readonly Variant[] = [
  { id: 'm03', label: 'M03 · …', scenario: 'ch4', request: 'M03', note: 'Qué enseña esta variante que otra no enseña.' },
];

const run = runScript(CH4_SCRIPT);   // una sola ejecución por guion (memoizada)

export const ch04: ChapterModule = {
  script: CH4_SCRIPT,
  chapter: { id: 4, title: 'Clasificación de información', /* objective, guide, intro, variants, stages, terms, … */ },
  guide: { /* guía docente */ },
  questions: [ q('q4-1', 4, /* … */) ],
  elementKeys: { /* claves de elementos de las vistas del capítulo */ },
};
```

Reglas del módulo de capítulo:

- **Guion (`script`)**: `defineScript({ cases, incidents?, extraEvents?, base?, hooks? })`.
  - `cases` son identificadores de la matriz (`MATRIX`, §4.3). Los eventos salen de `MATRIX` y nunca se copian.
  - `incidents` activa incidentes desde el inicio (p. ej. `[4]` en el capítulo 4).
  - `extraEvents` añade eventos propios tras los de los casos (por ejemplo, activar o recuperar un incidente en un instante concreto).
  - `base` es una `Partial<Base>` sobre `DEFAULT_BASE` (otra política, retención…).
  - Declare el guion **una sola vez** como constante exportada: la memoización es por referencia. No ejecute `runScenario` por su cuenta; use `runScript(MI_GUION)` en el módulo o `runFor('chN')` (de `state/run.ts`) en el resto del código.
- **Variantes**: de 3 a 5 por capítulo (A.10), cada una con `note` que justifique lo que enseña. `scenario` es `'chN'` (el número del capítulo) y `request` es una solicitud que ejecuta el guion. Los textos nunca llevan cifras escritas a mano: salen del modelo.
- **Términos**: como máximo 2 en `terms.core`; el resto en `terms.support`. Cada id debe existir en el glosario.
- **Vistas**: `chapter.stages` lista los ids que ofrece el capítulo (de las 12 registradas); la primera es la predeterminada.
- **Limitaciones**: incluya `FICTITIOUS_LIMIT` y `SYNTHETIC_LIMIT` de `common.ts` (y `ENGINE_LIMIT` cuando proceda).
- **Cifras**: toda cifra que aparezca en prosa, preguntas o guía se calcula desde la ejecución (modelo), como hace `ch01.ts`.

## 4. Cómo se registra una vista

Las 12 vistas ya están registradas (`STAGE_REGISTRY` con etiqueta y pista; `STAGE_COMPONENTS` con un componente por vista). Para implementar la suya:

1. Sustituya el cuerpo de `components/views/<Nombre>View.tsx`. Recibe `StageViewProps` (`view`, `hidden`, `locked`, `reducedMotion`). La vista es una **proyección** de la ejecución congelada (`view` / `runFor`): nunca recalcula el motor (I16).
2. Ponga la lógica pura en `state/models/<v>.ts` (sin React, testeable sin DOM) y consúmala desde el componente.
3. Estilos en `styles/views/<v>.css`, bajo `.dg`, con los tokens de estado existentes. El componente ya importa su CSS.
4. Ofrézcala en `chapter.stages` de su capítulo.
5. Accesibilidad (§9–17): color siempre con icono y texto; matrices con flechas y foco visible; `prefers-reduced-motion` (`reducedMotion`); legible a 1280×720 y 1920×1080; axe sin infracciones A/AA.

`comparator` es la **única** superficie con valores originales: se rotula «vista del gobierno del dato» y se oculta bajo el candado. Las demás vistas muestran solo lo redactado (I3: nunca `evidence.population` ni valores originales de columnas protegidas).

## 5. Candado de evaluación, `reveals` y `leaks`

- Cada pregunta declara `evidence` (lo que necesita visible), `reveals` (los elementos que contienen su respuesta) y `leaks` (fragmentos CORTOS de texto que no pueden aparecer en ninguna superficie bajo el candado).
- El constructor `q(...)` añade siempre los elementos de cierre del capítulo (`chapter:conclusion`, `chapter:limitations`) a `reveals`.
- Los componentes consultan `hidden.has('<clave>')` y muestran `<Masked />` (de `components/bits.tsx`) cuando la clave está oculta. Cada elemento de vista que pueda revelar una respuesta tiene su clave, declarada en `elementKeys` del módulo (las claves de los capítulos se combinan en `ELEMENT_KEYS`).
- Bajo el candado se ocultan el resultado, las obligaciones y las razones de las solicitudes preguntadas; la solicitud, la política y los datos siguen visibles.
- Los `leaks` son independientes de la puntuación y de las cifras (lección de q5-2 de Data Lineage): deben ser cortos y específicos de la respuesta. Una prueba por capítulo debe renderizar la vista bajo el candado y comprobar que ningún `leak` aparece en el texto accesible ni visible (véase `tests/dg-c-render.ts` y `tests/dg-c-view.test.ts`).
- Los rótulos de variante bajo el candado son neutros («Variante A»…); el capítulo 16 usa «Caso A», «Caso B»… (`variantNoun`).
- De 3 a 5 preguntas por capítulo, con la marca `{{v:ID}}` para nombrar variantes.

## 6. Glosario

Cada capítulo exporta `DG_C<N>_TERMS: GlossaryTerm[]` desde `src/shared/glossary/dg/chNN.ts` (ya importado por `dg/index.ts`). Un término nuevo lleva `id`, `es`, `en`, `modules: ['data-governance']`, `definition` y `note`. Las definiciones no afirman cumplimiento legal ni seguridad real (las políticas son ficticias). Un id de `terms.core` o `terms.support` que no exista en el glosario hace fallar las pruebas generales.

## 7. Pruebas

| Agente | Unitarias (Vitest) | E2E (Playwright) |
|---|---|---|
| D1 | `tests/dg-d1-*.test.ts` | `e2e/dg-d1.spec.ts` |
| D2 | `tests/dg-d2-*.test.ts` | `e2e/dg-d2.spec.ts` |
| D3 | `tests/dg-d3-*.test.ts` | `e2e/dg-d3.spec.ts` |
| D4 | `tests/dg-d4-*.test.ts` | `e2e/dg-d4.spec.ts` |

- Una prueba nunca depende de que existan exactamente N capítulos: recorra `CHAPTERS`/`CHAPTER_MODULES` o use los ids de su propio capítulo (`CHAPTERS.find((c) => c.id === 4)`).
- `tests/dg-d0-scaffold.test.ts` comprueba el andamiaje (12 vistas con componente, reparto entre `CHAPTERS` y `PENDING_CHAPTERS`, guiones que solo citan casos de `MATRIX`); no se edita.
- Cada capítulo debe cubrir: formato de preguntas, `leaks` bajo el candado, cifras derivadas de la ejecución, I16 (una ejecución por guion), I3 (sin fuga de población) y axe en sus vistas (con `settleAnimations` antes de `analyze()`).
- `tests/links-modules.test.ts` contiene dos relajaciones para módulos con un único capítulo, marcadas `TODO(Incremento D)`. Se eliminan cuando haya varios capítulos: lo hace quien integre (no D1–D4 por separado), al cerrar el incremento.
- Comprobación mínima antes de entregar:
  - `npx tsc --noEmit -p .`
  - `npx vitest run tests/dg- tests/links-modules.test.ts tests/platform.test.ts`
  - `npx playwright test e2e/dg.spec.ts e2e/dg-dK.spec.ts --project=chromium`

D4 añade además `bench/dg-engine.bench.ts` (motor) y `scripts/bench-dg-ui.mjs` (interfaz), según §18.

## 8. Reglas de convivencia

- Sin commits cruzados: cada agente toca únicamente los archivos de la sección 2. Los conflictos de fusión solo pueden ocurrir en archivos compartidos, y esos no se editan.
- No instalar dependencias. No modificar `domain/**` (el motor es del Incremento B y está cerrado por invariantes).
- Si un capítulo necesita un caso de la matriz que no existe, no se inventa: se consulta (la matriz es la fuente de verdad).
- Los textos están en español y siguen el tono de `ch01.ts`: las políticas son ficticias; el simulador no afirma cumplimiento de ninguna norma.
