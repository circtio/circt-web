import assert from 'node:assert/strict';
import test from 'node:test';
import { historicIds } from '../../../app/components/processors/history';
import { startupRunnerId } from '../../../app/components/runner/config/presets';
import { archiveRoute } from '../../../app/components/archive/routes';

test('direct archive links boot only the selected built-in board', () => {
  for (const id of historicIds) {
    const path = '#archive/' + id;
    assert.equal(archiveRoute(path), id);
    assert.equal(startupRunnerId('', '', path), id);
    assert.equal(startupRunnerId('?runner=gameboy', '', path), 'gameboy');
    assert.equal(startupRunnerId('?runner=cpu&demo=glider', '', path), 'cpu');
  }
  assert.equal(startupRunnerId('', '', '#archive'), 'atari2600');
  for (const hash of ['#archive/__proto__','#archive/../pdp1','#archive/psx/hack','#archive/nvdla','#sim/psx','#unknown','']) {
    assert.equal(archiveRoute(hash), undefined, hash);
    assert.equal(startupRunnerId('', 'apple2', hash), 'apple2');
  }
});
