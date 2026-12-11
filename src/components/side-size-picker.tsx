import { useState } from "react";
import { View } from "react-native";
import { Body, Chip, Input, Label, styles } from "./ui";

const sideSizes = [
  ["6", "Sunday League · 5 + GK"],
  ["5", "4 outfield + GK"],
  ["7", "7-a-side · 6 + GK"],
  ["9", "9-a-side · 8 + GK"],
  ["11", "11-a-side · 10 + GK"],
] as const;

export function SideSizePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [custom, setCustom] = useState(false);
  const showCustom = custom || !sideSizes.some(([size]) => size === value);
  return (
    <View style={{ gap: 8 }}>
      <Label>Players per side</Label>
      <View style={styles.wrap}>
        {sideSizes.map(([size, name]) => (
          <Chip
            key={size}
            selected={!showCustom && value === size}
            onPress={() => {
              setCustom(false);
              onChange(size);
            }}
          >
            {name}
          </Chip>
        ))}
        <Chip selected={showCustom} onPress={() => setCustom(true)}>
          Custom size
        </Chip>
      </View>
      {showCustom ? (
        <Input
          label="Starters per side including goalkeeper"
          value={value}
          onChangeText={onChange}
          keyboardType="numeric"
          maxLength={2}
        />
      ) : (
        <Body muted>{value} starters per side including goalkeeper.</Body>
      )}
    </View>
  );
}
