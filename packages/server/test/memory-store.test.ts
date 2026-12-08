import { MemoryStore } from '../src/memory-store';
import { storeContract } from './store-contract';

storeContract('MemoryStore', () => new MemoryStore());
