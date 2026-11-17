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

export const appendMessageSchema = z
  .strictObject({
    threadVersion: z.string().min(1),
    direction: z.enum(['incoming', 'outgoing']),
    body: z.string().trim().min(1).max(10000),
    senderName: z.string().trim().min(1).max(80).optional(),
    senderEmail: z.email().max(160).optional(),
  })
  .refine((v) => Boolean(v.senderName) === Boolean(v.senderEmail));
export function appendCustomMessage(
  thread: Thread,
  input: z.infer<typeof appendMessageSchema>,
): Thread {
  const participants = thread.participants.map((p) => ({ ...p }));
  let sender = participants.find((p) => !p.isViewer)!;
  if (input.direction === 'incoming' && input.senderEmail && input.senderName) {
    sender = participants.find(
      (p) => p.email?.toLowerCase() === input.senderEmail!.toLowerCase() && !p.isViewer,
    ) ?? { id: `person-${randomUUID()}`, name: input.senderName, email: input.senderEmail };
    if (!participants.some((p) => p.id === sender.id)) participants.push(sender);
  }
  const outgoing = input.direction === 'outgoing';
  const body = canonicalizeText(input.body);
  const messages = [
    ...thread.messages,
    {
      id: `message-${randomUUID()}`,
      threadId: thread.id,
      senderId: outgoing ? viewer.id : sender.id,
      to: outgoing ? participants.filter((p) => !p.isViewer).map((p) => p.id) : [viewer.id],
      cc: [],
      sentAt: new Date().toISOString(),
      timezone: 'America/New_York',
      body,
      order: thread.messages.length,
    },
  ];
  return {
    ...thread,
    participants,
    messages,
    preview: body.slice(0, 160),
    latestSender: outgoing ? viewer.name : sender.name,
    version: hashText(
      JSON.stringify({ id: thread.id, subject: thread.subject, participants, messages }),
    ),
  };
}
