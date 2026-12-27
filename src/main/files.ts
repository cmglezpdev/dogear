import nodePath from 'node:path'

// `relative` answers an absolute path when the two folders are on different Windows drives.
export function isInside(folder: string, parent: string, path = nodePath): boolean {
  const route = path.relative(parent, folder)

  return !path.isAbsolute(route) && route.split(path.sep)[0] !== '..'
}
