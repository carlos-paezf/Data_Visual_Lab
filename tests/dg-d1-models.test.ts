/** Incremento D · D1: modelos de las vistas raci, catalog y permissions y glosario de los capítulos 2 a 6. */
import { describe, expect, it } from 'vitest';
import { DG_TERMS } from '../src/shared/glossary/dg';
import { DG_C2_TERMS } from '../src/shared/glossary/dg/ch02';
import { DG_C3_TERMS } from '../src/shared/glossary/dg/ch03';
import { DG_C4_TERMS } from '../src/shared/glossary/dg/ch04';
import { DG_C5_TERMS } from '../src/shared/glossary/dg/ch05';
import { DG_C6_TERMS } from '../src/shared/glossary/dg/ch06';
import { runFor } from '../src/simulations/data-governance/state/run';
import { PURPOSE_GATE, fichaModel, gateApplies, latticeModel } from '../src/simulations/data-governance/state/models/catalog';
import { RACI_ACTIVITIES, RACI_ROLES, matrixConflicts, raciModel } from '../src/simulations/data-governance/state/models/raci';
import { cellOf, permissionsModel, policyReading } from '../src/simulations/data-governance/state/models/permissions';

describe('raci', () => {
  it('la matriz es válida: un solo Aprobador y algún Responsable por actividad, y sin roles que aprueben y apliquen', () => {
    expect(RACI_ROLES.length).toBeGreaterThanOrEqual(4);
    for (const a of RACI_ACTIVITIES) {
      const cells = Object.values(a.cells);
      expect(cells.filter((c) => c === 'A' || c === 'AR').length, a.id).toBe(1);
      expect(cells.some((c) => c === 'R' || c === 'AR'), a.id).toBe(true);
    }
    expect(matrixConflicts()).toEqual([]);
  });

  it('M08 rompe la separación de funciones, M27 no la rompe pero aprueba quien no es Owner y G1 cumple ambas', () => {
    const run = runFor('ch2');
    const m08 = raciModel(run, 'M08').checks!;
    const m27 = raciModel(run, 'M27').checks!;
    const g1 = raciModel(run, 'approve-G1').checks!;
    expect(m08.separated).toBe(false);
    expect(m27.separated).toBe(true);
    expect(m27.authorized).toBe(false);
    expect(g1.separated && g1.authorized).toBe(true);
  });
});

describe('catalog', () => {
  it('M22 oculta todas las estadísticas, M22b muestra algunas y M23 ya no delata un grupo menor que el umbral (A.18, R1-5)', () => {
    const run = runFor('ch3');
    expect(fichaModel(run, 'M22')!.columns.every((c) => c.stats === null)).toBe(true);
    expect(fichaModel(run, 'M22b')!.columns.some((c) => c.stats)).toBe(true);
    // Las estadísticas de un activo agregado solo usan grupos con al menos k titulares: el catálogo de Gold ya no delata un grupo pequeño.
    const m23 = fichaModel(run, 'M23')!;
    expect(m23.columns.some((c) => c.stats)).toBe(true);
    expect(m23.reveals.some((r) => r.text.includes('menor que el umbral'))).toBe(false);
    // El texto es honesto: dice que las estadísticas usan solo grupos de k o más y el mínimo mostrado nunca es menor que k.
    const counts = m23.columns.filter((c) => c.id.startsWith('n_') && c.stats);
    for (const c of counts) expect(c.stats!.minValue === null || c.stats!.minValue >= 3).toBe(true);
    expect(m23.reveals.some((r) => r.text.includes('alcanzan el umbral'))).toBe(counts.length > 0);
  });

  it('PURPOSE_GATE es coherente con el motor: M03 se deniega por D-FINALIDAD antes de la deriva y ya no después', () => {
    const run = runFor('ch4');
    const code = (id: string) => run.requests[id].decision.reasons.map((r) => r.ruleId ?? r.code).join(',');
    expect(code('M03')).toContain('D-FINALIDAD');
    expect(code('M03-reclasificado')).not.toContain('D-FINALIDAD');
    expect(gateApplies('confidencial')).toBe(true);
    expect(gateApplies('interno')).toBe(false);
    expect(PURPOSE_GATE).toBe('confidencial');
    const lat = latticeModel(run, 'silver.clientes');
    expect(lat.drift.length).toBeGreaterThan(0);
    expect(lat.rows.find((r) => r.column === 'correo')!.drifted).toBe(true);
  });
});

describe('permissions', () => {
  it('dos sujetos con el mismo rol aparecen como rol compartido y la política v2 cambia reglas respecto de v1', () => {
    const run = runFor('ch6');
    const pm = permissionsModel(run);
    expect(pm.sharedRoles.some((s) => s.subjects.includes('U-ANA') && s.subjects.includes('U-ANX'))).toBe(true);
    expect(cellOf(pm, 'U-ANA', pm.columns[0].key) !== undefined || pm.cells.length > 0).toBe(true);
    expect(policyReading(run, 'v2').changes.length).toBeGreaterThan(0);
  });
});

describe('glosario', () => {
  it('cada capítulo aporta términos con definición, nota y módulo, y los ids son únicos', () => {
    const own = [...DG_C2_TERMS, ...DG_C3_TERMS, ...DG_C4_TERMS, ...DG_C5_TERMS, ...DG_C6_TERMS];
    expect(own.length).toBeGreaterThanOrEqual(7);
    for (const t of own) {
      expect(t.definition.length, t.id).toBeGreaterThan(30);
      expect(t.modules).toContain('data-governance');
      expect(DG_TERMS.filter((x) => x.id === t.id || x.en === t.en)).toHaveLength(1);
      expect(`${t.definition} ${t.note}`).not.toMatch(/\b(cumple con|certifica|garantiza (el )?cumplimiento)\b/i);
    }
  });
});

