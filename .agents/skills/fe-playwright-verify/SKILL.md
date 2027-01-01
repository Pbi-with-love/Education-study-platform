---
name: fe-playwright-verify
description: >-
  FE only (Antigravity tester subagent, or a Claude worker in the FE role). Use whenever a subtask touches UI, frontend routes, or user flows. Runs
  playwright-cli against the running app, verifies interactive flows and console
  health, and captures screenshot evidence for the FE lead.
---

# FE Playwright Verification (`playwright-cli`)

## When to Use
Any time the spec includes UI changes or lists `playwright-cli` flows.

## Steps
0. **Run the full `Commands.Test` first** and report counts.
1. **Ensure app is running**: Use the spec's `Commands.Run` (or check if the dev server is already listening on the expected port).
2. **Prepare screenshot directory**: Save screenshots under `artifacts/screenshots/<spec-id>/` (e.g., `artifacts/screenshots/001-login/`).
3. **Execute flows with `playwright-cli`**. It takes **element refs, not CSS selectors**: run `playwright-cli -s=<spec-id> snapshot`, read the `[ref=eN]` of the element you want, then `fill eN "text"` / `click eN` / `check eN`. Take a fresh snapshot after each change in the DOM, because refs change. Open the page with `http://127.0.0.1:<port>`.
   - Navigate to the target URL(s).
   - Verify key elements, interactions, and state transitions listed in the spec.
   - Check for uncaught page errors or failed network requests.
   - Capture screenshots at key states (initial render, after interaction, error/empty state if specified).
4. **Clean up after each run**, including failed or interrupted runs. Register a shell exit trap before opening a uniquely named CLI session in the same shell, for example `trap 'playwright-cli -s="$session" close' EXIT` after setting `session`. For separate shell calls, explicitly run `playwright-cli -s=<spec-id> close` in the same worktree after the last check. Verify with `playwright-cli list`. Close manually launched contexts and browsers in `finally`. Never use global close commands. Stop temporary servers you started.

## Output to the lead (post on the swarm message board)
Return:
- Exact `playwright-cli` commands / test script run and pass/fail result
- Exact file paths to all captured screenshots
- Browser cleanup result and names of any remaining owned sessions
- Any visual, console, or network issues observed
