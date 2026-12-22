const UNITS = ['B', 'KB', 'MB', 'GB'] as const;
const UNIT_STEP = 1024;

export function formatBytes(sizeBytes: number): string {
  let value = sizeBytes;
  let unitIndex = 0;
  while (value >= UNIT_STEP && unitIndex < UNITS.length - 1) {
    value /= UNIT_STEP;
    unitIndex += 1;
  }
  const hasFraction = unitIndex > 0 && value < 10;
  return `${hasFraction ? value.toFixed(1) : Math.round(value)} ${UNITS[unitIndex]}`;
}
