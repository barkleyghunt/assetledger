import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, FlatList, Pressable, Text, View } from "react-native";
import { LidarScanner } from "../../modules/lidar-scanner";
import { Button, Card, formatDate, StatusPill, styles } from "../components/ui";
import { lastElementRefresh, listElements, pendingCount } from "../lib/db";
import { refreshElements } from "../lib/sync";
import { describeSync, onSyncFinished, requestSync, useSyncState } from "../lib/auto-sync";

export default function ElementsScreen() {
  const [elements, setElements] = useState(() => listElements());
  const [, setPending] = useState(() => pendingCount());
  const sync = useSyncState();
  const [refreshedAt, setRefreshedAt] = useState(() => lastElementRefresh());
  const [offline, setOffline] = useState(false);
  const reload = useCallback(() => {
    setElements(listElements());
    setPending(pendingCount());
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
      // Reload the list whenever a sync finishes while this screen is open.
      const stopFinished = onSyncFinished(reload);
      return () => {
        live = false;
        stopFinished();
      };
    }, [reload]),
  );
  const lidar = LidarScanner.isLidarAvailable();

  // Lists only the problems; sending itself happens automatically.
  const showProblems = () => {
    if (sync.kind === "waiting" && sync.problems.length) Alert.alert("Not sent yet", sync.problems.join("\n"));
    else if (sync.kind === "not-connected") router.push("/settings");
    else requestSync();
  };

  return (
    <View style={styles.screen}>
      <FlatList
        contentContainerStyle={styles.content}
        data={elements}
        keyExtractor={(e) => e.id}
        ListHeaderComponent={
          <View style={{ marginBottom: 12 }}>
            <Text style={styles.muted}>
              {lidar
                ? "LiDAR available on this phone."
                : "No LiDAR on this phone. Use photo sets; dimensions need a scale check."}
            </Text>
            {refreshedAt ? (
              <Text style={styles.note}>
                {offline ? "Offline · statuses as of " : "Statuses updated "}
                {formatDate(refreshedAt)}
              </Text>
            ) : null}
            <View style={{ height: 12 }} />
            <Button title="Add element" onPress={() => router.push("/element/new")} />
            <Pressable accessibilityRole="button" accessibilityHint="Sends now, or shows what didn't send" onPress={showProblems} style={{ paddingVertical: 10 }}>
              <Text style={[styles.note, sync.kind === "waiting" && sync.reason === "problem" ? { color: "#b45309", fontWeight: "600" } : null]}>
                {sync.kind === "synced" ? "✓ " : ""}
                {describeSync(sync)}
                {sync.kind === "waiting" && sync.reason === "problem" ? " · tap to see why" : ""}
              </Text>
            </Pressable>
            <Button title="Settings" kind="secondary" onPress={() => router.push("/settings")} />
          </View>
        }
        ListEmptyComponent={<Text style={styles.muted}>No elements yet. Sign in under Settings to load the project&apos;s elements.</Text>}
        renderItem={({ item }) => (
          <Card onPress={() => router.push({ pathname: "/element/[id]", params: { id: item.id } })}>
            <Text style={styles.title}>{item.name}</Text>
            <Text style={styles.muted}>
              {item.id}
              {item.stageName ? ` · ${item.stageName}` : ""}
            </Text>
            {item.status ? <StatusPill light={item.light} label={item.status} /> : null}
            {item.location ? <Text style={styles.muted}>{item.location}</Text> : null}
            <Text style={styles.note}>
              {item.scans} scan{item.scans === 1 ? "" : "s"} · {item.defects} defect{item.defects === 1 ? "" : "s"}
            </Text>
          </Card>
        )}
      />
    </View>
  );
}
