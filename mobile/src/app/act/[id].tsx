import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { colors, Ionicons, styles } from "../../components/ui";
import { ConflictError, getWorkflow, OfflineError, sendWorkflow } from "../../lib/sync";
import type { WorkflowDetail, WorkflowOp } from "../../lib/types";

type Mode = "complete" | "review" | "comment" | "question" | "hold";
const titles: Record<Mode, string> = { complete: "Complete stage", review: "Review", comment: "Comment", question: "Ask a question", hold: "Full-Stop" };

// One stage action for one element. Saved straight away with the website's own rules, so it
// needs signal; nothing here is queued. If someone else changed the element first, the latest
// version is shown and nothing is saved.
export default function ActScreen() {
  const { id, mode: rawMode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const mode: Mode = (["complete", "review", "comment", "question", "hold"] as const).find((m) => m === rawMode) ?? "comment";
  const [state, setState] = useState<{ seq: number; element: WorkflowDetail } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [note, setNote] = useState("");
  const [location, setLocation] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    getWorkflow(id)
      .then((r) => live && setState({ seq: r.seq, element: r.element }))
      .catch((e) => live && setLoadError(e instanceof OfflineError ? "No signal. Stage actions need a connection; try again when you have one." : e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [id]);

  const send = async (op: WorkflowOp, done: string) => {
    if (!state) return;
    setBusy(true);
    try {
      await sendWorkflow(state.seq, id, op);
      Alert.alert(done);
      router.back();
    } catch (e) {
      if (e instanceof ConflictError) {
        if (e.latest) setState(e.latest);
        Alert.alert("Someone else just updated this", "The latest version is now shown. Check it, then try again.");
      } else {
        Alert.alert("Not saved", e instanceof OfflineError ? "No signal. Nothing was saved; try again when you have a connection." : e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(false);
    }
  };

  if (!state) {
    return (
      <View style={[styles.screen, { padding: 20 }]}>
        <Stack.Screen options={{ title: titles[mode] }} />
        {loadError ? <Text style={styles.body}>{loadError}</Text> : <ActivityIndicator />}
      </View>
    );
  }
  const e = state.element;
  const text = note.trim();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: 20, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: titles[mode] }} />
      <Text style={{ fontSize: 15, color: colors.muted }}>
        {e.id} · {e.stageName}
      </Text>
      <Text style={{ fontSize: 20, fontWeight: "700", color: colors.text, marginTop: 2, marginBottom: 16 }}>{e.name}</Text>

      {mode === "complete" && e.complete ? (
        <>
          {e.complete.blockers.length ? <Blockers items={e.complete.blockers} /> : null}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            onPress={() => setChecked((v) => !v)}
            style={{ flexDirection: "row", gap: 12, alignItems: "flex-start", padding: 14, borderRadius: 12, borderWidth: 1, borderColor: checked ? colors.blue : colors.border, marginBottom: 16 }}
          >
            <Ionicons name={checked ? "checkbox" : "square-outline"} size={24} color={checked ? colors.blue : colors.muted} />
            <Text style={[styles.body, { flex: 1 }]}>I have checked: {e.criterion}</Text>
          </Pressable>
          <Label text="What was done (evidence)" />
          <Box value={note} onChange={setNote} placeholder="e.g. Labelled and photographed; label matches GY-192" multiline />
          {e.complete.needsLocation ? (
            <>
              <Label text="Next location, crate or storage position" />
              <Box value={location} onChange={setLocation} placeholder="e.g. Crate 42 · Packing bay" />
            </>
          ) : null}
          <Main
            title={busy ? "Saving…" : e.complete.label}
            disabled={busy || !checked || !text || (e.complete.needsLocation && !location.trim()) || e.complete.blockers.length > 0}
            onPress={() => send({ op: "transition", type: "complete", id: e.id, text, confirmed: true, location: e.complete?.needsLocation ? location.trim() : undefined }, "Saved.")}
          />
        </>
      ) : null}

      {(mode === "complete" && !e.complete) || (mode === "review" && !e.approve) ? <Text style={styles.body}>This action is not for your role. Go back to the element.</Text> : null}

      {mode === "review" && e.approve ? (
        <>
          {e.evidence ? (
            <View style={{ padding: 14, borderRadius: 12, backgroundColor: "#f6f6f7", marginBottom: 16 }}>
              <Text style={{ fontSize: 13, color: colors.muted, fontWeight: "600" }}>EVIDENCE</Text>
              <Text style={[styles.body, { marginTop: 4 }]}>{e.evidence}</Text>
            </View>
          ) : null}
          <Label text="Your decision note (required)" />
          <Box value={note} onChange={setNote} placeholder="Why you approve or hold" multiline />
          {e.approve && e.approve.blockers.length === 0 ? (
            <Main title={busy ? "Saving…" : "Approve / release"} disabled={busy || !text} onPress={() => send({ op: "transition", type: "pass", id: e.id, text }, "Approved.")} />
          ) : e.approve ? (
            <Blockers items={e.approve.blockers} />
          ) : null}
          {e.reviews.map((r) => (
            <View key={r.id} style={{ marginTop: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontSize: 15, fontWeight: "600", color: colors.text }}>Evidence review · {r.stageName}</Text>
              <Text style={[styles.body, { marginVertical: 6 }]}>{r.evidence}</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Secondary title="Raise issue" disabled={busy || !text} onPress={() => send({ op: "decideReview", id: r.id, accept: false, reason: text }, "Issue recorded. The stage is now on hold.")} />
                <Secondary title="Accept" disabled={busy || !text} onPress={() => send({ op: "decideReview", id: r.id, accept: true, reason: text }, "Review accepted.")} />
              </View>
            </View>
          ))}
          <View style={{ height: 12 }} />
          <Secondary title="Hold (Full-Stop)" danger disabled={busy || !text} onPress={() => send({ op: "transition", type: "hold", id: e.id, text }, "Full-Stop recorded.")} />
        </>
      ) : null}

      {mode === "comment" || mode === "question" || mode === "hold" ? (
        <>
          {mode === "hold" ? <Text style={[styles.body, { marginBottom: 12 }]}>A Full-Stop stops this stage. Evidence must be resubmitted and both checks repeated.</Text> : null}
          <Label text={mode === "comment" ? "Comment" : mode === "question" ? "Your question" : "Reason for the Full-Stop"} />
          <Box value={note} onChange={setNote} placeholder={mode === "question" ? "What do you need answered?" : ""} multiline />
          <Main
            title={busy ? "Saving…" : mode === "comment" ? "Post comment" : mode === "question" ? "Ask question" : "Raise Full-Stop"}
            danger={mode === "hold"}
            disabled={busy || !text}
            onPress={() => send({ op: "transition", type: mode, id: e.id, text }, mode === "comment" ? "Comment posted." : mode === "question" ? "Question sent." : "Full-Stop recorded.")}
          />
        </>
      ) : null}
    </ScrollView>
  );
}

function Label({ text }: { text: string }) {
  return <Text style={[styles.label, { marginTop: 4 }]}>{text}</Text>;
}

function Box({ value, onChange, placeholder, multiline }: { value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean }) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor="#6e6e73"
      multiline={multiline}
      maxLength={multiline ? 2000 : 200}
      style={[styles.input, { marginBottom: 16 }, multiline ? { minHeight: 100, textAlignVertical: "top" } : null]}
    />
  );
}

function Blockers({ items }: { items: string[] }) {
  return (
    <View style={{ padding: 14, borderRadius: 12, backgroundColor: "#fff4e5", marginBottom: 16 }} accessibilityRole="alert">
      {items.map((t) => (
        <Text key={t} style={{ fontSize: 15, color: colors.amber, lineHeight: 21 }}>
          {t}
        </Text>
      ))}
    </View>
  );
}

function Main({ title, onPress, disabled, danger }: { title: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({ height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: danger ? colors.red : colors.blue, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 })}
    >
      <Text style={{ color: "#fff", fontSize: 17, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}

function Secondary({ title, onPress, disabled, danger }: { title: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({ flex: 1, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: danger ? colors.red : colors.text, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 })}
    >
      <Text style={{ color: danger ? colors.red : colors.text, fontSize: 16, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}
