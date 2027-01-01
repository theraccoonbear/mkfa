-- One-off research (#208): named places of Wisconsin and Minnesota from Overture Maps and from
-- OpenStreetMap (the GeoParquet files of OpenStreetMap US), and the Google Maps addresses among the
-- websites of Overture places in the US.
--
-- Run with DuckDB 2.0.1 in an empty directory outside the repository; reads about 2 GB.
--   duckdb -f scripts/research/place-data-extract.sql
SET memory_limit = '1500MB';
SET threads = 2;
SET preserve_insertion_order = false;
INSTALL httpfs; LOAD httpfs;
INSTALL spatial; LOAD spatial;
SET s3_region = 'us-west-2';
CREATE MACRO overture(theme) AS TABLE
  SELECT * FROM read_parquet('s3://overturemaps-us-west-2/release/2026-12-16.0/' || theme || '/*.parquet');
CREATE MACRO layercake(layer) AS TABLE
  SELECT * FROM read_parquet('https://data.openstreetmap.us/layercake/' || layer || '.parquet')
  WHERE bbox.xmin > -97.3 AND bbox.xmax < -86.2 AND bbox.ymin > 42.4 AND bbox.ymax < 49.5;

CREATE TABLE states AS
  SELECT right(region, 2) AS st, geometry AS g FROM overture('theme=divisions/type=division_area')
  WHERE region IN ('US-WI', 'US-MN') AND subtype = 'region' AND class = 'land';
COPY (SELECT st, ST_AsGeoJSON(ST_SimplifyPreserveTopology(g, 0.002)) AS g FROM states)
  TO 'states.ndjson' (FORMAT json);

-- sizes for the whole US need the columns of every state
COPY (
  SELECT names.primary AS name, basic_category AS bc, taxonomy.primary AS tp,
    taxonomy.hierarchy[1] AS l0, confidence AS conf, operating_status AS os,
    sources[1].dataset AS ds, bbox.xmin AS lon, bbox.ymin AS lat
  FROM overture('theme=places/type=place')
  WHERE bbox.xmin BETWEEN -125 AND -66.5 AND bbox.ymin BETWEEN 24 AND 49.5
    AND addresses[1].country = 'US'
) TO 'overture-us.parquet' (COMPRESSION zstd);
COPY (
  SELECT st, o.* FROM 'overture-us.parquet' o JOIN states ON ST_Contains(g, ST_Point(lon, lat))
  WHERE lon BETWEEN -97.3 AND -86.2 AND lat > 42.4 AND name IS NOT NULL
) TO 'overture.ndjson' (FORMAT json);

CREATE TABLE osm AS
  SELECT type AS t, id, name[1] AS name, {'amenity': amenity, 'historic': historic, 'leisure': leisure,
      'shop': shop, 'tourism': tourism, 'craft': craft, 'landuse': landuse, 'natural': "natural"} AS tags,
    (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
  FROM layercake('pois') WHERE name IS NOT NULL
  UNION ALL BY NAME
  SELECT type AS t, id, name[1] AS name, {'boundary': boundary, 'leisure': leisure} AS tags,
    (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
  FROM layercake('parks') WHERE name IS NOT NULL
  UNION ALL BY NAME
  SELECT type AS t, id, name, {'highway': highway} AS tags,
    (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
  FROM layercake('highways') WHERE name IS NOT NULL
    AND highway IN ('trailhead', 'path', 'footway', 'track', 'bridleway', 'cycleway');
COPY (SELECT st, o.* FROM osm o JOIN states ON ST_Contains(g, ST_Point(lon, lat)))
  TO 'osm.ndjson' (FORMAT json);

COPY (
  SELECT names.primary AS name, basic_category AS bc, websites[1] AS url
  FROM overture('theme=places/type=place')
  WHERE bbox.xmin BETWEEN -125 AND -66.5 AND bbox.ymin BETWEEN 24 AND 49.5
    AND websites[1] LIKE '%google.%0x%:0x%'
) TO 'ids.ndjson' (FORMAT json);

-- how much more there is in the 48 contiguous states than in the two
SELECT count(*) AS us, count(*) FILTER (ST_Contains((SELECT ST_Union_Agg(g) FROM states), ST_Point(lon, lat))) AS two
  FROM 'overture-us.parquet'
  WHERE l0 IN ('food_and_drink', 'shopping', 'lodging', 'arts_and_entertainment',
    'sports_and_recreation', 'cultural_and_historic') AND coalesce(os, '') <> 'permanently_closed';
SELECT count(*) AS outdoors_us FROM read_parquet('https://data.openstreetmap.us/layercake/pois.parquet')
  WHERE bbox.xmin > -125 AND bbox.xmax < -66.5 AND bbox.ymin > 24 AND bbox.ymax < 49.5
    AND name IS NOT NULL AND (leisure IN ('park', 'nature_reserve', 'playground')
      OR tourism IN ('camp_site', 'caravan_site'));
