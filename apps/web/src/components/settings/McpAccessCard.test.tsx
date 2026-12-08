// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { McpToken } from '@/lib/types';

// Mutable hook state driven per-test.
const state: {
  tokens: McpToken[];
  isLoading: boolean;
  isError: boolean;
  createResult: { token: string };
} = {
  tokens: [],
  isLoading: false,
  isError: false,
  createResult: { token: 'pt_mcp_deadbeefdeadbeefdeadbeefdeadbeef' },
};

const createMutate = vi.fn(async () => state.createResult);
const revokeMutate = vi.fn();

vi.mock('@/hooks/useMcpTokens', () => ({
  useMcpTokens: () => ({
    data: state.tokens,
    isLoading: state.isLoading,
    isError: state.isError,
    refetch: vi.fn(),
  }),
  useCreateMcpToken: () => ({ mutateAsync: createMutate, isPending: false, isError: false }),
  useRevokeMcpToken: () => ({ mutate: revokeMutate, isPending: false }),
}));

import { McpAccessCard } from './McpAccessCard';

const TOKEN: McpToken = {
  id: 't1',
  owner: { id: 'u2', name: 'Someone Else', username: 'someone' },
  isMine: false,
  label: 'Cursor laptop',
  scopes: ['tasks:read', 'bugs:read'],
  allowWrite: false,
  lastUsedAt: null,
  expiresAt: null,
  revokedAt: null,
  createdAt: '2026-09-01T00:00:00.000Z',
};

beforeEach(() => {
  state.tokens = [];
  state.isLoading = false;
  state.isError = false;
  createMutate.mockClear();
  revokeMutate.mockClear();
  // clipboard for copy actions
  Object.assign(navigator, { clipboard: { writeText: vi.fn() } });
});

describe('McpAccessCard [req-7]', () => {
  it('shows the connect URL and a Create button for managers', () => {
    render(<McpAccessCard projectId="p1" canManage />);
    expect(screen.getByDisplayValue(`${window.location.origin}/api/mcp`)).toBeTruthy();
    expect(screen.getByText('+ Create token')).toBeTruthy();
  });

  it("member: can create, cannot revoke someone else's token", () => {
    state.tokens = [TOKEN];
    render(<McpAccessCard projectId="p1" canManage={false} />);
    expect(screen.getByText('+ Create token')).toBeTruthy();
    expect(screen.queryByText('Revoke')).toBeNull();
    expect(screen.getByDisplayValue(`${window.location.origin}/api/mcp`)).toBeTruthy();
    expect(screen.getByText('Cursor laptop')).toBeTruthy();
  });

  it('revoked token shows a revoked badge and no Revoke action', () => {
    state.tokens = [{ ...TOKEN, revokedAt: '2026-09-09T00:00:00.000Z' }];
    render(<McpAccessCard projectId="p1" canManage />);
    expect(screen.getByText('revoked')).toBeTruthy();
    expect(screen.queryByText('Revoke')).toBeNull();
  });

  it('create flow shows the secret once with a never-shown-again warning', async () => {
    render(<McpAccessCard projectId="p1" canManage />);
    fireEvent.click(screen.getByText('+ Create token'));

    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'My token' } });
    fireEvent.click(screen.getByText('Create'));

    // secret view appears
    expect(await screen.findByText(state.createResult.token)).toBeTruthy();
    expect(screen.getByText(/never be shown again/i)).toBeTruthy();
    expect(createMutate).toHaveBeenCalledOnce();
  });

  it('checking consent sends allowWrite:true [req-4]', async () => {
    render(<McpAccessCard projectId="p1" canManage />);
    fireEvent.click(screen.getByText('+ Create token'));

    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Agent' } });
    fireEvent.click(screen.getByLabelText(/allow this agent to write data as me/i));
    fireEvent.click(screen.getByText('Create'));

    await screen.findByText(state.createResult.token);
    expect(createMutate).toHaveBeenCalledWith(expect.objectContaining({ allowWrite: true }));
  });

  it('write scope selected with consent off renders the advisory warning [req-4]', () => {
    render(<McpAccessCard projectId="p1" canManage />);
    fireEvent.click(screen.getByText('+ Create token'));

    // no warning by default (default scopes are read-only)
    expect(screen.queryByText(/write calls will be rejected/i)).toBeNull();

    // tick a write scope while consent stays off
    fireEvent.click(screen.getByLabelText('tasks:write'));
    expect(screen.getByText(/write calls will be rejected/i)).toBeTruthy();
  });

  it('member can revoke their own token', () => {
    state.tokens = [{ ...TOKEN, isMine: true, owner: { id: 'u1', name: 'Me', username: 'me' } }];
    render(<McpAccessCard projectId="p1" canManage={false} />);
    expect(screen.getByText('Revoke')).toBeTruthy();
  });

  it("manager sees the owner of someone else's token", () => {
    state.tokens = [TOKEN];
    render(<McpAccessCard projectId="p1" canManage />);
    expect(screen.getByText(/Someone Else/)).toBeTruthy();
  });

  it("scopes the viewer's role does not grant are disabled", () => {
    render(<McpAccessCard projectId="p1" canManage={false} isScopeAllowed={(s) => s !== 'bugs:create'} />);
    fireEvent.click(screen.getByText('+ Create token'));
    expect((screen.getByLabelText('bugs:create') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('bugs:read') as HTMLButtonElement).disabled).toBe(false);
  });
});
