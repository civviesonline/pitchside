import { router } from "expo-router";
import { Page, Title, Body, Button } from "../../src/components/ui";
import { useApp } from "../../src/state/store";
export default function Callback() {
  const user = useApp((s) => s.userId),
    error = useApp((s) => s.error);
  return (
    <Page>
      <Title>{user ? "You’re signed in." : "Completing sign-in…"}</Title>
      <Body>
        {error ||
          "Keep this device connected while your email link is verified."}
      </Body>
      <Button onPress={() => router.replace("/settings")}>
        {user ? "Continue to settings" : "Check sign-in status"}
      </Button>
    </Page>
  );
}
