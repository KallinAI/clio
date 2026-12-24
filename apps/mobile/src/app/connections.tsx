import { type ConnectionsDTO, IMMICH_EXTRAS, IMMICH_PERMISSIONS } from "@forget-me-not/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { Field, TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { listed, thisTimezone } from "@/lib/format";
import { heading, MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useBoxInSight } from "@/lib/useBringUp";

/** Outside services that can add to a day. Each one is optional and can be taken away again. */
export default function ConnectionsScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const headerHeight = useHeaderHeight();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const typing = useBoxInSight(scroller);
  const connections = useQuery({ queryKey: ["connections"], queryFn: api.connections });

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView ref={scroller} {...typing} style={styles.screen} contentContainerStyle={[styles.content, end]} keyboardShouldPersistTaps="handled">
        <Stack.Screen options={{ title: "Connections" }} />
        <Text style={styles.muted}>
          Services Forget Me Not can look at to help you remember a day. What they know is shown next to your entries. When a day is over, it also takes from
          them who was there and where, for what you wrote about. Where it is not sure, it asks.
        </Text>
        {connections.isPending ? <ActivityIndicator color={theme.muted} /> : null}
        {connections.error ? (
          <View style={styles.card}>
            <Text style={styles.problem}>{connections.error.message}</Text>
            <TextLink label="Try again" onPress={() => void connections.refetch()} />
          </View>
        ) : null}
        {connections.data ? (
          <>
            <Immich immich={connections.data.immich} theme={theme} />
            <Calendars calendars={connections.data.calendars} theme={theme} />
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Immich({ immich, theme }: { immich: ConnectionsDTO["immich"]; theme: Theme }) {
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [key, setKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [leaving, setLeaving] = useState(false);

  function took(data: ConnectionsDTO) {
    client.setQueryData(["connections"], data);
    void client.invalidateQueries({ queryKey: ["photos"] });
  }
  const connect = useMutation({
    mutationFn: () => api.connectImmich(key.trim()),
    onSuccess: (data) => {
      took(data);
      setKey("");
      setReplacing(false);
    },
  });
  const disconnect = useMutation({
    mutationFn: api.disconnectImmich,
    onSuccess: (data) => {
      took(data);
      setLeaving(false);
    },
  });
  const forget = useMutation({ mutationFn: api.forgetPhotoPerson, onSuccess: took });
  const known = immich.people.flatMap((face) => (face.person ? [{ ...face, person: face.person }] : []));
  const leftOut = immich.people.filter((face) => !face.person);

  if (!immich.available) {
    return (
      <View style={styles.card}>
        <Text style={styles.heading}>Photos from Immich</Text>
        <Text style={styles.muted}>This server has not been told where your Immich is. Set IMMICH_URL in its settings to turn this on.</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Photos from Immich</Text>
      <Text style={styles.text}>
        Shows a day's photos next to your notes, grouped by where and when you took them. Each night, the ones of something you wrote about go on that entry,
        with who is in them and where it was. A screenshot goes on the entry that says the same as what is written in it. All of them stay in Immich.
      </Text>

      {immich.connected ? (
        <>
          <Text style={styles.on}>Connected{immich.name ? ` to ${immich.name}'s photos` : ""}.</Text>
          <Link href="/photos" style={styles.link}>
            Write about your old photos ›
          </Link>
          {leaving ? (
            <View style={styles.question}>
              <Text style={styles.text}>Disconnect Immich? Entries keep pointing at their photos, but the pictures stop showing until you connect again.</Text>
              <View style={styles.actions}>
                <TextLink label="Yes, disconnect" danger onPress={() => disconnect.mutate()} disabled={disconnect.isPending} />
                <TextLink label="Keep it" onPress={() => setLeaving(false)} disabled={disconnect.isPending} />
              </View>
            </View>
          ) : replacing ? null : (
            <View style={styles.actions}>
              <TextLink label="Use another key" onPress={() => setReplacing(true)} />
              <TextLink label="Disconnect" danger onPress={() => setLeaving(true)} />
            </View>
          )}
          {disconnect.error ? <Text style={styles.problem}>{disconnect.error.message}</Text> : null}
        </>
      ) : null}

      {!immich.connected || replacing ? (
        <View style={styles.steps}>
          <Text style={styles.text}>1. In Immich, open Account Settings, then API Keys, and make a new key.</Text>
          <Text style={styles.text}>2. Give it only these permissions: {listed([...IMMICH_PERMISSIONS, ...IMMICH_EXTRAS])}. They let Forget Me Not look and nothing else.</Text>
          <Text style={styles.text}>3. Immich shows the key once. Copy it and paste it here.</Text>
          <Field
            label="Immich key"
            value={key}
            onChangeText={setKey}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            onSubmitEditing={() => key.trim() && !connect.isPending && connect.mutate()}
          />
          {connect.error ? <Text style={styles.problem}>{connect.error.message}</Text> : null}
          <BigButton label="Connect" onPress={() => connect.mutate()} busy={connect.isPending} disabled={!key.trim()} />
          {replacing ? <TextLink label="Keep the key I have" onPress={() => setReplacing(false)} disabled={connect.isPending} /> : null}
          <Text style={styles.small}>The key is stored encrypted on your own server and is never shown again.</Text>
        </View>
      ) : null}

      {known.length > 0 || leftOut.length > 0 ? (
        <View style={styles.steps}>
          <Text style={styles.label}>People recognized in your photos</Text>
          {known.map((face) => (
            <View key={face.immichId} style={styles.row}>
              <Text style={[styles.text, styles.grow]}>{face.person.name}</Text>
              <TextLink
                label="Ask me again"
                onPress={() => forget.mutate(face.immichId)}
                disabled={forget.isPending}
                accessibilityLabel={`Ask me again who ${face.person.name} is`}
              />
            </View>
          ))}
          {leftOut.length > 0 ? (
            <View style={styles.row}>
              <Text style={[styles.muted, styles.grow]}>
                {leftOut.length === 1 ? "One face is" : `${leftOut.length} faces are`} left out.
              </Text>
              <TextLink
                label="Ask me again"
                onPress={() => leftOut.forEach((face) => forget.mutate(face.immichId))}
                disabled={forget.isPending}
                accessibilityLabel="Ask me again about the faces that are left out"
              />
            </View>
          ) : null}
          {forget.error ? <Text style={styles.problem}>{forget.error.message}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

function Calendars({ calendars, theme }: { calendars: ConnectionsDTO["calendars"]; theme: Theme }) {
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [address, setAddress] = useState("");
  const [adding, setAdding] = useState(false);
  /** The calendar you are being asked about removing. */
  const [leaving, setLeaving] = useState<string | null>(null);

  function took(data: ConnectionsDTO) {
    client.setQueryData(["connections"], data);
    void client.invalidateQueries({ queryKey: ["events"] });
  }
  const connect = useMutation({
    mutationFn: () => api.connectCalendar(address.trim(), thisTimezone()),
    onSuccess: (data) => {
      took(data);
      setAddress("");
      setAdding(false);
    },
  });
  const disconnect = useMutation({
    mutationFn: api.disconnectCalendar,
    onSuccess: (data) => {
      took(data);
      setLeaving(null);
    },
  });

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Calendar</Text>
      <Text style={styles.text}>
        Shows what was in your calendar next to what you wrote about a day. Planned is not the same as happened, so an event by itself never goes into your
        log. When you wrote about it, your entry gets who was there and where from it.
      </Text>

      {calendars.map((calendar) => {
        const name = calendar.name ?? "Your calendar";
        return leaving === calendar.id ? (
          <View key={calendar.id} style={styles.question}>
            <Text style={styles.text}>Remove {name}? Entries you made from its events stay as they are.</Text>
            <View style={styles.actions}>
              <TextLink label="Yes, remove" danger onPress={() => disconnect.mutate(calendar.id)} disabled={disconnect.isPending} />
              <TextLink label="Keep it" onPress={() => setLeaving(null)} disabled={disconnect.isPending} />
            </View>
          </View>
        ) : (
          <View key={calendar.id} style={styles.row}>
            <Text style={[styles.on, styles.grow]}>{name}</Text>
            <TextLink label="Remove" danger onPress={() => setLeaving(calendar.id)} accessibilityLabel={`Remove ${name}`} />
          </View>
        );
      })}
      {disconnect.error ? <Text style={styles.problem}>{disconnect.error.message}</Text> : null}

      {calendars.length === 0 || adding ? (
        <View style={styles.steps}>
          <Text style={styles.text}>1. On a computer, open Google Calendar's settings and pick your calendar in the list on the left. The phone app does not have this.</Text>
          <Text style={styles.text}>2. Under "Integrate calendar", copy the "Secret address in iCal format". It ends in .ics.</Text>
          <Text style={styles.text}>3. Paste it here.</Text>
          <Field
            label="Secret address of your calendar"
            value={address}
            onChangeText={setAddress}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            onSubmitEditing={() => address.trim() && !connect.isPending && connect.mutate()}
          />
          {connect.error ? <Text style={styles.problem}>{connect.error.message}</Text> : null}
          <BigButton label="Connect" onPress={() => connect.mutate()} busy={connect.isPending} disabled={!address.trim()} />
          {adding ? <TextLink label="Never mind" onPress={() => setAdding(false)} disabled={connect.isPending} /> : null}
          <Text style={styles.small}>
            Whoever has that address can read your calendar, so treat it like a password. It is stored encrypted on your own server and is never shown
            again. If it is missing from your settings, whoever runs your work or school account has turned it off.
          </Text>
        </View>
      ) : (
        <View style={styles.actions}>
          <TextLink label="Add another calendar" onPress={() => setAdding(true)} />
        </View>
      )}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
      gap: space.md,
    },
    heading: { ...heading, color: theme.text },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    on: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    steps: { gap: space.sm },
    question: { backgroundColor: theme.background, borderRadius: 12, padding: space.md, gap: space.sm },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
    actions: { flexDirection: "row", gap: space.xl, flexWrap: "wrap" },
    grow: { flex: 1 },
  });
}
