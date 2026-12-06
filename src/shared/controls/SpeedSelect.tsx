/** Selector de velocidad de reproducción. La velocidad nunca altera la lógica del módulo. */
export function SpeedSelect({ speeds, value, onChange }: { speeds: readonly number[]; value: number; onChange: (speed: number) => void }) {
  if (!speeds.length) return null;
  return (
    <div className="speeds segmented" role="group" aria-label="Velocidad de reproducción">
      {speeds.map((v) => (
        <button key={v} className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => onChange(v)}
          title="La velocidad no altera la lógica ni las métricas simuladas">{v}x</button>
      ))}
    </div>
  );
}
