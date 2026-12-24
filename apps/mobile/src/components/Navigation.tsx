import { useQuery } from "@tanstack/react-query";
import { type Href, Link, useGlobalSearchParams, usePathname } from "expo-router";
import { type ReactNode, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { queue } from "@/capture/queue";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { clearDrafts } from "@/lib/drafts";
import { KIND_HEADINGS, KIND_ORDER, plural } from "@/lib/format";
import { canPickFile } from "@/lib/pickFile";
import { SHARES } from "@/lib/shares";
import { caption, space, useTheme, walnut } from "@/lib/theme";
import { useKeyboardVisible } from "@/lib/useBarBelow";
import { pauseBirthdays } from "@/notify/birthdays";
import { pauseEvening } from "@/notify/evening";
import { Brand, LightSwitch } from "./Brand";
import { Icon, type IconName } from "./Icon";

export function useDesktop() {
  return useWindowDimensions().width >= 1040;
}

const main = [
  { label: "Journal", icon: "book", href: "/" },
  { label: "Search", icon: "search", href: "/log" },
  { label: "Lists", icon: "list", href: "/lists" },
  { label: "Tags", icon: "tag", href: "/tags" },
] as const;

function PrimaryLinks({ compact = false }: { compact?: boolean }) {
  const path = usePathname();
  const params = useGlobalSearchParams();
  return main.map(({ label, icon, href }) => {
    const active = path === href ? !(href === "/log" && params.kind && !compact) :
      (href === "/lists" && path.startsWith("/list/")) || (href === "/tags" && path.startsWith("/tag/"));
    const to = href === "/log" && path !== "/log" ? { pathname: "/log" as const, params: { focus: "1" } } : href;
    return (
      <NavLink
        key={href}
        href={to}
        icon={icon}
        label={label}
        spoken={href === "/log" ? "Search your log" : href === "/tags" ? "Your tags" : label}
        active={active}
        compact={compact}
      />
    );
  });
}

function NavLink({ href, icon, label, spoken, active, compact, count, paper }: {
  href: Href; icon: IconName; label: string; spoken?: string; active?: boolean; compact?: boolean; count?: number; paper?: boolean;
}) {
  const theme = useTheme();
  const [hover, setHover] = useState(false);
  const color = paper ? theme.text : active ? walnut.ink : walnut.quiet;
  const highlighted = active || hover;
  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityLabel={spoken ?? label}
        accessibilityRole="link"
        aria-current={active ? "page" : undefined}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        style={compact ? styles.tab : { ...styles.link, backgroundColor: highlighted ? (paper ? theme.chip : walnut.selected) : "transparent" }}
      >
        <Icon name={icon} color={paper ? theme.warm : highlighted ? walnut.brass : walnut.quiet} size={compact ? 21 : 18} />
        <Text style={[compact ? styles.tabText : styles.linkText, { color: compact && highlighted ? walnut.brass : color }, active && styles.active]}>{label}</Text>
        {count !== undefined ? <Text style={[styles.count, { color: paper ? theme.muted : walnut.quiet }]}>{count}</Text> : null}
      </Pressable>
    </Link>
  );
}

function IndexLinks({ paper = false }: { paper?: boolean }) {
  const filters = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters }).data;
  const shared = useQuery({ queryKey: SHARES, queryFn: api.shares }).data?.shares.length ?? 0;
  const path = usePathname();
  const params = useGlobalSearchParams();
  const kinds = KIND_ORDER.filter(kind => filters && filters.kinds[kind] > 0);
  const theme = useTheme();
  if (!kinds.length && !shared) return null;
  return (
    <View style={styles.group}>
      <Text style={[styles.caption, paper && { color: theme.muted }]}>In your log</Text>
      {filters && kinds.map(kind => (
        <NavLink key={kind} href={{ pathname: "/log", params: { kind } }} icon={kind} label={KIND_HEADINGS[kind]}
          count={filters.kinds[kind]} spoken={`${KIND_HEADINGS[kind]}, ${filters.kinds[kind]}`}
          active={path === "/log" && params.kind === kind} paper={paper} />
      ))}
      {shared > 0 ? <NavLink href="/shared" icon="share" label="Shared pages" spoken={`Shared pages, ${shared}`} count={shared} active={path.startsWith("/shared")} paper={paper} /> : null}
    </View>
  );
}

