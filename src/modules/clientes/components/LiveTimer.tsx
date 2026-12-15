"use client";

import { useEffect, useState } from "react";
import { formatDurationMs } from "@/shared/previdenciario";
import { Badge } from "@/shared/ui/primitives";

interface LiveTimerProps {
  sinceIso: string;
  clockOffsetMs: number;
  prefix?: string;
  mode: "wait" | "duration";
}

export function LiveTimer({
  sinceIso,
  clockOffsetMs,
  prefix = "",
  mode,
}: LiveTimerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const elapsedMs = nowMs + clockOffsetMs - Date.parse(sinceIso);
  let tone: "neutral" | "brand" | "warning" | "danger" = "neutral";

  if (mode === "wait") {
    const mins = elapsedMs / 60_000;
    tone = mins >= 30 ? "danger" : mins >= 15 ? "warning" : "neutral";
  } else {
    const isOver2h = elapsedMs >= 2 * 60 * 60 * 1000;
    tone = isOver2h ? "danger" : "brand";
  }

  return (
    <Badge tone={tone}>
      {prefix}
      {formatDurationMs(elapsedMs)}
    </Badge>
  );
}
