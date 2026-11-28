import { View, Text, Pressable, StyleSheet } from "react-native";
import type { AwardSlot, Snapshot } from "../domain/types";
import { playerName, teamFor } from "../domain/football";
import { C, F } from "../lib/theme";
export function Pitch({
  slots,
  data,
  onPick,
}: {
  slots: AwardSlot[];
  data: Snapshot;
  onPick?: (index: number) => void;
}) {
  const rows = ["FW", "MF", "DF", "GK"];
  return (
    <View
      accessibilityLabel="Team formation on pitch"
      style={{
        minHeight: 380,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: C.border,
        backgroundColor: "#14271F",
        paddingVertical: 20,
        justifyContent: "space-between",
        gap: 16,
        overflow: "hidden",
      }}
    >
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: "5%",
          right: "5%",
          top: "50%",
          borderTopWidth: 1,
          borderColor: "#2A4236",
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          width: 80,
          height: 80,
          borderRadius: 40,
          borderWidth: 1,
          borderColor: "#2A4236",
          left: "50%",
          marginLeft: -40,
          top: "50%",
          marginTop: -40,
        }}
      />
      {rows.map((pos) => (
        <View
          key={pos}
          style={{
            flexDirection: "row",
            justifyContent: "space-evenly",
            gap: 4,
            paddingHorizontal: 5,
          }}
        >
          {slots.map((slot, index) =>
            slot.position === pos ? (
              <Pressable
                key={index}
                disabled={!onPick}
                accessibilityRole={onPick ? "button" : undefined}
                accessibilityLabel={
                  (onPick ? "Change " : "") +
                  pos +
                  " " +
                  playerName(data, slot.player_id)
                }
                onPress={() => onPick?.(index)}
                style={{ alignItems: "center", gap: 5, flex: 1, minHeight: 70 }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: pos === "GK" ? C.lime : C.raised,
                    borderWidth: 1,
                    borderColor: C.border,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontFamily: F.bold,
                      color: pos === "GK" ? C.bg : C.text,
                      fontSize: 12,
                    }}
                  >
                    {slot.player_id
                      ? playerName(data, slot.player_id)
                          .split(/\s/)
                          .map((w) => w[0])
                          .slice(0, 2)
                          .join("")
                      : pos}
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: F.body,
                    color: C.text,
                    fontSize: 10,
                    maxWidth: 80,
                  }}
                >
                  {slot.player_id ? playerName(data, slot.player_id) : "Choose"}
                </Text>
              </Pressable>
            ) : null,
          )}
        </View>
      ))}
    </View>
  );
}
