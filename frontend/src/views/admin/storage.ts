/** Storage limits are typed in decimal megabytes, as `formatBytes` shows them. */
export const MB = 1_000_000

export function mbText(bytes: number | null): string {
  return bytes === null ? '' : String(Math.round((bytes / MB) * 1000) / 1000)
}
