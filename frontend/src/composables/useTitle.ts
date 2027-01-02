import { toValue, watchEffect, type MaybeRefOrGetter } from 'vue'
import branding from '@branding'

/** Names the browser tab after the screen: "Overview | <app name>". */
export function useTitle(name: MaybeRefOrGetter<string | undefined>): void {
  watchEffect(() => {
    const value = toValue(name)
    document.title = value ? `${value} | ${branding.name}` : branding.name
  })
}
