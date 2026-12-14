const buildDate = new Date(__BUILD_DATE__).toLocaleDateString('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

export const versionLine = (version: string): string => `Version ${version} · ${buildDate}`
