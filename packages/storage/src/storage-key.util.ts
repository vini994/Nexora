export function sanitizeFileName(name: string): string {
  return name
    .replace(/[/\\?%*:|"<>]/g, '-') // replace invalid path chars
    .replace(/\.\.+/g, '.') // remove directory traversal '..'
    .replace(/\s+/g, '_') // replace spaces
    .slice(0, 180);
}

export function buildDocumentStorageKey(
  tenantId: string,
  projectId: string,
  documentId: string,
  fileName: string,
): string {
  const cleanName = sanitizeFileName(fileName);
  return `tenants/${tenantId}/projects/${projectId}/documents/${documentId}/${cleanName}`;
}
export function buildMeetingRecordingKey(tenantId: string, meetingId: string, uploadId: string) {
  return `tenants/${tenantId}/meetings/${meetingId}/recordings/${uploadId}`;
}

export const MANAGED_RECORDING_PREFIX = 'managed:';
