import { QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, Link, RouterProvider } from 'react-router';
import { Agents, Automations, SettingsPage } from '@/features/Admin';
import { NotificationCenter } from '@/features/Connections';
import { Dashboard } from '@/features/Dashboard';
import { DocumentDetail, DocumentLibrary, MeetingDetail, Meetings } from '@/features/Library';
import { MyTasks, ProjectDetail, Projects, WorkspaceActivity } from '@/features/Projects';
import { ProjectPlanning } from '@/features/Planning';
import { Root } from './Shell';
import { identityPaths } from './Identity';
import { queryClient } from '@/shared/state';
import { Card, EmptyState, Skeleton } from '@/shared/ui';

const router = createBrowserRouter([
  {
    path: '/',
    Component: Root,
    HydrateFallback: Skeleton,
    children: [
      { index: true, Component: Dashboard },
      { path: 'login', Component: () => null },
      { path: 'register', Component: () => null },
      ...identityPaths.map((path) => ({ path: path.slice(1), Component: () => null })),
      { path: 'projects', Component: Projects },
      { path: 'project-plans/:id?', Component: ProjectPlanning },
      { path: 'projects/:id/:tab?', Component: ProjectDetail },
      { path: 'tasks', Component: MyTasks },
      { path: 'activity', Component: WorkspaceActivity },
      { path: 'meetings', Component: Meetings },
      { path: 'meetings/:id', Component: MeetingDetail },
      { path: 'documents', Component: DocumentLibrary },
      { path: 'documents/:id', Component: DocumentDetail },
      { path: 'agents', Component: Agents },
      { path: 'notifications', Component: NotificationCenter },
      { path: 'automations', Component: Automations },
      { path: 'settings/:section?', Component: SettingsPage },
      {
        path: '*',
        Component: () => (
          <Card>
            <EmptyState
              title="Page not found"
              action={
                <Link className="button button-primary" to="/">
                  Back to dashboard
                </Link>
              }
            />
          </Card>
        ),
      },
    ],
  },
]);
export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
