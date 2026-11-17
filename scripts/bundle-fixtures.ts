import { writeFileSync } from 'node:fs';
import {
  threads,
  recordedExtractions,
  recordedEvidence,
  appendScenario,
  recordedTriage,
} from '../src/fixtures.js';
writeFileSync(
  'src/recorded-bundle.json',
  JSON.stringify(
    threads.map((thread) => ({
      thread,
      extraction: recordedExtractions.get(thread.id),
      evidence: recordedEvidence(thread.id),
      triage: recordedTriage(
        thread,
        recordedExtractions.get(thread.id)!,
        recordedEvidence(thread.id),
      ),
      appendScenario:
        thread.id === appendScenario.thread.id
          ? {
              ...appendScenario,
              triage: recordedTriage(
                appendScenario.thread,
                appendScenario.extraction,
                appendScenario.evidence,
              ),
            }
          : null,
    })),
  ),
);
