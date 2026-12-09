import { useEffect, useState } from 'react';
import { Outlet, useLocation, useParams } from 'react-router-dom';
import { AppSidebar } from './AppSidebar';
import { useUiStore } from '@/store/uiStore';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { CreateProjectDialog } from '../projects/CreateProjectDialog';
import { useProjectByPrefix } from '@/hooks/useProjects';
import { useMembershipSync } from '@/hooks/useMembershipSync';
import { useTaskSync } from '@/hooks/useTaskSync';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { GlobalSearch } from './GlobalSearch';
import { useNotificationSync } from '@/hooks/useNotifications';

// 256px expanded, 48px collapsed — per UI-SPEC
const SIDEBAR_WIDTH = '256px';
const SIDEBAR_WIDTH_COLLAPSED = '48px';

// List pages with wide tables use the full content width instead of max-w-7xl.
const FULL_WIDTH_ROUTE = /^\/projects\/[^/]+\/(backlog|bugs)\/?$/;

export function ProjectLayout() {
  const { projectPrefix } = useParams<{ projectPrefix: string }>();
  const setActiveProjectId = useUiStore((s) => s.setActiveProjectId);
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useUiStore((s) => s.setSidebarCollapsed);
  const { pathname } = useLocation();
  const fullWidth = useUiStore((s) => s.fullWidth) || FULL_WIDTH_ROUTE.test(pathname);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);

  useMembershipSync();
  useNotificationSync();

  // Resolve human-readable prefix to project UUID
  const { data: project } = useProjectByPrefix(projectPrefix ?? '');
  useTaskSync(project?.id);

  useEffect(() => {
    setActiveProjectId(project?.id ?? null);
    return () => {
      // Don't clear on unmount — sidebar should retain project context
    };
  }, [project?.id, setActiveProjectId]);

  return (
    <SidebarProvider
      defaultOpen={!sidebarCollapsed}
      open={!sidebarCollapsed}
      onOpenChange={(open) => setSidebarCollapsed(!open)}
      style={
        {
          '--sidebar-width': SIDEBAR_WIDTH,
          '--sidebar-width-icon': SIDEBAR_WIDTH_COLLAPSED,
        } as React.CSSProperties
      }
    >
      <AppSidebar onCreateProject={() => setCreateProjectOpen(true)} />
      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <div className="flex items-center gap-2 px-4 pt-2">
          <SidebarTrigger className="md:hidden" aria-label="Open sidebar" />
          <div className="flex-1 max-w-[360px]">
            <GlobalSearch />
          </div>
          <div className="ml-auto">
            <NotificationBell />
          </div>
        </div>
        <main className={fullWidth ? 'flex-1 min-h-0 px-4 pt-4 pb-4 w-full overflow-auto' : 'flex-1 min-h-0 px-8 pt-4 pb-8 max-w-7xl w-full mx-auto overflow-auto'}>
          <Outlet />
        </main>
      </SidebarInset>
      <CreateProjectDialog
        open={createProjectOpen}
        onOpenChange={setCreateProjectOpen}
      />
    </SidebarProvider>
  );
}
