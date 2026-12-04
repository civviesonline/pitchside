import { useEffect, useLayoutEffect, useRef, useState } from "react";
import ArrowRight from "lucide-react-native/icons/arrow-right";
import ArrowLeft from "lucide-react-native/icons/arrow-left";

const preference = "pitchside-intro-seen-v1";
const showIntro = "pitchside:show-intro";

const slides = [
  {
    id: "matchday",
    photo: "matchday",
    label: "Matchday",
    title: "Every goal.",
    accent: "Right here.",
    description:
      "Find your next fixture and follow the score from kickoff to full time.",
  },
  {
    id: "clock",
    photo: "clock",
    label: "Live scorer",
    title: "Run the match.",
    accent: "Own the clock.",
    description:
      "Log goals, follow the live countdown and keep scoring when the connection drops.",
  },
  {
    id: "squads",
    photo: "squads",
    label: "Squads",
    title: "Your team.",
    accent: "Your colours.",
    description:
      "Build your squad, add your crest, and name five outfield players and a keeper.",
  },
  {
    id: "table",
    photo: "matchday",
    label: "Standings & awards",
    title: "Follow",
    accent: "the race.",
    description:
      "See who's leading the league, who's scoring, and who made Team of the Week.",
  },
  {
    id: "photos",
    photo: "photos",
    label: "Match reports",
    title: "Full time.",
    accent: "Still buzzing.",
    description:
      "Browse match photos and send the result card to your group chat.",
  },
] as const;

export function replayIntro() {
  window.dispatchEvent(new Event(showIntro));
}

function removeSplash() {
  document.getElementById("pitchside-launch")?.remove();
}

function shouldShowIntro() {
  if (window.location.pathname !== "/") return false;
  const query = new URLSearchParams(window.location.search);
  if (
    query.has("code") ||
    query.has("error") ||
    window.location.hash.includes("access_token")
  )
    return false;
  try {
    return localStorage.getItem(preference) !== "1";
  } catch {
    return true;
  }
}

export function LaunchIntro() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    if (shouldShowIntro()) setOpen(true);
    else removeSplash();
  }, []);

  useLayoutEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current;
    if (!element.open) {
      if (typeof element.showModal === "function") element.showModal();
      else element.setAttribute("open", "");
    }
    heading.current?.focus({ preventScroll: true });
    removeSplash();
  }, [open]);

  useEffect(() => {
    function replay() {
      setStep(0);
      setOpen(true);
    }
    window.addEventListener(showIntro, replay);
    return () => window.removeEventListener(showIntro, replay);
  }, []);

  function finish() {
    try {
      localStorage.setItem(preference, "1");
    } catch {
      // The tour can still be dismissed in browsers that restrict preferences.
    }
    dialog.current?.close?.();
    start.current = null;
    setOpen(false);
  }

  function move(direction: number) {
    setStep((current) =>
      Math.min(slides.length - 1, Math.max(0, current + direction)),
    );
  }

  if (!open) return null;
  const slide = slides[step];
  const last = step === slides.length - 1;
  return (
    <dialog
      ref={dialog}
      className="pitchside-intro"
      aria-label="Pitchside introduction"
      onCancel={(event) => {
        event.preventDefault();
        finish();
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        move(event.key === "ArrowRight" ? 1 : -1);
      }}
    >
      <div className="pitchside-intro-shell">
        <header>
          <div className="pitchside-intro-brand">
            <img src="/icons/icon-192.png" alt="" width="30" height="30" />
            Pitchside
          </div>
          <button
            type="button"
            className="pitchside-intro-skip"
            onClick={finish}
          >
            Skip intro
          </button>
        </header>
        <section
          className="pitchside-intro-panel"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            start.current = { x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={(event) => {
            if (!event.isPrimary) return;
            const origin = start.current;
            start.current = null;
            if (!origin) return;
            const dx = event.clientX - origin.x;
            const dy = event.clientY - origin.y;
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4)
              move(dx < 0 ? 1 : -1);
          }}
          onPointerCancel={() => {
            start.current = null;
          }}
        >
          <div
            key={slide.id}
            className={`pitchside-intro-art pitchside-intro-art-${slide.id}`}
            aria-hidden="true"
          >
            <img
              src={`/welcome/${slide.photo}.webp`}
              alt=""
              width="543"
              height="724"
              draggable={false}
            />
            {slide.id === "table" && (
              <div className="pitchside-intro-table">
                <div>
                  <span>League table</span>
                  <span>Pts</span>
                </div>
                <div>
                  <strong>1 · Northside FC</strong>
                  <b>15</b>
                </div>
                <div>
                  <strong>2 · Lagos Lions</strong>
                  <b>13</b>
                </div>
              </div>
            )}
          </div>
          <div
            className="pitchside-intro-copy"
            aria-live="polite"
            aria-atomic="true"
          >
            <div className="pitchside-intro-feature">{slide.label}</div>
            <h1 ref={heading} tabIndex={-1}>
              {slide.title} <span>{slide.accent}</span>
            </h1>
            <p>{slide.description}</p>
          </div>
        </section>
        <footer>
          <nav className="pitchside-intro-steps" aria-label="Intro slides">
            {slides.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Slide ${index + 1} of ${slides.length}: ${item.label}`}
                aria-current={index === step ? "step" : undefined}
                onClick={() => setStep(index)}
              />
            ))}
          </nav>
          <div className="pitchside-intro-actions">
            {step > 0 && (
              <button
                className="pitchside-intro-back"
                type="button"
                aria-label="Back"
                onClick={() => move(-1)}
              >
                <ArrowLeft size={20} strokeWidth={2.2} color="#F2F5EE" />
              </button>
            )}
            <button
              type="button"
              className="pitchside-intro-primary"
              onClick={last ? finish : () => move(1)}
            >
              {last ? "Get started" : "Next"}
              <ArrowRight size={20} strokeWidth={2.2} color="#0B1210" />
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
