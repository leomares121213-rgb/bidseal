import { useSyncExternalStore } from "react";

const subscribeNothing = () => () => {};

/**
 * The page's origin (for example `https://bidseal.example`), read from the browser.
 * Empty during the server render and the hydration render, so both produce the same HTML.
 */
export function useOrigin(): string {
  return useSyncExternalStore(
    subscribeNothing,
    () => window.location.origin,
    () => "",
  );
}
