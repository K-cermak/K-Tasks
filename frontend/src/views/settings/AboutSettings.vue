<script setup lang="ts">
import { ExternalLink } from '@lucide/vue'
import branding from '@branding'
import { useInstanceStore } from '@/stores/instance'

const instance = useInstanceStore()

const links = [
  { key: 'website', href: branding.website },
  { key: 'source', href: branding.repository },
  { key: 'report', href: `${branding.repository}/issues` },
  { key: 'notices', href: '/third-party-notices.txt' },
] as const
</script>

<template>
  <section class="flex flex-col gap-5">
    <h2 class="ui-section-title">{{ $t('settings.about.title') }}</h2>
    <div class="flex flex-col gap-1">
      <p class="font-medium text-ink" data-testid="about-version">
        {{ branding.name }} {{ instance.config?.version }}
      </p>
      <p class="text-muted">{{ $t('settings.about.description') }}</p>
    </div>
    <i18n-t keypath="settings.about.madeBy" tag="p" scope="global">
      <template #author>Karel Čermák</template>
      <template #company>
        <a
          href="https://karlosoft.com"
          target="_blank"
          rel="noopener"
          class="font-medium text-ink underline underline-offset-2"
          >Karlosoft</a
        >
      </template>
    </i18n-t>
    <ul class="flex flex-col gap-2">
      <li v-for="link in links" :key="link.key">
        <a
          :href="link.href"
          target="_blank"
          rel="noopener"
          class="inline-flex items-center gap-1.5 font-medium text-ink underline underline-offset-2"
          :data-testid="`about-${link.key}`"
        >
          {{ $t(`settings.about.${link.key}`) }}
          <ExternalLink :size="14" aria-hidden="true" />
        </a>
      </li>
    </ul>
    <p class="ui-meta">{{ $t('settings.about.inspired') }}</p>
  </section>
</template>
