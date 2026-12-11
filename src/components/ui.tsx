import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  Modal,
  Animated,
  TextInput,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Image,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import X from "lucide-react-native/icons/x";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import WifiOff from "lucide-react-native/icons/wifi-off";
import { router } from "expo-router";
import { C, F } from "../lib/theme";
import { useApp, actor } from "../state/store";
import type { Team } from "../domain/types";
import { mediaUrl, useMedia } from "../lib/media";
import { crestSource, useRegisteredCrest } from "../lib/registration";

export function Label({
  children,
  color = C.muted,
}: {
  children: React.ReactNode;
  color?: string;
}) {
  return <Text style={[styles.label, { color }]}>{children}</Text>;
}
export function Title({ children }: { children: React.ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}
export function Body({
  children,
  muted = false,
}: {
  children: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <Text style={[styles.body, { color: muted ? C.muted : C.text }]}>
      {children}
    </Text>
  );
}
export function Card({
  children,
  accent = false,
}: {
  children: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <View style={[styles.card, accent && { borderColor: C.lime }]}>
      {children}
    </View>
  );
}
export function Button({
  children,
  onPress,
  secondary = false,
  disabled = false,
  danger = false,
  label,
  style,
}: {
  children: React.ReactNode;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  danger?: boolean;
  label?: string;
  style?: object;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        label ?? (typeof children === "string" ? children : undefined)
      }
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondary,
        danger && { borderColor: C.red },
        disabled && { opacity: 0.4 },
        pressed && { opacity: 0.75 },
        style,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          { color: secondary ? (danger ? C.red : C.text) : C.bg },
        ]}
      >
        {children}
      </Text>
    </Pressable>
  );
}
export function IconButton({
  icon: Icon,
  label,
  onPress,
}: {
  icon: React.ComponentType<any>;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={styles.iconButton}
    >
      <Icon color={C.text} size={21} strokeWidth={1.8} />
    </Pressable>
  );
}
export function Chip({
  children,
  selected = false,
  onPress,
  amber = false,
  style,
}: {
  children: React.ReactNode;
  selected?: boolean;
  onPress: () => void;
  amber?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        style,
        selected && {
          backgroundColor: amber ? C.amber : C.lime,
          borderColor: amber ? C.amber : C.lime,
        },
      ]}
    >
      <Text style={[styles.chipText, selected && { color: C.bg }]}>
        {children}
      </Text>
    </Pressable>
  );
}
export function Input({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  multiline = false,
  editable = true,
  maxLength,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?:
    "default" | "numeric" | "email-address" | "phone-pad" | "decimal-pad";
  multiline?: boolean;
  editable?: boolean;
  maxLength?: number;
}) {
  return (
    <View style={{ gap: 7 }}>
      <Label>{label}</Label>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={C.muted}
        keyboardType={keyboardType}
        multiline={multiline}
        editable={editable}
        maxLength={maxLength}
        autoCapitalize={keyboardType === "email-address" ? "none" : "sentences"}
        style={[
          styles.input,
          multiline && { minHeight: 100, textAlignVertical: "top" },
        ]}
      />
    </View>
  );
}
export function Crest({ team, size = 42 }: { team?: Team; size?: number }) {
  const { data } = useMedia(team?.tournament_id ?? "", "crest");
  const item =
    team &&
    data?.find(
      (row) => row.path === `${team.tournament_id}/crest/${team.id}/crest.png`,
    );
  const { data: registeredCrest } = useRegisteredCrest(
    team?.id,
    Boolean(!item && team?.registration_crest),
  );
  const url = item
    ? mediaUrl(item)
    : registeredCrest && team?.registration_crest
      ? crestSource(registeredCrest)
      : undefined;
  const [failedUrl, setFailedUrl] = useState<string>();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: team?.crest_color ?? C.raised,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {url && failedUrl !== url ? (
        <Image
          source={{ uri: url }}
          accessibilityLabel={`${team?.name} crest`}
          onError={() => setFailedUrl(url)}
          resizeMode="contain"
          style={{ width: size - 4, height: size - 4 }}
        />
      ) : (
        <Text
          style={{ fontFamily: F.bold, color: "#FFFFFF", fontSize: size / 3 }}
        >
          {team?.short_code ?? "—"}
        </Text>
      )}
    </View>
  );
}
export function Back({ label = "Matches" }: { label?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={"Back to " + label}
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      style={styles.back}
    >
      <ChevronLeft size={20} color={C.muted} strokeWidth={1.8} />
      <Body muted>{label}</Body>
    </Pressable>
  );
}
export function Page({
  children,
  scroll = true,
  showStatus = true,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  showStatus?: boolean;
}) {
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.page}>
      {showStatus && <Status />}
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, { flex: 1 }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}
export function Status() {
  const mode = useApp((s) => s.mode),
    online = useApp((s) => s.online),
    ops = useApp((s) => s.ops),
    error = useApp((s) => s.error);
  const mine = ops.filter((o) => o.owner === actor()),
    count = mine.length,
    failed = mine.some((o) => o.error);
  if (mode === "demo")
    return (
      <View style={styles.status}>
        <Label color={C.amber}>LOCAL TEST BUILD</Label>
      </View>
    );
  if (!online || count || error)
    return (
      <View style={styles.status}>
        <WifiOff size={14} color={C.amber} />
        <Text style={[styles.body, { fontSize: 11, color: C.amber }]}>
          {error ||
            (failed
              ? "Action needs review in Settings"
              : !online
                ? "Offline, will sync"
                : count +
                  " change" +
                  (count === 1 ? "" : "s") +
                  " waiting to sync")}
        </Text>
      </View>
    );
  return null;
}
export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const inset = useSafeAreaInsets();
  const y = useRef(new Animated.Value(50)).current;
  useEffect(() => {
    if (visible) {
      y.setValue(50);
      Animated.spring(y, {
        toValue: 0,
        damping: 24,
        stiffness: 240,
        mass: 1,
        useNativeDriver: Platform.OS !== "web",
      }).start();
    }
  }, [visible, y]);
  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.modal}
      >
        <Pressable
          accessibilityLabel="Close sheet"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <Animated.View
          style={[
            styles.sheet,
            {
              paddingBottom: Math.max(20, inset.bottom),
              transform: [{ translateY: y }],
            },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.row}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <IconButton icon={X} label={"Close " + title} onPress={onClose} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 16, paddingBottom: 8 }}
          >
            {children}
          </ScrollView>
          {footer}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function useNow(clockOffset?: number, ticking = true) {
  const offset = useApp((s) => clockOffset ?? s.offset);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 250),
      sub = AppState.addEventListener("change", tick);
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [ticking]);
  return now + offset;
}
export function RollNumber({ value }: { value: number }) {
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    y.setValue(8);
    Animated.spring(y, {
      toValue: 0,
      damping: 20,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  }, [value, y]);
  return (
    <Animated.Text
      accessibilityLabel={String(value)}
      style={{
        fontFamily: F.display,
        fontSize: 52,
        color: C.text,
        transform: [{ translateY: y }],
      }}
    >
      {value}
    </Animated.Text>
  );
}
export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  content: { padding: 20, paddingBottom: 28, gap: 20 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  title: { fontFamily: F.display, fontSize: 32, color: C.text, lineHeight: 38 },
  label: {
    fontFamily: F.bold,
    fontSize: 10,
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  body: { fontFamily: F.body, fontSize: 13, lineHeight: 20, color: C.text },
  card: {
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
    borderRadius: 24,
    padding: 18,
    gap: 14,
  },
  button: {
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: C.lime,
    borderWidth: 1,
    borderColor: C.lime,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontFamily: F.bold,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  secondary: { backgroundColor: C.surface, borderColor: C.border },
  iconButton: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
  },
  chip: {
    minHeight: 48,
    minWidth: 70,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { fontFamily: F.bold, fontSize: 12, color: C.text },
  input: {
    minHeight: 52,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.surface,
    padding: 13,
    color: C.text,
    fontFamily: F.body,
    fontSize: 14,
  },
  back: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    minHeight: 48,
    alignSelf: "flex-start",
  },
  status: {
    padding: 10,
    backgroundColor: C.raised,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  modal: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000099" },
  sheet: {
    maxHeight: "88%",
    backgroundColor: C.raised,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    gap: 12,
    borderWidth: 1,
    borderColor: C.border,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.border,
    alignSelf: "center",
  },
  sheetTitle: { fontFamily: F.display, fontSize: 24, color: C.text, flex: 1 },
  divider: { height: 1, backgroundColor: C.border },
  empty: { padding: 24, gap: 12, alignItems: "center" },
});
