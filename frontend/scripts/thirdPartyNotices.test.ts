import { describe, expect, it } from 'vitest'
import { packageDir } from './thirdPartyNotices'

describe('packageDir', () => {
  it('finds the package of a module nested by pnpm', () => {
    expect(packageDir('/app/node_modules/.pnpm/vue@3.5.0/node_modules/vue/dist/vue.js')).toBe(
      '/app/node_modules/.pnpm/vue@3.5.0/node_modules/vue',
    )
  })

  it('keeps the scope of a scoped package and drops queries and virtual prefixes', () => {
    expect(packageDir('\0/app/node_modules/@tiptap/core/dist/index.js?commonjs-proxy')).toBe(
      '/app/node_modules/@tiptap/core',
    )
  })

  it('leaves the app’s own files out', () => {
    expect(packageDir('/app/src/main.ts')).toBeNull()
    expect(packageDir('/app/node_modules/.pnpm/vue@3.5.0')).toBeNull()
  })
})
