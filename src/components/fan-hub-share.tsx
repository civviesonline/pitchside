import { useState } from "react";
import { TextInput, View } from "react-native";
import Share2 from "lucide-react-native/icons/share-2";
import { Body, Button, IconButton, Sheet, styles } from "./ui";
import { whatsappUrl } from "../lib/tournament-share";

export function FanHubShare({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const url =
    typeof window === "undefined"
      ? ""
      : new URL(`/follow/${encodeURIComponent(id)}`, window.location.origin)
          .href;
  return (
    <>
      <IconButton
        icon={Share2}
        label="Share fan hub"
        onPress={() => {
          setMessage("");
          setOpen(true);
        }}
      />
      <Sheet
        title="Share fan hub"
        visible={open}
        onClose={() => setOpen(false)}
      >
        <Body muted>Anyone with this link can follow {name}.</Body>
        <TextInput
          accessibilityLabel="Fan hub link"
          value={url}
          editable={false}
          selectTextOnFocus
          style={styles.input}
        />
        <Button
          onPress={() => {
            window.open(
              whatsappUrl(
                `Follow ${name} on Pitchside\nLive scores, fixtures, standings and top scorers\n${url}`,
              ),
              "_blank",
              "noopener,noreferrer",
            );
          }}
        >
          Open WhatsApp
        </Button>
        <Button
          secondary
          onPress={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setMessage("Link copied.");
            } catch {
              setMessage("Select the link above to copy it.");
            }
          }}
        >
          Copy link
        </Button>
        {message && (
          <View accessibilityLiveRegion="polite">
            <Body>{message}</Body>
          </View>
        )}
      </Sheet>
    </>
  );
}
