import type { Recording } from '../../modules/recorder';
import { readSetting, writeSetting } from '../setting';

/** What the user said about a recording, which is before what is found in it (ADR-1168). */
export type Choice = 'onFoot' | 'asRecorded';

const SETTING = 'on-foot';

/** The time too, since ids begin again when all data of the app were cleared. */
const keyOf = ({ id, startedAt }: Pick<Recording, 'id' | 'startedAt'>) => `${id} ${startedAt}`;

let choices: Map<string, Choice> | undefined;

/** One line for each recording: its id, its beginning and the choice. */
function read(): Map<string, Choice> {
  const found = new Map<string, Choice>();
  for (const line of (readSetting(SETTING) ?? '').split('\n')) {
    const [id, startedAt, choice] = line.split(' ');
    if (choice === 'onFoot' || choice === 'asRecorded') found.set(`${id} ${startedAt}`, choice);
  }
  return found;
}

export const choiceOf = (recording: Pick<Recording, 'id' | 'startedAt'>): Choice | undefined =>
  (choices ??= read()).get(keyOf(recording));

/** Keeps it on this device, beside the recording and not in it. Undefined takes it back. */
export function choose(
  recording: Pick<Recording, 'id' | 'startedAt'>,
  choice: Choice | undefined,
): void {
  choices ??= read();
  if (choices.get(keyOf(recording)) === choice) return;
  if (choice) choices.set(keyOf(recording), choice);
  else choices.delete(keyOf(recording));
  writeSetting(SETTING, [...choices].map(([key, value]) => `${key} ${value}\n`).join(''));
}
