-- Search text now splits dotted, hyphenated and underscored words (see searchText in templates.service.ts).
-- Backfill the stored vector the same way: strip Hebrew points, then turn . - _ into spaces.
UPDATE "community_templates" SET "search" = to_tsvector('simple', regexp_replace(regexp_replace(
	"name" || ' ' || "description" || ' ' || array_to_string("tags", ' '),
	'[\u0591-\u05C7]', '', 'g'), '[._-]+', ' ', 'g'));
