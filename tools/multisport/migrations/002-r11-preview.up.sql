CREATE TABLE ms_club_disciplines (
  club_id BIGINT UNSIGNED NOT NULL,
  discipline_id BIGINT UNSIGNED NOT NULL,
  federal_practice VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'unknown',
  practice_source_ref VARCHAR(255) NULL,
  practice_checked_at DATETIME(3) NULL,
  operational_status VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'inactive',
  activated_at DATETIME(3) NULL,
  dormant_at DATETIME(3) NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (club_id, discipline_id),
  FOREIGN KEY (club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  FOREIGN KEY (discipline_id) REFERENCES ms_disciplines(id) ON DELETE RESTRICT,
  KEY ms_club_disciplines_discipline (discipline_id, operational_status, club_id),
  CHECK (federal_practice IN ('yes','no','unknown')),
  CHECK (operational_status IN ('inactive','active','dormant')),
  CHECK (version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_club_discipline_contacts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  club_id BIGINT UNSIGNED NOT NULL,
  discipline_id BIGINT UNSIGNED NOT NULL,
  function_label VARCHAR(100) NOT NULL,
  display_name VARCHAR(150) NULL,
  email VARCHAR(254) NULL,
  phone VARCHAR(50) NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ms_club_contact_active (club_id, discipline_id, active),
  FOREIGN KEY (club_id, discipline_id) REFERENCES ms_club_disciplines(club_id, discipline_id) ON DELETE RESTRICT,
  CHECK (version > 0),
  CHECK (active IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_club_links (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  predecessor_club_id BIGINT UNSIGNED NOT NULL,
  successor_club_id BIGINT UNSIGNED NOT NULL,
  relation_type VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  effective_date DATE NULL,
  evidence_ref VARCHAR(255) NULL,
  actor_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (predecessor_club_id, successor_club_id, relation_type),
  FOREIGN KEY (predecessor_club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  FOREIGN KEY (successor_club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  CHECK (predecessor_club_id <> successor_club_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_club_field_provenance (
  club_id BIGINT UNSIGNED NOT NULL,
  field_code VARCHAR(48) COLLATE utf8mb4_0900_bin NOT NULL,
  source_type VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  source_ref VARCHAR(255) NULL,
  approved_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  confirmed_at DATETIME(3) NOT NULL,
  club_version BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (club_id, field_code),
  FOREIGN KEY (club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  CHECK (source_type IN ('nap','federal_import','club','national')),
  CHECK (club_version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_federal_import_batches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source_system VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  dataset_date DATE NULL,
  source_ref VARCHAR(512) NOT NULL,
  content_hash CHAR(64) COLLATE utf8mb4_0900_bin NOT NULL,
  format_version VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  imported_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reviewed_at DATETIME(3) NULL,
  applied_at DATETIME(3) NULL,
  UNIQUE (source_system, content_hash, format_version),
  CHECK (REGEXP_LIKE(content_hash, '^[0-9a-f]{64}$', 'c'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_federal_import_rows (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  batch_id BIGINT UNSIGNED NOT NULL,
  source_row_number INT UNSIGNED NOT NULL,
  source_key VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  staging_group_key VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  raw_data JSON NOT NULL,
  normalized_data JSON NULL,
  proposed_club_id BIGINT UNSIGNED NULL,
  expected_club_version BIGINT UNSIGNED NULL,
  outcome VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  match_reason VARCHAR(255) NULL,
  review_status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  reviewed_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  reviewed_at DATETIME(3) NULL,
  operation_id CHAR(36) COLLATE utf8mb4_0900_bin NULL,
  UNIQUE (batch_id, source_row_number),
  UNIQUE (operation_id),
  KEY ms_import_rows_review (batch_id, review_status, id),
  KEY ms_import_rows_group (batch_id, staging_group_key, source_row_number),
  KEY ms_import_rows_club (proposed_club_id, id),
  FOREIGN KEY (batch_id) REFERENCES ms_federal_import_batches(id) ON DELETE RESTRICT,
  FOREIGN KEY (proposed_club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  CHECK (source_row_number > 0),
  CHECK (outcome IN ('matched','new','review','invalid')),
  CHECK ((outcome = 'matched' AND proposed_club_id IS NOT NULL AND COALESCE(expected_club_version,0) > 0)
    OR (outcome <> 'matched' AND proposed_club_id IS NULL AND expected_club_version IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_club_change_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  action VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  club_id BIGINT UNSIGNED NULL,
  requested_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  expected_club_version BIGINT UNSIGNED NULL,
  proposed_fields JSON NOT NULL,
  reason TEXT NULL,
  evidence_ref VARCHAR(512) NULL,
  source_import_row_id BIGINT UNSIGNED NULL,
  status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  decided_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  decided_at DATETIME(3) NULL,
  decision_reason TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  FOREIGN KEY (source_import_row_id) REFERENCES ms_federal_import_rows(id) ON DELETE RESTRICT,
  KEY ms_club_change_status (status, created_at, id),
  KEY ms_club_change_club (club_id, status),
  CHECK ((club_id IS NULL AND expected_club_version IS NULL)
    OR (club_id IS NOT NULL AND COALESCE(expected_club_version,0) > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_club_changes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  club_id BIGINT UNSIGNED NOT NULL,
  operation_id CHAR(36) COLLATE utf8mb4_0900_bin NOT NULL UNIQUE,
  resulting_version BIGINT UNSIGNED NOT NULL,
  action VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  actor_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  source_ref VARCHAR(255) NULL,
  before_values JSON NOT NULL,
  after_values JSON NOT NULL,
  changed_at DATETIME(3) NOT NULL,
  UNIQUE (club_id, resulting_version),
  KEY ms_club_changes_date (club_id, changed_at),
  FOREIGN KEY (club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  CHECK (resulting_version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
