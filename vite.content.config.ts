import { defineConfig } from 'vite'
import manifest from './public/manifest.json'

export default defineConfig({
  define: {
    __EXTENSION_VERSION__: JSON.stringify(manifest.version)
  },
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: 'src/content/entry.ts',
      name: 'ChatGptConversationGuardContent',
      formats: ['iife'],
      fileName: () => 'content.js'
    }
  }
})
