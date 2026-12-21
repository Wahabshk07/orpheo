"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { artistApiJson, refreshArtistSession } from "@/lib/api-client";

type InputDevice = { deviceId: string; label: string };

export default function MusicStudioPage() {
  const router = useRouter();
  const timelineHost = useRef<HTMLDivElement>(null);
  const toolbarHost = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<{ open: (deviceId?: string) => Promise<void>; close: () => void; setMonitor: (on: boolean) => void } | null>(null);
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [monitor, setMonitor] = useState(false);
  const [devices, setDevices] = useState<InputDevice[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("This is an experimental local session. Export your project file to keep a copy.");

  useEffect(() => {
    let active = true;
    async function authorize() {
      try {
        const session = await refreshArtistSession();
        if (!session) {
          router.replace("/login");
          return;
        }
        if (session.portalRole === "APPLICANT") {
          router.replace("/application-pending");
          return;
        }
        if (session.portalRole === "OPERATOR" || session.portalRole === "ADMIN") {
          router.replace("/operator");
          return;
        }
        if (session.portalRole !== "ARTIST") {
          router.replace("/login");
          return;
        }
        await artistApiJson("/api/bff/artists/me");
        if (active) { setAuthorized(true); setLoading(false); }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Artist access could not be verified.");
          setLoading(false);
        }
      }
    }
    void authorize();
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    if (!authorized || !timelineHost.current || !toolbarHost.current) return;
    let active = true;
    let cleanup = () => {};
    setInitializing(true);

    void import("@toneflix/studio").then((studio) => {
      if (!active || !timelineHost.current || !toolbarHost.current) return;
      const engine = new studio.AudioEngine();
      const recorder = new studio.Recorder(engine);
      const plugins = new studio.PluginRack(engine);
      engine.setInstruments(plugins.instruments());
      const wams = { base: new URL("/studio-wams/", window.location.href).href };
      const catalog = studio.curatedWams(wams);
      const waveforms = new studio.Waveforms();
      let trackCount = 0;
      const timeline = new studio.StudioTimeline(timelineHost.current, {
        grid: { bpm: 120, meter: [4, 4], snap: "beat" },
        headerWidth: 160,
        createTrack: () => ({ id: studio.uid("track"), name: `Track ${++trackCount}` }),
        renderHeader: studio.trackStrip(engine, { recorder }),
        importAudio: async (files) => {
          setError("");
          const accepted = files.filter((file) => file.size <= 50 * 1024 * 1024);
          if (accepted.length !== files.length) setError("Each audio file must be smaller than 50 MB.");
          const result = await studio.importAudioFiles(timeline, engine, accepted, {
            onSource: (id, buffer) => void waveforms.get(`library:${id}`, () => buffer).then((peaks) => timeline.setSource({ id }, peaks)),
          });
          if (result.failed.length) setError(`Could not decode: ${result.failed.map((file) => file.name).join(", ")}. Try WAV or MP3.`);
        },
      });
      const mixer = new studio.StudioMixer(timelineHost.current, { timeline, engine, plugins, catalog, hidden: true });
      const browser = new studio.StudioBrowser(timelineHost.current, {
        timeline, engine, plugins, hidden: true,
        sources: [studio.filesSource(document), studio.sessionSource(timeline, engine), studio.curatedWamSource(wams)],
        onSource: (id, buffer) => void waveforms.get(`library:${id}`, () => buffer).then((peaks) => timeline.setSource({ id }, peaks)),
      });
      const toolbar = new studio.StudioToolbar(toolbarHost.current, {
        timeline, engine, mixer, browser, recorder, plugins, compact: true,
        app: { name: "Orpheo Artist Studio", id: "orpheo-artist-studio", version: "0.1", description: "Artist music project", copyright: "Orpheo", extension: "tfstudio" },
        onProjectSource: (id, buffer) => void waveforms.get(`project:${id}:${buffer.length}`, () => buffer).then((peaks) => timeline.setSource({ id }, peaks)),
        onProjectOpen: ({ missing }) => { if (missing.length) setError("Some project audio files are missing. Re-import them before continuing."); },
      });
      const unlinkPlayback = studio.linkPlayback(timeline, engine);
      const unlinkRecorder = studio.linkRecorder(timeline, recorder, { waveforms });
      const offError = recorder.on("error", ({ error: cause }) => setError(cause instanceof Error && cause.name === "NotAllowedError" ? "Microphone access was blocked. Allow microphone access in your browser settings and try again." : "The microphone could not be opened. Check your input device and try again."));
      const offStart = recorder.on("start", () => { setRecording(true); setError(""); });
      const offStop = recorder.on("stop", () => setRecording(false));
      let durationLimitReached = false;
      const offDurationLimit = recorder.on("data", ({ duration }) => {
        if (!durationLimitReached && duration >= 5 * 60) {
          durationLimitReached = true;
          setNotice("This preview limits a single recording to five minutes to protect browser memory. Export the take, then start another.");
          void recorder.stop().finally(() => { durationLimitReached = false; });
        }
      });
      recorderRef.current = recorder;
      cleanup = () => {
        unlinkPlayback();
        unlinkRecorder();
        offError(); offStart(); offStop(); offDurationLimit();
        toolbar.destroy();
        browser.destroy();
        mixer.destroy();
        plugins.destroy();
        recorder.destroy();
        waveforms.destroy();
        timeline.destroy();
        engine.destroy();
        recorderRef.current = null;
      };
      setInitializing(false);
    }).catch((cause) => {
      if (active) {
        setError(cause instanceof Error ? cause.message : "The music studio could not be started.");
        setInitializing(false);
      }
    });

    return () => {
      active = false;
      cleanup();
    };
  }, [authorized]);

  async function enableMicrophone() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    setError("");
    try {
      await recorder.open(deviceId || undefined);
      const available = (await navigator.mediaDevices.enumerateDevices())
        .filter((device) => device.kind === "audioinput")
        .map((device) => ({ deviceId: device.deviceId, label: device.label || "Microphone" }));
      setDevices(available);
      setDeviceId(available.find((device) => device.deviceId === deviceId)?.deviceId ?? available[0]?.deviceId ?? "");
      setMicReady(true);
      setNotice("Microphone ready. Arm an audio track in its header, then use Record in the toolbar.");
    } catch (cause) {
      setError(cause instanceof Error && cause.name === "NotAllowedError" ? "Microphone permission was denied. Allow access and try again." : "Could not open the microphone. Check that a device is connected.");
    }
  }

  async function changeDevice(nextId: string) {
    setDeviceId(nextId);
    try {
      await recorderRef.current?.open(nextId);
      setMicReady(true);
      setError("");
    } catch {
      setMicReady(false);
      setError("That input device could not be opened. Choose another microphone.");
    }
  }

  function toggleMonitor(enabled: boolean) {
    setMonitor(enabled);
    recorderRef.current?.setMonitor(enabled);
  }

  return (
    <div className="artist-shell">
      <aside className="artist-sidebar">
        <Link href="/" className="artist-brand">orpheo</Link>
        <div>
          <div className="eyebrow">YOUR WORKSPACE</div>
          <nav className="artist-nav" style={{ marginTop: 12 }}>
            <Link href="/studio">Overview</Link>
            <Link href="/studio/profile">Artist profile</Link>
            <Link className="active" href="/studio/music">Music studio</Link>
            <Link href="/studio#analytics">Analytics</Link>
          </nav>
        </div>
      </aside>
      <main className="artist-main">
        <header className="artist-topbar">
          <Link href="/studio" className="muted" style={{ fontSize: 12 }}>← Back to studio</Link>
          <span className="eyebrow">ORPHEO MUSIC WORKSPACE</span>
        </header>
        <section className="artist-content" style={{ maxWidth: 1500 }}>
          {!authorized ? (
            <div className="panel" role="status">
              <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                {loading ? "Verifying your Artist Studio access…" : "Artist Studio access could not be verified."}
              </p>
              {error && <p role="alert" style={{ fontSize: 13, marginBottom: 0 }}>{error}</p>}
            </div>
          ) : (
            <>
          <div className="eyebrow">CREATE / RECORD / ARRANGE</div>
          <h1 className="display" style={{ fontSize: 44, margin: "12px 0" }}>Music studio</h1>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.7 }}>Record takes, arrange tracks, shape your sound and export a project or WAV mix.</p>
          <div className="panel" style={{ marginTop: 20, display: "grid", gap: 12 }}>
            <div className="eyebrow">INPUT SETUP</div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <button className="secondary" type="button" disabled={loading || initializing} onClick={() => void enableMicrophone()}>{micReady ? "Reconnect microphone" : "Enable microphone"}</button>
              {devices.length > 0 && (
                <select aria-label="Microphone input" value={deviceId} onChange={(event) => void changeDevice(event.target.value)} style={{ minHeight: 40, border: "1px solid var(--line)", borderRadius: 9, padding: "0 10px", maxWidth: 300 }}>
                  {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label}</option>)}
                </select>
              )}
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                <input type="checkbox" checked={monitor} onChange={(event) => toggleMonitor(event.target.checked)} />
                Monitor input
              </label>
              <span className="muted" style={{ fontSize: 12 }}>{recording ? "Recording in progress" : micReady ? "Microphone connected" : "Microphone not connected"}</span>
            </div>
            {error && <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>{error}</p>}
            <p className="muted" style={{ fontSize: 12 }}>{notice}</p>
          </div>
          <div style={{ marginTop: 18, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div className="eyebrow">MULTITRACK SESSION</div>
            {initializing && <span className="muted" style={{ fontSize: 12 }}>Loading audio engine…</span>}
          </div>
          <div ref={toolbarHost} style={{ minHeight: 48, marginTop: 8 }} />
          <div ref={timelineHost} style={{ minHeight: 480, height: "min(62vh, 760px)", overflow: "hidden", border: "1px solid var(--line)", borderRadius: 12, background: "#111318" }} />
          <p className="muted" style={{ fontSize: 11, lineHeight: 1.7, marginTop: 12 }}>Experimental preview: projects and recordings currently stay in this browser session. Use the toolbar&apos;s project export to save a local copy. Private cloud projects, autosave and release publishing are separate implementation phases.</p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
