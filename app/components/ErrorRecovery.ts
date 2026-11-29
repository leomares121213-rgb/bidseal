/**
 * Recovery helper for the error boundaries (app/error.tsx and app/global-error.tsx): removes
 * BidSeal's saved browser state (simulator store + sign-in session, all keys starting with
 * "bidseal_") and reloads the home page. Nothing on Solana is affected.
 */
export function clearBidSealBrowserState() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith("bidseal_")) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing to clear.
  }
  // A full page load, not a client-side navigation: it drops the crashed in-memory state.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/");
}
