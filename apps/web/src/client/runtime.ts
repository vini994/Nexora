import type { WorkspaceSocketAuth } from '@nexora/contracts';
import { isMock, readOrigin } from './environment';
import { createLiveApi, type WorkspaceApi } from './live-api';
import { connectLive, type WorkspaceConnection } from './realtime';
import { createSessionApi } from './session-api';
import { createProjectApi } from './project-api';
import { createKnowledgeApi } from './knowledge-api';
import { createAdminApi } from './admin-api';
import { createAiApi } from './ai-api';

const demo = __NEXORA_DEMO__ ? await import('@/demo/demo-api') : undefined;

const live = createSessionApi(import.meta.env.VITE_NEXORA_API_ORIGIN);
export const identity = live.identity;
export const projectApi = createProjectApi(live);
export const knowledgeApi = createKnowledgeApi(live);
export const adminApi = createAdminApi(live);
export const aiApi = createAiApi(live);
export const api: WorkspaceApi = demo?.demoApi ?? createLiveApi(live);
export { isMock } from './environment';
export { ApiError } from './errors';

export function connectWorkspace(
  auth: WorkspaceSocketAuth,
  invalidate: () => void,
  connectionChanged: (online: boolean) => void,
  sessionInvalidated: () => void,
  presenceChanged: (userId: string, online: boolean) => void,
): WorkspaceConnection {
  if (isMock && demo) return demo.connectDemo(auth, invalidate, connectionChanged);

  const configured: string | undefined = import.meta.env.VITE_NEXORA_REALTIME_ORIGIN;
  try {
    const origin = readOrigin(configured);
    return connectLive(origin, auth, {
      invalidate,
      connectionChanged,
      sessionInvalidated,
      presenceChanged,
    });
  } catch {
    connectionChanged(false);
    return connectLive(undefined, auth, {
      invalidate,
      connectionChanged,
      sessionInvalidated,
      presenceChanged,
    });
  }
}
