# Beerworx route planner — proof of concept

Runs entirely in the browser (plain JavaScript, nothing to install). Builds a month of daily draught-line maintenance routes for the field team and shows them on a map, as a technician-by-day schedule and as what-if scenarios.

- **Problem:** vehicle routing with time windows (VRPTW) — several technicians, many days, a start window per account, service time per visit, 3–6 week visit gaps.
- **Accounts:** each has a time rule — wildcard (keyed, any time incl. night blocks), opening window, fixed start, or afternoon only — plus taps, service time, closed days and last visit.
- **Availability:** default shift per technician plus rules (day off, starts after, ends before, extra/night block), added on screen or imported as CSV.
- **Book size:** one cleaning per account per month. The demo fills the book to the number of active accounts you set (360 by default; Beerworx does 350–375 a month) with sample accounts cloned from the patterns of the real ones, and the what-if table shows the same month with one technician fewer.
- **Goal:** finish the month early (cleanings as early as the 3-week minimum allows, leaving the end of the month and free shift hours for service calls) or keep each account near its monthly date. A what-if row plans the following month from this plan's dates to show where the cycle settles.
- **Calendar:** January 2027 by default, Alberta holidays excluded (Jan 1).
- **Compare with reality:** load the visits actually done (date, tech, account, start, end). The planner plans the same visits for the same team and period, and both are measured with the same distance model, side by side and day by day. The plan can be exported in the same CSV format.
- **Availability page (`availability.html`):** each technician picks their name, taps the days that differ from their normal shift (start after, finish by, day off, extra/night block) and copies a WhatsApp-ready message. Alex pastes it into the planner as is. Deadline shown: the 15th of the month before (`?due=20` changes it).
- **Night shifts:** volunteers (chosen technicians and weekdays, or dates marked "Night shift OK" on the availability page) can start in the night on keyed accounts and carry on into the day, up to a daily cap (15 h by default). Keyed accounts not done at night stay in the regular schedule. A table compares the team with and without night shifts, and with one technician fewer.
- **Engine:** cheapest insertion + ruin & recreate local search + 2-opt, in a Web Worker.

## Data
The public page ships **fictional accounts**: invented names and shifted locations that follow the patterns of real keyed routes. Real client data is never committed (see `.gitignore`). To use the real list, open the page and load the CSV under **Accounts** — it stays in the browser.

## Files
- `index.html` — the published page (generated).
- `solver.js` — the engine, behind `BWS.solve({accounts, techs, rules, params})`. Moving to Python + OR-Tools replaces only this.
- `dev/page.html` — page source; `node dev/build.js` regenerates `index.html`.
- `dev/accounts.public.json` — the fictional accounts. `dev/test.js` runs the engine in Node.
