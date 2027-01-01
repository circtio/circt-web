import assert from 'node:assert/strict';
import test from 'node:test';
import { blocksFor, describeBlock, knownRunner, linkedDemo, viewLink } from '../../../app/components/overview/lib/catalog';
import { experiments, processorIds, variantIndex } from '../../../app/components/processors/experiments';

test('NVDLA opens on MNIST and still accepts shared filter links', () => {
  assert.equal(knownRunner('nvdla'), 'nvdla');
  assert.equal(linkedDemo('?demo=mnist', 'nvdla')?.runner, 'nvdla');
  assert.equal(linkedDemo('?demo=filters', 'nvdla')?.runner, 'nvdla');
  assert.equal(variantIndex('nvdla', new URLSearchParams('runner=nvdla&variant=identity')), 0);
  assert.equal(variantIndex('nvdla', new URLSearchParams('runner=nvdla&demo=filters')), 1);
  assert.equal(variantIndex('nvdla', new URLSearchParams('runner=nvdla')), 10);
  assert.equal(variantIndex('nvdla', new URLSearchParams('runner=nvdla&demo=mnist&variant=3')), 6);
  assert.equal(variantIndex('nvdla', new URLSearchParams('runner=nvdla&demo=mnist&variant=edges')), 10);
  assert.equal(variantIndex('nvdla', new URLSearchParams('runner=nvdla&demo=filters&variant=3')), 1);
  assert.equal(variantIndex('nvdla', new URLSearchParams('runner=nvdla&variant=sharpen')), 2);
});

test('the gallery and copied links preserve the chosen built-in experiment', () => {
  for (const id of processorIds) {
    const runner = knownRunner(id);
    assert.equal(runner, id as string);
    const experiment = experiments[id];
    const demo = linkedDemo('?demo=' + experiment.demo, id);
    assert.equal(demo?.runner, id as string);
    assert.ok(blocksFor(runner).memory);
    assert.doesNotMatch(describeBlock(runner, 'input')!, /keyboard|type a key/i);
    assert.equal(variantIndex(id, new URLSearchParams('runner=' + id + '&variant=../rom.bin')), experiment.default);
    for (const [index, variant] of experiment.variants.entries()) {
      const target = id === 'nvdla' && index < 3 ? 'filters' : experiment.demo;
      const link = viewLink('https://test.invalid/sim/?runner=' + id + '&variant=' + variant.id,
        runner, 'ioTab', 'normal', { demo: target });
      const url = new URL(link);
      assert.equal(variantIndex(id, url.searchParams), index);
      assert.equal(url.searchParams.get('demo'), target);
    }
  }
  const bad = viewLink('https://test.invalid/?runner=boom&variant=bad', knownRunner('boom'), 'ioTab', 'normal');
  assert.equal(new URL(bad).searchParams.has('variant'), false);
});
