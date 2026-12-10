import Ionicons from "@expo/vector-icons/Ionicons";
import type { ReactNode } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

// Clean and photo-first: white ground, one blue for the main action, plain status colours,
// 15–17px text and touch targets of at least 44px.
export const colors = {
  navy: "#1c1c1e", // headings and selected chips (kept under this name for existing screens)
  blue: "#1d4ed8",
  text: "#1c1c1e",
  muted: "#5f5f66",
  border: "#e4e4e7",
  bg: "#ffffff",
  card: "#ffffff",
  stone: "#e3ded3", // photo placeholder
  red: "#b42318",
  amber: "#9a4a00",
  green: "#146c2e",
};

export function Button({ title, onPress, kind = "primary", disabled }: { title: string; onPress: () => void; kind?: "primary" | "secondary" | "danger"; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        kind === "primary" && { backgroundColor: colors.blue },
        kind === "secondary" && { backgroundColor: colors.card, borderColor: colors.blue, borderWidth: 2 },
        kind === "danger" && { backgroundColor: colors.red },
        (pressed || disabled) && { opacity: 0.6 },
      ]}
    >
      <Text style={[styles.buttonText, kind === "secondary" && { color: colors.blue }]}>{title}</Text>
    </Pressable>
  );
}

export function Card({ children, onPress }: { children: ReactNode; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}>
        {children}
      </Pressable>
    );
  }
  return <View style={styles.card}>{children}</View>;
}

export function Field({ label, ...props }: { label: string } & TextInputProps) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor="#94a3b8" style={[styles.input, props.multiline && { minHeight: 90, textAlignVertical: "top" }]} {...props} />
    </View>
  );
}

export function Chips<T extends string | number>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void; label: string }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={String(o.value)}
              onPress={() => onChange(o.value)}
              style={[styles.chip, on && { backgroundColor: colors.navy, borderColor: colors.navy }]}
            >
              <Text style={[styles.chipText, on && { color: "#fff" }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: 20 }}>
      <Text style={styles.section}>{title}</Text>
      {children}
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48 },
  title: { fontSize: 20, fontWeight: "700", color: colors.text },
  body: { fontSize: 16, color: colors.text, lineHeight: 22 },
  muted: { fontSize: 15, color: colors.muted, lineHeight: 21 },
  section: { fontSize: 17, fontWeight: "700", color: colors.navy, marginBottom: 8 },
  label: { fontSize: 15, fontWeight: "600", color: colors.text, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: "#fff", paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, color: colors.text },
  button: { minHeight: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, marginBottom: 10 },
  buttonText: { color: "#fff", fontSize: 17, fontWeight: "700" },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14, marginBottom: 10 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: "#fff" },
  chipText: { fontSize: 15, color: colors.text },
  note: { fontSize: 14, color: colors.muted, lineHeight: 20, marginTop: 6 },
});

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

export function severityColor(s: number): string {
  return s >= 4 ? colors.red : s === 3 ? colors.amber : colors.green;
}

// One plain status from the web app's workflow, e.g. "Your turn" or "On hold · consultant".
export function StatusPill({ light, label }: { light: "red" | "amber" | "green" | null; label: string }) {
  const color = light === "red" ? colors.red : light === "green" ? colors.green : colors.amber;
  return (
    <View style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: color }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text style={{ color, fontSize: 13, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

const lightColor = (light: "red" | "amber" | "green" | null) => (light === "red" ? colors.red : light === "green" ? colors.green : colors.amber);

// A photo, or a plain stone-coloured block saying there is none yet.
export function Photo({ uri, height, radius = 0, label = "No photo yet" }: { uri?: string | null; height: number; radius?: number; label?: string }) {
  if (uri) return <Image source={{ uri }} accessibilityIgnoresInvertColors style={{ width: "100%", height, borderRadius: radius, backgroundColor: colors.stone }} resizeMode="cover" />;
  return (
    <View style={{ height, borderRadius: radius, backgroundColor: colors.stone, alignItems: "center", justifyContent: "center", gap: 6 }}>
      <Ionicons name="camera-outline" size={32} color="#6b6357" accessibilityElementsHidden importantForAccessibility="no" />
      <Text style={{ color: "#6b6357", fontSize: 14, fontWeight: "500" }}>{label}</Text>
    </View>
  );
}

// The status, sitting on top of a photo: white pill, coloured dot.
export function StatusBadge({ light, label }: { light: "red" | "amber" | "green" | null; label: string }) {
  const color = lightColor(light);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: "#fff", paddingVertical: 5, paddingHorizontal: 10, borderRadius: 14, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <Text style={{ color, fontSize: 13, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

// Stages done (dark), the current one (blue) and the rest (grey).
export function StageBar({ stage, total }: { stage: number; total: number }) {
  return (
    <View style={{ flexDirection: "row", gap: 4 }} accessibilityRole="progressbar" accessibilityLabel={`Stage ${stage + 1} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < stage ? colors.text : i === stage ? colors.blue : colors.border }} />
      ))}
    </View>
  );
}

export { Ionicons };
