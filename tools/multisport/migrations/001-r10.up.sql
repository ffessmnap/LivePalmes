CREATE TABLE ms_disciplines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'preparation',
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK (status IN ('preparation','pilote','ouverte','suspendue')),
  CHECK (version > 0),
  CHECK (CHAR_LENGTH(code) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_territories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(48) COLLATE utf8mb4_0900_bin NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  country_code CHAR(2) COLLATE utf8mb4_0900_bin NULL,
  type VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  parent_id BIGINT UNSIGNED NULL,
  routing_region_id BIGINT UNSIGNED NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (parent_id) REFERENCES ms_territories(id) ON DELETE RESTRICT,
  FOREIGN KEY (routing_region_id) REFERENCES ms_territories(id) ON DELETE RESTRICT,
  KEY ms_territories_parent (parent_id, active, id),
  CHECK (active IN (0,1)),
  CHECK (version > 0),
  CHECK (CHAR_LENGTH(code) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_territory_source_ids (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  territory_id BIGINT UNSIGNED NOT NULL,
  source_system VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  source_code VARCHAR(64) COLLATE utf8mb4_0900_bin NOT NULL,
  raw_label VARCHAR(150) NULL,
  verified_at DATETIME(3) NOT NULL,
  evidence_ref VARCHAR(255) NULL,
  UNIQUE (source_system, source_code),
  FOREIGN KEY (territory_id) REFERENCES ms_territories(id) ON DELETE RESTRICT,
  CHECK (CHAR_LENGTH(source_system) > 0 AND CHAR_LENGTH(source_code) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_seasons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  start_year SMALLINT UNSIGNED NOT NULL UNIQUE,
  label VARCHAR(9) COLLATE utf8mb4_0900_bin NOT NULL UNIQUE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL,
  current_marker TINYINT GENERATED ALWAYS AS (CASE WHEN status = 'current' THEN 1 ELSE NULL END) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (current_marker),
  CHECK (start_year BETWEEN 1000 AND 9998),
  CHECK (YEAR(start_date) = start_year AND MONTH(start_date) = 9 AND DAY(start_date) = 1),
  CHECK (YEAR(end_date) = start_year + 1 AND MONTH(end_date) = 8 AND DAY(end_date) = 31),
  CHECK (status IN ('planned','current','closed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_clubs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  official_name VARCHAR(200) NULL,
  short_name VARCHAR(64) NULL,
  country_code CHAR(2) COLLATE utf8mb4_0900_bin NULL,
  territory_id BIGINT UNSIGNED NULL,
  structure_status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'unknown',
  affiliation_status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'unknown',
  street_address VARCHAR(255) NULL,
  postal_code VARCHAR(20) NULL,
  city VARCHAR(120) NULL,
  general_email VARCHAR(254) NULL,
  phone VARCHAR(50) NULL,
  website VARCHAR(512) NULL,
  logo_ref VARCHAR(512) NULL,
  public_address BOOLEAN NOT NULL DEFAULT FALSE,
  public_postal_code BOOLEAN NOT NULL DEFAULT FALSE,
  public_email BOOLEAN NOT NULL DEFAULT FALSE,
  public_phone BOOLEAN NOT NULL DEFAULT FALSE,
  public_website BOOLEAN NOT NULL DEFAULT FALSE,
  name_search VARCHAR(200) NULL,
  short_name_search VARCHAR(64) NULL,
  city_search VARCHAR(120) NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  archived_at DATETIME(3) NULL,
  FOREIGN KEY (territory_id) REFERENCES ms_territories(id) ON DELETE RESTRICT,
  KEY ms_clubs_name (name_search, id),
  KEY ms_clubs_short_name (short_name_search, id),
  KEY ms_clubs_city (city_search, id),
  KEY ms_clubs_postal (postal_code, id),
  KEY ms_clubs_territory (territory_id, structure_status, id),
  CHECK (structure_status IN ('active','inactive','archived','unknown')),
  CHECK (affiliation_status IN ('active','inactive','unknown')),
  CHECK (version > 0),
  CHECK (public_address IN (0,1) AND public_postal_code IN (0,1) AND public_email IN (0,1)
    AND public_phone IN (0,1) AND public_website IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_club_federal_registrations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  club_id BIGINT UNSIGNED NOT NULL,
  federation_code VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  number_raw VARCHAR(80) COLLATE utf8mb4_0900_bin NOT NULL,
  number_normalized VARCHAR(80) COLLATE utf8mb4_0900_bin NOT NULL,
  source_system VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  confirmed_at DATETIME(3) NOT NULL,
  evidence_ref VARCHAR(255) NULL,
  UNIQUE (federation_code, number_normalized),
  UNIQUE (club_id, federation_code),
  FOREIGN KEY (club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  CHECK (CHAR_LENGTH(federation_code) > 0 AND CHAR_LENGTH(number_raw) > 0
    AND CHAR_LENGTH(number_normalized) > 0 AND CHAR_LENGTH(source_system) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_club_source_ids (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  club_id BIGINT UNSIGNED NOT NULL,
  source_system VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  source_entity VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  source_id VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  confirmed_at DATETIME(3) NOT NULL,
  evidence_ref VARCHAR(255) NULL,
  UNIQUE (source_system, source_entity, source_id),
  UNIQUE (club_id, id),
  UNIQUE (club_id, id, source_system, source_entity),
  FOREIGN KEY (club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  CHECK (CHAR_LENGTH(source_system) > 0 AND CHAR_LENGTH(source_entity) > 0 AND CHAR_LENGTH(source_id) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_accounts (
  firebase_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL PRIMARY KEY,
  status VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK (CHAR_LENGTH(firebase_uid) > 0),
  CHECK (status IN ('active','suspended')),
  CHECK (version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_capabilities (
  code VARCHAR(80) COLLATE utf8mb4_0900_bin NOT NULL PRIMARY KEY,
  scope_type VARCHAR(20) COLLATE utf8mb4_0900_bin NOT NULL,
  CHECK (CHAR_LENGTH(code) > 0),
  CHECK (scope_type IN ('general','national','regional','club'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_role_profiles (
  code VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL PRIMARY KEY,
  discipline_id BIGINT UNSIGNED NULL,
  FOREIGN KEY (discipline_id) REFERENCES ms_disciplines(id) ON DELETE RESTRICT,
  CHECK (CHAR_LENGTH(code) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_role_profile_versions (
  role_code VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  version BIGINT UNSIGNED NOT NULL,
  approved_at DATETIME(3) NOT NULL,
  approved_by_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  PRIMARY KEY (role_code, version),
  FOREIGN KEY (role_code) REFERENCES ms_role_profiles(code) ON DELETE RESTRICT,
  CHECK (version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_role_capabilities (
  role_code VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  role_version BIGINT UNSIGNED NOT NULL,
  capability_code VARCHAR(80) COLLATE utf8mb4_0900_bin NOT NULL,
  PRIMARY KEY (role_code, role_version, capability_code),
  FOREIGN KEY (role_code, role_version) REFERENCES ms_role_profile_versions(role_code, version) ON DELETE RESTRICT,
  FOREIGN KEY (capability_code) REFERENCES ms_capabilities(code) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_access_grants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  account_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
  role_code VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  role_version BIGINT UNSIGNED NOT NULL,
  scope_type VARCHAR(20) COLLATE utf8mb4_0900_bin NOT NULL,
  club_id BIGINT UNSIGNED NULL,
  discipline_id BIGINT UNSIGNED NULL,
  territory_id BIGINT UNSIGNED NULL,
  scope_key VARCHAR(160) COLLATE utf8mb4_0900_bin GENERATED ALWAYS AS
    (CONCAT(scope_type, ':', COALESCE(club_id,0), ':', COALESCE(discipline_id,0), ':', COALESCE(territory_id,0))) STORED,
  status VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL,
  effective_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NULL,
  revoked_at DATETIME(3) NULL,
  version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  actor_uid VARCHAR(128) COLLATE utf8mb4_0900_bin NULL,
  source_ref VARCHAR(255) NULL,
  UNIQUE (account_uid, role_code, scope_key),
  FOREIGN KEY (account_uid) REFERENCES ms_accounts(firebase_uid) ON DELETE RESTRICT,
  FOREIGN KEY (role_code, role_version) REFERENCES ms_role_profile_versions(role_code, version) ON DELETE RESTRICT,
  FOREIGN KEY (club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  FOREIGN KEY (discipline_id) REFERENCES ms_disciplines(id) ON DELETE RESTRICT,
  FOREIGN KEY (territory_id) REFERENCES ms_territories(id) ON DELETE RESTRICT,
  CHECK ((scope_type = 'general' AND club_id IS NULL AND discipline_id IS NULL AND territory_id IS NULL)
    OR (scope_type = 'club' AND club_id IS NOT NULL AND discipline_id IS NULL AND territory_id IS NULL)
    OR (scope_type = 'national' AND club_id IS NULL AND discipline_id IS NOT NULL AND territory_id IS NULL)
    OR (scope_type = 'regional' AND club_id IS NULL AND discipline_id IS NOT NULL AND territory_id IS NOT NULL)),
  CHECK (status IN ('active','revoked')),
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)),
  CHECK (expires_at IS NULL OR expires_at > effective_at),
  CHECK (version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE ms_sync_operations (
  operation_id CHAR(36) COLLATE utf8mb4_0900_bin NOT NULL PRIMARY KEY,
  entity_type VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL,
  entity_ref VARCHAR(36) COLLATE utf8mb4_0900_bin NOT NULL,
  entity_ref_type VARCHAR(8) COLLATE utf8mb4_0900_bin NOT NULL,
  entity_version BIGINT UNSIGNED NOT NULL,
  target_system VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  operation_kind VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL,
  payload_hash CHAR(64) COLLATE utf8mb4_0900_bin NOT NULL,
  payload JSON NOT NULL,
  state VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'pending',
  attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
  available_at DATETIME(3) NOT NULL,
  lease_until DATETIME(3) NULL,
  worker_id VARCHAR(100) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  confirmed_at DATETIME(3) NULL,
  target_receipt JSON NULL,
  last_error_code VARCHAR(64) NULL,
  UNIQUE (entity_type, entity_ref_type, entity_ref, entity_version, target_system, operation_kind),
  KEY ms_sync_available (state, available_at, operation_id),
  KEY ms_sync_entity (entity_type, entity_ref_type, entity_ref, target_system, entity_version),
  CHECK (state IN ('pending','processing','confirmed','anomaly')),
  CHECK (entity_ref_type IN ('bigint','uuid')),
  CHECK (REGEXP_LIKE(operation_id, '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', 'c')),
  CHECK ((entity_ref_type = 'bigint' AND REGEXP_LIKE(entity_ref, '^[1-9][0-9]{0,19}$', 'c')
    AND (CHAR_LENGTH(entity_ref) < 20 OR entity_ref <= '18446744073709551615'))
    OR (entity_ref_type = 'uuid' AND REGEXP_LIKE(entity_ref, '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', 'c'))),
  CHECK (REGEXP_LIKE(payload_hash, '^[0-9a-f]{64}$', 'c')),
  CHECK (entity_version > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
