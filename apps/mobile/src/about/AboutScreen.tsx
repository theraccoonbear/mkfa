import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MAP_CREDITS } from '../Attribution';
import { build } from '../build';
import { colours } from '../colours';
import { ExternalLink } from '../ExternalLink';
import { Header } from '../Header';
import { TerrainCredit } from '../history/TerrainCredit';
import { Drawing } from '../Illustration';
import { BOUNDARIES_NOTE } from '../land/describe';
import { sources } from '../land/sources';
import { LicenceTexts } from './LicenceTexts';
import { APP_LINKS, PLACE_CREDITS, TERMS, type Link } from './links';
import { LOCKUP, LOCKUP_VIEW_BOX } from './lockup';

/** What the app is, which build this is, and whose data it shows (ADR-1174). Asks for nothing. */
export function AboutScreen({ back }: { back: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <Header title="About mkfa" back={back} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
            paddingBottom: insets.bottom + 16,
          },
        ]}
      >
        {/* The title says the same, so screen readers skip it. */}
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          testID="lockup"
          style={styles.lockup}
        >
          <Drawing viewBox={LOCKUP_VIEW_BOX} shapes={LOCKUP} />
        </View>
        <Title>Mapper with Key Facilitated Ablation</Title>
        <Text style={styles.text}>
          KFA, the clean-up of the GPS track, keeps implausible positions out of the drawn route and
          the statistics, or puts estimates in their place; the recorded positions never change.
        </Text>

        <Title>This build</Title>
        <Text selectable style={styles.text}>
          {`Version ${build.version}\nCommit ${build.commit ?? 'not known'}`}
        </Text>
        <Text style={styles.note}>
          There are no version numbers yet, so the commit tells which build this is. Both lines can
          be selected and copied into a report.
        </Text>

        <Title>No assurance</Title>
        <Text style={styles.text}>
          {BOUNDARIES_NOTE} Boundaries and owners can be wrong, missing or out of date. The app
          gives no assurance of accuracy and no legal advice.
        </Text>

        <Title>Map, land and height data</Title>
        <Text style={styles.text}>These data keep their own terms. The map is from:</Text>
        <Links links={MAP_CREDITS} />
        <Text style={styles.text}>
          Land and owners are from the sources below. Each answer on the map screen names its
          source, the date of the data and the credit that belongs to it.
        </Text>
        {sources.map(({ source: { id, name } }) => (
          <Text key={id} style={styles.text}>
            • {name}
          </Text>
        ))}
        <Text style={styles.text}>
          Heights: <TerrainCredit />
        </Text>
        <Text style={styles.text}>
          Kinds and positions of saved places, in Minnesota and Wisconsin: outdoors from
          OpenStreetMap, under the Open Database License; everything else from Overture Maps, under
          CDLA Permissive 2.0, Apache 2.0 (Foursquare) and CC0 (AllThePlaces).
        </Text>
        <Links links={PLACE_CREDITS} />
        <LicenceTexts />
        <Text style={styles.text}>What is known of the terms is kept with the source code:</Text>
        <Links links={TERMS} />

        <Title>Source code and problems</Title>
        <Links links={APP_LINKS} />
        <Text style={styles.note}>
          Reports are public and need a GitHub account. Leave out places and recordings that should
          stay private. Links open in the browser and need a connection; the app adds nothing about
          you to them.
        </Text>
      </ScrollView>
    </View>
  );
}

const Title = ({ children }: { children: string }) => (
  <Text role="heading" aria-level={2} style={styles.title}>
    {children}
  </Text>
);

/** Each on a line of its own, high enough for a finger. */
const Links = ({ links }: { links: readonly Link[] }) => (
  <View>
    {links.map(({ label, url }) => (
      <ExternalLink key={url} label={label} url={url} style={styles.link} />
    ))}
  </View>
);

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 12 },
  lockup: { alignSelf: 'center', width: '100%', maxWidth: 360, aspectRatio: 3 },
  title: { marginTop: 8, color: colours.nearBlack, fontSize: 18, fontWeight: '600' },
  text: { color: colours.nearBlack, fontSize: 16 },
  note: { color: colours.gray, fontSize: 14 },
  link: { alignSelf: 'flex-start', paddingVertical: 14, color: colours.link, fontSize: 16 },
});
