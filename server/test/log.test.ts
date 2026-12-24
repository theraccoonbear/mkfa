import { expect, test } from 'vitest';
import { SafeError } from '../src/log.ts';
import { recordingLogger } from './logs.ts';

const databaseError = () =>
  Object.assign(new Error('invalid input: "POINT(-89.3841 43.0747)"\n    at "43.0747"'), {
    code: '22P02',
    detail: 'Failing row contains (43.0747).',
    parameters: ['43.0747'],
  });

test.each([
  [
    'with a message',
    (log: ReturnType<typeof recordingLogger>['log']) =>
      log.error({ err: databaseError() }, 'failed'),
  ],
  ['without a message', (log) => log.error({ err: databaseError() })],
  ['as the only argument', (log) => log.error(databaseError())],
])('an error logged %s keeps its code and loses its data', (_name, write) => {
  const { log, lines, records } = recordingLogger();
  write(log);
  expect(lines.join('')).not.toContain('43.07');
  expect(records()[0]).toMatchObject({ err: { type: 'Error', code: '22P02' } });
  expect(lines[0]).toContain('log.test.ts');
});

test('a message of our own is kept', () => {
  const { log, records } = recordingLogger();
  log.error({ err: new SafeError('PORT is not a port') }, 'exiting');
  expect(records()[0]).toMatchObject({ msg: 'exiting', err: { message: 'PORT is not a port' } });
});
