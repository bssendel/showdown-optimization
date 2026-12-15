"""Backtest: project past weeks with only prior data, grade vs actual DK points.
Usage: python pipeline/backtest.py 11 12 13 14"""
import sys, os, subprocess, numpy as np, pandas as pd
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.environ.get('SHOWDOWN_DATA', os.path.join(ROOT, 'data'))
TMP = os.path.join(ROOT, 'backtest_out')

def actual_dk(p):
    p = p[p.two_point_attempt != 1]
    pts = {}
    def add(ids, vals):
        for i, v in zip(ids, vals):
            if isinstance(i, str): pts[i] = pts.get(i, 0) + v
    pa = p[p.pass_attempt == 1]
    add(pa.passer_player_id, 0.04 * pa.passing_yards.fillna(0) + 4 * pa.pass_touchdown.fillna(0) - pa.interception.fillna(0))
    add(pa.receiver_player_id, 0.1 * pa.receiving_yards.fillna(0) + pa.complete_pass.fillna(0) + 6 * pa.pass_touchdown.fillna(0))
    ra = p[p.rush_attempt == 1]
    add(ra.rusher_player_id, 0.1 * ra.rushing_yards.fillna(0) + 6 * ra.rush_touchdown.fillna(0))
    fl = p[p.fumble_lost == 1]
    add(fl.fumbled_1_player_id, -np.ones(len(fl)))
    for col, th in (('passing_yards', 300), ('rushing_yards', 100), ('receiving_yards', 100)):
        idc = {'passing_yards': 'passer_player_id', 'rushing_yards': 'rusher_player_id', 'receiving_yards': 'receiver_player_id'}[col]
        tot = p.groupby(idc)[col].sum()
        for i, v in tot.items():
            if v >= th: pts[i] = pts.get(i, 0) + 3
    fg = p[p.field_goal_result == 'made']
    add(fg.kicker_player_id, np.where(fg.kick_distance >= 50, 5, np.where(fg.kick_distance >= 40, 4, 3)))
    xp = p[p.extra_point_result == 'good']
    add(xp.kicker_player_id, np.ones(len(xp)))
    return pts

pbp = pd.read_parquet(os.path.join(DATA, 'play_by_play_2026.parquet'))
rows = []
for w in map(int, sys.argv[1:]):
    out = os.path.join(TMP, f'wk{w}')
    subprocess.run([sys.executable, os.path.join(ROOT, 'pipeline/build_projections.py'), '--asof-week', str(w),
                    '--sims', '3000', '--out', out], check=True, stdout=subprocess.DEVNULL)
    pr = pd.read_csv(os.path.join(out, 'projections.csv'))
    pr = pr[pr.pos != 'DST']
    for gid, d in pr.groupby('game_id'):
        act = actual_dk(pbp[pbp.game_id == gid])
        d = d.assign(actual=d.pid.map(lambda i: act.get(i, 0.0)), week=w)
        rows.append(d)
bt = pd.concat(rows)
bt.to_csv(os.path.join(TMP, 'graded.csv'), index=False)
bt['pgrp'] = bt.pos.where(bt.pos.isin(['QB', 'RB', 'WR', 'TE', 'K']), 'other')
g = bt.groupby('pgrp').apply(lambda d: pd.Series(dict(n=len(d), proj_mean=d.flex_mean.mean(), actual=d.actual.mean(),
        beat_median=(d.actual > d.flex_median).mean(), beat_ceiling=(d.actual > d.flex_ceiling).mean(),
        mae=(d.actual - d.flex_median).abs().mean(), corr=np.corrcoef(d.flex_mean, d.actual)[0, 1])))
print(g.round(3).to_string())
top = bt[bt.flex_mean >= 8]
print('players proj>=8:', len(top), 'beat median', round((top.actual > top.flex_median).mean(), 3),
      'beat ceiling', round((top.actual > top.flex_ceiling).mean(), 3), 'bias', round((top.actual - top.flex_mean).mean(), 2))
