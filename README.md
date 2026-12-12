# Beerworx route planner — proof of concept

Runs entirely in the browser (plain JavaScript, nothing to install). Builds a month of daily draught-line maintenance routes for the field team and shows them on a map, as a technician-by-day schedule and as what-if scenarios.

- **Problem:** vehicle routing with time windows (VRPTW) — several technicians, many days, a start window per account, service time per visit, 3–6 week visit gaps.
- **Accounts:** each has a time rule — wildcard (keyed, any time incl. night blocks), opening window, fixed start, or afternoon only — plus taps, service time, closed days and last visit.
- **Availability:** default shift per technician plus rules (day off, starts after, ends before, extra/night block), added on screen or imported as CSV.
- **Book size:** one cleaning per account per month. The demo fills the book to the number of active accounts you set (360 by default; Beerworx does 350–375 a month) with sample accounts cloned from the patterns of the real ones, and the what-if table shows the same month with one technician fewer.
- **Calendar:** January 2027 by default, Alberta holidays excluded (Jan 1).
- **Compare with reality:** load the visits actually done (date, tech, account, start, end). The planner plans the same visits for the same team and period, and both are measured with the same distance model, side by side and day by day. The plan can be exported in the same CSV format.
- **Availability page (`availability.html`):** each technician picks their name, taps the days that differ from their normal shift (start after, finish by, day off, extra/night block) and copies a WhatsApp-ready message. Alex pastes it into the planner as is. Deadline shown: the 15th of the month before (`?due=20` changes it).
- **Night inspections:** keyed accounts can be done in a night block (default 1–6 am) on chosen weeknights, by a day technician on rotation (who skips that day) or by an extra night technician, with a night pay premium and faster night driving. A dedicated table compares daytime only, nights allowed, keyed only at night, and one fewer day technician with and without a night technician.
- **Engine:** cheapest insertion + ruin & recreate local search + 2-opt, in a Web Worker.

## Data
The public page ships **fictional accounts**: invented names and shifted locations that follow the patterns of real keyed routes. Real client data is never committed (see `.gitignore`). To use the real list, open the page and load the CSV under **Accounts** — it stays in the browser.

## Files
- `index.html` — the published page (generated).
- `solver.js` — the engine, behind `BWS.solve({accounts, techs, rules, params})`. Moving to Python + OR-Tools replaces only this.
- `dev/page.html` — page source; `node dev/build.js` regenerates `index.html`.
- `dev/accounts.public.json` — the fictional accounts. `dev/test.js` runs the engine in Node.
