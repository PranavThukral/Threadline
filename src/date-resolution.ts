import type { Deadline, Message } from './domain.js';

type Resolution = Pick<
  Deadline,
  'basisOfDate' | 'precision' | 'localDate' | 'instantUtc' | 'candidateDates' | 'ambiguityCode'
>;
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const months = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
export const DATE_PHRASES =
  /\b(?:(?:by\s+)?(?:next\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|tomorrow|today|next week|EOD|end of (?:the )?(?:day|month)|in \d+ days?|\d{4}-\d{2}-\d{2}|(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?)\b/gi;

export function localDateAt(sentAt: string | null, timezone: string | null): string | null {
  if (!sentAt || !timezone || !Number.isFinite(Date.parse(sentAt))) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(sentAt));
    return ['year', 'month', 'day']
      .map((name) => parts.find((part) => part.type === name)!.value)
      .join('-');
  } catch {
    return null;
  }
}
function calendarDate(text: string) {
  const date = new Date(`${text}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text;
}
const addDays = (date: string, days: number) => {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

export function resolveDatePhrase(
  phrase: string,
  message: Pick<Message, 'sentAt' | 'timezone'>,
): Resolution {
  const text = phrase.toLowerCase().trim();
  const base = localDateAt(message.sentAt, message.timezone);
  const unresolved = (
    basisOfDate: Resolution['basisOfDate'],
    ambiguityCode: string,
    candidateDates: string[] = [],
  ): Resolution => ({
    basisOfDate,
    precision: 'unresolved',
    localDate: null,
    instantUtc: null,
    candidateDates,
    ambiguityCode,
  });
  const resolved = (localDate: string, basisOfDate: Resolution['basisOfDate']): Resolution =>
    calendarDate(localDate)
      ? {
          basisOfDate,
          precision: 'date',
          localDate,
          instantUtc: null,
          candidateDates: [],
          ambiguityCode: null,
        }
      : unresolved(basisOfDate, 'invalid_calendar_date');
  const absolute = text.match(/\b\d{4}-\d{2}-\d{2}\b/);
  if (absolute) return resolved(absolute[0], 'explicit_absolute');
  const named = text.match(
    new RegExp(`\\b(${months.join('|')}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?\\b`),
  );
  if (named) {
    const year = named[3] ?? base?.slice(0, 4);
    if (!year) return unresolved('explicit_absolute', 'missing_reference_date');
    return resolved(
      `${year}-${String(months.indexOf(named[1]) + 1).padStart(2, '0')}-${named[2].padStart(2, '0')}`,
      'explicit_absolute',
    );
  }
  const relative =
    /\b(tomorrow|today|next week|eod|end of (?:the )?(?:day|month)|in \d+ days?)\b/.test(text);
  const weekday = weekdays.findIndex((day) => new RegExp(`\\b${day}\\b`).test(text));
  if (!relative && weekday < 0) return unresolved('ambiguous', 'unrecognized_date_phrase');
  if (!base) return unresolved('explicit_relative', 'missing_timestamp_or_timezone');
  if (weekday >= 0) {
    const offset = (weekday - new Date(`${base}T12:00:00Z`).getUTCDay() + 7) % 7;
    if (/\bnext\b/.test(text)) return resolved(addDays(base, offset || 7), 'explicit_relative');
    if (/\bby\b/.test(text)) return resolved(addDays(base, offset), 'explicit_relative');
    const first = addDays(base, offset);
    return unresolved('explicit_relative', 'ambiguous_weekday', [first, addDays(first, 7)]);
  }
  if (/\bnext week\b/.test(text)) {
    const offset = (8 - new Date(`${base}T12:00:00Z`).getUTCDay()) % 7 || 7;
    const monday = addDays(base, offset);
    return unresolved('explicit_relative', 'week_range', [monday, addDays(monday, 6)]);
  }
  if (/end of (?:the )?month/.test(text)) {
    const date = new Date(`${base}T12:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + 1, 0);
    return resolved(date.toISOString().slice(0, 10), 'explicit_relative');
  }
  const days = text.match(/\bin (\d+) days?\b/);
  if (days && Number(days[1]) > 36600) return unresolved('explicit_relative', 'date_out_of_range');
  return resolved(
    addDays(base, days ? Number(days[1]) : /\btomorrow\b/.test(text) ? 1 : 0),
    'explicit_relative',
  );
}

export function groundedDate(
  item: { phrase: string; localDate: string | null; instantUtc: string | null },
  message: Message,
  warn: (text: string) => void,
): Resolution {
  const result = resolveDatePhrase(item.phrase, message);
  const modelDate = item.localDate ?? localDateAt(item.instantUtc, message.timezone);
  if (modelDate && modelDate !== result.localDate)
    warn(
      `Date “${item.phrase}” ${result.localDate ? `corrected to ${result.localDate} from the source timestamp` : 'needs confirmation from the source context'}.`,
    );
  // Keep an explicit clock instant only when its local calendar date agrees.
  if (
    result.localDate &&
    item.instantUtc &&
    /\b\d{1,2}(?::\d{2}|\s*[ap]m)\b/i.test(item.phrase) &&
    localDateAt(item.instantUtc, message.timezone) === result.localDate
  )
    return { ...result, precision: 'datetime', instantUtc: item.instantUtc };
  return result;
}
