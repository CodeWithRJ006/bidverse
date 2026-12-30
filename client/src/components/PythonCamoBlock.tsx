import type { Character } from '@bidverse/shared';

interface PythonCamoBlockProps {
  character: Character;
  compact?: boolean;
}

export function PythonCamoBlock({ character, compact = false }: PythonCamoBlockProps) {
  const safeVar = character.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 22) || 'entity_node';

  const lines = compact
    ? [
        `# module: ${safeVar}.py`,
        `class Node_${character.tier}:`,
        `  weight = ${character.rating}.0`,
        `  floor = ${character.basePrice}`,
      ]
    : [
        `from dataclasses import dataclass`,
        ``,
        `@dataclass(frozen=True)`,
        `class ${safeVar.replace(/(^|_)([a-z])/g, (_, __, c: string) => c.toUpperCase())}:`,
        `    tier: str = "${character.tier}"`,
        `    score: float = ${character.rating}.0  # OVR`,
        `    base_cr: int = ${character.basePrice}`,
        `    def evaluate(self, ctx) -> float:`,
        `        return (self.score * 1.25) - ctx.reserve`,
      ];

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-xl border border-[#30363d] bg-[#0d1117] font-mono text-left select-none ${
        compact ? 'w-36 p-2 text-[9px] leading-tight' : 'w-56 sm:w-64 p-2.5 text-[10px] leading-snug'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between border-b border-[#21262d] pb-1 text-[9px] text-slate-400">
        <span className="truncate">🐍 {safeVar}.py</span>
        <span className="text-emerald-400">UTF-8</span>
      </div>
      <div className="space-y-0.5 overflow-hidden">
        {lines.map((line, i) => (
          <div key={i} className="flex gap-2 whitespace-nowrap">
            <span className="w-3 shrink-0 text-right text-slate-600">{i + 1}</span>
            <span
              className={
                line.startsWith('#') || line.includes('# OVR')
                  ? 'text-slate-400'
                  : line.startsWith('from ') || line.startsWith('class ') || line.includes('def ')
                    ? 'text-sky-400'
                    : line.startsWith('@')
                      ? 'text-amber-300'
                      : 'text-emerald-300'
              }
            >
              {line || ' '}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
