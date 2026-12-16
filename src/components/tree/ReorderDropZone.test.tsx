import { DndContext } from '@dnd-kit/core';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReorderDropZone } from './ReorderDropZone';

const strip = (isDragging: boolean, keepSpace?: boolean) => (
  <DndContext>
    <ReorderDropZone id="strip" isDragging={isDragging} keepSpace={keepSpace} />
  </DndContext>
);
const height = (root: HTMLElement) => root.querySelector('.h-1') !== null;

describe('ReorderDropZone', () => {
  it('takes the same room before and during a drag when it keeps its space', () => {
    const { container, rerender } = render(strip(false, true));
    expect(height(container)).toBe(true);
    rerender(strip(true, true));
    expect(height(container)).toBe(true);
  });

  it('takes no room before a drag otherwise', () => {
    const { container } = render(strip(false));
    expect(height(container)).toBe(false);
  });
});
