export const kilometres = (metres: number) => `${(metres / 1000).toFixed(2)} km`;

export const spokenKilometres = (metres: number) => `${(metres / 1000).toFixed(2)} kilometres`;

/** Without seconds from a minute on: for a screen reader. */
export function spokenDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return count(seconds, 'second');
  const hours = Math.floor(minutes / 60);
  return [hours > 0 && count(hours, 'hour'), minutes % 60 > 0 && count(minutes % 60, 'minute')]
    .filter((part) => part !== false)
    .join(' ');
}

export const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** In the language and time zone of the device. */
export const dateAndTime = (time: number) =>
  new Date(time).toLocaleString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
