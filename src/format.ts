export function formatUsd(value: number, signed = false): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value < 0) return `-$${formatted}`;
  if (signed && value > 0) return `+$${formatted}`;
  return `$${formatted}`;
}

export function formatPrice(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 2 : abs >= 10 ? 3 : abs >= 1 ? 4 : 6;
  return value.toLocaleString('en-US', {
    minimumFractionDigits: Math.min(2, digits),
    maximumFractionDigits: digits,
  });
}

export function formatCompactUsd(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toFixed(2);
}

export function formatPct(value: number, signed = false): string {
  const prefix = signed && value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(2)}%`;
}

export function renderTable(
  headers: string[],
  rows: string[][],
  rightAlign: boolean[] = [],
): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)),
  );
  const formatRow = (cols: string[]) =>
    cols
      .map((cell, i) => {
        const w = widths[i] ?? cell.length;
        return rightAlign[i] ? cell.padStart(w) : cell.padEnd(w);
      })
      .join('  ');

  const lines = [
    formatRow(headers),
    widths.map((w) => '-'.repeat(w)).join('  '),
    ...rows.map((r) => formatRow(r)),
  ];
  return lines.join('\n');
}
