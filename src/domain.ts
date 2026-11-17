import { createHash } from 'node:crypto';
export { canonicalizeText, validateEvidence, validateExtraction } from './validation.js';
import { sourceLocation } from './source-map.js';

export type SourceMode = 'recorded' | 'live';
export type CoverageMode = 'full' | 'partial' | 'none';

export type Participant = {
  id: string;
  name: string;
  email: string | null;
  isViewer?: boolean;
};

export type Message = {
  id: string;
  threadId: string;
  senderId: string | null;
  to: string[];
  cc: string[];
  sentAt: string | null;
  timezone: string | null;
  body: string;
  order: number;
};

export type Thread = {
  id: string;
  subject: string;
  preview: string;
  latestSender: string;
  category: string;
  participants: Participant[];
  messages: Message[];
  version: string;
};

export type Evidence = {
  id: string;
  messageId: string;
  start: number;
  end: number;
  quote: string;
  location: 'authored' | 'quoted';
};

export type Owner = {
  kind: 'viewer' | 'participant' | 'group' | 'unknown';
  participantIds: string[];
  label: string | null;
};

export type ActionItem = {
  id: string;
  title: string;
  owner: Owner;
  state: 'open' | 'completed' | 'cancelled' | 'unclear';
  evidenceIds: string[];
  deadlineIds: string[];
  completionEvidenceIds?: string[];
  basis: 'explicit' | 'inferred' | 'unclear';
};

export type Question = {
  id: string;
  text: string;
  state: 'open' | 'answered' | 'unclear';
  addressedTo: Owner;
  evidenceIds: string[];
  answerEvidenceIds?: string[];
};

export type Deadline = {
  id: string;
  phrase: string;
  basisOfDate: 'explicit_absolute' | 'explicit_relative' | 'inferred' | 'ambiguous';
  precision: 'date' | 'datetime' | 'range' | 'unresolved';
  localDate: string | null;
  instantUtc: string | null;
  candidateDates: string[];
  evidenceIds: string[];
  ambiguityCode: string | null;
};

export type Extraction = {
  id: string;
  threadId: string;
  threadVersion: string;
  source: SourceMode;
  coverage: { mode: CoverageMode; included: string[]; omitted: string[]; reason: string | null };
  summary: { text: string; evidenceIds: string[]; basis: 'explicit' | 'inferred' }[];
  actions: ActionItem[];
  questions: Question[];
  commitments: {
    id: string;
    text: string;
    owner: Owner;
    evidenceIds: string[];
    state: string;
    completionEvidenceIds?: string[];
  }[];
  decisions: {
    id: string;
    text: string;
    evidenceIds: string[];
    state: string;
    supersedesIds?: string[];
  }[];
  deadlines: Deadline[];
  response: { state: 'yes' | 'no' | 'unclear'; reason: string; evidenceIds: string[] };
  followUp: {
    state: 'recommended' | 'not_needed' | 'unclear';
    reason: string;
    waitingOn: Owner;
    evidenceIds: string[];
  };
  warnings: string[];
  createdAt: string;
  schemaVersion?: string;
  promptVersion?: string;
  normalizerVersion?: string;
  modelConfigHash?: string;
  validationStatus?: 'valid' | 'degraded';
  contentHash?: string;
};

export type ApiError = {
  error: { code: string; message: string; retryable: boolean };
  requestId: string;
};

export { viewer } from './viewer.js';
export const hashText = (value: string) => {
  return createHash('sha256').update(value, 'utf8').digest('hex');
};

export const makeEvidence = (message: Message, quote: string, id: string): Evidence => {
  const start = message.body.indexOf(quote);
  if (start < 0) throw new Error(`Quote not found in ${message.id}: ${quote}`);
  return {
    id,
    messageId: message.id,
    start,
    end: start + quote.length,
    quote,
    location: sourceLocation(message.body, start, start + quote.length),
  };
};

export const owner = (
  kind: Owner['kind'],
  participantIds: string[] = [],
  label: string | null = null,
): Owner => ({
  kind,
  participantIds,
  label,
});
