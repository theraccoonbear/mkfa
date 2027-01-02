import { isGoogleMaps, isWebAddress } from '@mkfa/core/saved-places';
import { StyleSheet, Text } from 'react-native';
import { colours } from '../colours';
import { ExternalLink } from '../ExternalLink';
import type { ListedPlace } from './allPlaces';
import { CorrectActions } from './CorrectActions';
import type { Placing } from './corrections';
import { describeKinds } from './kindText';
import type { SavedPlaces } from './store';
import { titleOf } from './titleOf';

export const nameOf = (place: ListedPlace) => place.title ?? place.text ?? titleOf(place);

/** Where the kind is from, what each list says, the link, and what can be corrected. */
export function PlaceDetails({
  place,
  store,
  locate,
}: {
  place: ListedPlace;
  store: SavedPlaces;
  locate: (placing: Omit<Placing, 'back'>) => void;
}) {
  const { url, entries } = place;
  const { note } = describeKinds(place);
  return (
    <>
      {note !== '' && <Text style={styles.small}>{note}</Text>}
      {entries.map(({ list, note: own, tags, comment }, i) => (
        <Text key={i} style={styles.text}>
          {[`In ${list}`, own, comment, tags.join(', ')].filter(Boolean).join('\n')}
        </Text>
      ))}
      {/* The address comes from a file: nothing but a web page is opened. */}
      {url !== null && isWebAddress(url) && (
        <ExternalLink
          label={isGoogleMaps(url) ? 'Open in Google Maps' : 'Open link'}
          url={url}
          style={styles.link}
        />
      )}
      <CorrectActions place={place} store={store} locate={locate} />
    </>
  );
}

const styles = StyleSheet.create({
  text: { color: colours.nearBlack, fontSize: 16 },
  small: { color: colours.gray, fontSize: 14 },
  link: { alignSelf: 'flex-start', paddingVertical: 14, color: colours.link, fontSize: 16 },
});
