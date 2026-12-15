# NFL showdown projections

DraftKings showdown (single-game) projections for every island game (TNF, Saturday,
SNF, MNF, holiday games): median and 90th-percentile ceiling for every player, in the
Flex and Captain (1.5x) slots. Built from free nflverse data (play-by-play, schedules
with spread and total, weekly rosters, injury reports, snap counts). No prop lines.

## How it works
`pipeline/build_projections.py` simulates each game 20,000 times:
- Vegas total and spread give each team's implied points; each sim draws a total and margin.
- Pass and rush volume come from each team's recency-weighted averages, adjusted for implied
  points and simulated game script (trailing teams pass more).
- Targets and carries are split by each player's share over his last six games played (Dirichlet noise for role variance).
- Yards are resampled from the player's own 2025-26 plays, blended with his position, scaled by opponent defense.
- Touchdowns follow the simulated score, split pass/rush by team tendency, then by red-zone/goal-line share.
- Kickers and DSTs use the same simulated scores, sacks and interceptions.

Backtest (`pipeline/backtest.py 10 11 12 13 14`): actual DK points beat the median ~50% of the
time and the ceiling ~11% (target 10%).

## Run locally
    pip install -r requirements.txt
    python pipeline/build_projections.py            # next 8 days of island games
    python pipeline/build_projections.py --games 2026_15_SF_LAC --sims 50000
    cd site && python -m http.server 8000           # open http://localhost:8000

Data is cached in `data/` (set SHOWDOWN_DATA to move it); `--refresh` re-downloads.

## Hosting (GitHub Pages)
`.github/workflows/build.yml` rebuilds daily and on game days and deploys `site/` to Pages.
One-time setup: repo Settings > Pages > Source: **GitHub Actions**. Run it now from the Actions tab
(Build and deploy projections > Run workflow).

## Salaries
On the page, "Load DK salaries" takes the DraftKings showdown CSV export and adds salary and
points per $1K for the selected slot. Nothing is uploaded; it stays in your browser.

## Limits
No weather, no news after the latest nflverse weekly roster/injury report, starting QB =
most dropbacks last game among active QBs. Rows flagged "missed last game" or with an injury
status need a manual check.
