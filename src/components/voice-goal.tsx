import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { eligible, teamFor } from "../domain/football";
import { suggestedGoal } from "../domain/matchday-assist";
import type { Match, Snapshot } from "../domain/types";
import { fileBase64, matchdayAssist } from "../lib/matchday-assist";
import { C } from "../lib/theme";
import { Body, Button, Chip, Input, Label, Sheet, styles } from "./ui";

type Recording = {
  recorder: MediaRecorder;
  stream: MediaStream;
  processed?: MediaStream;
  context?: AudioContext;
  timer: ReturnType<typeof setTimeout>;
};

function stopTracks(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function VoiceGoal({
  data,
  match,
  minute,
  close,
  onGoal,
}: {
  data: Snapshot;
  match: Match;
  minute: number;
  close: () => void;
  onGoal: (team: string, player: string, minute: number) => Promise<void>;
}) {
  const [status, setStatus] = useState<
    "ready" | "starting" | "recording" | "processing" | "saving"
  >("ready");
  const [message, setMessage] = useState("");
  const [transcript, setTranscript] = useState("");
  const [team, setTeam] = useState("");
  const [player, setPlayer] = useState("");
  const [at, setAt] = useState(String(minute));
  const recording = useRef<Recording>(null);
  const active = useRef(false);
  const request = useRef<AbortController>(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      request.current?.abort();
      const capture = recording.current;
      if (capture) {
        clearTimeout(capture.timer);
        if (capture.recorder.state !== "inactive") capture.recorder.stop();
        stopTracks(capture.stream);
        stopTracks(capture.processed);
        if (capture.context) void capture.context.close().catch(() => {});
        recording.current = null;
      }
    };
  }, []);

  function interpret(text: string) {
    const suggestion = suggestedGoal(data, match, text);
    setTeam(suggestion.team);
    setPlayer(suggestion.player);
    if (suggestion.minute !== undefined) setAt(String(suggestion.minute));
    setMessage(
      suggestion.team
        ? "Review the team, player and minute before saving."
        : "The team could not be confirmed. Check the transcript and select the team.",
    );
  }

  async function start() {
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMessage(
        "Microphone recording is unavailable here. You can type a command below.",
      );
      return;
    }
    setMessage("");
    setTranscript("");
    setTeam("");
    setPlayer("");
    setAt(String(minute));
    setStatus("starting");
    let stream: MediaStream | undefined;
    let processed: MediaStream | undefined;
    let context: AudioContext | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (!active.current) {
        stopTracks(stream);
        return;
      }

      if (typeof AudioContext !== "undefined") {
        try {
          context = new AudioContext();
          await Promise.race([
            context.resume(),
            new Promise((resolve) => setTimeout(resolve, 350)),
          ]);
          if (context.state !== "running")
            throw Error("Audio processing unavailable.");
          const source = context.createMediaStreamSource(stream);
          const windFilter = context.createBiquadFilter();
          windFilter.type = "highpass";
          windFilter.frequency.value = 120;
          const destination = context.createMediaStreamDestination();
          source.connect(windFilter).connect(destination);
          processed = destination.stream;
        } catch {
          if (context) void context.close().catch(() => {});
          context = undefined;
        }
      }
      if (!active.current) {
        stopTracks(stream);
        stopTracks(processed);
        if (context) void context.close().catch(() => {});
        return;
      }

      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(processed ?? stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 48000,
      });
      const chunks: Blob[] = [];
      const started = performance.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        const capture = recording.current;
        if (capture?.recorder !== recorder) return;
        recording.current = null;
        clearTimeout(capture.timer);
        stopTracks(capture.stream);
        stopTracks(capture.processed);
        if (capture.context) void capture.context.close().catch(() => {});
        if (!active.current) return;
        const audio = new Blob(chunks, { type: recorder.mimeType });
        if (performance.now() - started < 250 || !audio.size) {
          setMessage(
            "No command was captured. Tap record, speak close to the phone, then stop.",
          );
          setStatus("ready");
          return;
        }
        const controller = new AbortController();
        request.current = controller;
        setStatus("processing");
        try {
          const text = await matchdayAssist(
            { kind: "transcribe", audio: await fileBase64(audio) },
            match.tournament_id,
            controller.signal,
          );
          if (!active.current) return;
          setTranscript(text);
          interpret(text);
        } catch (error) {
          if (active.current)
            setMessage(
              error instanceof Error
                ? error.message
                : "Could not transcribe the command.",
            );
        } finally {
          if (active.current) setStatus("ready");
        }
      };
      recorder.onerror = () => {
        if (recording.current?.recorder !== recorder) return;
        clearTimeout(recording.current.timer);
        recording.current = null;
        stopTracks(stream);
        stopTracks(processed);
        if (context) void context.close().catch(() => {});
        if (active.current) {
          setMessage("Recording stopped. Try again or enter a command.");
          setStatus("ready");
        }
      };
      recorder.start();
      recording.current = {
        recorder,
        stream,
        processed,
        context,
        timer: setTimeout(() => {
          if (recorder.state === "recording") recorder.stop();
        }, 8000),
      };
      setStatus("recording");
      setMessage(
        stream.getAudioTracks()[0]?.getSettings().noiseSuppression
          ? "Listening · microphone noise suppression on"
          : "Listening · speak close to the phone",
      );
    } catch {
      stopTracks(stream);
      stopTracks(processed);
      if (context) void context.close().catch(() => {});
      if (active.current) {
        setMessage(
          "Could not open the microphone. Check its permission or type a command.",
        );
        setStatus("ready");
      }
    }
  }

  async function save() {
    if (status !== "ready" || !team || !/^\d{1,3}$/.test(at) || +at > 300)
      return;
    setStatus("saving");
    try {
      await onGoal(team, player, +at);
      close();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Could not save the goal.",
      );
      setStatus("ready");
    }
  }

  return (
    <Sheet
      title="Voice scoring"
      visible
      onClose={() => {
        if (status !== "saving") close();
      }}
    >
      <Body muted>
        Hold the phone close and say “Goal for home, Tobi.” Pitchside sends the
        short clip for transcription so you can review the goal before saving.
      </Body>
      <Button
        disabled={status !== "recording" && status !== "ready"}
        onPress={() => {
          if (status === "recording") {
            if (recording.current?.recorder.state === "recording")
              recording.current.recorder.stop();
          } else void start();
        }}
      >
        {status === "recording"
          ? "Stop recording"
          : status === "processing"
            ? "Transcribing…"
            : status === "starting"
              ? "Opening microphone…"
              : "Record voice command"}
      </Button>
      {message && (
        <View accessibilityLiveRegion="polite">
          <Body>{message}</Body>
        </View>
      )}
      <Input
        label="Voice command or transcript"
        value={transcript}
        onChangeText={(next) => {
          setTranscript(next);
          setTeam("");
          setPlayer("");
        }}
        multiline
        editable={status === "ready"}
      />
      <Button
        secondary
        disabled={!transcript.trim() || status !== "ready"}
        onPress={() => interpret(transcript)}
      >
        Read command
      </Button>
      {status === "ready" && transcript.trim() && (
        <>
          <Label>Confirm goal for</Label>
          <View style={styles.wrap}>
            {[match.home_team_id, match.away_team_id].map((id) => (
              <Chip
                key={id}
                selected={id === team}
                onPress={() => {
                  setTeam(id);
                  setPlayer("");
                }}
              >
                {teamFor(data, id)?.name ?? "Team"}
              </Chip>
            ))}
          </View>
          {team && (
            <>
              <Label>Goalscorer</Label>
              <select
                aria-label="Voice goalscorer"
                value={player}
                onChange={(event) => setPlayer(event.target.value)}
                style={{
                  color: C.text,
                  backgroundColor: C.surface,
                  borderColor: C.border,
                  borderRadius: 9,
                  minHeight: 44,
                  padding: 8,
                }}
              >
                <option value="">Leave unassigned</option>
                {eligible(data, match, team).map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
              <Input
                label="Goal minute"
                value={at}
                onChangeText={setAt}
                keyboardType="numeric"
                maxLength={3}
              />
              <Button
                disabled={!/^\d{1,3}$/.test(at) || +at > 300}
                onPress={() => void save()}
              >
                Confirm voice goal
              </Button>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
