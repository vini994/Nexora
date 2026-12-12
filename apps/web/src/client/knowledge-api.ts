import { ALLOWED_DOCUMENT_MIME_TYPES } from '@nexora/contracts';
import type { Operations } from '@nexora/api-client';
import type { ListParams, Page, SearchResult } from '@/shared/model';
import { meeting, result, searchTypes } from './live-api';
import type { createSessionApi } from './session-api';

type CommentQuery = NonNullable<Operations['CommentsController_list']['input']['query']>;
type SearchHit = Operations['SearchController_search']['output']['items'][number];
export type SignedTransfer = {
  uploadUrl: string;
  requiredHeaders?: Record<string, string>;
  expiresInSeconds: number;
};
function sourceHref(row: SearchHit) {
  const meetingId = row.metadata?.meetingId;
  if (
    typeof meetingId === 'string' &&
    (row.entityType === 'DECISION' || row.entityType === 'ACTION_ITEM')
  )
    return `/meetings/${encodeURIComponent(meetingId)}`;
  if (row.entityType === 'COMMENT') {
    const { targetEntityId, targetEntityType } = row.metadata ?? {};
    if (typeof targetEntityId !== 'string' || typeof targetEntityType !== 'string') return '';
    const source = result(targetEntityId, targetEntityType, row.title)[0]?.href;
    if (!source) return '';
    return targetEntityType === 'PROJECT' ? source + '/activity' : source;
  }
  return '';
}
type CommentInput = Operations['CommentsController_create']['input']['body'];

export function putSignedFile(
  url: string,
  headers: Record<string, string>,
  file: File,
  signal: AbortSignal,
  onProgress: (value: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const target = new URL(url);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
    if (
      target.protocol !== 'https:' &&
      !(import.meta.env.DEV && loopback && target.protocol === 'http:')
    ) {
      reject(new Error('Object storage must use a secure upload URL.'));
      return;
    }
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open('PUT', target.href);
    xhr.timeout = 180_000;
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((100 * event.loaded) / event.total));
    };
    xhr.onload = () => {
      // Conditional PUT can return 412 if an earlier response was lost.
      // The authenticated confirm endpoint still verifies the reserved object.
      if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 412) resolve();
      else reject(new Error(`Storage rejected the upload (HTTP ${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error('Upload could not reach object storage.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out.'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled.', 'AbortError'));
    xhr.onloadend = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    xhr.send(file);
  });
}

export function createKnowledgeApi({ perform }: ReturnType<typeof createSessionApi>) {
  return {
    reserveDocument: (file: File, projectId: string, signal: AbortSignal) => {
      const mimeType = ALLOWED_DOCUMENT_MIME_TYPES.find((type) => type === file.type);
      if (!mimeType) throw new Error('Choose a supported PDF, text, Word, PNG or JPEG file.');
      if (!projectId) throw new Error('Choose a project before uploading.');
      if (!file.size) throw new Error('Choose a non-empty file.');
      return perform((api) =>
        api.request(
          'DocumentsController_createUploadUrl',
          {
            body: { projectId, name: file.name, mimeType, sizeBytes: file.size },
          },
          { signal },
        ),
      );
    },
    confirmDocument: (id: string, signal?: AbortSignal) =>
      perform((api) =>
        api.request('DocumentsController_confirmUpload', { path: { id } }, { signal }),
      ),
    deleteDocument: (id: string) =>
      perform((api) => api.request('DocumentsController_delete', { path: { id } })),
    chunks: (id: string, signal: AbortSignal) =>
      perform((api) => api.request('DocumentsController_getChunks', { path: { id } }, { signal })),
    createMeeting: (title: string, projectId: string, scheduledAt?: string) =>
      perform(async (api) =>
        meeting(
          await api.request('MeetingsController_create', {
            body: { title, projectId: projectId || undefined, scheduledAt },
          }),
        ),
      ),
    updateMeeting: (id: string, title: string, scheduledAt?: string) =>
      perform((api) =>
        api.request('MeetingsController_update', { path: { id }, body: { title, scheduledAt } }),
      ),
    deleteMeeting: (id: string) =>
      perform((api) => api.request('MeetingsController_delete', { path: { id } })),
    attachRecording: (id: string, recordingUrl: string) =>
      perform((api) =>
        api.request('MeetingsController_attachRecording', { path: { id }, body: { recordingUrl } }),
      ),
    reserveRecording: (id: string, file: File, signal: AbortSignal) => {
      const supported = [
        'audio/mpeg',
        'audio/mp4',
        'audio/wav',
        'audio/webm',
        'audio/ogg',
      ] as const;
      const normalized = file.type === 'audio/x-wav' ? 'audio/wav' : file.type;
      const mimeType = supported.find((type) => type === normalized);
      if (!mimeType || !file.size)
        throw new Error('Choose a non-empty MP3, M4A, WAV, WebM or Ogg audio file.');
      return perform((api) =>
        api.request(
          'MeetingsController_reserveRecording',
          {
            path: { id },
            body: { mimeType, sizeBytes: file.size },
          },
          { signal },
        ),
      );
    },
    confirmRecording: (id: string, uploadId: string, signal?: AbortSignal) =>
      perform((api) =>
        api.request(
          'MeetingsController_confirmRecording',
          {
            path: { id },
            body: { uploadId },
          },
          { signal },
        ),
      ),
    playback: (id: string, signal: AbortSignal) =>
      perform(async (api) => {
        const response = await api.request(
          'MeetingsController_getPlaybackUrl',
          { path: { id } },
          { signal },
        );
        const url = new URL(response.url);
        if (
          url.protocol !== 'https:' &&
          !(
            import.meta.env.DEV &&
            url.protocol === 'http:' &&
            ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
          )
        )
          throw new Error('Object storage must use a secure playback URL.');
        return response;
      }),
    convertAction: (id: string, actionItemId: string, projectId?: string) =>
      perform((api) =>
        api.request('MeetingsController_convertActionItemToTask', {
          path: { id, actionItemId },
          body: { projectId },
        }),
      ),
    comments: (query: CommentQuery, signal: AbortSignal) =>
      perform((api) => api.request('CommentsController_list', { query }, { signal })),
    postComment: (body: CommentInput) =>
      perform((api) => api.request('CommentsController_create', { body })),
    react: (id: string, emoji: string, selected: boolean) =>
      perform((api) =>
        api.request(
          selected ? 'CommentsController_addReaction' : 'CommentsController_removeReaction',
          { path: { id, emoji } },
        ),
      ),
    search: (filters: ListParams, signal: AbortSignal): Promise<Page<SearchResult>> =>
      perform(async (api) => {
        const label = filters.type as keyof typeof searchTypes | undefined;
        const response = await api.request(
          'SearchController_search',
          {
            query: {
              query: filters.q,
              entityType: label ? searchTypes[label] : 'ALL',
              mode: 'hybrid',
              limit: filters.limit,
              offset: filters.cursor === undefined ? 0 : Number(filters.cursor),
            },
          },
          { signal },
        );
        return {
          items: response.items.flatMap((row) =>
            result(row.id, row.entityType, row.title, row.projectId).map((item) => ({
              ...item,
              href: item.href || sourceHref(row),
              snippet: row.snippet,
              projectName: row.projectName,
            })),
          ),
          nextCursor: response.nextCursor ?? null,
        };
      }),
  };
}
