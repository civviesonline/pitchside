import { useEffect, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { useApp } from "../state/store";
import { installPwa, startPwa, updatePwa, usePwa } from "../lib/pwa";
import { attempt } from "../lib/actions";
import { Card, Label, Body, Button, Sheet } from "./ui";
import { C, F } from "../lib/theme";
export function PwaManager() {
  useEffect(() => startPwa(), []);
  return null;
}
export function PwaNotice() {
  const ready = usePwa((s) => s.updateReady),
    [later, setLater] = useState(false),
    pending = useApp((s) => s.mode === "cloud" && s.ops.length > 0);
  if (!ready || later) return null;
  return (
    <View style={{ backgroundColor: C.raised, padding: 12, gap: 8 }}>
      <Text style={{ fontFamily: F.body, fontSize: 12, color: C.text }}>
        {pending
          ? "An update is ready. Sync saved changes before updating."
          : "A new Pitchside version is ready."}
      </Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Pressable
          accessibilityRole="button"
          disabled={pending}
          onPress={() => attempt(updatePwa)}
          style={{
            minHeight: 48,
            justifyContent: "center",
            paddingHorizontal: 20,
            borderRadius: 12,
            backgroundColor: C.lime,
            opacity: pending ? 0.45 : 1,
          }}
        >
          <Text style={{ fontFamily: F.bold, color: C.bg }}>Update app</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => setLater(true)}
          style={{
            minHeight: 48,
            justifyContent: "center",
            paddingHorizontal: 18,
          }}
        >
          <Text style={{ fontFamily: F.body, color: C.text }}>Later</Text>
        </Pressable>
      </View>
    </View>
  );
}
export function PwaCard() {
  const p = usePwa(),
    [help, setHelp] = useState(false);
  return (
    <>
      <Card>
        <Label>
          {p.installed
            ? "Pitchside is installed"
            : "Pitchside on your Home Screen"}
        </Label>
        <Body muted>
          {p.offlineReady
            ? "Offline ready. This phone can reopen Pitchside and keep scoring without data."
            : p.development
              ? "Offline startup is available in the production PWA preview."
              : "Keep this page online until the app is ready for offline use."}
        </Body>
        {!p.installed && (
          <Button
            secondary
            onPress={() =>
              attempt(async () => {
                const result = await installPwa();
                if (result === "help") setHelp(true);
              })
            }
          >
            Install Pitchside
          </Button>
        )}
        {p.installed && (
          <Body muted>
            Saved actions sync when you reconnect. Keep app data until all
            changes have synced.
          </Body>
        )}
      </Card>
      <Sheet
        visible={help}
        title="Install Pitchside"
        onClose={() => setHelp(false)}
      >
        {p.ios ? (
          <>
            <Body>1. Open this link in Safari.</Body>
            <Body>2. Open Share, then choose Add to Home Screen.</Body>
            <Body>3. Keep Open as Web App enabled if shown, then tap Add.</Body>
          </>
        ) : (
          <>
            <Body>1. Open this link in Chrome on Android.</Body>
            <Body>
              2. Open the browser menu and choose Install app or Add to Home
              screen.
            </Body>
            <Body>3. Confirm Install, then open Pitchside from its icon.</Body>
          </>
        )}
        <Body muted>
          No app store or Expo Go is needed. Use the published HTTPS link on
          your phone.
        </Body>
        <Button onPress={() => setHelp(false)}>Got it</Button>
      </Sheet>
    </>
  );
}
