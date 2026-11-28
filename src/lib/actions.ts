import { Alert, Platform } from "react-native";
export function attempt(work: () => Promise<unknown>) {
  void work().catch((e) => {
    const message =
      e instanceof Error ? e.message : "Could not save this action";
    if (Platform.OS === "web") window.alert(message);
    else Alert.alert("Action not saved", message);
  });
}
export function confirm(
  title: string,
  body: string,
  work: () => Promise<unknown>,
) {
  if (Platform.OS === "web") {
    if (window.confirm(title + "\n" + body)) attempt(work);
  } else
    Alert.alert(title, body, [
      { text: "Cancel", style: "cancel" },
      { text: "Confirm", style: "destructive", onPress: () => attempt(work) },
    ]);
}
