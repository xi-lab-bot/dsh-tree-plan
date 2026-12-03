// Keep test runs out of the real session snapshot directory.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (!process.env.DSH_TREE_STATE_DIR) {
  process.env.DSH_TREE_STATE_DIR = mkdtempSync(join(tmpdir(), 'tree-test-state-'));
}
