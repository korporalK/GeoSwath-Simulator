export function formatNumber(value: number, digits = 1) {
  if (!Number.isFinite(value)) return '—'
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value)
}

export function formatCompact(value: number, digits = 1) {
  if (!Number.isFinite(value)) return '—'
  return new Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: digits,
  }).format(value)
}

export function formatDuration(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return 'not found'
  if (seconds <= 1) return 'continuous'

  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)

  if (days > 0) return `${days} d ${hours} h`
  if (hours > 0) return `${hours} h ${minutes} m`
  return `${minutes} m`
}

export function formatDateFromEpoch(epochIso: string, elapsedSeconds: number) {
  return new Date(new Date(epochIso).getTime() + elapsedSeconds * 1000).toISOString().replace('T', ' ').slice(0, 19)
}
