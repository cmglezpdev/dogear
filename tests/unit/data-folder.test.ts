import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dataFolder } from '@main/dataFolder'

describe('dataFolder', () => {
  it('uses DOGEAR_USER_DATA whether or not the app is packaged', () => {
    expect(dataFolder({ DOGEAR_USER_DATA: '/tmp/test' }, false, '/work/dogear')).toBe('/tmp/test')
    expect(dataFolder({ DOGEAR_USER_DATA: '/tmp/test' }, true, '/work/dogear')).toBe('/tmp/test')
  })

  it('leaves a packaged app on the default folder', () => {
    expect(dataFolder({}, true, '/work/dogear')).toBeUndefined()
  })

  it('gives an unpackaged run its own folder in the checkout', () => {
    expect(dataFolder({}, false, '/work/dogear')).toBe(join('/work/dogear', '.dogear-dev'))

    expect(dataFolder({ DOGEAR_USER_DATA: '' }, false, '/work/other')).toBe(
      join('/work/other', '.dogear-dev'),
    )
  })
})
