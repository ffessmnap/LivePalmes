CREATE TABLE ms_discipline_changes (
  operation_id CHAR(36) COLLATE utf8mb4_0900_bin NOT NULL PRIMARY KEY,
  discipline_id BIGINT UNSIGNED NOT NULL,
  actor_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  action VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL,
  request_hash CHAR(64) COLLATE utf8mb4_0900_bin NOT NULL,
  changed BOOLEAN NOT NULL,
  before_values JSON NULL,
  after_values JSON NOT NULL,
  changed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (discipline_id) REFERENCES ms_disciplines(id) ON DELETE RESTRICT,
  KEY ms_discipline_changes_discipline (discipline_id, changed_at, operation_id),
  CHECK (CHAR_LENGTH(actor_uid) > 0),
  CHECK (action IN ('create','update')),
  CHECK (changed IN (0,1)),
  CHECK ((action = 'create' AND changed = TRUE AND before_values IS NULL)
    OR (action = 'update' AND before_values IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
