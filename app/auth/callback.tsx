import { router } from "expo-router";
import { Page, Title, Body, Button } from "../../src/components/ui";
import { useApp } from "../../src/state/store";
export default function Callback() {
  const user = useApp((s) => s.userId),
    error = useApp((s) => s.authError),
    mode = useApp((s) => s.mode);
  return (
    <Page>
      <Title>
        {mode === "demo"
          ? "Live sign-in is not connected yet."
          : user
            ? "You’re signed in."
            : error
              ? "Sign-in needs a fresh email"
              : "Completing sign-in…"}
      </Title>
      <Body>
        {mode === "demo"
          ? "This build is running local browser tests."
          : error ||
            "Keep this device connected while your email link is verified."}
      </Body>
      <Button onPress={() => router.replace("/settings")}>
        {user ? "Continue to settings" : "Back to sign-in"}
      </Button>
    </Page>
  );
}
