import { Tabs } from "expo-router";
import CircleDot from "lucide-react-native/icons/circle-dot";
import Table2 from "lucide-react-native/icons/table-2";
import Trophy from "lucide-react-native/icons/trophy";
import { C, F } from "../../src/lib/theme";
export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.lime,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: {
          backgroundColor: C.bg,
          borderTopColor: C.border,
          minHeight: 74,
          paddingTop: 10,
          paddingBottom: 10,
        },
        tabBarLabelStyle: { fontFamily: F.body, fontSize: 11 },
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Matches",
          tabBarIcon: ({ color }) => (
            <CircleDot size={22} strokeWidth={1.8} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="table"
        options={{
          title: "Table",
          tabBarIcon: ({ color }) => (
            <Table2 size={22} strokeWidth={1.8} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="awards"
        options={{
          title: "Awards",
          tabBarIcon: ({ color }) => (
            <Trophy size={22} strokeWidth={1.8} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
