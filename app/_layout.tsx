import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
import { BricolageGrotesque_700Bold } from "@expo-google-fonts/bricolage-grotesque/700Bold";
import {
  DMSans_400Regular,
  DMSans_600SemiBold,
} from "@expo-google-fonts/dm-sans";
import { Providers } from "../src/lib/live";
import { C } from "../src/lib/theme";
export default function Root() {
  useFonts({
    BricolageGrotesque_700Bold,
    DMSans_400Regular,
    DMSans_600SemiBold,
  });
  return (
    <SafeAreaProvider>
      <Providers>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: C.bg },
            animation: "slide_from_right",
          }}
        />
      </Providers>
    </SafeAreaProvider>
  );
}
