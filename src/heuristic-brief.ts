import {
  hashText,
  owner,
  validateExtraction,
  type Evidence,
  type Extraction,
  type Thread,
} from './domain.js';
import { DATE_PHRASES, resolveDatePhrase } from './date-resolution.js';
import { isAuthored, sentenceSpans, sourceLocation } from './source-map.js';
import { mergeAndLink } from './brief-normalization.js';

export const HEURISTIC_WARNING = 'Quick read based on patterns in the latest message.';

// "Also, could you please send X?" -> "Send X". Falls back to the sentence.
export function taskTitle(sentence: string) {
  const core = sentence
    .replace(/^(?:(?:also|and|so),?\s+)/i, '')
    .replace(/^(?:could|can|would|will) you\s+(?:please\s+)?/i, '')
    .replace(/^please\s+/i, '')
    .replace(/[\s?.!]+$/, '')
    .replace(/,?\s+please$/i, '');
  return core.length >= 3 ? core[0].toUpperCase() + core.slice(1) : sentence;
}

export function heuristicBrief(thread: Thread, failureWarning?: string) {
  const message = thread.messages.at(-1);
  if (!message?.body.length) throw new Error('INVALID_EXTRACTION');
  const evidence: Evidence[] = [];
  const cite = (start: number, end: number) => {
    const existing = evidence.find((span) => span.start === start && span.end === end);
    if (existing) return existing.id;
    const id = `e_pattern_${evidence.length + 1}`;
    evidence.push({
      id,
      messageId: message.id,
      start,
      end,
      quote: message.body.slice(start, end),
      location: sourceLocation(message.body, start, end),
    });
    return id;
  };
  const sentences = sentenceSpans(message.body).filter((span) =>
    isAuthored(message.body, span.start, span.end),
  );
  const content = sentences.filter(
    (span) =>
      !/^(?:hi|hello|dear|thanks|best|regards)\b/i.test(message.body.slice(span.start, span.end)),
  );
  const excerpts = (content.length ? content : sentences).slice(0, 2);
  const summary: Extraction['summary'] = excerpts.map((span) => ({
    text: message.body.slice(span.start, Math.min(span.end, span.start + 3000)),
    basis: 'explicit',
    evidenceIds: [cite(span.start, Math.min(span.end, span.start + 3000))],
  }));
  if (!summary.length)
    summary.push({
      text: 'The latest message contains only quoted history or a signature. Review the source for context.',
      basis: 'inferred',
      evidenceIds: [cite(0, Math.min(message.body.length, 3000))],
    });
  const viewer = thread.participants.find((person) => person.isViewer);
  const outgoing = message.senderId === viewer?.id;
  const recipient = thread.participants.find((person) => person.id === message.to[0]);
  const requestOwner = outgoing
    ? message.to.length === 1 && recipient
      ? owner('participant', [recipient.id], recipient.name)
      : owner('group', message.to, 'Recipients')
    : viewer && message.to.includes(viewer.id)
      ? owner('viewer', [viewer.id], 'You')
      : owner('unknown');
  const extraction: Extraction = {
    id: `x_pattern_${thread.version}`,
    threadId: thread.id,
    threadVersion: thread.version,
    source: 'recorded',
    coverage: {
      mode: thread.messages.length === 1 ? 'full' : 'partial',
      included: [message.id],
      omitted: thread.messages.slice(0, -1).map((item) => item.id),
      reason:
        thread.messages.length === 1
          ? null
          : 'Pattern-based overview examines only the latest message.',
    },
    summary,
    actions: [],
    questions: [],
    commitments: [],
    decisions: [],
    deadlines: [],
    response: {
      state: 'unclear',
      reason: 'No authored text was available to inspect.',
      evidenceIds: summary.flatMap((item) => item.evidenceIds),
    },
    followUp: {
      state: 'not_needed',
      reason: 'No outgoing request was detected in the latest authored text.',
      waitingOn: owner('unknown'),
      evidenceIds: [],
    },
    warnings: [HEURISTIC_WARNING, ...(failureWarning ? [failureWarning] : [])],
    createdAt: new Date().toISOString(),
    schemaVersion: 'extraction.v2',
    promptVersion: 'threadline-heuristic.v1',
    normalizerVersion: 'normalizer.v2',
    modelConfigHash: hashText('deterministic-patterns.v1'),
    contentHash: hashText(message.body),
    validationStatus: 'degraded',
  };
  for (const sentence of sentences) {
    if (sentence.end - sentence.start > 3000) continue;
    const text = message.body.slice(sentence.start, sentence.end);
    const sender = thread.participants.find((p) => p.id === message.senderId);
    if (
      sender &&
      extraction.commitments.length < 5 &&
      /^I(?: will|['’]ll) (?:send|deliver|finish|share|review|submit|confirm|prepare)\b/i.test(
        text,
      ) &&
      !/\b(?:if|unless|maybe|might)\b/i.test(text)
    ) {
      extraction.commitments.push({
        id: `c_pattern_${extraction.commitments.length}`,
        text,
        owner: owner(
          outgoing ? 'viewer' : 'participant',
          [sender.id],
          outgoing ? 'You' : sender.name,
        ),
        state: 'pending',
        evidenceIds: [cite(sentence.start, sentence.end)],
        completionEvidenceIds: [],
      });
    }
    const question = text.endsWith('?');
    const request =
      /\b(?:could|can|would|will) you\b|\bplease\s+|\blet me know\b/i.test(text) ||
      /^(?:(?:also|and),?\s+)?(?:send|share|confirm|review)\b/i.test(text);
    if (
      (!question && !request) ||
      /\b(?:no (?:reply|response) (?:is )?(?:needed|required)|(?:do not|don't) (?:reply|respond))\b/i.test(
        text,
      )
    )
      continue;
    const evidenceIds = [cite(sentence.start, sentence.end)];
    // A polite request phrased as a question is one action, not also a question.
    if (question && !request && extraction.questions.length < 5)
      extraction.questions.push({
        id: `q_pattern_${extraction.questions.length}`,
        text,
        state: 'open',
        addressedTo: requestOwner,
        evidenceIds,
        answerEvidenceIds: [],
      });
    if (request && extraction.actions.length < 5)
      extraction.actions.push({
        id: `a_pattern_${extraction.actions.length}`,
        title: taskTitle(text),
        owner: requestOwner,
        state: 'open',
        basis: 'explicit',
        evidenceIds,
        completionEvidenceIds: [],
        deadlineIds: [],
      });
  }
  for (const match of message.body.matchAll(DATE_PHRASES)) {
    if (extraction.deadlines.length >= 5) break;
    const start = match.index!,
      end = start + match[0].length;
    if (!isAuthored(message.body, start, end)) continue;
    extraction.deadlines.push({
      id: `d_pattern_${extraction.deadlines.length}`,
      phrase: match[0],
      ...resolveDatePhrase(match[0], message),
      evidenceIds: [cite(start, end)],
    });
  }
  mergeAndLink(extraction, evidence, thread);
  const requests = [...extraction.actions, ...extraction.questions];
  const requestEvidence = [...new Set(requests.flatMap((item) => item.evidenceIds))];
  if (outgoing && requestEvidence.length) {
    extraction.response = {
      state: 'no',
      reason: 'Your latest mail requests a response from its recipients.',
      evidenceIds: requestEvidence,
    };
    extraction.followUp = {
      state: requestOwner.kind === 'unknown' ? 'unclear' : 'recommended',
      reason: 'The latest authored mail contains an outgoing request.',
      waitingOn: requestOwner,
      evidenceIds: requestEvidence,
    };
  } else if (requestOwner.kind === 'viewer' && requestEvidence.length) {
    extraction.response = {
      state: 'yes',
      reason: 'A question or direct request was detected in the latest authored mail.',
      evidenceIds: requestEvidence,
    };
  } else if (sentences.length || !isAuthored(message.body, 0, message.body.length)) {
    extraction.response = {
      state: requests.length ? 'unclear' : 'no',
      reason: requests.length
        ? 'A request was detected, but its recipient needs confirmation.'
        : 'No direct request was detected in the latest authored text.',
      evidenceIds: summary.flatMap((item) => item.evidenceIds),
    };
  }
  if (validateExtraction(thread, extraction, evidence).length)
    throw new Error('INVALID_EXTRACTION');
  return { extraction, evidence };
}
