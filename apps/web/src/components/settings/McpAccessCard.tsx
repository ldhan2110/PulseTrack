import { useState } from 'react';
import { Plug, Copy, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { useMcpTokens, useCreateMcpToken, useRevokeMcpToken } from '@/hooks/useMcpTokens';
import type { McpToken } from '@/lib/types';

const SCOPES = [
  'tasks:read',
  'bugs:read',
  'bugs:create',
  'bugs:write',
  'bugs:attach',
  'tasks:write',
  'tasks:logtime',
  'tasks:attach',
  'testcases:read',
  'testcases:write',
  'testexec:read',
  'testexec:write',
] as const;

// Scopes gated behind write consent — mirrors WRITE_SCOPES in the API's mcp-server.service.ts.
const WRITE_SCOPES = ['tasks:write', 'tasks:logtime', 'tasks:attach', 'bugs:create', 'bugs:write', 'bugs:attach', 'testcases:write', 'testexec:write'];

interface McpAccessCardProps {
  projectId: string;
  // Managers see and revoke everyone's tokens; members only their own.
  canManage: boolean;
  // Whether the viewer's role grants a scope. Disallowed scopes are greyed out.
  isScopeAllowed?: (scope: string) => boolean;
}

const DEFAULT_SCOPES = ['tasks:read', 'bugs:read'];

function copy(text: string) {
  void navigator.clipboard.writeText(text);
  toast.success('Copied to clipboard');
}

function tokenSubtitle(t: McpToken): string {
  if (t.revokedAt) return `Revoked ${new Date(t.revokedAt).toLocaleDateString()}`;
  const used = t.lastUsedAt ? `Last used ${new Date(t.lastUsedAt).toLocaleDateString()}` : 'Never used';
  const exp = t.expiresAt ? `expires ${new Date(t.expiresAt).toLocaleDateString()}` : 'no expiry';
  return `${used} · ${exp}`;
}

export function McpAccessCard({ projectId, canManage, isScopeAllowed = () => true }: McpAccessCardProps) {
  const { data: allTokens, isLoading, isError, refetch } = useMcpTokens(projectId);
  const tokens = allTokens?.filter((t) => !t.revokedAt);
  const createToken = useCreateMcpToken(projectId);
  const revokeToken = useRevokeMcpToken(projectId);

  // External agents hit the API directly. VITE_API_URL is the absolute API base
  // (ends in /api); fall back to same-origin /api. The route is /api/mcp (global prefix).
  const apiBase = (import.meta.env.VITE_API_URL as string | undefined) ?? `${window.location.origin}/api`;
  const connectUrl = `${apiBase.replace(/\/$/, '')}/mcp`;

  const [dialogOpen, setDialogOpen] = useState(false);
  const [label, setLabel] = useState('');
  const defaultScopes = () => DEFAULT_SCOPES.filter(isScopeAllowed);
  const [scopes, setScopes] = useState<string[]>(defaultScopes);
  const [allowWrite, setAllowWrite] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const canSubmit = label.trim().length > 0 && scopes.length > 0 && !createToken.isPending;
  const writeScopeWithoutConsent = scopes.some((s) => WRITE_SCOPES.includes(s)) && !allowWrite;

  function resetForm() {
    setLabel('');
    setScopes(defaultScopes());
    setAllowWrite(false);
    setExpiresAt('');
    setCreatedSecret(null);
  }

  function openDialog() {
    resetForm();
    setDialogOpen(true);
  }

  function toggleScope(scope: string, checked: boolean) {
    setScopes((prev) => (checked ? [...prev, scope] : prev.filter((s) => s !== scope)));
  }

  async function handleCreate() {
    const result = await createToken.mutateAsync({
      label: label.trim(),
      scopes,
      allowWrite,
      expiresAt: expiresAt || undefined,
    });
    setCreatedSecret(result.token);
  }

  function closeDialog() {
    setDialogOpen(false);
    resetForm();
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Plug className="size-5 text-emerald-500" />
          <CardTitle>MCP Access</CardTitle>
        </div>
        <p className="text-sm text-muted-foreground">
          Let external AI agents (Claude Desktop, Cursor) read this project over the Model Context
          Protocol. Each token acts as the person who created it — create your own, don't share one.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label>Connect URL</Label>
          <div className="flex items-center gap-2">
            <Input readOnly value={connectUrl} className="font-mono text-xs" />
            <Button variant="outline" size="sm" onClick={() => copy(connectUrl)}>
              <Copy className="size-4" />
              Copy
            </Button>
          </div>
        </div>

        <Separator />

        <div className="flex items-center justify-between">
          <Label>{canManage ? 'Personal Access Tokens' : 'My Access Tokens'}</Label>
          <Button size="sm" onClick={openDialog}>
            + Create token
          </Button>
        </div>

        {isLoading && (
          <div className="space-y-2">
            <div className="h-14 animate-pulse rounded-md bg-muted" />
            <div className="h-14 animate-pulse rounded-md bg-muted" />
          </div>
        )}

        {isError && (
          <div className="flex items-center justify-between rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <span>Couldn't load MCP tokens.</span>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        )}

        {!isLoading && !isError && tokens && tokens.length === 0 && (
          <div className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            No tokens yet.
          </div>
        )}

        {!isLoading && !isError && tokens && tokens.length > 0 && (
          <div className="space-y-2">
            {tokens.map((t) => (
              <div
                key={t.id}
                className="flex items-start justify-between gap-3 rounded-md border px-3 py-2"
                style={t.revokedAt ? { opacity: 0.6 } : undefined}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium break-words">
                    {t.label}
                    {!t.isMine && (
                      <span className="text-xs font-normal text-muted-foreground">
                        · {t.owner.name || t.owner.username}
                      </span>
                    )}
                    {t.revokedAt && (
                      <Badge variant="secondary" className="text-xs">
                        revoked
                      </Badge>
                    )}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {t.scopes.map((s) => (
                      <Badge key={s} variant="outline" className="text-xs">
                        {s}
                      </Badge>
                    ))}
                  </div>
                  <span className="text-xs text-muted-foreground">{tokenSubtitle(t)}</span>
                </div>
                {(canManage || t.isMine) && !t.revokedAt && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0 text-destructive hover:text-destructive"
                    disabled={revokeToken.isPending}
                    onClick={() => {
                      if (confirm(`Revoke token "${t.label}"? This cannot be undone.`)) {
                        revokeToken.mutate(t.id);
                      }
                    }}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={(open) => (open ? setDialogOpen(true) : closeDialog())}>
        <DialogContent className="sm:max-w-lg">
          {createdSecret ? (
            <>
              <DialogHeader>
                <DialogTitle>Token created</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 px-4 pb-2">
                <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>Copy this now — it will never be shown again. Store it in your agent's MCP config.</span>
                </div>
                <div className="flex items-center justify-between gap-3 break-all rounded-md border bg-muted px-3 py-3 font-mono text-xs text-foreground">
                  <span>{createdSecret}</span>
                  <Button variant="outline" size="sm" onClick={() => copy(createdSecret)}>
                    <Copy className="size-4" />
                    Copy
                  </Button>
                </div>
              </div>
              <DialogFooter>
                <Button onClick={closeDialog}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Create MCP token</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 px-4 pb-2">
                <div className="space-y-2">
                  <Label htmlFor="mcp-label">Label</Label>
                  <Input
                    id="mcp-label"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Cursor — laptop"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Scopes</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {SCOPES.map((scope) => {
                      const allowed = isScopeAllowed(scope);
                      return (
                        <label
                          key={scope}
                          className={`flex items-center gap-2 text-sm ${allowed ? '' : 'text-muted-foreground'}`}
                          title={allowed ? undefined : 'Your role does not allow this'}
                        >
                          <Checkbox
                            checked={scopes.includes(scope)}
                            disabled={!allowed}
                            onCheckedChange={(checked) => toggleScope(scope, checked === true)}
                          />
                          {scope}
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-muted/40 px-3 py-3">
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox
                      checked={allowWrite}
                      onCheckedChange={(checked) => setAllowWrite(checked === true)}
                      className="mt-0.5"
                    />
                    <span>
                      Allow this agent to write data as me
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Lets it create, update, and log on your behalf. Write scopes stay inactive until this is on.
                      </span>
                    </span>
                  </label>
                </div>
                {writeScopeWithoutConsent && (
                  <div className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>A write scope is selected but consent is off — write calls will be rejected until you allow it.</span>
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="mcp-expires">Expires (optional)</Label>
                  <Input
                    id="mcp-expires"
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="w-52"
                  />
                </div>
                {createToken.isError && (
                  <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    Failed to create token.
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" size="sm" onClick={closeDialog}>
                  Cancel
                </Button>
                <Button size="sm" disabled={!canSubmit} onClick={() => void handleCreate()}>
                  Create
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
