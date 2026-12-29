-- Register the Ward Zero survival escape score leaderboard.
INSERT IGNORE INTO game_lb_boards
  (namespace, id, rules_version, direction, min_score, max_score, min_duration_ms, max_duration_ms, `open`)
VALUES
  ('production', 'wardzero-escape-v1', 'v1', 'desc', 0, 1000000, 1000, 1800000, TRUE);
