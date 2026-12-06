# r177 fleet consolidation (v0.3.0-trial.37 = 07fda2eed)

| evidence dir | mode | verdict | checks | failed |
| --- | --- | --- | --- | --- |
| r177-w1-coldretry | coldretry | PASS | 9/9 |  |
| r177-w1-presetrow | presetrow | PASS | 4/4 |  |
| r177-w1-regression | regression | PASS | 4/4 |  |
| r177-w2-coldretry | coldretry | PASS | 9/9 |  |
| r177-w2-preset | preset | PASS | 4/4 |  |
| r177-w2-presetrow-negctl | presetrow | FAIL | 0/1 | a Team row naming a shipped preset STARTS a root with an officer-bearing blueprint (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED) |
| r177-w3-conflict | conflict | PASS | 6/6 |  |
| r177-w3-preset | preset | FAIL | 4/7 | a team with an officer-bearing blueprint STARTS on preset team-standard (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED); a team with an officer-bearing blueprint STARTS on preset team-cordis (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED); a team with an officer-bearing blueprint STARTS on preset <default> (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED) |
| r177-w3-presetrow | presetrow | PASS | 4/4 |  |
| r177-w4-conflict | conflict | PASS | 6/6 |  |
| r177-w4-preset | preset | PASS | 4/4 |  |

NON-PASS LANES: r177-w3-preset
