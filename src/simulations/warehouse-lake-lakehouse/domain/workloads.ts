/**
 * Cargas normativas (D.11, Apéndice A13): W-BI, W-ARCH, W-MIX, W-HYB, W-NONE. Son DATOS (cantidades y restricciones
 * declaradas); el ganador no está escrito aquí como decisión: EMERGE de `evaluateWorkload` (fórmula única de `cost.ts`)
 * con los parámetros por defecto, y cambia si se altera un supuesto declarado. El campo `expected` solo documenta lo que
 * A13 espera y lo comprueba una prueba.
 *
 * Las cantidades son ilustrativas (kB simulados, consultas por mes simulado) y no describen ningún producto.
 */
import type { Workload, WorkloadComponent } from './cost';
import { deepFreeze } from './util';

const comp = (c: Partial<WorkloadComponent> & Pick<WorkloadComponent, 'id' | 'label'>): WorkloadComponent => ({
  storedKB: 0,
  writtenKB: 0,
  queries: 0,
  queryClass: 'selective',
  queryScale: 5,
  peakClients: 1,
  sloMs: null,
  activeHours: 240,
  retainedVersions: 1,
  compactions: 0,
  needsUnstructured: false,
  needsUpdates: false,
  needsTimeTravel: false,
  needsMultiEngine: false,
  ...c,
});

export const WORKLOADS: readonly Workload[] = deepFreeze([
  {
    id: 'W-BI',
    title: 'Tableros SQL repetitivos con alta concurrencia',
    description: 'Dashboards SQL repetitivos sobre una estrella curada; muchos clientes consultan a la vez y esperan respuesta rápida.',
    components: [
      comp({ id: 'estrella', label: 'Estrella curada (fact_ventas y dimensiones)', storedKB: 200_000, writtenKB: 5_000, queries: 400_000, peakClients: 60, sloMs: 1500, retainedVersions: 3 }),
    ],
    flows: [],
    budgetMilli: null,
    expected: 'warehouse',
  },
  {
    id: 'W-ARCH',
    title: 'Archivo de brutos semiestructurados y no estructurados',
    description: 'Archivo grande de datos brutos (JSON, documentos, imágenes sintéticas) de acceso esporádico y sin objetivo de latencia.',
    components: [
      comp({ id: 'archivo', label: 'Archivo de brutos', storedKB: 3_000_000, writtenKB: 100_000, queries: 50, queryClass: 'scan', queryScale: 20, needsUnstructured: true }),
    ],
    flows: [],
    budgetMilli: null,
    expected: 'lake',
  },
  {
    id: 'W-MIX',
    title: 'BI y ML sobre las mismas tablas curadas',
    description: 'BI y entrenamiento de modelos sobre las mismas tablas, con actualizaciones, time travel y varios motores leyendo el mismo almacenamiento.',
    components: [
      comp({ id: 'bi', label: 'Consultas BI sobre las tablas curadas', storedKB: 400_000, writtenKB: 80_000, queries: 150_000, peakClients: 20, sloMs: 4000, retainedVersions: 5, compactions: 4, needsUpdates: true, needsTimeTravel: true, needsMultiEngine: true }),
      comp({ id: 'ml', label: 'Lecturas completas para ML (mismas tablas)', storedKB: 0, queries: 2_000, queryClass: 'scan', queryScale: 5, needsUpdates: true, needsTimeTravel: true, needsMultiEngine: true }),
    ],
    flows: [],
    budgetMilli: null,
    expected: 'lakehouse',
  },
  {
    id: 'W-HYB',
    title: 'Brutos en Lake y capa servida a BI en Warehouse',
    description: 'Archivo bruto grande y no estructurado más una capa servida pequeña y caliente para BI con objetivo de latencia exigente.',
    components: [
      comp({ id: 'brutos', label: 'Brutos (semiestructurados y no estructurados)', storedKB: 2_000_000, writtenKB: 50_000, queries: 200, queryClass: 'scan', needsUnstructured: true }),
      comp({ id: 'servida', label: 'Capa servida a BI', storedKB: 50_000, writtenKB: 5_000, queries: 300_000, peakClients: 100, sloMs: 1200, retainedVersions: 3 }),
    ],
    flows: [{ from: 'brutos', to: 'servida', kb: 20_000 }],
    budgetMilli: null,
    expected: 'hybrid',
  },
  {
    id: 'W-NONE',
    title: 'Latencia subsegundo a concurrencia muy alta con presupuesto mínimo',
    description: 'Restricciones que ningún perfil simulado cumple a la vez: respuesta en menos de un segundo con miles de clientes simultáneos y un tope de gasto mínimo.',
    components: [
      comp({ id: 'extremo', label: 'Consultas de latencia subsegundo', storedKB: 20_000, queries: 500_000, peakClients: 2000, sloMs: 300 }),
    ],
    flows: [],
    budgetMilli: 500_000,
    expected: 'none',
  },
] satisfies Workload[]);

export const workloadById = (id: string): Workload | undefined => WORKLOADS.find((w) => w.id === id);
