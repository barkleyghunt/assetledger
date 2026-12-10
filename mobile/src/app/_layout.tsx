import { Stack } from "expo-router";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { colors } from "../components/ui";
import { startAutoSync } from "../lib/auto-sync";

export default function RootLayout() {
  // Sync runs by itself for as long as the app is open.
  useEffect(() => startAutoSync(), []);
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: "#fff" },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: "700" },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ title: "Elements", headerLargeTitle: true }} />
        <Stack.Screen name="element/new" options={{ title: "Add element", presentation: "modal" }} />
        <Stack.Screen name="element/[id]" options={{ title: "Element" }} />
        <Stack.Screen name="scan/[id]" options={{ title: "Scan" }} />
        <Stack.Screen name="capture/photo-set" options={{ title: "Photo set" }} />
        <Stack.Screen name="defect/new" options={{ title: "Record defect", presentation: "modal" }} />
        <Stack.Screen name="settings" options={{ title: "Settings" }} />
        <Stack.Screen name="inbox" options={{ title: "Inbox" }} />
        <Stack.Screen name="pair-scan" options={{ title: "Scan QR code" }} />
        <Stack.Screen name="pair" options={{ title: "Connect phone", presentation: "modal" }} />
        <Stack.Screen name="act/[id]" options={{ title: "Action", presentation: "modal" }} />
      </Stack>
    </>
  );
}
