import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Alert, FlatList, Pressable, Text, TextInput, View } from "react-native";
import { colors, formatDate, Ionicons, Photo, StatusBadge, styles } from "../components/ui";
import { describeSync, onSyncFinished, requestSync, useSyncState } from "../lib/auto-sync";
import { lastElementRefresh, listElements } from "../lib/db";
import { elementPhotos } from "../lib/photos";
import { getInbox, refreshElements } from "../lib/sync";

type Filter = "all" | "turn" | "hold";

// The element list: a photo card per element, its status on the photo, search and two filters.
export default function ElementsScreen() {
  const [elements, setElements] = useState(() => listElements());
  const [refreshedAt, setRefreshedAt] = useState(() => lastElementRefresh());
  const [offline, setOffline] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const sync = useSyncState();
  // Unread notifications for the bell; checked each time this screen comes into view.
  const [unread, setUnread] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getInbox()
        .then((r) => active && setUnread(r.unread))
        .catch(() => active && setUnread(0));
      return () => {
        active = false;
      };
    }, []),
  );

  const reload = useCallback(() => {
    setElements(listElements());
    setRefreshedAt(lastElementRefresh());
  }, []);
  // Show what is stored at once, then update the list and statuses from the web app.
  useFocusEffect(
    useCallback(() => {
      reload();
      let live = true;
      refreshElements().then((ok) => {
        if (!live) return;
        setOffline(!ok);
        if (ok) reload();
      });
      const stopFinished = onSyncFinished(reload);
      return () => {
        live = false;
        stopFinished();
      };
    }, [reload]),
  );

  const covers = useMemo(() => new Map(elements.map((e) => [e.id, elementPhotos(e.id, 1)[0] ?? null])), [elements]);
  const turnCount = elements.filter((e) => e.yourTurn).length;
  const onHold = (e: { status: string | null }) => !!e.status?.startsWith("On hold");
  const holdCount = elements.filter(onHold).length;
  const q = query.trim().toLowerCase();
  const shown = elements.filter(
    (e) =>
      (filter === "all" || (filter === "turn" ? e.yourTurn : onHold(e))) &&
      (!q || `${e.id} ${e.name} ${e.location}`.toLowerCase().includes(q)),
  );

  // Sending happens by itself; tapping the line sends now or explains what didn't send.
  const onSyncLine = () => {
    if (sync.kind === "waiting" && sync.problems.length) Alert.alert("Not sent yet", sync.problems.join("\n"));
    else if (sync.kind === "not-connected") router.push("/settings");
    else requestSync();
  };
  const problem = sync.kind === "waiting" && sync.reason === "problem";

  const chip = (value: Filter, label: string) => {
    const on = filter === value;
    return (
      <Pressable
        key={value}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        onPress={() => setFilter(value)}
        style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: "center", backgroundColor: on ? colors.text : "#fff", borderWidth: on ? 0 : 1, borderColor: colors.border }}
      >
        <Text style={{ fontSize: 15, fontWeight: on ? "600" : "500", color: on ? "#fff" : colors.text }}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={{ flexDirection: "row" }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={unread ? `Inbox, ${unread} unread` : "Inbox"}
                onPress={() => router.push("/inbox")}
                hitSlop={8}
                style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" }}
              >
                <Ionicons name="notifications-outline" size={24} color={colors.text} />
                {unread ? (
                  <View style={{ position: "absolute", top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.red, alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>{unread > 99 ? "99+" : unread}</Text>
                  </View>
                ) : null}
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push("/settings")} hitSlop={8} style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="settings-outline" size={24} color={colors.text} />
              </Pressable>
            </View>
          ),
        }}
      />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, paddingBottom: 48 }}
        data={shown}
        keyExtractor={(e) => e.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ marginBottom: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 48, borderRadius: 24, paddingHorizontal: 16, backgroundColor: "#fff", borderWidth: 1, borderColor: colors.border, shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } }}>
              <Ionicons name="search" size={18} color={colors.text} accessibilityElementsHidden importantForAccessibility="no" />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search by name, ID or location"
                placeholderTextColor="#6e6e73"
                accessibilityLabel="Search elements"
                autoCorrect={false}
                clearButtonMode="while-editing"
                style={{ flex: 1, height: 48, fontSize: 16, color: colors.text }}
              />
            </View>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
              {chip("all", "All")}
              {chip("turn", `Your turn · ${turnCount}`)}
              {chip("hold", `On hold · ${holdCount}`)}
            </View>
            <Pressable accessibilityRole="button" accessibilityHint="Sends now, or shows what didn't send" onPress={onSyncLine} style={{ paddingVertical: 10, minHeight: 44, justifyContent: "center" }}>
              <Text style={{ fontSize: 14, color: problem ? colors.amber : colors.muted, fontWeight: problem ? "600" : "400" }}>
                {sync.kind === "synced" ? <Ionicons name="checkmark-circle" size={14} color={colors.green} /> : null}
                {sync.kind === "synced" ? " " : ""}
                {describeSync(sync)}
                {problem ? " · tap to see why" : ""}
                {offline && refreshedAt ? ` · statuses as of ${formatDate(refreshedAt)}` : ""}
              </Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={
          <Text style={[styles.muted, { marginTop: 24, textAlign: "center" }]}>
            {elements.length === 0 ? "No elements yet. Sign in under Settings to load the project's elements." : "Nothing matches. Try another search or filter."}
          </Text>
        }
        ItemSeparatorComponent={() => <View style={{ height: 24 }} />}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${item.id}${item.status ? `, ${item.status}` : ""}`}
            onPress={() => router.push({ pathname: "/element/[id]", params: { id: item.id } })}
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
          >
            <View>
              <Photo uri={covers.get(item.id)} height={220} radius={16} />
              {item.status ? (
                <View style={{ position: "absolute", top: 12, left: 12 }}>
                  <StatusBadge light={item.light} label={item.status} />
                </View>
              ) : null}
            </View>
            <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text, marginTop: 10 }}>{item.name}</Text>
            <Text style={{ fontSize: 15, color: colors.muted, marginTop: 2 }}>
              {[item.id, item.stageName, item.location].filter(Boolean).join(" · ")}
            </Text>
          </Pressable>
        )}
        ListFooterComponent={
          <Pressable accessibilityRole="button" onPress={() => router.push("/element/new")} style={{ paddingVertical: 20, minHeight: 44, alignItems: "center" }}>
            <Text style={{ fontSize: 15, color: colors.blue, fontWeight: "600" }}>Add an element that isn&apos;t listed</Text>
          </Pressable>
        }
      />
    </View>
  );
}
