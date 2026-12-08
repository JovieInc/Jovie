import { afterAll } from 'vitest';
import { denyExternalConnections } from './vitest-network';

afterAll(denyExternalConnections());
