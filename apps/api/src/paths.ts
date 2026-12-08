import { fileURLToPath } from 'node:url';

/** The app's own SQL, applied after the library's. Same relative spot from `src/` and `dist/`. */
export const APP_MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));
