import { useEffect, useRef } from 'react';

/** Where a sign-in returns to: this page, without what follows its path. */
export const returnAddress = () => new URL('.', window.location.href).href;

/** Leaves this page; the sign-in goes on when the browser comes back to it. */
export async function openPage(url: string): Promise<void> {
  window.location.assign(url);
}

/** Calls `take`, if there is one, with the query, if the page was opened by a return. */
export function useReturn(take: ((query: string) => void) | undefined): void {
  const first = useRef(take);
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    if (!first.current || !new URLSearchParams(search).has('state')) return;
    // So that the code is neither in the history nor in a copied address.
    window.history.replaceState(window.history.state, '', pathname + hash);
    first.current(search.slice(1));
  }, []);
}
