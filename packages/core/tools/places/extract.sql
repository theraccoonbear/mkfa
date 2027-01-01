-- The named places of the covered states from Overture Maps and OpenStreetMap, for build.ts, which
-- sets the variables of the environment and runs this in the directory for the results.
SET memory_limit = '1500MB';
SET threads = 2;
SET preserve_insertion_order = false;
SET http_retries = 8;
INSTALL httpfs; LOAD httpfs;
SET ca_cert_file = getenv('SSL_CERT_FILE');
INSTALL spatial; LOAD spatial;
SET s3_region = 'us-west-2';

CREATE TABLE states AS
  SELECT STUSPS AS st, geom AS g FROM ST_Read('/vsizip/' || getenv('STATES_FILE'))
  WHERE list_contains(string_split(getenv('STATES'), ','), STUSPS);
COPY (SELECT st, ST_AsGeoJSON(ST_SimplifyPreserveTopology(g, 0.002)) AS g FROM states ORDER BY st)
  TO 'states.ndjson' (FORMAT json);
CREATE TABLE area AS
  SELECT min(ST_XMin(g)) AS west, max(ST_XMax(g)) AS east, min(ST_YMin(g)) AS south,
    max(ST_YMax(g)) AS north FROM states;
SET VARIABLE west = (SELECT west FROM area);
SET VARIABLE east = (SELECT east FROM area);
SET VARIABLE south = (SELECT south FROM area);
SET VARIABLE north = (SELECT north FROM area);

CREATE TABLE overture AS
  SELECT names.primary AS name, basic_category AS bc, taxonomy.primary AS tp,
    taxonomy.hierarchy[1] AS l0, operating_status AS os, bbox.xmin AS lon, bbox.ymin AS lat
  FROM read_parquet('s3://overturemaps-us-west-2/release/' || getenv('OVERTURE_RELEASE')
    || '/theme=places/type=place/*.parquet')
  WHERE bbox.xmin BETWEEN getvariable('west') AND getvariable('east')
    AND bbox.ymin BETWEEN getvariable('south') AND getvariable('north')
    AND names.primary IS NOT NULL;
COPY (SELECT o.* FROM overture o JOIN states ON ST_Contains(g, ST_Point(lon, lat)))
  TO 'overture.ndjson' (FORMAT json);

CREATE MACRO layercake(layer) AS TABLE
  SELECT * FROM read_parquet('https://data.openstreetmap.us/layercake/' || layer || '.parquet')
  WHERE bbox.xmin > getvariable('west') - 1 AND bbox.xmax < getvariable('east') + 1
    AND bbox.ymin > getvariable('south') - 1 AND bbox.ymax < getvariable('north') + 1;
CREATE TABLE osm AS
  SELECT name[1] AS name, {'amenity': amenity, 'historic': historic, 'leisure': leisure,
      'shop': shop, 'tourism': tourism, 'craft': craft, 'landuse': landuse, 'natural': "natural"} AS tags,
    (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
  FROM layercake('pois') WHERE name IS NOT NULL
  UNION ALL BY NAME
  SELECT name[1] AS name, {'boundary': boundary, 'leisure': leisure} AS tags,
    (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
  FROM layercake('parks') WHERE name IS NOT NULL
  UNION ALL BY NAME
  SELECT name, {'highway': highway} AS tags,
    (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
  FROM layercake('highways') WHERE name IS NOT NULL
    AND highway IN ('trailhead', 'path', 'footway', 'track', 'bridleway', 'cycleway');
COPY (SELECT o.* FROM osm o JOIN states ON ST_Contains(g, ST_Point(lon, lat)))
  TO 'osm.ndjson' (FORMAT json);
