import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, Text, View } from "react-native";
import { colors, formatDate, styles } from "../components/ui";
import { getElement } from "../lib/db";
import { getInbox, markInboxRead, OfflineError } from "../lib/sync";
import type { Inbox, InboxNotice } from "../lib/types";

// Only what needs attention is coloured, with the word shown too: red for a Full-Stop or
// hold point, amber for a question. Everything else stays plain.
const kinds: Record<string, { label: string; color: string; bg: string }> = {
  stop: { label: "Full-Stop", color: "#b42318", bg: "#fdecea" },
  hold: { label: "Hold point", color: "#b42318", bg: "#fdecea" },
  question: { label: "Question", color: "#8a5a00", bg: "#fff4e0" },
};

// Notifications for your role, the same list as the website's inbox.
// Tapping one marks it read and opens its element.
export default function InboxScreen() {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [problem, setProblem] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(true);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getInbox()
        .then((r) => {
          if (!active) return;
          setInbox(r);
          setProblem("");
        })
        .catch((e) => active && setProblem(e instanceof OfflineError ? "No signal. The inbox needs a connection." : e instanceof Error ? e.message : String(e)));
      return () => {
        active = false;
      };
    }, []),
  );

  const mark = async (ids: number[]) => {
    if (!inbox || !ids.length) return;
    setBusy(true);
    try {
      setInbox(await markInboxRead(inbox.seq, ids));
    } catch (e) {
      Alert.alert("Not marked as read", e instanceof OfflineError ? "No signal. Try again when you have a connection." : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // Opening marks it read quietly: if that fails, it simply stays unread for next time.
  const open = (n: InboxNotice) => {
    if (!n.read && inbox) {
      markInboxRead(inbox.seq, [n.id])
        .then((r) => setInbox(r))
        .catch(() => undefined);
    }
    if (n.element && getElement(n.element)) router.push({ pathname: "/element/[id]", params: { id: n.element } });
  };

  if (!inbox) {
    return (
      <View style={[styles.screen, { padding: 20 }]}>
        <Stack.Screen options={{ title: "Inbox" }} />
        {problem ? <Text style={styles.body}>{problem}</Text> : <ActivityIndicator />}
      </View>
    );
  }

  const shown = unreadOnly ? inbox.notices.filter((n) => !n.read) : inbox.notices;
  const tab = (on: boolean, label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: "center", backgroundColor: on ? colors.text : "#fff", borderWidth: on ? 0 : 1, borderColor: colors.border }}
    >
      <Text style={{ fontSize: 15, fontWeight: on ? "600" : "500", color: on ? "#fff" : colors.text }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: "Inbox" }} />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingBottom: 48 }}
        data={shown}
        keyExtractor={(n) => String(n.id)}
        ListHeaderComponent={
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center", marginBottom: 12 }}>
            {tab(unreadOnly, `Unread${inbox.unread ? ` · ${inbox.unread}` : ""}`, () => setUnreadOnly(true))}
            {tab(!unreadOnly, "All", () => setUnreadOnly(false))}
            <View style={{ flex: 1 }} />
            <Pressable
              accessibilityRole="button"
              disabled={busy || !inbox.unread}
              onPress={() => mark(inbox.notices.filter((n) => !n.read).map((n) => n.id))}
              hitSlop={8}
              style={{ minHeight: 40, justifyContent: "center", opacity: busy || !inbox.unread ? 0.4 : 1 }}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: colors.blue }}>Mark all read</Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={<Text style={[styles.body, { color: colors.muted, marginTop: 24, textAlign: "center" }]}>{unreadOnly ? "You're all caught up." : "No notifications yet."}</Text>}
        renderItem={({ item: n }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => open(n)}
            style={({ pressed }) => {
              const k = kinds[n.type ?? ""];
              return { flexDirection: "row", gap: 12, paddingVertical: 14, paddingHorizontal: k ? 12 : 0, borderBottomWidth: 1, borderBottomColor: colors.border, borderLeftWidth: k ? 5 : 0, borderLeftColor: k?.color, backgroundColor: k && !n.read ? k.bg : undefined, opacity: pressed ? 0.7 : 1 };
            }}
          >
            <View style={{ width: 10, paddingTop: 7 }}>{!n.read ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: kinds[n.type ?? ""]?.color ?? colors.blue }} /> : null}</View>
            <View style={{ flex: 1 }}>
              {kinds[n.type ?? ""] ? <Text style={{ fontSize: 13, fontWeight: "700", color: kinds[n.type ?? ""].color, marginBottom: 2 }}>{kinds[n.type ?? ""].label}</Text> : null}
              <Text style={{ fontSize: 13, color: colors.muted }}>
                {n.element ? `${n.element}${n.elementName ? ` · ${n.elementName}` : ""} · ` : "Oversight plan · "}
                {formatDate(n.at)}
              </Text>
              <Text style={[styles.body, { fontWeight: n.read ? "400" : "600", marginTop: 2 }]}>{n.text}</Text>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}
