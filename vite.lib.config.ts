import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

export default defineConfig({
  plugins: [
    dts({
      tsconfigPath: './tsconfig.build.json',
      insertTypesEntry: true,
    }),
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    lib: {
      entry: 'src/index.ts',
      name: 'RalkoPlayer',
      formats: ['es', 'cjs'],
      fileName: (format) => (format === 'es' ? 'ralko-player.js' : 'ralko-player.cjs'),
    },
    rollupOptions: {
      external: ['tone'],
    },
  },
})
