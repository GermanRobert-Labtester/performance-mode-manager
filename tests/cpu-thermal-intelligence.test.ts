// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectFrequencyThrottle,
  recommendGovernor,
  recommendEpp,
  buildThermalHeadroom,
  appendThermalSample,
  parseSensorsText,
  buildThermalSparkline,
} from '../branches/shared/monitoring/cpu-thermal-intelligence.js';

test('detectFrequencyThrottle flags capped frequency under load', () => {
  const result = detectFrequencyThrottle({
    curFreqKhz: 1700000,
    maxFreqKhz: 4200000,
    cpuPercent: 80,
  });
  assert.equal(result.throttling, true);
  assert.equal(result.reason, 'cpu-frequency-capped-under-load');
});

test('recommendGovernor picks powersave on battery', () => {
  const rec = recommendGovernor({ onAc: false, profileKey: 'balanced' });
  assert.equal(rec.governor, 'powersave');
});

test('recommendEpp maps performance profile to performance EPP', () => {
  const rec = recommendEpp({ onAc: true, profileKey: 'performance' });
  assert.equal(rec.value, 'performance');
});

test('buildThermalHeadroom warns when close to trip point', () => {
  const headroom = buildThermalHeadroom({ tempC: 88, tripC: 95 });
  assert.equal(headroom.level, 'warning');
  assert.ok(headroom.headroomC < 15);
});

test('parseSensorsText extracts lm_sensors readings', () => {
  const readings = parseSensorsText('k10temp-pci-00c3\nTctl:         +72.0°C\n');
  assert.equal(readings.length, 1);
  assert.equal(readings[0].tempC, 72);
});

test('appendThermalSample and sparkline retain recent history', () => {
  const history = appendThermalSample([], { timestamp: 1, tempC: 60 });
  const spark = buildThermalSparkline(appendThermalSample(history, { timestamp: 2, tempC: 70 }));
  assert.equal(spark.points.length, 2);
});