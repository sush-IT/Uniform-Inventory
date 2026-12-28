"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export type RealtimeStatus = "connecting" | "live" | "offline";

export function useRealtimeTables(
  tables: string[],
  onChange: () => void,
  debounceMs = 250
): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const key = tables.slice().sort().join(",");

  useEffect(() => {
    if (!isSupabaseConfigured() || !key) {
      setStatus("offline");
      return;
    }

    const supabase = createClient();
    let timer: number | undefined;

    const trigger = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        onChangeRef.current();
      }, debounceMs);
    };

    const channel = supabase.channel(`uniformops-${key}-${Math.random().toString(36).slice(2, 7)}`);

    for (const table of key.split(",")) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        trigger
      );
    }

    channel.subscribe((state: string) => {
      if (state === "SUBSCRIBED") {
        setStatus("live");
      } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
        setStatus("offline");
      } else {
        setStatus("connecting");
      }
    });

    return () => {
      if (timer) window.clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [key, debounceMs]);

  return status;
}
