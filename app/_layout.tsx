import { Stack } from "expo-router";
import { PwaManager, PwaNotice } from "../src/components/pwa";
import { LaunchIntro } from "../src/components/launch-intro";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
import { BricolageGrotesque_700Bold } from "@expo-google-fonts/bricolage-grotesque/700Bold";
import { DMSans_400Regular } from "@expo-google-fonts/dm-sans/400Regular";
import { DMSans_600SemiBold } from "@expo-google-fonts/dm-sans/600SemiBold";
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
        <PwaManager />
        <PwaNotice />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: C.bg },
            animation: "slide_from_right",
          }}
        />
        <LaunchIntro />
      </Providers>
    </SafeAreaProvider>
  );
}
