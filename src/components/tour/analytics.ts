"use client";

import { useCallback, useEffect, useRef } from "react";

type Event = {
  type: "view" | "package" | "photo" | "mode" | "time";
  packageId?: string | null;
  value?: number;
};

function randomSession() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

/**
 * Anonymous tour analytics: one random id per page load (no cookies, nothing stored on the device),
 * events batched and sent with sendBeacon; time is counted per finish package while the page is visible.
 */
export function useTourAnalytics(slug: string, initialPackageId: string | null) {
  const session = useRef<string>("");
  const queue = useRef<Event[]>([]);
  const current = useRef(initialPackageId);
  const since = useRef(0);
  const url = `/api/public/tours/${slug}/events`;

  const flush = useCallback(() => {
    if (!session.current) return;
    if (since.current && document.visibilityState === "visible") {
      const now = performance.now();
      queue.current.push({
        type: "time",
        packageId: current.current,
        value: Math.round(now - since.current),
      });
      since.current = now;
    }
    const events = queue.current.splice(0, 25);
    if (!events.length) return;
    const body = JSON.stringify({ session: session.current, events });
    if (!navigator.sendBeacon?.(url, body)) void fetch(url, { method: "POST", body, keepalive: true });
  }, [url]);

  const track = useCallback((event: Event) => {
    queue.current.push(event);
  }, []);

  useEffect(() => {
    session.current = randomSession();
    since.current = performance.now();
    queue.current.push({ type: "view", packageId: current.current });
    flush();
    const timer = window.setInterval(flush, 20_000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flush();
        since.current = 0;
      } else since.current = performance.now();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page load
  }, []);

  /** Switching packages closes the time slice of the previous one. */
  const selectPackage = useCallback(
    (id: string) => {
      if (since.current) {
        const now = performance.now();
        queue.current.push({
          type: "time",
          packageId: current.current,
          value: Math.round(now - since.current),
        });
        since.current = now;
      }
      current.current = id;
      queue.current.push({ type: "package", packageId: id });
      flush();
    },
    [flush],
  );

  return { track, selectPackage, session };
}
