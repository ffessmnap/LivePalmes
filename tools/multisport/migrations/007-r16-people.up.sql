CREATE TABLE ms_people (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(36) COLLATE utf8mb4_0900_bin NOT NULL UNIQUE,
  first_name VARCHAR(120) NULL,
  last_name VARCHAR(120) NULL,
  birth_date DATE NULL,
  sex_code VARCHAR(8) COLLATE utf8mb4_0900_bin NULL,
  nationality_code CHAR(2) COLLATE utf8mb4_0900_bin NULL,
  identity_status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  publication_status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'restricted',
  first_name_search VARCHAR(120) NULL,
  last_name_search VARCHAR(120) NULL,
  identity_match_key CHAR(64) COLLATE utf8mb4_0900_bin NULL,
  identity_version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  row_version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ms_people_identity (identity_match_key,id),
  KEY ms_people_name (last_name_search,first_name_search,birth_date,id),
  CHECK (identity_status IN ('identified','incomplete','review','archived','merged')),
  CHECK (publication_status IN ('restricted','identified','anonymized')),
  CHECK (identity_status <> 'identified' OR (first_name IS NOT NULL AND last_name IS NOT NULL AND birth_date IS NOT NULL AND sex_code IS NOT NULL AND identity_match_key IS NOT NULL)),
  CHECK (sex_code IS NULL OR sex_code IN ('F','M')),
  CHECK (identity_version > 0 AND row_version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_person_source_ids (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  person_id BIGINT UNSIGNED NOT NULL,
  source_system VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  source_entity VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  source_id VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  confirmed_at DATETIME(3) NOT NULL,
  evidence_ref VARCHAR(255) NULL,
  UNIQUE (source_system,source_entity,source_id),
  FOREIGN KEY (person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  KEY ms_people_source (person_id,id),
  CHECK (CHAR_LENGTH(source_system)>0 AND CHAR_LENGTH(source_entity)>0 AND CHAR_LENGTH(source_id)>0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_person_merges (
  source_person_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  target_person_id BIGINT UNSIGNED NOT NULL,
  reviewed_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  decision_ref VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (source_person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  FOREIGN KEY (target_person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  KEY ms_people_merge_target (target_person_id,source_person_id),
  CHECK (source_person_id <> target_person_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_federal_licenses (
  person_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  license_number_raw VARCHAR(100) NOT NULL,
  license_number_normalized VARCHAR(100) COLLATE utf8mb4_0900_bin NOT NULL UNIQUE,
  registration_status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'declared',
  federal_club_id BIGINT UNSIGNED NULL,
  federal_club_source_ref VARCHAR(128) NULL,
  federal_club_observed_at DATETIME(3) NULL,
  federal_club_source_code VARCHAR(32) COLLATE utf8mb4_0900_bin NULL,
  federal_validity_end_date DATE NULL,
  facts_observed_at DATETIME(3) NULL,
  source_code VARCHAR(32) COLLATE utf8mb4_0900_bin NULL,
  license_version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  FOREIGN KEY (federal_club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  CHECK (REGEXP_LIKE(license_number_normalized,'^[A-Z]-[0-9]{2}-[0-9]+$','c')),
  CHECK (registration_status IN ('declared','verified','review')),
  CHECK (license_version > 0),
  CHECK (registration_status <> 'verified' OR (facts_observed_at IS NOT NULL AND source_code IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_current_license_checks (
  person_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  season_id BIGINT UNSIGNED NOT NULL,
  expected_license_version BIGINT UNSIGNED NULL,
  expected_identity_version BIGINT UNSIGNED NOT NULL,
  verification_status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  checked_at DATETIME(3) NOT NULL,
  checked_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  source_code VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  evidence_ref VARCHAR(255) NULL,
  identity_concordance VARCHAR(20) COLLATE utf8mb4_0900_bin NOT NULL,
  validated_number VARCHAR(100) COLLATE utf8mb4_0900_bin NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  FOREIGN KEY (person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  FOREIGN KEY (season_id) REFERENCES ms_seasons(id) ON DELETE RESTRICT,
  CHECK (verification_status IN ('verified','to_check','expired','mismatch','ambiguous','not_found','inconclusive')),
  CHECK (identity_concordance IN ('matched','different','unknown')),
  CHECK (verification_status NOT IN ('verified','expired') OR (expected_license_version IS NOT NULL AND validated_number IS NOT NULL AND identity_concordance='matched')),
  CHECK (expected_identity_version > 0 AND version > 0 AND (expected_license_version IS NULL OR expected_license_version > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_current_discipline_license_decisions (
  person_id BIGINT UNSIGNED NOT NULL,
  discipline_id BIGINT UNSIGNED NOT NULL,
  season_id BIGINT UNSIGNED NOT NULL,
  expected_identity_version BIGINT UNSIGNED NOT NULL,
  expected_license_version BIGINT UNSIGNED NOT NULL,
  decision_code VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  source_code VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  decided_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  decided_at DATETIME(3) NOT NULL,
  evidence_ref VARCHAR(255) NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (person_id,discipline_id),
  FOREIGN KEY (person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  FOREIGN KEY (discipline_id) REFERENCES ms_disciplines(id) ON DELETE RESTRICT,
  FOREIGN KEY (season_id) REFERENCES ms_seasons(id) ON DELETE RESTRICT,
  CHECK (expected_identity_version>0 AND expected_license_version>0 AND version>0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_sport_memberships_current (
  person_id BIGINT UNSIGNED NOT NULL,
  discipline_id BIGINT UNSIGNED NOT NULL,
  season_id BIGINT UNSIGNED NOT NULL,
  club_id BIGINT UNSIGNED NOT NULL,
  roster_status VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL,
  effective_from DATE NULL,
  origin_type VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  decision_ref VARCHAR(255) NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (person_id,discipline_id,season_id),
  FOREIGN KEY (person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  FOREIGN KEY (season_id) REFERENCES ms_seasons(id) ON DELETE RESTRICT,
  FOREIGN KEY (club_id,discipline_id) REFERENCES ms_club_disciplines(club_id,discipline_id) ON DELETE RESTRICT,
  KEY ms_sport_members_club (club_id,discipline_id,season_id,roster_status,person_id),
  CHECK (roster_status IN ('active','inactive')),
  CHECK (origin_type IN ('initial','rollover','recovery','national_change','migration')),
  CHECK (version>0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_sport_membership_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  person_id BIGINT UNSIGNED NOT NULL,
  discipline_id BIGINT UNSIGNED NOT NULL,
  season_id BIGINT UNSIGNED NOT NULL,
  membership_version BIGINT UNSIGNED NOT NULL,
  previous_club_id BIGINT UNSIGNED NULL,
  represented_club_id BIGINT UNSIGNED NOT NULL,
  previous_roster_status VARCHAR(16) COLLATE utf8mb4_0900_bin NULL,
  effective_date DATE NULL,
  roster_status VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL,
  action VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  authorized_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  decision_ref VARCHAR(255) NULL,
  operation_id CHAR(36) COLLATE utf8mb4_0900_bin NOT NULL UNIQUE,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (person_id,discipline_id,season_id,membership_version),
  FOREIGN KEY (person_id,discipline_id,season_id) REFERENCES ms_sport_memberships_current(person_id,discipline_id,season_id) ON DELETE RESTRICT,
  FOREIGN KEY (previous_club_id,discipline_id) REFERENCES ms_club_disciplines(club_id,discipline_id) ON DELETE RESTRICT,
  FOREIGN KEY (represented_club_id,discipline_id) REFERENCES ms_club_disciplines(club_id,discipline_id) ON DELETE RESTRICT,
  CHECK (membership_version>0),
  CHECK (roster_status IN ('active','inactive') AND (previous_roster_status IS NULL OR previous_roster_status IN ('active','inactive'))),
  CHECK (action IN ('initial','rollover','recovery','national_change','migration','reactivation','withdrawal'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_sport_role_catalog (
  discipline_id BIGINT UNSIGNED NOT NULL,
  role_code VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  label VARCHAR(120) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (discipline_id,role_code),
  FOREIGN KEY (discipline_id) REFERENCES ms_disciplines(id) ON DELETE RESTRICT,
  CHECK (role_code <> 'swimmer' AND CHAR_LENGTH(role_code)>0 AND version>0 AND active IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_sport_functions (
  person_id BIGINT UNSIGNED NOT NULL,
  discipline_id BIGINT UNSIGNED NOT NULL,
  role_code VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  club_id BIGINT UNSIGNED NOT NULL,
  season_id BIGINT UNSIGNED NOT NULL,
  state VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (person_id,discipline_id,role_code,club_id,season_id),
  FOREIGN KEY (person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  FOREIGN KEY (discipline_id,role_code) REFERENCES ms_sport_role_catalog(discipline_id,role_code) ON DELETE RESTRICT,
  FOREIGN KEY (club_id,discipline_id) REFERENCES ms_club_disciplines(club_id,discipline_id) ON DELETE RESTRICT,
  FOREIGN KEY (season_id) REFERENCES ms_seasons(id) ON DELETE RESTRICT,
  KEY ms_sport_functions_club (club_id,discipline_id,season_id,role_code,state,person_id),
  CHECK (state IN ('active','inactive') AND version>0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_person_review_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  person_id BIGINT UNSIGNED NOT NULL,
  discipline_id BIGINT UNSIGNED NOT NULL,
  club_id BIGINT UNSIGNED NOT NULL,
  season_id BIGINT UNSIGNED NOT NULL,
  expected_identity_version BIGINT UNSIGNED NOT NULL,
  previous_identity JSON NOT NULL,
  proposed_identity JSON NOT NULL,
  reason VARCHAR(255) NOT NULL,
  requested_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  status VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'pending',
  pending_person BIGINT UNSIGNED GENERATED ALWAYS AS (CASE WHEN status='pending' THEN person_id ELSE NULL END) STORED,
  decided_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  decided_at DATETIME(3) NULL,
  decision_ref VARCHAR(255) NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (pending_person),
  FOREIGN KEY (person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  FOREIGN KEY (club_id,discipline_id) REFERENCES ms_club_disciplines(club_id,discipline_id) ON DELETE RESTRICT,
  FOREIGN KEY (season_id) REFERENCES ms_seasons(id) ON DELETE RESTRICT,
  KEY ms_person_reviews_scope (discipline_id,status,id),
  CHECK (status IN ('pending','approved','rejected')),
  CHECK ((status='pending' AND decided_at IS NULL AND decided_by_uid IS NULL) OR (status<>'pending' AND decided_at IS NOT NULL AND decided_by_uid IS NOT NULL)),
  CHECK (expected_identity_version>0 AND version>0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_person_changes (
  operation_id CHAR(36) COLLATE utf8mb4_0900_bin NOT NULL PRIMARY KEY,
  person_id BIGINT UNSIGNED NOT NULL,
  actor_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  action VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  request_hash CHAR(64) COLLATE utf8mb4_0900_bin NOT NULL,
  result JSON NOT NULL,
  recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (person_id) REFERENCES ms_people(id) ON DELETE RESTRICT,
  KEY ms_person_changes_person (person_id,recorded_at,operation_id),
  CHECK (CHAR_LENGTH(actor_uid)>0 AND CHAR_LENGTH(action)>0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
