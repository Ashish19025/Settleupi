import type { Payee } from '@settleupi/core';
import { UpiCollect } from '../src/collect';
import type { UpiStore } from '../src/store';
import { MemoryStore } from '../src/memory-store';

export const PAYEE: Payee = { vpa: 'asha.stores@okaxis', name: 'Asha Stores' };

/** A clock tests can move forward. */
export function fakeClock(start = '2026-03-01T10:00:00.000Z') {
  let current = new Date(start);
  return {
    now: () => new Date(current),
    advance(minutes: number) {
      current = new Date(current.getTime() + minutes * 60_000);
    },
  };
}

export function makeCollect(store: UpiStore = new MemoryStore(), clock = fakeClock()) {
  const collect = new UpiCollect({ store, payee: PAYEE, now: clock.now });
  return { collect, store, clock };
}

let utrCounter = 0;
/** A valid, unique, non-repeating 12-digit UTR. */
export function nextUtr(): string {
  utrCounter += 1;
  return String(412_345_000_000 + utrCounter);
}
