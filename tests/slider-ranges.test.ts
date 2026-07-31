import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getSliderMetadata, listSliderMetadata, isDangerousValue, clampSliderValue,
} from '../branches/shared/tuning/slider-metadata.js';

test('every slider metadata entry exposes min/max/default/safe range inside absolute range', () => {
  const metadata = listSliderMetadata();
  assert.equal(metadata.length, 5, 'metadata must not silently omit declared sliders');
  for (const meta of metadata) {
    assert.ok(meta.min <= meta.safeMin, `${meta.id}: safeMin inside min`);
    assert.ok(meta.safeMax <= meta.max, `${meta.id}: safeMax inside max`);
    assert.ok(meta.default >= meta.min && meta.default <= meta.max, `${meta.id}: default in range`);
    assert.equal(typeof meta.validate, 'function');
  }
});

test('slider bounds match validate() for swappiness', () => {
  const meta = getSliderMetadata('swappiness');
  assert.ok(meta);
  assert.ok(meta.validate(meta.min));
  assert.ok(meta.validate(meta.max));
  assert.equal(meta.validate(meta.max + 1), false);
  assert.equal(meta.validate(-1), false);
});

test('isDangerousValue flags outside safe range even when validate passes', () => {
  const meta = getSliderMetadata('swappiness');
  assert.ok(meta);
  assert.equal(isDangerousValue(meta, 5), true);
  assert.equal(isDangerousValue(meta, 60), false);
});

test('clampSliderValue respects absolute bounds', () => {
  const meta = getSliderMetadata('pageCluster');
  assert.ok(meta);
  assert.equal(clampSliderValue(meta, 99), meta.max);
  assert.equal(clampSliderValue(meta, -5), meta.min);
});

test('paired and preview-only sliders expose truthful validation sources', () => {
  const background = getSliderMetadata('vmDirtyBackgroundRatio');
  const gpu = getSliderMetadata('gpuPowerPercent');
  assert.ok(background);
  assert.ok(gpu);
  assert.equal(background.validationSource, 'companion-setting');
  assert.equal(gpu.validationSource, 'preview-only');
  assert.equal(background.validate(100), true);
  assert.equal(background.validate(101), false);
  assert.equal(gpu.validate(50), true);
  assert.equal(gpu.validate(50.5), false);
});

test('dirty-ratio slider validates its advertised low bound with a compatible companion', () => {
  const ratio = getSliderMetadata('vmDirtyRatio');
  assert.ok(ratio);
  assert.equal(ratio.validate(ratio.min), true);
});
