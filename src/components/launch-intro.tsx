import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Timer from "lucide-react-native/icons/timer";
import Users from "lucide-react-native/icons/users";
import Images from "lucide-react-native/icons/images";

const preference = "pitchside-intro-seen-v1";
const showIntro = "pitchside:show-intro";

const slides = [
  {
    id: "matchday",
    title: "Your matchday, in one place",
    description:
      "Find fixtures, follow live scores and see where your team stands.",
  },
  {
    id: "clock",
    title: "Score straight from the touchline",
    description:
      "Log goals, follow the live countdown and keep scoring when the connection drops.",
  },
  {
    id: "squads",
    title: "Get your squad together",
    description:
      "Add players, upload team crests and keep your squad list up to date.",
  },
  {
    id: "photos",
    title: "Relive the match",
    description: "Browse match photos and share a result card with the team.",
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
            <img src="/icons/icon-192.png" alt="" width="32" height="32" />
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
            if (event.pointerType !== "touch" || !event.isPrimary) return;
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
            className={`pitchside-intro-art pitchside-intro-art-${slide.id}`}
            aria-hidden="true"
          >
            <div className="pitchside-intro-art-symbol">
              {slide.id === "matchday" ? (
                <img src="/icons/icon-192.png" alt="" />
              ) : slide.id === "clock" ? (
                <Timer strokeWidth={1.55} color="#C8F25A" />
              ) : slide.id === "squads" ? (
                <Users strokeWidth={1.55} color="#C8F25A" />
              ) : (
                <Images strokeWidth={1.55} color="#FFB547" />
              )}
            </div>
          </div>
          <div aria-live="polite" aria-atomic="true">
            <h1 ref={heading} tabIndex={-1}>
              {slide.title}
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
                aria-label={`Slide ${index + 1} of ${slides.length}`}
                aria-current={index === step ? "step" : undefined}
                onClick={() => setStep(index)}
              />
            ))}
          </nav>
          <div className="pitchside-intro-actions">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => move(-1)}
            >
              Back
            </button>
            <button
              type="button"
              className="pitchside-intro-primary"
              onClick={last ? finish : () => move(1)}
            >
              {last ? "Done" : "Next"}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
