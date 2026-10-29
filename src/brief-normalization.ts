import type { Evidence, Extraction, Thread } from './domain.js';
import { normalizedText, sentenceSpans } from './source-map.js';

const unique = (ids: string[]) => [...new Set(ids)];
export function mergeAndLink(extraction: Extraction, evidence: Evidence[], thread: Thread) {
  const spans = (ids: string[]) => evidence.filter((span) => ids.includes(span.id));
  function merge<T extends { evidenceIds: string[] }>(items: T[], text: (item: T) => string) {
    const result: T[] = [];
    const key = (item: T) => normalizedText(text(item)).replace(/[^\p{L}\p{N}]+/gu, '');
    const overlaps = (a: T, b: T) =>
      spans(a.evidenceIds).some((left) =>
        spans(b.evidenceIds).some(
          (right) =>
            left.messageId === right.messageId && left.start < right.end && right.start < left.end,
        ),
      );
    for (const item of items) {
      const matches = result.filter((other) => key(other) === key(item) || overlaps(other, item));
      if (!matches.length) {
        result.push(item);
        continue;
      }
      const target = matches[0];
      target.evidenceIds = unique([
        ...target.evidenceIds,
        ...item.evidenceIds,
        ...matches.flatMap((other) => other.evidenceIds),
      ]);
      for (const duplicate of matches.slice(1)) result.splice(result.indexOf(duplicate), 1);
    }
    return result;
  }
  extraction.actions = merge(extraction.actions, (item) => item.title);
  extraction.questions = merge(extraction.questions, (item) => item.text);
  const dates: Extraction['deadlines'] = [];
  for (const deadline of extraction.deadlines) {
    const duplicate = dates.find((other) =>
      deadline.localDate
        ? other.localDate === deadline.localDate
        : deadline.instantUtc
          ? other.instantUtc === deadline.instantUtc
          : normalizedText(other.phrase) === normalizedText(deadline.phrase) &&
            JSON.stringify(other.candidateDates) === JSON.stringify(deadline.candidateDates),
    );
    if (duplicate)
      duplicate.evidenceIds = unique([...duplicate.evidenceIds, ...deadline.evidenceIds]);
    else dates.push(deadline);
  }
  extraction.deadlines = dates;
  for (const action of extraction.actions) {
    action.deadlineIds = dates
      .filter((date) =>
        spans(action.evidenceIds).some((request) =>
          spans(date.evidenceIds).some((deadline) => {
            if (request.messageId !== deadline.messageId) return false;
            if (request.start < deadline.end && deadline.start < request.end) return true;
            const body = thread.messages.find((message) => message.id === request.messageId)!.body;
            return sentenceSpans(body).some(
              (sentence) =>
                request.start < sentence.end &&
                request.end > sentence.start &&
                deadline.start < sentence.end &&
                deadline.end > sentence.start,
            );
          }),
        ),
      )
      .map((date) => date.id);
  }
}
