CLAUDE CODE PROMPT: BuLLQR-In UI redesign, Variation B (finalised wireframes)

GLOBAL CONSTRAINTS (read first)
- Frontend only. React + TypeScript in /frontend. Do NOT change the backend, API routes, request/response schemas, WebSocket messages or the database.
- Keep all existing functionality: scanning (USB scanner keyboard input, auto-submit in BarcodeInput.tsx), stage-order checks, product targets, operator/supervisor/inspector selection, Quality Control (OKAY, NOT OKAY, OKAY UPD, NOT OK UPD, approved by, timestamp), Recent Scans (last 30), Today WOs, theme toggle, Live indicator, System Administrator password gate and admin pages.
- Do not change scan validation or business logic. Only layout, components, styling and state wiring.
- Work on the UI branch. Do not push to main. Show a plan first and wait for my approval before large edits.
- Same approach as the AOI redesign: wireframes are the source of truth, small staged changes, reuse existing components, no new heavy dependencies.

LAYOUT: BuLLM 3-pane, NO left navigation bar
- Header (black): logo left; right: Live dot, theme toggle, System Administrator menu.
- LEFT pane = WORKFLOW (about 28%): the product cards (name, code, count/target). Selecting a product (e.g. Input-Assembly) expands it in place and opens its stages as a vertical flow rail: Op no, description, Mandatory Yes/No chip, active and done markers. Other products stay collapsed. With nothing selected show: "Select a product to open its stages here". Clicking a stage opens the stage detail side sheet (step 6).
- MIDDLE pane = PROCESS + ASSISTANT (about 44%): Operator, Supervisor, Quality Inspector selects; large scan box (focused when enabled); result banner (green accepted / red rejected); Quality Control panel (dark navy) with the four buttons, Approved by and Timestamp; a small Assistant strip at the bottom (status hints and an input; show it disabled with "Assistant not available yet" if no assistant backend exists).
- RIGHT pane = OUTPUT (about 28%): active product card with target counter (count/target, progress bar) and Today WOs, above Recent Scans (last 30, newest first, status chip, time IST).
- Keep existing colours: blue accent, orange Mandatory chips, green OK, red NOT OK, navy Quality Control.

SCREENS / STATES (wireframe steps 1-10)
1. Start: no product selected; scan box and Quality Control disabled with hint text.
2. Ready: operator and product chosen, stages auto-open, scan box focused.
3. Scan accepted: green banner, new row highlighted on top, counter and bar update, input clears and refocuses.
4. Scan rejected (INFERRED wording): red banner with the reason the backend already returns. Do not change when the backend rejects.
5. Quality verdict (INFERRED): OKAY is one tap. For NOT OKAY and the UPD buttons keep what the app does today; if it has no confirm step, do not add one without asking me.
6. Stage detail side sheet (INFERRED): Mandatory toggle, Defects, SOP. Show only what the app already has.
7. System Administrator: header entry opens the existing password dialog.
8-10. Admin menu and pages (INFERRED): move the existing admin pages (Operator Management, stages, products) behind the header menu and restyle them. Do not invent new admin features.

If a wireframe shows something the current app does not do, STOP and ask me instead of building it.

HOW TO WORK
1. Read the current frontend and list the files you will touch. Show the plan.
2. Build in order: shell (header + 3 panes, no sidebar), left pane, middle pane, right pane, admin pages.
3. After each stage run the app and the existing tests and report what changed.
4. Finish with a changed-files summary and a checklist that every item in the global constraints still works.