import { colours } from '../colours';
import { ExternalLink } from '../ExternalLink';

/** Every source of the tiles with the words that it asks for. */
const TERRAIN_CREDITS = 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md';

/** The credit that the terrain data ask for (ADR-1110), to stand in a text after "Heights:". */
export const TerrainCredit = () => (
  <>
    <ExternalLink label="Terrain Tiles" url={TERRAIN_CREDITS} style={{ color: colours.link }} />,
    with 3DEP, SRTM and GMTED2010 data courtesy of the U.S. Geological Survey, and others.
  </>
);
