import { act, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession, getSessions } from '@/services/sessionService';
import { makeFolderRow } from '@/test/folderRow';
import { renderWithRowboat, setFolderRoles, setTreeControl } from '@/test/rowboat';
import { AppContainer } from './AppContainer';

vi.mock('@/rowboat', async () => {
  const { rowboatMock } = await import('@/test/rowboat');
  return rowboatMock();
});
vi.mock('@/lib/dialog-context', () => ({
  useDialog: () => ({ showConfirm: vi.fn(), showAlert: vi.fn() }),
}));
// Slow enough that a second effect run or tap starts while the first creation is under way.
const CREATE_MS = vi.hoisted(() => 20);
vi.mock('@/services/sessionService', async (original) => {
  const real = await original<typeof import('@/services/sessionService')>();
  return {
    ...real,
    createSession: async (...args: Parameters<typeof real.createSession>) => {
      await new Promise((resolve) => setTimeout(resolve, CREATE_MS));
      return real.createSession(...args);
    },
  };
});
vi.mock('@/components/session/SessionView', () => ({
  SessionView: ({ sessionId }: { sessionId: string }) => <p>session {sessionId}</p>,
}));

const app = () => (
  <StrictMode>
    <AppContainer isAuthenticated />
  </StrictMode>
);
const role = (name: 'reader' | 'writer') =>
  setFolderRoles({ list: { role: name, isOwner: false, lost: false } });

/** Waits until a creation started by now would have added its session. */
const afterAnyCreate = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, CREATE_MS * 5)));

/** Opens a list with no session while the person's role in it is unknown. */
async function tapEarly() {
  const view = renderWithRowboat(app(), {
    seed: { folder: [makeFolderRow({ id: 'list', name: 'Groceries' })] },
  });
  await userEvent.setup().click(screen.getByText('Groceries'));
  await screen.findByText('No items in this list yet.');
  const sessions = () => getSessions(view.graph, 'list');
  return { ...view, sessions };
}

describe('a list opened before the role is known', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    setTreeControl({});
    setFolderRoles({});
  });

  it('creates no session and does not say that the list is read-only', async () => {
    const { sessions } = await tapEarly();
    expect(sessions()).toEqual([]);
    expect(screen.queryByText(/read-only/i)).not.toBeInTheDocument();
    expect(screen.getByText(/access to this list isn't known yet/i)).toBeInTheDocument();
  });

  it('opens one new session when the person turns out to be a writer', async () => {
    const { sessions, rerender } = await tapEarly();
    role('writer');
    rerender(app());
    rerender(app());
    expect(await screen.findByText(/^session /)).toBeInTheDocument();
    expect(sessions()).toHaveLength(1);
    expect(screen.getByText(`session ${sessions()[0].id}`)).toBeInTheDocument();
  });

  it('opens a session that arrived meanwhile and creates none', async () => {
    const { graph, sessions, rerender } = await tapEarly();
    const arrived = await createSession(graph, 'list');
    role('writer');
    rerender(app());
    expect(await screen.findByText(`session ${arrived}`)).toBeInTheDocument();
    expect(sessions()).toHaveLength(1);
  });

  it('says the list is read-only and creates nothing when the person is a reader', async () => {
    const { sessions, rerender } = await tapEarly();
    role('reader');
    rerender(app());
    expect(await screen.findByText(/read-only/i)).toBeInTheDocument();
    await afterAnyCreate();
    expect(sessions()).toEqual([]);
  });

  it('creates nothing when the role arrives after the person has left the list', async () => {
    const { sessions, rerender } = await tapEarly();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toBe(''));
    role('writer');
    rerender(app());
    await afterAnyCreate();
    expect(sessions()).toEqual([]);
  });

  it('creates one session for a double tap by a writer', async () => {
    role('writer');
    const { graph } = renderWithRowboat(app(), {
      seed: { folder: [makeFolderRow({ id: 'list', name: 'Groceries' })] },
    });
    await userEvent.setup().dblClick(screen.getByText('Groceries'));
    expect(await screen.findByText(/^session /)).toBeInTheDocument();
    expect(getSessions(graph, 'list')).toHaveLength(1);
  });
});
