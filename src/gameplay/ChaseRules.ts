export interface EscapeTimerInput {
  escapeTimer: number;
  reacquireGraceTimer: number;
  distToNearest: number;
  prevDistToNearest: number;
  maxGap: number;
  dt: number;
}

export interface EscapeTimerResult {
  escapeTimer: number;
  reacquireGraceTimer: number;
  isClosingGap: boolean;
}

/**
 * Computes fair pursuit escape-timer progression:
 * - Freezes & decays escapeTimer during post-takedown Re-Acquire Grace window.
 * - Pauses & slowly decays escapeTimer when the player is actively closing the gap.
 * - Only ticks up when the suspect is beyond maxGap and pulling away / holding lead.
 */
export function updateEscapeTimerState(input: EscapeTimerInput): EscapeTimerResult {
  const { dt, distToNearest, prevDistToNearest, maxGap } = input;
  const nextGrace = Math.max(0, input.reacquireGraceTimer - dt);

  if (nextGrace > 0) {
    return {
      escapeTimer: Math.max(0, input.escapeTimer - dt * 2.0),
      reacquireGraceTimer: nextGrace,
      isClosingGap: false,
    };
  }

  if (distToNearest <= maxGap) {
    return {
      escapeTimer: Math.max(0, input.escapeTimer - dt * 1.5),
      reacquireGraceTimer: 0,
      isClosingGap: false,
    };
  }

  const closingRate =
    Number.isFinite(prevDistToNearest) && dt > 0.0001
      ? (prevDistToNearest - distToNearest) / dt
      : 0;

  if (closingRate >= 2.5) {
    // Player is visibly catching up — pause & slightly recover escape timer!
    return {
      escapeTimer: Math.max(0, input.escapeTimer - dt * 0.45),
      reacquireGraceTimer: 0,
      isClosingGap: true,
    };
  }

  if (closingRate > 0.5) {
    // Slowly reeling the suspect in — heavily damped escape tick
    return {
      escapeTimer: input.escapeTimer + dt * 0.25,
      reacquireGraceTimer: 0,
      isClosingGap: true,
    };
  }

  return {
    escapeTimer: input.escapeTimer + dt,
    reacquireGraceTimer: 0,
    isClosingGap: false,
  };
}
