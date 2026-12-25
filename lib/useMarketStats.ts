"use client";

import { useEffect, useState } from "react";
import {
  fetchMarketStats,
  subscribeMarketStats,
  type MarketStatsMap,
} from "./marketStats";

export interface MarketStatsState {
  stats?: MarketStatsMap;
  loading: boolean;
  error: boolean;
  /** True when the log scan hit its page cap (recent history only). */
  truncated: boolean;
}

/**
 * Live on-chain marketplace stats; shared 60s module cache across
 * pages. A refreshMarketStats() anywhere (e.g. after a transaction)
 * updates every mounted hook in place — no reload, no loading flicker,
 * and a failed refresh keeps the last good stats instead of blanking.
 */
export function useMarketStats(): MarketStatsState {
  const [state, setState] = useState<MarketStatsState>({
    loading: true,
    error: false,
    truncated: false,
  });

  useEffect(() => {
    let cancelled = false;
    const apply = (promise: Promise<MarketStatsMap>) => {
      promise
        .then((stats) => {
          if (!cancelled) {
            setState({ stats, loading: false, error: false, truncated: stats.truncated });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setState((prev) => ({
              stats: prev.stats,
              loading: false,
              error: !prev.stats,
              truncated: prev.truncated,
            }));
          }
        });
    };
    const unsubscribe = subscribeMarketStats(apply);
    apply(fetchMarketStats());
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return state;
}
