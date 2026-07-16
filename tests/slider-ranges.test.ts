// @ts-nocheck — partial TS migration: shared/gui remain JS; types tightened incrementally
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getSliderMetadata, listSliderMetadata, isDangerousValue, clampSliderValue,
} from '../branches/shared/tuning/slider-metadata.js';

test('every slider metadata entry exposes min/max/default/safe range inside absolute range', () => {
  for (const meta of listSliderMetadata()) {
    assert.ok(meta.min <= meta.safeMin, `${meta.id}: safeMin inside min`);
    assert.ok(meta.safeMax <= meta.max, `${meta.id}: safeMax inside max`);
    assert.ok(meta.default >= meta.min && meta.default <= meta.max, `${meta.id}: default in range`);
    assert.equal(typeof meta.validate, 'function');
  }
});

test('slider bounds match validate() for swappiness', () => {
  const meta = getSliderMetadata('swappiness');
  assert.ok(meta.validate(meta.min));
  assert.ok(meta.validate(meta.max));
  assert.equal(meta.validate(meta.max + 1), false);
  assert.equal(meta.validate(-1), false);
});

test('isDangerousValue flags outside safe range even when validate passes', () => {
  const meta = getSliderMetadata('swappiness');
  assert.equal(isDangerousValue(meta, 5), true);
  assert.equal(isDangerousValue(meta, 60), false);
});

test('clampSliderValue respects absolute bounds', () => {
  const meta = getSliderMetadata('pageCluster');
  assert.equal(clampSliderValue(meta, 99), meta.max);
  assert.equal(clampSliderValue(meta, -5), meta.min);
});