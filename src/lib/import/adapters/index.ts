import type { Adapter } from '../types';
import { ehubAdapter } from './ehub';
import { cjAdapter } from './cj';
import { affiliateportAdapter } from './affiliateport';
import { affialAdapter } from './affial';
import { dognetAdapter } from './dognet';
import { espolupraceAdapter } from './espoluprace';
import { awinAdapter } from './awin';

/** import_sources.network_id → adapter */
export const ADAPTERS: Record<string, Adapter> = {
  ehub: ehubAdapter,
  cj: cjAdapter,
  affiliateport: affiliateportAdapter,
  affial: affialAdapter,
  dognet: dognetAdapter,
  espoluprace: espolupraceAdapter,
  awin: awinAdapter,
};
