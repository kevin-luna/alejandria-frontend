import { defineConfig } from 'vitest/config';

// La CLI de Angular completa el resto de la configuración (ver "test" en angular.json).
export default defineConfig({
  test: {
    // Angular usa `isolate: false` por defecto: los archivos de test comparten los módulos ya
    // cargados y vi.mock no surte efecto si otro spec importó antes el módulo real, así que
    // los tests fallan de forma intermitente según el orden de ejecución.
    isolate: true,
  },
});
