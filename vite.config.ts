import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// base relativa: funciona tanto en https://<usuario>.github.io/<repo>/ como en local.
// Varias páginas: la app + las páginas legales que exige Google para publicar el login.
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        privacidad: resolve(import.meta.dirname, 'privacidad.html'),
        terminos: resolve(import.meta.dirname, 'terminos.html'),
      },
    },
  },
});
