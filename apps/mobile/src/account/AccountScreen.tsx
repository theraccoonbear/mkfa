import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../Button';
import { Header } from '../Header';
import type { Account, AccountState, Notice } from './account';
import type { Provider } from './api';
import { NAMES, ProviderButton } from './ProviderButton';

/** Signing in and what belongs to it. Everything else in the app works without. */
export function AccountScreen({ account, back }: { account: Account; back: () => void }) {
  const insets = useSafeAreaInsets();
  const state = useSyncExternalStore(account.subscribe, account.state);
  const { signedIn, waiting, notice } = state;
  useEffect(() => {
    void account.refresh();
    return account.leave;
  }, [account]);

  return (
    <View style={styles.screen}>
      <Header title="Account" back={back} />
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
        <View role="status" accessibilityLiveRegion="polite">
          {notice && <Text style={styles.notice}>{textOf(notice)}</Text>}
        </View>
        {signedIn === undefined && <Text style={styles.text}>One moment…</Text>}
        {signedIn === false && <SignedOut account={account} state={state} />}
        {signedIn === true && <SignedIn account={account} state={state} />}
        {waiting && (
          <Text style={styles.text}>
            Go on at the page of {NAMES[waiting]} in the browser. If it is closed, begin again here.
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

interface Part {
  account: Account;
  state: AccountState;
}

function SignedOut({ account, state: { offered, notice, busy } }: Part) {
  return (
    <>
      <Text style={styles.text}>
        You are not signed in, and you do not have to be: mkfa works without an account. An account
        is meant for having your recordings on several devices. That is not ready yet, so for now
        your recordings stay on this device either way.
      </Text>
      {offered && offered.length > 0 && !busy && (
        <>
          <Providers providers={offered} begin={account.begin} />
          <Text style={styles.small}>
            The company you choose learns that you use mkfa. Of what it says about you, mkfa keeps
            only the number by which it knows you: no name and no email address.
          </Text>
        </>
      )}
      {offered?.length === 0 && (
        <Text style={styles.text}>Signing in is not possible at the moment.</Text>
      )}
      <Progress account={account} missing={!offered} failed={notice?.kind === 'unreachable'} />
    </>
  );
}

function SignedIn({ account, state: { offered, linked, notice, busy } }: Part) {
  const [asking, setAsking] = useState(false);
  const more = linked && offered?.filter((provider) => !linked.includes(provider));
  if (asking) {
    return (
      <>
        <Text style={styles.text}>
          Delete your account for good, with everything the server keeps for it? The recordings on
          this device stay.
        </Text>
        <View style={styles.buttons}>
          <Button
            label="Delete"
            onPress={() => {
              setAsking(false);
              return account.deleteAccount();
            }}
          />
          <Button label="Keep" onPress={() => setAsking(false)} plain />
        </View>
      </>
    );
  }
  return (
    <>
      <Text style={styles.text}>You are signed in.</Text>
      <Progress account={account} missing={!linked} failed={notice?.kind === 'unreachable'} />
      {linked && (
        <View style={styles.group}>
          <Text role="heading" aria-level={2} style={styles.heading}>
            Ways to sign in
          </Text>
          {linked.map((provider) => (
            <View key={provider} style={styles.linked}>
              <Text style={[styles.text, styles.name]}>{NAMES[provider]}</Text>
              {linked.length > 1 && !busy && (
                <Button
                  label={`Remove ${NAMES[provider]}`}
                  onPress={() => account.unlink(provider)}
                  plain
                  narrow
                />
              )}
            </View>
          ))}
        </View>
      )}
      {more && more.length > 0 && !busy && (
        <View style={styles.group}>
          <Text role="heading" aria-level={2} style={styles.heading}>
            Add another way
          </Text>
          <Providers providers={more} begin={account.begin} />
        </View>
      )}
      {busy ? (
        <Text style={styles.text}>One moment…</Text>
      ) : (
        <View style={styles.buttons}>
          <Button label="Sign out" onPress={account.signOut} plain />
          <Button label="Sign out everywhere" onPress={account.signOutEverywhere} plain />
          <Button label="Delete account" onPress={() => setAsking(true)} plain />
        </View>
      )}
    </>
  );
}

function Providers({
  providers,
  begin,
}: {
  providers: readonly Provider[];
  begin: (provider: Provider) => Promise<void>;
}) {
  return (
    <View style={styles.group}>
      {providers.map((provider) => (
        <ProviderButton key={provider} provider={provider} onPress={() => void begin(provider)} />
      ))}
    </View>
  );
}

/** While something the screen needs has not come from the server. */
function Progress({
  account,
  missing,
  failed,
}: {
  account: Account;
  missing: boolean;
  failed: boolean;
}) {
  if (!missing) return null;
  if (!failed) return <Text style={styles.text}>Asking the server…</Text>;
  return (
    <View style={styles.buttons}>
      <Button label="Try again" onPress={account.refresh} plain />
    </View>
  );
}

function textOf(notice: Notice): string {
  switch (notice.kind) {
    case 'declined':
      return `${NAMES[notice.provider]} was not allowed to confirm who you are, so nothing has changed.`;
    case 'failed':
      return `That did not work with ${NAMES[notice.provider]}. Nothing has changed; you can try again.`;
    case 'linked':
      return `You can now sign in with ${NAMES[notice.provider]} too.`;
    case 'unlinked':
      return (
        `${NAMES[notice.provider]} is removed. Devices that are signed in stay so. If somebody else ` +
        'may have used it, sign out everywhere.'
      );
    case 'identityInUse':
      return `That ${NAMES[notice.provider]} account belongs to another account of mkfa.`;
    case 'alreadyLinked':
      return `Your account already has another ${NAMES[notice.provider]} account.`;
    case 'lastProvider':
      return 'The only way to sign in cannot be removed.';
    case 'ended':
      return 'Your sign-in has ended. Your recordings are still on this device.';
    case 'signedOut':
      return 'You are signed out. Your recordings are still on this device.';
    case 'signedOutHere':
      return (
        'You are signed out on this device, and your recordings are still here. The server could ' +
        'not be told; what it knows of the sign-in is of no use to anybody and ends by itself.'
      );
    case 'signedOutEverywhere':
      return 'You are signed out on all devices. Recordings stay on the devices they are on.';
    case 'deleted':
      return 'Your account is deleted. Your recordings are still on this device.';
    case 'unreachable':
      return 'The server cannot be reached. Nothing else in mkfa needs it.';
    case 'refused':
      return 'The server did not do that. Please try again later.';
    case 'notStored':
      return 'This device does not let mkfa keep a sign-in, so you are not signed in.';
    case 'noBrowser':
      return 'There is no browser to sign in with.';
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 16, paddingTop: 8, width: '100%', maxWidth: 560 },
  group: { gap: 12 },
  notice: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#f1f3f5',
    color: 'black',
    fontSize: 15,
  },
  heading: { color: 'black', fontSize: 16, fontWeight: '600' },
  linked: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  name: { flexGrow: 1 },
  text: { color: 'black', fontSize: 15 },
  small: { color: '#495057', fontSize: 13 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
});
