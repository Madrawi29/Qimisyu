"use client";

import { useEffect, useState } from "react";
import { fetchActivity, type ActivityItem } from "./activity";

export interface ActivityState {
  items?: ActivityItem[];
  loading: boolean;
  error: boolean;
}

/** Live on-chain activity history; shared module cache across pages. */
export function useActivity(): ActivityState {
  const [state, setState] = useState<ActivityState>({ loading: true, error: false });

  useEffect(() => {
    let cancelled = false;
    fetchActivity()
      .then((items) => {
        if (!cancelled) setState({ items, loading: false, error: false });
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
