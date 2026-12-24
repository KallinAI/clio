import type { PhotoGroupChange, PhotoGroupDTO, PhotoQueueDTO } from "@forget-me-not/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Link, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { PhotoGroup } from "@/components/PhotoGroup";
import { photoSource } from "@/components/Photos";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { formatDay } from "@/lib/format";
import { PHOTO_GROUPS, useWrittenHere } from "@/lib/photoGroups";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useButtonInSight, WIDE_FROM } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";
import { useSessionHeaders } from "@/lib/useSessionHeaders";

/** How often to look how far reading the photos is. */
const PROGRESS_MS = 1500;

/** What you just did with a group, to take it back or to see what came of it. */
interface Did {
  what: "saved" | "skipped" | "later";
  group: PhotoGroupDTO;
  /** All of the album or trip, and not just that day. */
  all: boolean;
}

/**
 * Old photos to write a few words about, one day of an album or a trip after the
 * other. You can stop at any time: it goes on where you left off.
 */
export default function OldPhotosScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();
  const wide = useWindowDimensions().width >= WIDE_FROM;
  const client = useQueryClient();
  const headers = useSessionHeaders();
  const { data: session } = authClient.useSession();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const sight = useButtonInSight(page);

  const took = (data: PhotoQueueDTO) => client.setQueryData(PHOTO_GROUPS, data);
  const look = useMutation({ mutationFn: api.lookForPhotoGroups, onSuccess: took });
  // The first time, and once a day after that, this has the photos looked through.
  useEffect(() => look.mutate(false), []);
  const queue = useQuery({
    queryKey: PHOTO_GROUPS,
    queryFn: api.photoGroups,
    enabled: look.isSuccess,
    refetchInterval: (query) => (query.state.data?.state === "reading" ? PROGRESS_MS : false),
  });
  const { groups = [], left = 0 } = queue.data ?? {};

  /** Written about on this page. The server says so too in a moment. */
  const [saved, setSaved] = useState<string[]>([]);
  const written = [...saved, ...useWrittenHere()];
  /** The one on the page. It stays there whatever else comes in, until you are done with it. */
  const [held, setHeld] = useState<PhotoGroupDTO | null>(null);
  /** Also those you left for later. */
  const [anyway, setAnyway] = useState(false);
  const [did, setDid] = useState<Did | null>(null);

  const isOpen = ({ id }: PhotoGroupDTO) => !written.includes(id);
  const next = groups.filter((group) => isOpen(group) && (anyway || !group.later));
  const now = held && isOpen(held) ? (groups.find(({ id }) => id === held.id) ?? held) : (next[0] ?? null);
  useEffect(() => setHeld(now), [now?.id]);
  // The pictures of the next ones are there when you get to them.
  const upcoming = headers ? next.filter(({ id }) => id !== now?.id).map(({ lead }) => photoSource(lead, "large", headers).uri).join(" ") : "";
  useEffect(() => {
    if (upcoming) void Image.prefetch(upcoming.split(" "), { cachePolicy: "disk", ...(headers ? { headers } : {}) }).catch(() => false);
  }, [upcoming]);

  const change = useMutation({
    mutationFn: ({ group, state, all }: { group: PhotoGroupDTO } & Required<PhotoGroupChange>) => api.changePhotoGroup(group.id, { state, all }),
    onSuccess: (data, { group, state, all }) => {
      took(data);
      setHeld(state === "waiting" ? group : null);
      setDid(state === "waiting" ? null : { what: state, group, all });
      sight.toTop();
    },
  });
  function onSaved(group: PhotoGroupDTO) {
    setSaved([...saved, group.id]);
    setHeld(null);
    setDid({ what: "saved", group, all: false });
    sight.toTop();
  }
  // Not this album now is what "later" mostly means. Skipping goes one by one, and all of it is asked about then.
  const leave = (group: PhotoGroupDTO) => (state: "skipped" | "later") => change.mutate({ group, state, all: state === "later" && group.part !== null });

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView ref={page} {...sight.page} style={styles.screen} contentContainerStyle={[styles.content, end, wide && now ? styles.contentWide : null]} keyboardShouldPersistTaps="handled">
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        {did ? (
          <View style={styles.did} accessibilityLiveRegion="polite">
            <Text style={styles.text}>{doing(did)}</Text>
            <View style={styles.actions}>
              {did.what === "saved" ? (
                <Link href={{ pathname: "/day/[date]", params: { date: did.group.date } }} style={styles.link}>
                  Open that day ›
                </Link>
              ) : (
                <TextLink label="Undo" onPress={() => change.mutate({ group: did.group, state: "waiting", all: did.all })} disabled={change.isPending} />
              )}
              {did.what === "skipped" && did.group.part && !did.all ? (
                <TextLink label={`Skip all of ${allOf(did.group)}`} onPress={() => change.mutate({ group: did.group, state: "skipped", all: true })} disabled={change.isPending} />
              ) : null}
            </View>
          </View>
        ) : now ? (
          <Text style={styles.muted}>Photos from before your log, a day at a time. A few words make an entry of that day, with the photos, who is in them and where that was.</Text>
        ) : null}
        {change.error ? <Text style={styles.problem}>{change.error.message}</Text> : null}
        {now && session ? (
          <>
            <PhotoGroup key={now.id} group={now} userId={session.user.id} busy={change.isPending} sight={sight} onSaved={() => onSaved(now)} onLeave={leave(now)} />
            <Text style={styles.muted}>{left > 1 ? `${(left - 1).toLocaleString()} more after this. Stop whenever you like, it goes on where you left off.` : "These are the last ones."}</Text>
          </>
        ) : (
          <Nothing
            queue={look.isPending ? undefined : queue.data}
            problem={look.error?.message ?? queue.error?.message ?? null}
            putOff={groups.some((group) => isOpen(group) && group.later)}
            sending={groups.length > 0 && !groups.some(isOpen)}
            onLook={(again) => look.mutate(again)}
            onPutOff={() => setAnyway(true)}
            theme={theme}
          />
        )}
        {queue.data && !queue.data.albums && (queue.data.state === "ready" || queue.data.state === "reading") ? (
          <Text style={styles.muted}>
            Your key does not let Forget Me Not see your albums in Immich, so your photos are sorted by day and by trip. With a key that also has album.read, each album stays together.{" "}
            <Link href="/connections" style={styles.link}>
              Your connections ›
            </Link>
          </Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const allOf = ({ album }: PhotoGroupDTO) => album ?? "this trip";

function doing({ what, group, all }: Did): string {
  if (what === "saved") return `Saved for ${formatDay(group.date)}.`;
  const which = all ? `All of ${allOf(group)}` : `The photos of ${formatDay(group.date)}`;
  return what === "skipped" ? `${which}: skipped.` : `${which}: left for later.`;
}

/** What to say when there is no group to write about: how far looking for them is, or that there are none. */
function Nothing(props: {
  queue: PhotoQueueDTO | undefined;
  problem: string | null;
  /** The only ones left are those you left for later. */
  putOff: boolean;
  /** Everything that is here was written about, and the server does not know yet. */
  sending: boolean;
  onLook: (again: boolean) => void;
  onPutOff: () => void;
  theme: Theme;
}) {
  const { queue } = props;
  const styles = makeStyles(props.theme);
  const problem = props.problem ?? queue?.problem ?? null;
  if (problem) {
    return (
      <View style={styles.card}>
        <Text style={styles.problem}>{problem}</Text>
        <TextLink label="Try again" onPress={() => props.onLook(false)} />
      </View>
    );
  }
  if (queue?.state === "off" || queue?.state === "unconnected") {
    return (
      <View style={styles.card}>
        <Text style={styles.text}>Your old photos come from Immich, and that is not connected.</Text>
        <Link href="/connections" style={styles.link}>
          Your connections ›
        </Link>
      </View>
    );
  }
  if (queue?.state === "reading") {
    return (
      <View style={styles.card} accessibilityLiveRegion="polite">
        <View style={styles.row}>
          <ActivityIndicator color={props.theme.muted} />
          <Text style={[styles.text, styles.grow]}>{queue.read ? `Looking through your photos: ${queue.read.toLocaleString()} so far.` : "Looking through your photos."}</Text>
        </View>
        <Text style={styles.muted}>With tens of thousands of them this takes a few minutes. You can leave this page and come back.</Text>
      </View>
    );
  }
  if (props.sending) {
    return (
      <View style={styles.card}>
        <View style={styles.row}>
          <ActivityIndicator color={props.theme.muted} />
          <Text style={[styles.text, styles.grow]}>The next ones come up as soon as what you wrote is sent.</Text>
        </View>
      </View>
    );
  }
  if (props.putOff) {
    return (
      <View style={styles.card}>
        <Text style={styles.text}>That was everything, except for what you left for later.</Text>
        <BigButton label="Go on with those" onPress={props.onPutOff} />
      </View>
    );
  }
  if (queue?.state === "ready") {
    return (
      <View style={styles.card}>
        <Text style={styles.text}>Nothing is waiting. Photos from the days since your log began are on the page of their day.</Text>
        <TextLink label="Look through my photos again" onPress={() => props.onLook(true)} />
      </View>
    );
  }
  return <ActivityIndicator color={props.theme.muted} style={styles.spinner} />;
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    contentWide: { maxWidth: 1180 },
    did: { backgroundColor: theme.chip, borderRadius: 14, paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.xs },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    row: { flexDirection: "row", alignItems: "center", gap: space.lg },
    grow: { flex: 1 },
    actions: { flexDirection: "row", gap: space.xl, flexWrap: "wrap" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    spinner: { marginVertical: space.xl },
  });
}
