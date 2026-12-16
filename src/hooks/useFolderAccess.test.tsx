import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setFolderRoles } from '@/test/rowboat';
import { useFolderAccess } from './useFolderAccess';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});

function Probe({ id }: { id: string | null }) {
  const { write, share } = useFolderAccess(id);
  return <p>{`write=${write} share=${share}`}</p>;
}

describe('useFolderAccess', () => {
  beforeEach(() => setFolderRoles({}));

  it('follows the role of the folder', () => {
    setFolderRoles({ f: { role: 'reader', isOwner: false, lost: false } });
    render(<Probe id="f" />);
    expect(screen.getByText('write=false share=false')).toBeInTheDocument();
  });

  it('allows everything with no folder', () => {
    setFolderRoles({ f: { role: 'reader', isOwner: false, lost: false } });
    render(<Probe id={null} />);
    expect(screen.getByText('write=true share=true')).toBeInTheDocument();
  });
});
