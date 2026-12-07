import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { Button, styles } from "../components/ui";
import { checkPairing, pairPhone, refreshElements } from "../lib/sync";

// Opened by scanning in the app or by the phone's own camera (assetledger://pair?server=…&code=…).
// Always asks first, so a stray QR code can't connect this phone to a server you didn't choose.
export default function PairScreen() {
  const params = useLocalSearchParams<{ server?: string; code?: string; for?: string }>();
  const pairing = checkPairing(params.server, params.code);
  const [busy, setBusy] = useState(false);

  if (!pairing) {
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={[styles.body, { marginBottom: 12 }]}>This link isn&apos;t a valid Asset Ledger code.</Text>
        <Button title="Close" kind="secondary" onPress={() => router.back()} />
      </View>
    );
  }
  const host = new URL(pairing.server).host;
  const account = typeof params.for === "string" ? params.for.slice(0, 80) : "";

  const connect = async () => {
    setBusy(true);
    try {
      const who = await pairPhone(pairing);
      await refreshElements();
      Alert.alert("Phone connected", `${who.label}${who.role ? ` · ${who.role}` : ""}`);
      router.dismissTo("/");
    } catch (e) {
      Alert.alert("Could not connect", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.screen, styles.content]}>
      <Text style={styles.title}>Connect this phone?</Text>
      <Text style={[styles.body, { marginVertical: 12 }]}>
        It will send scans, photos and defects to {host}
        {account ? ` as ${account}` : ""}. Only continue if you made this code yourself.
      </Text>
      <Button title={busy ? "Connecting…" : "Connect"} onPress={connect} disabled={busy} />
      <Button title="Cancel" kind="secondary" onPress={() => router.back()} disabled={busy} />
    </View>
  );
}
