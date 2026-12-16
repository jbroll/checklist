import { compileSchema } from '@jbroll/rowboat-schema';
import { describe, expect, it } from 'vitest';
import { Folder, schema } from './schema';

describe('folder table', () => {
  it('is a tree on parent_id', () => {
    expect(compileSchema(schema).relations.trees.folder).toEqual({ parentKey: 'parent_id' });
  });

  it('gives each row its own group in the tree', () => {
    const folder = compileSchema(schema).manifest.find((t) => t.name === 'folder');
    const scope = folder?.columns.find((c) => c.name === 'owner_group_id');
    expect(scope?.tree).toBe('parent_id');
  });

  it('orders siblings by sort_key and has no sharing_mode', () => {
    expect(Folder.shape).toHaveProperty('sort_key');
    expect(Folder.shape).not.toHaveProperty('sharing_mode');
  });
});
