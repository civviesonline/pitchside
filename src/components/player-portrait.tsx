import { useState, type CSSProperties } from "react";
import UserRound from "lucide-react-native/icons/user-round";
import { C } from "../lib/theme";

export function PlayerPortrait({
  src,
  label,
  placeholderSize = 22,
  style,
}: {
  src?: string;
  label?: string;
  placeholderSize?: number;
  style?: CSSProperties;
}) {
  const [failed, setFailed] = useState<string>();
  return (
    <div
      style={{
        display: "grid",
        placeItems: "center",
        position: "relative",
        overflow: "hidden",
        background:
          "radial-gradient(ellipse at 50% 90%, #49695b 0%, #213931 58%, #172a24 100%)",
        ...style,
      }}
    >
      {src && src !== failed ? (
        <img
          src={src}
          alt={label ?? ""}
          aria-label={label}
          draggable={false}
          onError={() => setFailed(src)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "center 35%",
          }}
        />
      ) : (
        <span aria-hidden="true" style={{ display: "flex" }}>
          <UserRound size={placeholderSize} color={C.muted} strokeWidth={1.5} />
        </span>
      )}
    </div>
  );
}
