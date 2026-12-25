declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILD__: string | undefined;

export interface VersionHistoryEntry {
  version: string;
  codename: string;
  highlights: string[];
}

/**
 * Single-source-of-truth internal versioning (synced automatically from package.json + git commit hash via Vite).
 * Bump with `npm version patch|minor|major --no-git-tag-version` (or edit package.json).
 */
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';
export const APP_BUILD = typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : 'local';
export const APP_VERSION_SHORT = `v${APP_VERSION}`;
export const APP_VERSION_LABEL = `v${APP_VERSION} (${APP_BUILD})`;

export const VERSION_HISTORY: VersionHistoryEntry[] = [
  {
    version: '1.0.0',
    codename: 'Bayview Pursuit Launch',
    highlights: [
      '9-mission Story Campaign across 3 Chapters with cutscenes, dynamic extraction reroutes & boss finale',
      '12 unlockable police vehicles across 4 classes with unique tactical abilities',
      'PeerJS WebRTC Multiplayer (Cops vs. Robbers, 2–6P, Ready-Up, Chat, Countdown & Session Scoreboard)',
      'Mobile Landscape PWA with Auto-Accelerate, crisp Medium default & sealed river/highway geometry',
    ],
  },
];
