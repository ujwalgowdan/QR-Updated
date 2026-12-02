import { useEffect } from 'react';
import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import { getStoredUser } from '../utils/token.ts';

// Pin-to-pin walkthrough of the scan page (2 Dec 2026, per user): one continuous tour
// that covers every control end to end and finishes in a single run - no chained tours,
// nothing starts behind another step, and the overlay always clears when the tour ends.
// The tour auto-starts exactly once per login (keyed on the signed-in username) and
// replays on demand from the "?" button in the header.

const SEEN_KEY = 'qr-scan-tour-seen-v1';

/** Seen flags are per login: a new username gets the tour once, a returning one never again. */
function userTag(): string {
  try {
    const raw = getStoredUser();
    if (!raw) return '';
    const u = JSON.parse(raw) as { username?: string };
    return u.username ? `:${u.username}` : '';
  } catch {
    return '';
  }
}
const tourKey = () => SEEN_KEY + userTag();

const seen = (key: string) => {
  try { return !!localStorage.getItem(key); } catch { return false; }
};
const mark = (key: string) => {
  try { localStorage.setItem(key, '1'); } catch { /* private mode: the tour simply shows again */ }
};

/** A step whose anchor is not rendered right now (e.g. the crew row before a stage is
    picked, or a pane scrolled out) is dropped, so the tour never errors on it. */
const visible = (sel: string) => {
  const el = document.querySelector(sel);
  return !!el && el.getClientRects().length > 0;
};

export const SCAN_TOUR: DriveStep[] = [
  {
    popover: {
      title: 'Welcome to BuLLM QR',
      description: 'Your scanning workstation, end to end: pick a product and stage, scan the code, make the quality call, and watch the count build. Let me walk you through every control.',
    },
  },
  {
    element: '[data-tour="products"]',
    popover: {
      title: 'Workflow: choose the product',
      description: 'Every scan starts here. Pick the product you are working on; its today count and progress sit on the card.',
      side: 'right', align: 'start',
    },
  },
  {
    element: '[data-tour="stage-rail"]',
    popover: {
      title: 'Pick the stage',
      description: 'Stages list in OPN order, mandatory ones first. Flip the Yes/No toggle to mark a stage mandatory, and open its SOP from the document icon.',
      side: 'right', align: 'start',
    },
  },
  {
    element: '[data-tour="crew"]',
    popover: {
      title: 'Name the crew',
      description: 'Operator, Supervisor and Quality Inspector: every scan is stamped with all three, so pick them before the first scan.',
      side: 'left', align: 'start',
    },
  },
  {
    element: '[data-tour="scan-box"]',
    popover: {
      title: 'Scan here',
      description: 'Point the scanner (or type) at the code. The box validates the format and gives an OK or an error right under it.',
      side: 'top', align: 'center',
    },
  },
  {
    element: '[data-tour="quality"]',
    popover: {
      title: 'Make the quality call',
      description: 'OKAY, NOT OKAY, or the update variants: one tap records the verdict with the supervisor and timestamp shown on the right.',
      side: 'top', align: 'center',
    },
  },
  {
    element: '[data-tour="assistant"]',
    popover: {
      title: 'BuLLM Assistant',
      description: 'The assistant stays locked for now (Coming soon). When it opens, it answers questions about your scans and sessions.',
      side: 'top', align: 'start',
    },
  },
  {
    element: '[data-tour="active-product"]',
    popover: {
      title: "Today's progress",
      description: 'The active product with scanned vs target count and the bar filling up as you scan.',
      side: 'left', align: 'start',
    },
  },
  {
    element: '[data-tour="sessions"]',
    popover: {
      title: 'Recent scans',
      description: 'The latest scans in this session, newest first, with their quality result.',
      side: 'left', align: 'start',
    },
  },
  {
    element: '.pane-grip',
    popover: {
      title: 'Arrange your panes',
      description: 'Drag a pane header, or click this swap icon, to reorder the three panes. Drag the divider between them to resize.',
      side: 'bottom', align: 'start',
    },
  },
  {
    element: '[data-tour="live"]',
    popover: {
      title: 'Live connection',
      description: 'Green means the station is live with the server; if it drops to Offline, scans wait until it reconnects.',
      side: 'bottom', align: 'center',
    },
  },
  {
    element: '[data-tour="theme"]',
    popover: {
      title: 'Light or dark',
      description: 'Flip the workspace between light and dark, whichever suits the floor lighting.',
      side: 'bottom', align: 'center',
    },
  },
  {
    element: '[data-tour="admin"]',
    popover: {
      title: 'Admin pages',
      description: 'Analytics, COPQ and configuration live here for supervisors and admins.',
      side: 'bottom', align: 'end',
    },
  },
  {
    element: '[data-tour="profile"]',
    popover: {
      title: 'Your account',
      description: 'Your profile and Sign out.',
      side: 'bottom', align: 'end',
    },
  },
  {
    element: '[data-tour="help"]',
    popover: {
      title: 'Replay anytime',
      description: 'This tour runs once per login. Click the ? whenever you want to see it again. Done!',
      side: 'bottom', align: 'end',
    },
  },
];

// One tour at a time: starting a tour dismisses whatever is open.
let current: { destroy(): void } | null = null;

export function startScanTour() {
  const steps = SCAN_TOUR.filter((s) => !s.element || visible(s.element as string));
  if (!steps.length) return;
  current?.destroy();
  const d = driver({
    showProgress: true,
    animate: true,
    smoothScroll: true,
    overlayOpacity: 0.55,
    stagePadding: 6,
    stageRadius: 8,
    progressText: '{{current}} of {{total}}',
    nextBtnText: 'Next',
    prevBtnText: 'Back',
    doneBtnText: 'Done',
    steps,
    onDestroyed: () => { current = null; },
  });
  current = d;
  d.drive();
  // Seen when the tour starts: it runs once per login even if closed halfway. The ? replay is unaffected.
  mark(tourKey());
}

/** Auto-start the walkthrough once per login when the scan page is ready. */
export function useAutoScanTour(ready: boolean) {
  useEffect(() => {
    if (!ready || seen(tourKey())) return;
    const t = window.setTimeout(() => startScanTour(), 900);
    return () => window.clearTimeout(t);
  }, [ready]);
}
