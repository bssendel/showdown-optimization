"""Fetch DraftKings NFL Showdown salaries for the games in site/projections.json.

Uses DK's public lobby + draftables JSON (no login). Writes site/salaries.json:
{game_id: {"draft_group": id, "start": iso, "players": [{name, team, pos, cpt, flex, status}]}}
Fallback: any DraftKings salary CSV dropped into salaries/ (DK's "Export to CSV" file) is read too,
matched to its game by the two teams, and wins over the automatic pull for that game.
Never fails the build: on any error it logs and leaves salaries.json empty or unchanged.
"""
import csv, glob, json, os, re, sys, urllib.request, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, 'site')
UA = {'User-Agent': 'Mozilla/5.0 (showdown-projections)', 'Accept': 'application/json'}
LOBBY = 'https://www.draftkings.com/lobby/getcontests?sport=NFL'
DRAFTABLES = 'https://api.draftkings.com/draftgroups/v1/draftgroups/{}/draftables'
DK2NFLVERSE = {'LAR': 'LA', 'JAC': 'JAX', 'WSH': 'WAS', 'LVR': 'LV'}

def norm(s):  # same rule as the page's norm()
    return re.sub(r'(jr|sr|ii|iii|iv)$', '', re.sub(r'[^a-z]', '', str(s).lower()))

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return json.load(r)

def from_csvs(want):
    """Read DK salary CSVs from salaries/ -> {game_id: entry}."""
    out = {}
    for path in sorted(glob.glob(os.path.join(ROOT, 'salaries', '*.csv')), key=os.path.getmtime):
        try:
            rows = list(csv.DictReader(open(path, newline='', encoding='utf-8-sig')))
            rows = [{k.strip().lower(): (v or '').strip() for k, v in r.items() if k} for r in rows]
            teams = frozenset(DK2NFLVERSE.get(r['teamabbrev'], r['teamabbrev']) for r in rows if r.get('teamabbrev'))
            gid = want.get(teams)
            if not gid:
                print(f'{os.path.basename(path)}: teams {sorted(teams)} match no upcoming island game, skipped'); continue
            by = collections.defaultdict(dict)
            for r in rows:
                team = DK2NFLVERSE.get(r.get('teamabbrev'), r.get('teamabbrev'))
                key = (r.get('name'), team)
                slot = 'cpt' if re.search('cpt|captain', r.get('roster position', ''), re.I) else 'flex'
                d = by[key]; d.update(name=r.get('name'), team=team, pos=r.get('position'), status='')
                d[slot] = int(float(r.get('salary') or 0)); d[slot + '_id'] = r.get('id')
            players = [dict(d, cpt=d.get('cpt') or round(d.get('flex', 0) * 1.5)) for d in by.values() if d.get('flex')]
            out[gid] = dict(draft_group='csv:' + os.path.basename(path), players=players)
            print(f'{gid}: {len(players)} players from {os.path.basename(path)}')
        except Exception as e:
            print(f'{os.path.basename(path)}: could not read ({e!r})')
    return out

def main():
    proj = json.load(open(os.path.join(SITE, 'projections.json')))
    want = {frozenset((g['home'], g['away'])): g['game_id'] for g in proj['games']}
    out = {}
    try:
        out = pull(want)
    except Exception as e:
        print('DK pull skipped:', repr(e))
    out.update(from_csvs(want))  # a dropped-in CSV wins for its game
    finish(proj, want, out)

def pull(want):
    lobby = get(LOBBY)
    groups = lobby.get('DraftGroups') or lobby.get('draftGroups') or []
    # single-game draft groups only (showdown); classic slates have GameCount > 1
    single = [g for g in groups if g.get('GameCount') == 1]
    print(f'lobby: {len(groups)} draft groups, {len(single)} single-game')
    out = {}
    for g in single:
        dgid = g.get('DraftGroupId')
        try:
            d = get(DRAFTABLES.format(dgid))
        except Exception as e:
            print('draftables failed', dgid, e); continue
        rows = d.get('draftables', [])
        teams = frozenset(DK2NFLVERSE.get(r.get('teamAbbreviation'), r.get('teamAbbreviation')) for r in rows if r.get('teamAbbreviation'))
        gid = want.get(teams)
        if not gid:
            continue
        # each player appears once per roster slot; captain entry carries the higher salary
        by = collections.defaultdict(list)
        for r in rows:
            by[r.get('playerId') or r.get('displayName')].append(r)
        players = []
        for lst in by.values():
            lst = sorted([r for r in lst if r.get('salary')], key=lambda r: r['salary'])
            if not lst:
                continue
            sal = [r['salary'] for r in lst]
            r0 = lst[0]
            players.append(dict(name=r0.get('displayName'), team=DK2NFLVERSE.get(r0.get('teamAbbreviation'), r0.get('teamAbbreviation')),
                                pos=r0.get('position'), flex=sal[0], cpt=sal[-1] if len(sal) > 1 else round(sal[0] * 1.5),
                                status=r0.get('status') or '', flex_id=lst[0].get('draftableId'),
                                cpt_id=lst[-1].get('draftableId') if len(lst) > 1 else None))
        # prefer the main showdown group (most players / featured) if DK lists several for one game
        if gid not in out or len(players) > len(out[gid]['players']):
            out[gid] = dict(draft_group=dgid, start=g.get('StartDateEst') or g.get('StartDate'), players=players)
            print(f'{gid}: draft group {dgid}, {len(players)} players')
    return out

def finish(proj, want, out):
    json.dump(out, open(os.path.join(SITE, 'salaries.json'), 'w'))
    for gid, v in out.items():  # report projected players with no DK salary match
        keys = {norm(p['team']) + 'dst' if p['pos'] == 'DST' else norm(p['name']) for p in v['players']}
        miss = [p['player'] for p in proj['players'] if p['game_id'] == gid and
                (norm(p['team']) + 'dst' if p['pos'] == 'DST' else norm(p['player'])) not in keys]
        print(f'{gid}: unmatched projections: {miss or "none"}')
    missing = [gid for gid in want.values() if gid not in out]
    if missing:
        print('no DK showdown salaries yet for:', ', '.join(missing))

if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('DK salary fetch skipped:', repr(e))
        p = os.path.join(SITE, 'salaries.json')
        if not os.path.exists(p):
            json.dump({}, open(p, 'w'))
    sys.exit(0)
