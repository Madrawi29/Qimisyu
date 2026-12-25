"use client";

import { useEffect, useState } from "react";
import type { Address } from "viem";
import { fetchActivity, subscribeActivity, type ActivityList } from "./activity";

export interface ActivityState {
  items?: ActivityList;
  loading: boolean;
  error: boolean;
  /** True when a scan cap was hit (recent history only). */
  truncated: boolean;
}

/**
 * Live on-chain activity history; shared 60s module cache across
 * pages. Pass the collection(s) whose mint/transfer history must be
 * included (e.g. the open collection page). A refreshActivity()
 * anywhere (e.g. after a transaction) updates every mounted hook in
 * place — no reload, no loading flicker, and a failed refresh keeps
 * the last good history instead of blanking.
 */
export function useActivity(
  collections?: readonly (Address | string)[],
): ActivityState {
  const [state, setState] = useState<ActivityState>({
    loading: true,
    error: false,
    truncated: false,
  });
  const key = (collections ?? []).map((c) => c.toLowerCase()).join(",");

  useEffect(() => {
    let cancelled = false;
    const apply = (promise: Promise<ActivityList>) => {
      promise
        .then((items) => {
          if (!cancelled) {
            setState({ items, loading: false, error: false, truncated: items.truncated });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setState((prev) => ({
              items: prev.items,
              loading: false,
              error: !prev.items,
              truncated: prev.truncated,
            }));
          }
        });
    };
    const unsubscribe = subscribeActivity(apply);
    apply(fetchActivity(key ? (key.split(",") as Address[]) : undefined));
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [key]);

  return state;
}
