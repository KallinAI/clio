import { firstChoices, type ShareDTO, type SharesDTO, versionOf } from "@forget-me-not/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Link, Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ShareBuilder } from "@/components/ShareBuilder";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { pageDraftFor } from "@/lib/drafts";
import { dateOf, formatDate, plural } from "@/lib/format";
import { SEND_LABEL, sendLink } from "@/lib/sendLink";
import { countOn, ofParams, paramsOf, SHARES } from "@/lib/shares";
import { heading, MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { type MakeRoom, useBringUp } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** A page to share: choosing what goes on a new one ("new", with what it is made of), or its link once it is up. */
export default function SharedPageScreen() {
  const params = useLocalSearchParams<{ id?: string; tag?: string; from?: string; to?: string; entries?: string }>();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();
  const userId = authClient.useSession().data?.user.id;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const bringUp = useBringUp(scroller);
  const toTop = () => scroller.current?.scrollTo({ y: 0, animated: false });
  const isNew = params.id === "new";

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView ref={scroller} style={styles.screen} contentContainerStyle={[styles.content, end]} keyboardShouldPersistTaps="handled">
        <Stack.Screen options={{ title: isNew ? "Share" : "Shared page" }} />
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        {!userId ? null : isNew ? (
          <NewPage key={userId} params={params} userId={userId} onGrow={bringUp} onToTop={toTop} />
        ) : (
          <OnePage key={`${userId} ${params.id}`} id={params.id ?? ""} userId={userId} onGrow={bringUp} onToTop={toTop} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Has the lists of pages know about one before they are read again. */
function useSharesCache() {
  const client = useQueryClient();
  return {
    put(share: ShareDTO) {
      client.setQueryData<SharesDTO>(SHARES, (before) => before && { ...before, shares: before.shares.some(({ id }) => id === share.id) ? before.shares.map((one) => (one.id === share.id ? share : one)) : [share, ...before.shares] });
      client.removeQueries({ queryKey: ["log", "shared", share.id] });
      void client.invalidateQueries({ queryKey: SHARES });
    },
    remove(gone: string) {
      client.setQueryData<SharesDTO>(SHARES, (before) => before && { ...before, shares: before.shares.filter(({ id }) => id !== gone) });
      void client.invalidateQueries({ queryKey: SHARES });
    },
  };
}

function NewPage({ params, userId, onGrow, onToTop }: { params: Record<string, string | undefined>; userId: string; onGrow: MakeRoom; onToTop: () => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const hasBack = useHasBack();
  const cache = useSharesCache();
  const of = ofParams(params);
  const keptAs = of ? JSON.stringify(paramsOf(of)) : "";
  const [kept] = useState(() => pageDraftFor(userId, keptAs));
  const [id] = useState(() => kept?.id ?? Crypto.randomUUID());
  const look = useQuery({ queryKey: ["log", "to share", keptAs], queryFn: () => (of ? api.lookAtShare(of) : Promise.reject(new Error("There is nothing to share here."))), enabled: of !== null });

  if (!of) return <Text style={styles.muted}>There is nothing to share here. Open a tag or a day and press “Share”.</Text>;
  if (look.isPending) return <ActivityIndicator color={theme.muted} style={styles.spinner} />;
  if (!look.data) return <Failed message={look.error?.message ?? ""} onAgain={() => void look.refetch()} />;
  if (look.data.entries.length === 0) return <Text style={styles.muted}>There is nothing in your log to put on this page.</Text>;
  return (
    <ShareBuilder
      look={look.data}
      first={kept ?? { id, choices: firstChoices(look.data), aside: [] }}
      keptAs={keptAs}
      userId={userId}
      isUp={false}
      onStale={() => look.refetch()}
      onGrow={onGrow}
      onToTop={onToTop}
      onShared={(share) => {
        cache.put(share);
        router.replace({ pathname: "/shared/[id]", params: { id: share.id } });
      }}
      onCancel={() => (hasBack ? router.back() : router.replace("/"))}
    />
  );
}

/** One you shared: its link, and what else can be done with it. */
function OnePage({ id, userId, onGrow, onToTop }: { id: string; userId: string; onGrow: MakeRoom; onToTop: () => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const hasBack = useHasBack();
  const showing = useIsFocused();
  const cache = useSharesCache();
  const shares = useQuery({ queryKey: SHARES, queryFn: api.shares, refetchInterval: ({ state }) => (showing && state.data?.shares.find((share) => share.id === id)?.making ? 1000 : false) });
  // Left half changed, it is open for that again.
  const [changing, setChanging] = useState(() => pageDraftFor(userId, id) !== null);
  const [isOther, setIsOther] = useState(false);
  const [asking, setAsking] = useState<"stop" | "forget" | null>(null);
  const [sent, setSent] = useState<"yes" | "no" | null>(null);
  // It has your entries on it, so it goes stale with them.
  const page = useQuery({ queryKey: ["log", "shared", id], queryFn: () => api.share(id), enabled: changing });
  const share = shares.data?.shares.find((one) => one.id === id);

  const stop = useMutation({
    mutationFn: () => api.stopShare(id),
    onSuccess: (after) => {
      setAsking(null);
      cache.put(after);
    },
  });
  const forget = useMutation({
    mutationFn: () => api.forgetShare(id),
    onSuccess: () => {
      cache.remove(id);
      if (hasBack) router.back();
      else router.replace("/shared");
    },
  });
  const again = useMutation({
    mutationFn: async () => {
      const { choices, look, seen } = await api.share(id);
      // Only as you saw it the last time. When it would be another page by now, you see that first.
      return seen !== null && versionOf(choices, look) === seen ? api.putShare(id, { of: look.of, choices, seen }) : null;
    },
    onSuccess: (after) => {
      if (after) return cache.put(after);
      setIsOther(true);
      setChanging(true);
      onToTop();
    },
  });
  const busy = stop.isPending || forget.isPending || again.isPending;
  const problem = (stop.error ?? forget.error ?? again.error)?.message;

  if (shares.isPending) return <ActivityIndicator color={theme.muted} style={styles.spinner} />;
  if (!shares.data) return <Failed message={shares.error?.message ?? ""} onAgain={() => void shares.refetch()} />;
  if (!share) {
    return (
      <Link href="/shared" style={styles.link}>
        There is no such page. All the pages you shared ›
      </Link>
    );
  }
  if (changing) {
    if (page.isPending) return <ActivityIndicator color={theme.muted} style={styles.spinner} />;
    if (!page.data) return <Failed message={page.error?.message ?? ""} onAgain={() => void page.refetch()} />;
    return (
      <ShareBuilder
        look={page.data.look}
        first={pageDraftFor(userId, id) ?? { id, choices: page.data.choices, aside: [] }}
        keptAs={id}
        userId={userId}
        isUp={share.url !== null}
        isOther={isOther}
        onStale={() => page.refetch()}
        onGrow={onGrow}
        onToTop={onToTop}
        onShared={(after) => {
          cache.put(after);
          setSent(null);
          setIsOther(false);
          setChanging(false);
          onToTop();
        }}
        onCancel={() => {
          setIsOther(false);
          setChanging(false);
          onToTop();
        }}
      />
    );
  }

  const { url, making, publishedAt, endsAt, ended, leftOut } = share;
  return (
    <>
      <View style={styles.section}>
        <Text style={styles.name}>{share.title}</Text>
        {making ? (
          <View style={styles.row}>
            <ActivityIndicator color={theme.accent} />
            <Text style={styles.body} aria-live="polite">
              {making.of > 0 ? `Making the page: ${making.done} of ${plural(making.of, "photo", "photos")}` : "Making the page"}
            </Text>
          </View>
        ) : null}
        {share.problem ? <Text style={styles.problem}>{share.problem}</Text> : null}
        {share.problem && url ? <Text style={styles.muted}>What was up before is still up.</Text> : null}
        {url && publishedAt ? (
          <Text style={styles.muted}>
            {countOn(share)}. Up since {formatDate(dateOf(publishedAt))}, {endsAt ? `until ${formatDate(dateOf(endsAt))}` : "until you take it down"}.
          </Text>
        ) : null}
        {url && leftOut > 0 ? <Text style={styles.muted}>{plural(leftOut, "photo", "photos")} could not be read, so {leftOut === 1 ? "it is" : "they are"} not on it.</Text> : null}
        {!url && !making && ended ? <Text style={styles.muted}>{ENDED[ended]}</Text> : null}
      </View>

      {url ? (
        <View style={styles.card}>
          <Text style={styles.url} selectable>
            {url}
          </Text>
          <BigButton label={sent === "yes" && SEND_LABEL.startsWith("Copy") ? "Copied" : SEND_LABEL} onPress={() => void sendLink(url).then((went) => setSent(went ? "yes" : "no"))} />
          {sent === "no" ? <Text style={styles.muted}>That did not work here. Copy the link above by hand.</Text> : null}
          <Link href={url as `https://${string}`} target="_blank" style={styles.link} accessibilityLabel="Open the page">
            Open it ›
          </Link>
        </View>
      ) : null}

      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {asking === "stop" ? (
        <View style={styles.card}>
          <Text style={styles.body}>The link stops working right away, for everyone who has it. What somebody has seen or saved already stays with them.</Text>
          <View style={styles.links}>
            <TextLink label="Yes, take it down" danger onPress={() => stop.mutate()} disabled={busy} />
            <TextLink label="Leave it up" onPress={() => setAsking(null)} disabled={busy} />
          </View>
        </View>
      ) : asking === "forget" ? (
        <View style={styles.card}>
          <Text style={styles.body}>What you chose and wrote for this page goes. Your log stays the way it is.</Text>
          <View style={styles.links}>
            <TextLink label="Yes, delete it" danger onPress={() => forget.mutate()} disabled={busy} />
            <TextLink label="Keep it" onPress={() => setAsking(null)} disabled={busy} />
          </View>
        </View>
      ) : (
        <View style={styles.links}>
          {share.problem && !making ? <TextLink label="Try again" onPress={() => again.mutate()} disabled={busy} /> : null}
          {making ? null : <TextLink label={url ? "Change it" : "Change it or share it again"} onPress={() => setChanging(true)} disabled={busy} />}
          {url || making ? <TextLink label="Take it down" danger onPress={() => setAsking("stop")} disabled={busy} /> : <TextLink label="Delete it" danger onPress={() => setAsking("forget")} disabled={busy} />}
        </View>
      )}
      <Link href="/shared" style={styles.link}>
        All the pages you shared ›
      </Link>
    </>
  );
}

const ENDED: Record<NonNullable<ShareDTO["ended"]>, string> = {
  stopped: "You took it down, and its link does not work any more. Shared again, it gets a new one.",
  over: "Its time was over, so it was taken down. Shared again, it gets a new link.",
  gone: "It is not up any more: its files are not on the server. Shared again, it gets a new link.",
};

function Failed({ message, onAgain }: { message: string; onAgain: () => void }) {
  const styles = makeStyles(useTheme());
  return (
    <View style={styles.section}>
      <Text style={styles.problem}>{message}</Text>
      <TextLink label="Try again" onPress={onAgain} />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    section: { gap: space.sm },
    name: { ...heading, color: theme.text, fontSize: 30, lineHeight: 38 },
    body: { color: theme.text, fontSize: 15, lineHeight: 22, flexShrink: 1 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    row: { flexDirection: "row", alignItems: "center", gap: space.md },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    url: { color: theme.text, fontSize: 15, lineHeight: 21 },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.lg, rowGap: space.sm },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
