import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Vitest globals are off, so testing-library cannot register its own cleanup.
afterEach(() => cleanup());
