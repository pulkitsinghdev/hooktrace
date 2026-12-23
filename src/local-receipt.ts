// Receipt format only. The hosted service can check a receipt without loading any launcher code.
import {z} from 'zod'
import {localModelSchema} from './local-model.ts'

const hex=z.string().regex(/^[a-f0-9]{64}$/)
export const receiptBase=z.strictObject({session:z.string().regex(/^sess_[A-Za-z0-9_-]{4,100}$/),
  provider:z.literal('ollama'),model:localModelSchema,finalText:z.string().trim().min(1).max(512),
  inputTokens:z.int().positive(),outputTokens:z.int().positive(),attempts:z.literal(1),promptSha256:hex,resultSha256:hex})
export const localTurnReceiptSchema=receiptBase.extend({startedAt:z.iso.datetime(),endedAt:z.iso.datetime(),
  cliVersion:z.string().trim().min(1).max(160),cliSha256:hex,ollamaVersion:z.string().min(1).max(80),modelDigest:hex,nativeRequestSha256:hex,nativeResponseSha256:hex})
  .refine(r=>r.startedAt<=r.endedAt,'Invalid launcher timestamps')
export type LocalTurnReceipt=z.infer<typeof localTurnReceiptSchema>
