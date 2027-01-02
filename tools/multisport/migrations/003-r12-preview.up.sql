CREATE TABLE ms_nap_club_projection (
  club_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  native_reference_id BIGINT UNSIGNED NULL UNIQUE,
  source_system VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'NAP',
  source_entity VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'clubs',
  last_confirmed_version BIGINT UNSIGNED NULL,
  last_native_fingerprint CHAR(64) COLLATE utf8mb4_0900_bin NULL,
  state VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'pending',
  confirmed_at DATETIME(3) NULL,
  diagnostic_code VARCHAR(64) NULL,
  FOREIGN KEY (club_id) REFERENCES ms_clubs(id) ON DELETE RESTRICT,
  FOREIGN KEY (club_id, native_reference_id, source_system, source_entity)
    REFERENCES ms_club_source_ids(club_id, id, source_system, source_entity) ON DELETE RESTRICT,
  CHECK (source_system = 'NAP' AND source_entity = 'clubs'),
  CHECK (state IN ('pending','processing','confirmed','anomaly')),
  CHECK (last_native_fingerprint IS NULL OR native_reference_id IS NOT NULL),
  CHECK (state <> 'confirmed' OR (native_reference_id IS NOT NULL AND last_native_fingerprint IS NOT NULL
    AND COALESCE(last_confirmed_version,0) > 0 AND confirmed_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
