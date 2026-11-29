-- Schéma proposé pour l'historique. Toutes les références visent des tables dédiées.
-- L'identifiant NAP est une valeur de rapprochement vérifiée en lecture.
CREATE TABLE livepalmes_history_versions (
  id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE livepalmes_history_current (
  singleton TINYINT UNSIGNED PRIMARY KEY,
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  FOREIGN KEY (version_id) REFERENCES livepalmes_history_versions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO livepalmes_history_current (singleton, version_id) VALUES (1, NULL);

CREATE TABLE livepalmes_history_people (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(190) NOT NULL,
  birth_year SMALLINT UNSIGNED NULL,
  nap_id INT UNSIGNED NULL,
  PRIMARY KEY (version_id, id),
  UNIQUE KEY history_nap_id (version_id, nap_id),
  FOREIGN KEY (version_id) REFERENCES livepalmes_history_versions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE livepalmes_history_aliases (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  search_name VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (version_id, search_name, person_id),
  FOREIGN KEY (version_id, person_id) REFERENCES livepalmes_history_people (version_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE livepalmes_history_sources (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  url TEXT NULL,
  coverage VARCHAR(100) NULL,
  PRIMARY KEY (version_id, id),
  KEY history_source_year (version_id, year, id),
  FOREIGN KEY (version_id) REFERENCES livepalmes_history_versions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE livepalmes_history_clubs (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id VARCHAR(120) COLLATE utf8mb4_bin NOT NULL,
  name VARCHAR(255) NOT NULL,
  PRIMARY KEY (version_id, id),
  KEY history_club_name (version_id, name, id),
  FOREIGN KEY (version_id) REFERENCES livepalmes_history_versions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE livepalmes_history_awards (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  circuit ENUM('EDF', 'FR') NOT NULL,
  discipline VARCHAR(32) NOT NULL,
  kind VARCHAR(48) NOT NULL,
  event VARCHAR(255) NOT NULL,
  category VARCHAR(80) NULL,
  sex VARCHAR(16) NULL,
  medal_rank TINYINT UNSIGNED NOT NULL,
  chrono VARCHAR(40) NULL,
  club VARCHAR(120) COLLATE utf8mb4_bin NULL,
  entrant VARCHAR(255) NULL,
  source_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  source_page SMALLINT UNSIGNED NULL,
  PRIMARY KEY (version_id, id),
  KEY history_award_year (version_id, circuit, year, discipline, id),
  KEY history_club_award (version_id, club, circuit, year, id),
  FOREIGN KEY (version_id) REFERENCES livepalmes_history_versions (id),
  FOREIGN KEY (version_id, club) REFERENCES livepalmes_history_clubs (version_id, id),
  FOREIGN KEY (version_id, source_id) REFERENCES livepalmes_history_sources (version_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE livepalmes_history_members (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  award_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  member_order TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (version_id, person_id, year, award_id),
  UNIQUE KEY history_medal_per_member (version_id, award_id, person_id),
  FOREIGN KEY (version_id, person_id) REFERENCES livepalmes_history_people (version_id, id),
  FOREIGN KEY (version_id, award_id) REFERENCES livepalmes_history_awards (version_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE livepalmes_history_selections (
  version_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  person_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  edition_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  year SMALLINT UNSIGNED NOT NULL,
  label VARCHAR(255) NOT NULL,
  PRIMARY KEY (version_id, person_id, edition_id),
  KEY history_selection_year (version_id, person_id, year, edition_id),
  FOREIGN KEY (version_id, person_id) REFERENCES livepalmes_history_people (version_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
