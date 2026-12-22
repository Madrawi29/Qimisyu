"use client";

import { useEffect, useState } from "react";
import { fetchMarketStats, type CollectionStats } from "./marketStats";

export interface MarketStatsState {
  stats?: Map<string, CollectionStats>;
  loading: boolean;
  error: boolean;
}

/** Live on-chain marketplace stats; shared module cache across pages. */
export function useMarketStats(): MarketStatsState {
  const [state, setState] = useState<MarketStatsState>({ loading: true, error: false });

  useEffect(() => {
    let cancelled = false;
    fetchMarketStats()
      .then((stats) => {
        if (!cancelled) setState({ stats, loading: false, error: false });
      })
      .catch(() => {
        if (!cancelled) setState({ loading: false, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
