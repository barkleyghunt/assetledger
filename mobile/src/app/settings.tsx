import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Field, styles } from "../components/ui";
import { requestSync } from "../lib/auto-sync";
import { DEFAULT_SERVER } from "../lib/config";
import { loadSettings, signInPhone, signOutPhone } from "../lib/sync";

// Sign in with the same email and password as the website. The phone keeps only its own
// token, in secure storage; the password is not saved on the phone.
export default function SettingsScreen() {
  const [connected, setConnected] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [showServer, setShowServer] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadSettings().then((s) => setConnected(s ? s.serverUrl : null));
  }, []);

  const signIn = async () => {
    if (!email.trim() || !password) return Alert.alert("Sign in", "Enter your email and password.");
    if (!/^https:\/\//.test(server.trim())) return Alert.alert("Sign in", "The web app address must start with https://");
    setBusy(true);
    try {
      const who = await signInPhone({ server, email, password, device: Platform.OS === "ios" ? "iPhone" : "Android phone" });
      setPassword("");
      requestSync();
      Alert.alert("Signed in", who.role ? `As ${who.role}. Records will send automatically.` : "Records will send automatically.");
      router.back();
    } catch (e) {
      Alert.alert("Could not sign in", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const signOut = () =>
    Alert.alert("Sign out of this phone?", "Records not sent yet stay on the phone and send after you sign in again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: async () => {
          await signOutPhone();
          setConnected(null);
          requestSync();
        },
      },
    ]);

  if (connected) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.title}>Signed in</Text>
        <Text style={[styles.muted, { marginVertical: 8 }]}>Connected to {new URL(connected).host}. Scans, photos and defects send automatically.</Text>
        <Button title="Sign out of this phone" kind="secondary" onPress={signOut} />
        <Text style={styles.note}>To block a lost phone, choose Disconnect on the website&apos;s Phones page.</Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={[styles.muted, { marginBottom: 12 }]}>Use the same email and password as the website.</Text>
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" autoComplete="email" />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        textContentType="password"
        autoComplete="password"
        onSubmitEditing={signIn}
        returnKeyType="go"
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={showPassword ? "Hide password" : "Show password"}
        onPress={() => setShowPassword((v) => !v)}
        style={{ alignSelf: "flex-end", paddingVertical: 10, paddingHorizontal: 4, marginTop: -8, marginBottom: 6, minHeight: 44, justifyContent: "center" }}
      >
        <Text style={[styles.note, { marginTop: 0, fontWeight: "600" }]}>{showPassword ? "Hide password" : "Show password"}</Text>
      </Pressable>
      {showServer ? (
        <Field label="Web app address" value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      ) : null}
      <Button title={busy ? "Signing in…" : "Sign in"} onPress={signIn} disabled={busy} />
      <View style={{ height: 16 }} />
      <Button title="Scan QR code instead" kind="secondary" onPress={() => router.push("/pair-scan")} />
      {!showServer ? (
        <Pressable accessibilityRole="button" onPress={() => setShowServer(true)} style={{ paddingVertical: 12 }}>
          <Text style={styles.note}>Use a different web app address</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
