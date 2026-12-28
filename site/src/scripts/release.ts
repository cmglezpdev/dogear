import { windowsInstaller } from '@/site'

const endpoint = 'https://api.github.com/repos/cmglezpdev/dogear/releases/latest'

// The page is built with the version in package.json, which changes before its release is out and
// stays old until the next deploy. GitHub knows the one the install command and the installer
// download.
export async function startRelease(): Promise<void> {
  const version = await latestVersion()

  if (!version) return

  for (const element of document.querySelectorAll('[data-release-version]'))
    element.textContent = version

  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-windows-download]'))
    link.href = windowsInstaller(version)
}

async function latestVersion(): Promise<string | null> {
  try {
    const response = await fetch(endpoint, { headers: { Accept: 'application/vnd.github+json' } })

    if (!response.ok) return null

    const release: unknown = await response.json()

    if (typeof release !== 'object' || release === null || !('tag_name' in release)) return null

    return /^v?(\d+\.\d+\.\d+.*)$/.exec(String(release.tag_name))?.[1] ?? null
  } catch {
    return null
  }
}
