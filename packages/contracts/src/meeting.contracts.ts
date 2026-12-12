import { z } from 'zod';

export type MeetingStatus =
  'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'PROCESSING' | 'PROCESSED' | 'FAILED' | 'CANCELLED';

export type TranscriptStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type ActionItemStatus = 'PENDING' | 'CONVERTED' | 'DISMISSED';

export type RiskSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

// Event Types
export const MEETING_RECORDING_UPLOADED_EVENT = 'meeting.recording_uploaded';
export const MEETING_PROCESSED_EVENT = 'meeting.processed';
export const MEETING_FAILED_EVENT = 'meeting.failed';
export const MEETING_ACTION_ITEM_CONVERTED_EVENT = 'meeting.action_item.converted';

export interface MeetingRecordingUploadedPayload {
  meetingId: string;
  tenantId: string;
  projectId?: string | null;
  recordingUrl: string;
  uploadedBy: string;
}

export interface MeetingProcessedPayload {
  meetingId: string;
  tenantId: string;
  projectId?: string | null;
  transcriptId: string;
  decisionsCount: number;
  actionItemsCount: number;
  risksCount: number;
}

export interface MeetingFailedPayload {
  meetingId: string;
  tenantId: string;
  errorReason: string;
}

export interface MeetingActionItemConvertedPayload {
  meetingId: string;
  actionItemId: string;
  taskId: string;
  tenantId: string;
  projectId: string;
  convertedBy: string;
}

// Zod Schemas for Structured AI Extraction Validation
export const MeetingDecisionExtractionSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().optional().default(''),
  context: z.string().optional().default(''),
  confidence: z.number().min(0).max(1).optional().default(1.0),
});

export type MeetingDecisionExtraction = z.infer<typeof MeetingDecisionExtractionSchema>;

export const MeetingActionItemExtractionSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().optional().default(''),
  ownerName: z.string().max(128).optional().nullable(),
  deadline: z.string().datetime().optional().nullable(),
});

export type MeetingActionItemExtraction = z.infer<typeof MeetingActionItemExtractionSchema>;

export const MeetingRiskExtractionSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().optional().default(''),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
  mitigation: z.string().optional().default(''),
});

export type MeetingRiskExtraction = z.infer<typeof MeetingRiskExtractionSchema>;

export const MeetingIntelligenceExtractionSchema = z.object({
  summary: z.string().optional().default(''),
  decisions: z.array(MeetingDecisionExtractionSchema).default([]),
  actionItems: z.array(MeetingActionItemExtractionSchema).default([]),
  risks: z.array(MeetingRiskExtractionSchema).default([]),
});

export type MeetingIntelligenceExtraction = z.infer<typeof MeetingIntelligenceExtractionSchema>;

// Transcription Segment & Result
export interface TranscriptSegmentData {
  segmentIndex: number;
  speaker?: string;
  startTime: number;
  endTime: number;
  text: string;
  confidence?: number;
}

export interface TranscriptionResult {
  rawText: string;
  language: string;
  durationSeconds: number;
  wordCount: number;
  segments: TranscriptSegmentData[];
}

// DTOs
export interface CreateMeetingInput {
  title: string;
  description?: string;
  projectId?: string;
  scheduledAt?: string;
  durationSeconds?: number;
}

export interface UpdateMeetingInput {
  title?: string;
  description?: string;
  scheduledAt?: string;
  durationSeconds?: number;
  status?: MeetingStatus;
}

export interface AttachRecordingInput {
  recordingUrl: string;
}

export interface ConvertActionItemInput {
  projectId?: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
}

export interface TranscriptSegmentDto {
  id: string;
  segmentIndex: number;
  speaker?: string | null;
  startTime: number;
  endTime: number;
  text: string;
  confidence?: number | null;
  createdAt: string;
}

export interface TranscriptDto {
  id: string;
  rawText?: string | null;
  language?: string | null;
  durationSeconds?: number | null;
  wordCount?: number | null;
  status: TranscriptStatus;
  segments?: TranscriptSegmentDto[];
  createdAt: string;
  updatedAt: string;
}

export interface MeetingDecisionDto {
  id: string;
  title: string;
  description?: string | null;
  context?: string | null;
  confidence?: number | null;
  createdAt: string;
}

export interface MeetingActionItemDto {
  id: string;
  title: string;
  description?: string | null;
  ownerName?: string | null;
  ownerId?: string | null;
  deadline?: string | null;
  status: ActionItemStatus;
  taskId?: string | null;
  createdAt: string;
}

export interface MeetingRiskDto {
  id: string;
  title: string;
  description?: string | null;
  severity: RiskSeverity;
  mitigation?: string | null;
  createdAt: string;
}

export interface MeetingResponse {
  summary?: string | null;
  hasManagedRecording?: boolean;
  recordingUploadId?: string | null;
  id: string;
  tenantId: string;
  projectId?: string | null;
  title: string;
  description?: string | null;
  scheduledAt?: string | null;
  durationSeconds?: number | null;
  status: MeetingStatus;
  recordingUrl?: string | null;
  transcriptId?: string | null;
  errorReason?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  transcript?: TranscriptDto | null;
  decisions?: MeetingDecisionDto[];
  actionItems?: MeetingActionItemDto[];
  risks?: MeetingRiskDto[];
}
