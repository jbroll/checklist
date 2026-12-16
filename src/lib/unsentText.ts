const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export const unsentItems = (n: number) => count(n, 'unsent item');

export const itemsWithUnsentWork = (n: number) =>
  `${count(n, 'item')} with work that was never saved`;
