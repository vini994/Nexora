import { z } from 'zod';

export const ApiErrorDetailSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiErrorDetail = z.infer<typeof ApiErrorDetailSchema>;

export const ApiErrorMetaSchema = z.object({
  requestId: z.string().optional(),
  timestamp: z.string(),
  path: z.string(),
  statusCode: z.number().int(),
});
export type ApiErrorMeta = z.infer<typeof ApiErrorMetaSchema>;

export const ApiErrorResponseSchema = z.object({
  error: ApiErrorDetailSchema,
  meta: ApiErrorMetaSchema,
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
