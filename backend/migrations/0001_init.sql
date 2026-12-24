-- The crowd map's storage. Four tables.
--
-- Nothing here can hold an IP address, a user agent, a time of day, a date, a
-- level, or any text a person typed: there is no column for them, and every
-- column that exists is constrained to a short list of values or to a hash.
-- The Worker validates before it writes; these constraints are the second
-- lock, so a mistake in the Worker cannot store what the design forbids.
-- test/schema.test.ts checks each constraint and that the lists below match
-- the ones in src/core.

CREATE TABLE contributions (
  -- SHA-256 of the record handle the device made. Never the handle itself.
  rid_hash TEXT PRIMARY KEY CHECK (length(rid_hash) = 64 AND rid_hash NOT GLOB '*[^0-9a-f]*'),
  -- SHA-256 of the device's pseudonym for this month. Never the pseudonym itself.
  pseudonym_hash TEXT NOT NULL CHECK (length(pseudonym_hash) = 64 AND pseudonym_hash NOT GLOB '*[^0-9a-f]*'),
  month TEXT NOT NULL CHECK (
    length(month) = 7 AND month GLOB '20[0-9][0-9]-[01][0-9]'
    AND substr(month, 6, 2) BETWEEN '01' AND '12'
  ),
  area TEXT NOT NULL CHECK (area IN ('Arbutus Ridge', 'Downtown', 'Dunbar-Southlands', 'Fairview', 'Grandview-Woodland', 'Hastings-Sunrise', 'Kensington-Cedar Cottage', 'Kerrisdale', 'Killarney', 'Kitsilano', 'Marpole', 'Mount Pleasant', 'Oakridge', 'Renfrew-Collingwood', 'Riley Park', 'Shaughnessy', 'South Cambie', 'Strathcona', 'Sunset', 'Victoria-Fraserview', 'West End', 'West Point Grey')),
  day_type TEXT NOT NULL CHECK (day_type IN ('weekday', 'weekend')),
  day_part TEXT NOT NULL CHECK (day_part IN ('night', 'morning', 'afternoon', 'evening')),
  category TEXT NOT NULL CHECK (category IN ('construction', 'music', 'voices', 'impact', 'machinery', 'vehicles', 'animals', 'alarm', 'other')),
  length TEXT NOT NULL CHECK (length IN ('under-5-min', '5-to-60-min', 'over-1-h')),
  measured INTEGER NOT NULL CHECK (measured IN (0, 1))
) STRICT, WITHOUT ROWID;

CREATE INDEX contributions_month_area ON contributions (month, area);
CREATE INDEX contributions_pseudonym ON contributions (pseudonym_hash);

-- A pseudonym belongs to one month and one area. One device cannot report for
-- every neighbourhood under one name.
CREATE TRIGGER contributions_one_area_one_month
BEFORE INSERT ON contributions
WHEN EXISTS (
  SELECT 1 FROM contributions
  WHERE pseudonym_hash = NEW.pseudonym_hash AND (area <> NEW.area OR month <> NEW.month)
)
BEGIN
  SELECT RAISE(ABORT, 'pseudonym is bound to another area or month');
END;

-- A pseudonym holds at most 60 records.
CREATE TRIGGER contributions_month_cap
BEFORE INSERT ON contributions
WHEN (SELECT count(*) FROM contributions WHERE pseudonym_hash = NEW.pseudonym_hash) >= 60
BEGIN
  SELECT RAISE(ABORT, 'pseudonym is at its limit');
END;

-- A stored record is never changed, only deleted.
CREATE TRIGGER contributions_no_update
BEFORE UPDATE ON contributions
BEGIN
  SELECT RAISE(ABORT, 'contributions are immutable');
END;

-- Rate limits. `key` is a pseudonym hash, or a keyed hash of a network prefix
-- made with that day's salt, or a fixed word for the whole service. Rows are
-- deleted when they are two days old. One kind of row lives longer: how many
-- new pseudonyms a network has introduced this month, keyed with a salt for
-- the month and filed under "day" 39 of it, deleted on the 2nd of the next.
CREATE TABLE counters (
  key TEXT NOT NULL CHECK (length(key) BETWEEN 3 AND 80),
  day TEXT NOT NULL CHECK (day GLOB '20[0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  n INTEGER NOT NULL CHECK (n >= 0),
  PRIMARY KEY (key, day)
) STRICT, WITHOUT ROWID;

-- One random salt a day, and one a month, for hashing network prefixes.
-- Deleted with the counters they key, after which the hashes cannot be
-- recomputed by anyone.
CREATE TABLE salts (
  day TEXT PRIMARY KEY CHECK (day GLOB '20[0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  salt BLOB NOT NULL CHECK (length(salt) = 32)
) STRICT, WITHOUT ROWID;

-- The only table the public can read, and only through GET /v1/cells. Each row
-- is the output of aggregateArea() for a closed month: ranges and rounded
-- shares, with at least 20 contributors behind the row and 5 behind each figure.
CREATE TABLE published (
  month TEXT NOT NULL CHECK (length(month) = 7 AND month GLOB '20[0-9][0-9]-[01][0-9]'),
  area TEXT NOT NULL CHECK (area IN ('Arbutus Ridge', 'Downtown', 'Dunbar-Southlands', 'Fairview', 'Grandview-Woodland', 'Hastings-Sunrise', 'Kensington-Cedar Cottage', 'Kerrisdale', 'Killarney', 'Kitsilano', 'Marpole', 'Mount Pleasant', 'Oakridge', 'Renfrew-Collingwood', 'Riley Park', 'Shaughnessy', 'South Cambie', 'Strathcona', 'Sunset', 'Victoria-Fraserview', 'West End', 'West Point Grey')),
  cell TEXT NOT NULL CHECK (json_valid(cell)),
  PRIMARY KEY (month, area)
) STRICT, WITHOUT ROWID;
