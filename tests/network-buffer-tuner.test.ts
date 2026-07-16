// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import test from 'node:test'; import assert from 'node:assert/strict'; import { calculateNetworkBuffers } from '../branches/shared/monitoring/network-buffer-tuner.js';
test('network buffer tuner calculates bounded BDP windows', () => { const r = calculateNetworkBuffers({ bandwidthMbps: 1000, rttMs: 1 }); assert.equal(r.bdpBytes, 125000); assert.equal(r.recommendedBytes, 262144); });
