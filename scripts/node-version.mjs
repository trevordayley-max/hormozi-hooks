// The Node versions this project runs on. Vite 8 sets the floor, and package.json "engines" says
// the same thing. No dependencies, so scripts/start.mjs can check before anything is installed.

export const NODE_RANGE = '^20.19.0 || >=22.12.0'
export const NODE_RANGE_WORDS = 'Node 20.19 or newer in the 20 line, or Node 22.12 or newer'

/** True when a Node version string ("22.12.0" or "v22.12.0") is inside NODE_RANGE. */
export function nodeVersionOk(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? ''))
  if (!match) return false
  const major = Number(match[1])
  const minor = Number(match[2])
  if (major === 20) return minor >= 19
  if (major === 22) return minor >= 12
  return major > 22
}

/** "ci" installs exactly what the lockfile lists and leaves it untouched. Without one, "install". */
export function installCommand(hasLockfile) {
  return hasLockfile ? 'ci' : 'install'
}
