import { CameraView, useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { Button, styles } from "../components/ui";
import { parsePairingLink } from "../lib/sync";

// Point the camera at the QR code on the website's Your phones page.
export default function PairScanScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [problem, setProblem] = useState("");
  const handled = useRef(false);

  if (!permission) return <View style={styles.screen} />;
  if (!permission.granted) {
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={[styles.body, { marginBottom: 12 }]}>The camera is needed to scan the QR code.</Text>
        <Button title="Allow camera" onPress={requestPermission} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={({ data }) => {
          if (handled.current) return;
          const pairing = parsePairingLink(data);
          const account = (() => { try { return new URL(data).searchParams.get("for") ?? ""; } catch { return ""; } })();
          if (!pairing) return setProblem("That isn't an Asset Ledger code. Open Your phones on the website.");
          handled.current = true;
          router.replace({ pathname: "/pair", params: { ...pairing, for: account } });
        }}
      />
      <View style={{ padding: 20, backgroundColor: "#fff" }}>
        <Text style={styles.body}>{problem || "Point the camera at the QR code on the website's Your phones page."}</Text>
      </View>
    </View>
  );
}
