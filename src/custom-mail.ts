import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { heuristicBrief } from './heuristic-brief.js';
import { hashText, viewer, canonicalizeText, type Thread } from './domain.js';

export const newMailSchema = z.strictObject({
  subject: z.string().trim().min(1).max(160),
  senderName: z.string().trim().min(1).max(80),
  senderEmail: z.email().max(160),
  body: z.string().trim().min(1).max(10000),
});
export function createCustomMail(input: z.infer<typeof newMailSchema>): Thread {
  const id = `mail-${randomUUID()}`,
    sender = `person-${randomUUID()}`;
  const body = canonicalizeText(input.body);
  const participants = [viewer, { id: sender, name: input.senderName, email: input.senderEmail }];
  const messages = [
    {
      id: `message-${randomUUID()}`,
      threadId: id,
      senderId: sender,
      to: [viewer.id],
      cc: [],
      sentAt: new Date().toISOString(),
      timezone: 'America/New_York',
      body,
      order: 0,
    },
  ];
  return {
    id,
    subject: input.subject,
    preview: body.slice(0, 160),
    latestSender: input.senderName,
    category: 'Inbox',
    participants,
    messages,
    version: hashText(JSON.stringify({ id, subject: input.subject, participants, messages })),
  };
}
// Kept as an alias for existing callers; new mail receives a useful offline brief.
export const pendingBrief = heuristicBrief;
