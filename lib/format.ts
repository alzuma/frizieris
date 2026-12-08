// Presentation helpers for the customer screens (DEMO-4): prices, durations
// and date/time labels. Pure functions, so server components and tests share
// the exact strings a person sees.
//
// The date/time labels live in ./shop-time, a node-free leaf module, and are
// re-exported here. That keeps this file - and the client components that
// import it - from pulling the availability engine (and its database) into
// the browser bundle.
export { dateLabelFromKey, monthLabel, shopDateTimeLabel } from "./shop-time";

export function formatPrice(cents: number): string {
  const rem = cents % 100;
  return rem === 0 ? `€${Math.floor(cents / 100)}` : `€${(cents / 100).toFixed(2)}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}
