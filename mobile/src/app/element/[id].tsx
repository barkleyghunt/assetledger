import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ActionSheetIOS, Alert, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LidarScanner } from "../../../modules/lidar-scanner";
import { colors, formatDate, Ionicons, Photo, severityColor, StageBar, StatusBadge, styles } from "../../components/ui";
import { STAGE_COUNT } from "../../lib/config";
import { addScan, getElement, listDefects, listEvents, listScans, newId } from "../../lib/db";
import { elementPhotos } from "../../lib/photos";
import { getWorkflow } from "../../lib/sync";
import { methodLabels, type WorkflowDetail } from "../../lib/types";

// One element: its photos first, where it stands, details behind a tap, and one main button.
export default function ElementScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  useFocusEffect(useCallback(() => refresh(), []));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<"scans" | "defects" | "history" | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const { width } = useWindowDimensions();
  // The shared workflow for this element: current status, what you can do, full history.
  // Without signal the page still works from what's stored on the phone.
  const [flow, setFlow] = useState<{ role: string; element: WorkflowDetail } | null>(null);
  // version changes each time this page comes back into view (e.g. after an action), so this refetches then.
  useEffect(() => {
    let active = true;
    getWorkflow(id)
      .then((r) => active && setFlow({ role: r.me.role, element: r.element }))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [id, version]);
  const insets = useSafeAreaInsets();

  // Read once per visit or change, not on every swipe or row tap.
  const data = useMemo(() => {
    void version;
    const element = getElement(id);
    if (!element) return null;
    return { element, scans: listScans(id), defects: listDefects(id), events: listEvents(id), photos: elementPhotos(id) };
  }, [id, version]);
  if (!data) return <Text style={[styles.body, { padding: 20 }]}>Element not found.</Text>;
  const { element, scans, defects, events, photos } = data;
  const live = flow?.element;
  const shown = { status: live?.status ?? element.status, light: live?.light ?? element.light, stageName: live?.stageName ?? element.stageName, rawStage: live?.stage ?? element.stage };
  const stage = shown.rawStage == null ? null : Math.min(Math.max(shown.rawStage, 0), STAGE_COUNT - 1);
  const act = (mode: string) => router.push({ pathname: "/act/[id]", params: { id: element.id, mode } });
  // The main button: what this person most likely needs to do next.
  const main: { label: string; onPress: () => void; icon: "checkmark-circle" | "shield-checkmark" | "camera" } =
    live?.complete && live.complete.blockers.length === 0
      ? { label: live.complete.label, onPress: () => act("complete"), icon: "checkmark-circle" }
      : live?.approve && (live.approve.blockers.length === 0 || live.reviews.length > 0)
        ? { label: "Review", onPress: () => act("review"), icon: "shield-checkmark" }
        : { label: "Capture", onPress: () => capture(), icon: "camera" };

  const lidar = LidarScanner.isLidarAvailable();
  const room = LidarScanner.isRoomPlanAvailable();

  const runLidar = async (mode: "surface" | "room") => {
    setBusy(true);
    const scanId = newId("SCN");
    try {
      const result = await LidarScanner.startScan(mode, scanId);
      if (!result) return; // cancelled
      addScan({
        id: scanId,
        elementId: element.id,
        method: mode === "room" ? "lidar-room" : "lidar-surface",
        fileUri: result.fileUri,
        vertexCount: result.vertexCount,
        faceCount: result.faceCount,
      });
      refresh();
      router.push({ pathname: "/scan/[id]", params: { id: scanId } });
    } catch (e) {
      Alert.alert("Scan not saved", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // The one main action on this screen: choose what to capture.
  const capture = () => {
    const options: { label: string; run: () => void }[] = [
      // Photos work on every phone and come first. LiDAR is an extra, offered only where the phone has it.
      { label: "Photo set", run: () => router.push({ pathname: "/capture/photo-set", params: { elementId: element.id } }) },
      { label: "Record a defect", run: () => router.push({ pathname: "/defect/new", params: { elementId: element.id } }) },
      ...(lidar ? [{ label: "3D surface scan (optional)", run: () => void runLidar("surface") }] : []),
      ...(room ? [{ label: "3D room layout (optional)", run: () => void runLidar("room") }] : []),
    ];
    const tip = "Put a tape or scale bar in shot so sizes can be checked.";
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: `Capture for ${element.id}`, message: tip, options: [...options.map((o) => o.label), "Cancel"], cancelButtonIndex: options.length },
        (i) => options[i]?.run(),
      );
    } else {
      Alert.alert(`Capture for ${element.id}`, tip, [...options.map((o) => ({ text: o.label, onPress: o.run })), { text: "Cancel", style: "cancel" as const }]);
    }
  };

  const scaleChecked = scans.filter((s) => s.refTapeMm != null).length;
  const latest = events[0];

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: element.id }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
        {photos.length ? (
          <View>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
              accessibilityLabel={`${photos.length} photos of ${element.name}`}
            >
              {photos.map((uri) => (
                <View key={uri} style={{ width }}>
                  <Photo uri={uri} height={320} />
                </View>
              ))}
            </ScrollView>
            {photos.length > 1 ? (
              <View style={{ position: "absolute", right: 16, bottom: 14, backgroundColor: "rgba(28,28,30,0.75)", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ color: "#fff", fontSize: 13, fontWeight: "600" }}>
                  {photoIndex + 1} / {photos.length}
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <Photo height={320} label="No photos yet · tap Capture" />
        )}

        <View style={{ padding: 20 }}>
          <Text style={{ fontSize: 24, fontWeight: "700", color: colors.text }}>{element.name}</Text>
          <Text style={{ fontSize: 15, color: colors.muted, marginTop: 4 }}>{[element.id, element.location].filter(Boolean).join(" · ")}</Text>

          {shown.status ? (
            <View style={{ marginTop: 18, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <StatusBadge light={shown.light} label={shown.status} />
                {stage != null ? <Text style={{ fontSize: 14, color: colors.muted }}>Stage {stage + 1} of {STAGE_COUNT}</Text> : null}
              </View>
              {shown.stageName ? <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text }}>{shown.stageName}</Text> : null}
              {stage != null ? <StageBar stage={stage} total={STAGE_COUNT} /> : null}
            </View>
          ) : null}
          {live?.complete && live.complete.blockers.length > 0 ? (
            <Text style={{ fontSize: 15, color: colors.amber, marginTop: 10 }}>{live.complete.blockers[0]}</Text>
          ) : null}
          {live ? (
            <View style={{ flexDirection: "row", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
              <Chip icon="chatbubble-outline" label="Comment" onPress={() => act("comment")} />
              <Chip icon="help-circle-outline" label="Ask a question" onPress={() => act("question")} />
              <Chip icon="hand-left-outline" label="Full-Stop" onPress={() => act("hold")} danger />
            </View>
          ) : (
            <Text style={[styles.note, { marginTop: 10 }]}>Stage actions need signal. Capturing works offline.</Text>
          )}

          <View style={{ marginTop: 8 }}>
            <Row
              title="Scans"
              summary={scans.length ? `${scans.length}${scaleChecked ? ` · ${scaleChecked} scale checked` : " · no scale check"}` : "None yet"}
              open={open === "scans"}
              onPress={() => setOpen(open === "scans" ? null : "scans")}
            >
              {scans.map((s) => (
                <Pressable key={s.id} accessibilityRole="button" onPress={() => router.push({ pathname: "/scan/[id]", params: { id: s.id } })} style={{ paddingVertical: 10, minHeight: 44 }}>
                  <Text style={styles.body}>{methodLabels[s.method]}</Text>
                  <Text style={{ fontSize: 14, color: colors.muted }}>
                    {formatDate(s.capturedAt)} ·{" "}
                    {s.method === "photo-set" ? `${s.photoCount ?? 0} photos` : s.method === "lidar-room" ? `${s.faceCount ?? 0} surfaces` : `${(s.vertexCount ?? 0).toLocaleString()} points`}
                    {s.refTapeMm != null ? " · scale checked" : " · no scale check"}
                    {s.synced ? "" : " · not sent yet"}
                  </Text>
                </Pressable>
              ))}
            </Row>
            <Row
              title="Defects"
              summary={defects.length ? `${defects.length} · ${defects[0].type.toLowerCase()}` : "None recorded"}
              open={open === "defects"}
              onPress={() => setOpen(open === "defects" ? null : "defects")}
            >
              {defects.map((d) => (
                <View key={d.id} style={{ paddingVertical: 10, flexDirection: "row", gap: 10 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 6, backgroundColor: severityColor(d.severity) }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.body}>
                      {d.type} · severity {d.severity}
                    </Text>
                    <Text style={{ fontSize: 14, color: colors.muted }}>
                      {[d.location || "Location not given", d.sizeMm != null ? `${d.sizeMm} mm` : "", d.synced ? "" : "not sent yet"].filter(Boolean).join(" · ")}
                    </Text>
                    {d.proposedRepair ? <Text style={{ fontSize: 14, color: colors.muted }}>Proposed: {d.proposedRepair}</Text> : null}
                  </View>
                </View>
              ))}
            </Row>
            <Row
              title="History"
              summary={live?.events[0] ? formatDate(live.events[0].at) : latest ? formatDate(latest.createdAt) : "Nothing yet"}
              open={open === "history"}
              onPress={() => setOpen(open === "history" ? null : "history")}
              last
            >
              {live
                ? live.events.map((v) => (
                    <View key={v.id} style={{ paddingVertical: 8 }}>
                      <Text style={{ fontSize: 13, color: colors.muted }}>
                        {formatDate(v.at)} · {v.by ? `${v.by} (${v.role})` : v.role} · {v.kind}
                      </Text>
                      <Text style={styles.body}>{v.text}</Text>
                    </View>
                  ))
                : events.map((e) => (
                    <View key={e.id} style={{ paddingVertical: 8 }}>
                      <Text style={{ fontSize: 13, color: colors.muted }}>{formatDate(e.createdAt)} · on this phone</Text>
                      <Text style={styles.body}>{e.text}</Text>
                    </View>
                  ))}
            </Row>
          </View>
        </View>
      </ScrollView>

      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 14 + insets.bottom, backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: colors.border }}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {main.icon !== "camera" ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Capture"
              onPress={capture}
              disabled={busy}
              style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.text, alignItems: "center", justifyContent: "center", opacity: pressed || busy ? 0.7 : 1 })}
            >
              <Ionicons name="camera-outline" size={24} color={colors.text} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={main.onPress}
            disabled={busy}
            style={({ pressed }) => ({ flex: 1, height: 52, borderRadius: 12, backgroundColor: colors.blue, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: pressed || busy ? 0.7 : 1 })}
          >
            <Ionicons name={main.icon} size={20} color="#fff" />
            <Text style={{ color: "#fff", fontSize: 17, fontWeight: "600" }}>{busy && main.icon === "camera" ? "Scanning…" : main.label}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

// A row that opens to show its details, so the page stays short until you need them.
function Row({ title, summary, open, onPress, children, last }: { title: string; summary: string; open: boolean; onPress: () => void; children: ReactNode; last?: boolean }) {
  return (
    <View style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: "#f0f0f0" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onPress}
        style={{ minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
      >
        <Text style={{ fontSize: 16, fontWeight: "500", color: colors.text }}>{title}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, marginLeft: 12 }}>
          <Text style={{ fontSize: 15, color: colors.muted }} numberOfLines={1}>
            {summary}
          </Text>
          <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
        </View>
      </Pressable>
      {open ? <View style={{ paddingBottom: 8 }}>{children}</View> : null}
    </View>
  );
}

function Chip({ icon, label, onPress, danger }: { icon: "chatbubble-outline" | "help-circle-outline" | "hand-left-outline"; label: string; onPress: () => void; danger?: boolean }) {
  const color = danger ? colors.red : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: danger ? colors.red : colors.border, opacity: pressed ? 0.7 : 1 })}
    >
      <Ionicons name={icon} size={16} color={color} />
      <Text style={{ fontSize: 15, fontWeight: "500", color }}>{label}</Text>
    </Pressable>
  );
}
