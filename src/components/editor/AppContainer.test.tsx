import { act, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession } from '@/services/sessionService';
import { makeFolderRow } from '@/test/folderRow';
import { renderWithRowboat, setTreeControl } from '@/test/rowboat';
import { AppContainer } from './AppContainer';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});
vi.mock('@/lib/useNavigationHistory', () => ({
  useNavigationHistory: () => ({
    navState: { view: 'session', templateId: 't', sessionId: 's' },
    navigateTo: vi.fn(),
    goBack: vi.fn(),
    replaceState: vi.fn(),
  }),
}));
vi.mock('@/components/session/SessionView', () => ({
  SessionView: ({ template }: { template: { sessions: unknown[] } }) => (
    <p>{template.sessions.length} sessions</p>
  ),
}));

describe('AppContainer session screen', () => {
  beforeEach(() => setTreeControl({ frozen: true }));

  it('shows a session added while the folder tree has not re-rendered', async () => {
    const { graph } = renderWithRowboat(<AppContainer isAuthenticated />, {
      seed: { folder: [makeFolderRow({ id: 't', name: 'List' })] },
    });
    expect(await screen.findByText('0 sessions')).toBeInTheDocument();
    await act(() => createSession(graph, 't'));
    expect(screen.getByText('1 sessions')).toBeInTheDocument();
  });
});
