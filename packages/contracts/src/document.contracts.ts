import { z } from 'zod';

export const DocumentStatusEnum = {
  UPLOADING: 'UPLOADING',
  UPLOADED: 'UPLOADED',
  PROCESSING: 'PROCESSING',
  PROCESSED: 'PROCESSED',
  FAILED: 'FAILED',
} as const;

export type DocumentStatus = (typeof DocumentStatusEnum)[keyof typeof DocumentStatusEnum];

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'application/json',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
] as const;

export type AllowedMimeType = (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

export const CreateUploadUrlSchema = z.object({
  projectId: z.string().uuid(),
  name: z.string().min(1).max(255),
  mimeType: z
    .string()
    .refine((val) => ALLOWED_DOCUMENT_MIME_TYPES.includes(val as AllowedMimeType), {
      message: 'Unsupported MIME type for document upload',
    }),
  sizeBytes: z.coerce.number().int().positive().max(52_428_800, {
    message: 'File size exceeds maximum allowed limit (50MB)',
  }),
});

export type CreateUploadUrlDtoType = z.infer<typeof CreateUploadUrlSchema>;

export interface CreateUploadUrlResponse {
  documentId: string;
  uploadUrl: string;
  requiredHeaders?: Record<string, string>;
  storageKey: string;
  expiresInSeconds: number;
}

export interface ConfirmUploadResponse {
  id: string;
  tenantId: string;
  projectId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  status: DocumentStatus;
  createdAt: string;
}

export interface DocumentResponse {
  id: string;
  tenantId: string;
  projectId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  uploadedBy: string;
  status: DocumentStatus;
  errorReason?: string | null;
  chunkCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunkResponse {
  id: string;
  documentId: string;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface GetDownloadUrlResponse {
  documentId: string;
  downloadUrl: string;
  expiresInSeconds: number;
  fileName: string;
  mimeType: string;
}

// Domain Event Payloads for Document Pipeline
export const DOCUMENT_UPLOADED_EVENT = 'document.uploaded';
export const DOCUMENT_PROCESSED_EVENT = 'document.processed';
export const DOCUMENT_FAILED_EVENT = 'document.failed';

export interface DocumentUploadedPayload {
  documentId: string;
  tenantId: string;
  projectId: string;
  storageKey: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
}

export interface DocumentProcessedPayload {
  documentId: string;
  tenantId: string;
  projectId: string;
  chunkCount: number;
  totalTokens: number;
}

export interface DocumentFailedPayload {
  documentId: string;
  tenantId: string;
  projectId: string;
  errorReason: string;
}
