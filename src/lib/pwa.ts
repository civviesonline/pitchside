import { assertSafeToUpdate } from "../domain/persistence";
import { create } from "zustand";
import { storage } from "./storage";
import { cacheKey, useApp } from "../state/store";
export type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
export const usePwa = create<{
  installed: boolean;
  installAvailable: boolean;
  offlineReady: boolean;
  updateReady: boolean;
  ios: boolean;
  development: boolean;
}>(() => ({
  installed: false,
  installAvailable: false,
  offlineReady: false,
  updateReady: false,
  ios: false,
  development: __DEV__,
}));
let promptEvent: InstallPrompt | null = null,
  waiting: ServiceWorker | null = null,
  reloadRequested = false;
export function startPwa() {
  const media = window.matchMedia("(display-mode: standalone)"),
    ios =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const viewport = () =>
    document.documentElement.style.setProperty(
      "--app-height",
      (window.visualViewport?.height ?? window.innerHeight) + "px",
    );
  viewport();
  window.visualViewport?.addEventListener("resize", viewport);
  const installed = () =>
    usePwa.setState({
      installed:
        media.matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
      ios,
    });
  installed();
  media.addEventListener("change", installed);
  const before = (event: Event) => {
    event.preventDefault();
    promptEvent = event as InstallPrompt;
    usePwa.setState({ installAvailable: true });
  };
  const added = () => {
    promptEvent = null;
    usePwa.setState({ installed: true, installAvailable: false });
  };
  window.addEventListener("beforeinstallprompt", before);
  window.addEventListener("appinstalled", added);
  let hadController = Boolean(navigator.serviceWorker?.controller);
  const controller = () => {
    if (reloadRequested) window.location.reload();
    else if (hadController) {
      waiting = navigator.serviceWorker.controller;
      usePwa.setState({ updateReady: true });
    }
    hadController = true;
  };
  navigator.serviceWorker?.addEventListener("controllerchange", controller);
  let reg: ServiceWorkerRegistration | undefined,
    cancelled = false;
  const status = () => {
    if (!reg?.active) return;
    const channel = new MessageChannel();
    channel.port1.onmessage = (e) => {
      if (!cancelled) usePwa.setState({ offlineReady: Boolean(e.data?.ready) });
      channel.port1.close();
    };
    reg.active.postMessage({ type: "STATUS" }, [channel.port2]);
  };
  const watch = (registration: ServiceWorkerRegistration) => {
    reg = registration;
    status();
    if (reg.waiting) {
      waiting = reg.waiting;
      usePwa.setState({ updateReady: true });
    }
    reg.addEventListener("updatefound", () => {
      const worker = reg?.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed") {
          if (navigator.serviceWorker.controller) {
            waiting = worker;
            usePwa.setState({ updateReady: true });
          }
          void navigator.serviceWorker.ready.then(() => status());
        }
      });
    });
  };
  if (!__DEV__ && "serviceWorker" in navigator && window.isSecureContext)
    void (async () => {
      try {
        const existing = await navigator.serviceWorker.getRegistration("/");
        if (existing) watch(existing);
        const registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
        if (!cancelled) watch(registration);
        await navigator.serviceWorker.ready;
        status();
      } catch {
        /* Already-cached app and saved queue remain usable if an update request fails. */
      }
    })();
  return () => {
    window.visualViewport?.removeEventListener("resize", viewport);
    cancelled = true;
    media.removeEventListener("change", installed);
    window.removeEventListener("beforeinstallprompt", before);
    window.removeEventListener("appinstalled", added);
    navigator.serviceWorker?.removeEventListener(
      "controllerchange",
      controller,
    );
  };
}
export async function installPwa() {
  if (!promptEvent) return "help";
  const event = promptEvent;
  await event.prompt();
  const choice = await event.userChoice;
  promptEvent = null;
  usePwa.setState({ installAvailable: false });
  if (choice.outcome === "accepted") void navigator.storage?.persist?.();
  return choice.outcome;
}
export async function updatePwa() {
  const s = useApp.getState(),
    raw = await storage.getItem(cacheKey);
  const persisted = raw ? JSON.parse(raw) : null;
  assertSafeToUpdate(s.mode, s.ops, persisted?.ops ?? []);
  if (!waiting) throw Error("No update is waiting.");
  reloadRequested = true;
  if (waiting.state === "activated") window.location.reload();
  else waiting.postMessage({ type: "SKIP_WAITING" });
}