/** Notes that are not sent yet stay on this phone when you log out, and nobody else gets them. Whoever leaves for good should know. */
async function mayLogOut(): Promise<boolean> {
  const left = (await queue.list().catch(() => [])).filter(({ synced }) => !synced).length;
  if (left === 0) return true;
  return new Promise((resolve) => {
    Alert.alert(
      `${plural(left, "note is", "notes are")} not sent yet`,
      `${left === 1 ? "It stays on this phone and is" : "They stay on this phone and are"} sent when you log in here again.`,
      [
        { text: "Stay logged in", style: "cancel", onPress: () => resolve(false) },
        { text: "Log out", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

function Account({ paper = false }: { paper?: boolean }) {
  const theme = useTheme();
  const email = authClient.useSession().data?.user.email;
  const color = paper ? theme.muted : walnut.quiet;
  return (
    <View style={[styles.account, paper && { borderTopColor: theme.border }]}>
      <Text style={{ color, fontSize: 13 }} numberOfLines={1}>{email}</Text>
      <Pressable
        onPress={async () => {
          if (!(await mayLogOut())) return;
          clearDrafts();
          void pauseEvening();
          void pauseBirthdays();
          void authClient.signOut();
        }}
        accessibilityRole="button"
        hitSlop={6}
        style={styles.logout}
      >
        <Icon name="logout" size={16} color={color} />
        <Text style={{ color, fontSize: 14 }}>Log out</Text>
      </Pressable>
    </View>
  );
}

function Tools({ paper = false }: { paper?: boolean }) {
  const path = usePathname();
  return (
    <View style={styles.group}>
      <NavLink href="/connections" icon="connections" label="Connections" spoken="Open connections" active={path === "/connections"} paper={paper} />
      {canPickFile ? <NavLink href="/import" icon="transfer" label="Import and export" spoken="Open import and export" active={path === "/import"} paper={paper} /> : null}
    </View>
  );
}

export function SmallIndex() {
  return (
    <View style={styles.group}>
      <IndexLinks paper />
      <Tools paper />
      <Account paper />
    </View>
  );
}

function Sidebar() {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <ScrollView style={styles.sidebar} contentContainerStyle={[styles.rail, { paddingTop: top + 26, paddingBottom: bottom + 20 }]}>
      <View style={styles.logo}><Brand size={25} narrow /></View>
      <View style={styles.group}><PrimaryLinks /></View>
      <IndexLinks />
      <View style={styles.space} />
      <Tools />
      <View style={styles.light}><LightSwitch label /></View>
      <Account />
    </ScrollView>
  );
}

function Tabs() {
  const { bottom } = useSafeAreaInsets();
  if (useKeyboardVisible()) return null;
  return (
    <View style={[styles.tabs, { paddingBottom: bottom + 5 }]}>
      <PrimaryLinks compact />
    </View>
  );
}

/** Keep the navigator mounted when rotating or resizing a window with a draft open. */
export function Navigation({ loggedIn, children }: { loggedIn: boolean; children: ReactNode }) {
  const desktop = useDesktop();
  const path = usePathname();
  const tabs = main.some(item => item.href === path);
  return (
    <View style={styles.layout}>
      {desktop && loggedIn ? <Sidebar /> : null}
      <View style={styles.page}>
        {children}
        {!desktop && loggedIn && tabs ? <Tabs /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layout: { flex: 1, flexDirection: "row", backgroundColor: walnut.base },
  page: { flex: 1, minWidth: 0 },
  sidebar: { width: 224, flexGrow: 0, flexShrink: 0, backgroundColor: walnut.base, borderRightWidth: 1, borderRightColor: walnut.edge },
  rail: { flexGrow: 1, paddingHorizontal: 15, gap: 22 },
  logo: { paddingLeft: 11, paddingBottom: 18, borderBottomColor: walnut.edge, borderBottomWidth: 1 },
  group: { gap: 3 },
  caption: { ...caption, color: walnut.brass, paddingHorizontal: space.md, marginBottom: 7 },
  link: { flexDirection: "row", alignItems: "center", gap: space.md, borderRadius: 9, paddingHorizontal: space.md, minHeight: 43, paddingVertical: 8 },
  linkText: { fontSize: 15, lineHeight: 20, flex: 1 },
  active: { fontWeight: "600" },
  count: { fontSize: 13, fontVariant: ["tabular-nums"] },
  space: { flex: 1 },
  account: { paddingTop: 17, paddingHorizontal: space.md, gap: space.sm, borderTopColor: walnut.edge, borderTopWidth: 1, alignItems: "flex-start" },
  logout: { flexDirection: "row", gap: space.sm, alignItems: "center", paddingVertical: space.xs },
  light: { alignItems: "flex-start", paddingLeft: space.md, marginVertical: -14 },
  tabs: { flexDirection: "row", justifyContent: "space-evenly", paddingTop: 5, backgroundColor: walnut.base, borderTopColor: walnut.edge, borderTopWidth: 1 },
  tab: { alignItems: "center", justifyContent: "center", flex: 1, minHeight: 51, gap: 4 },
  tabText: { fontSize: 12 },
});
