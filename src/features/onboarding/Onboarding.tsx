import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import type { SweepReport } from "@/bindings/SweepReport";
import type { Viewer } from "@/bindings/Viewer";
import { api, errorMessage, openExternal } from "@/lib/api";
import { rng } from "@/lib/mock/data";
import { qk, refreshLists, useAuth } from "@/lib/queries";
import { useSweep } from "@/stores/ui";
import { Avatar, RollingNumber } from "@/ui/Bits";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/Controls";
import { Icon, Logo } from "@/ui/icons";
import { Background } from "../shell/Background";
import s from "./Onboarding.module.css";

type Step = "welcome" | "connect" | "sweep";

function Radar({ speed, found }: { speed: number; found: number }) {
  const dots = useMemo(() => {
    const r = rng(42);
    return Array.from({ length: 34 }, (_, i) => {
      const angle = r() * Math.PI * 2;
      const dist = 0.18 + r() * 0.3;
      return {
        i,
        x: 50 + Math.cos(angle) * dist * 100,
        y: 50 + Math.sin(angle) * dist * 100,
        hue: Math.floor(r() * 360),
        delay: (angle / (Math.PI * 2)) * speed,
      };
    });
  }, [speed]);
  return (
    <div className={s.radar}>
      {[1, 0.75, 0.5, 0.25].map((f) => (
        <span key={f} className={s.ring} style={{ inset: `${(1 - f) * 50}%` }} />
      ))}
      <span className={s.cross} style={{ left: "50%", top: 0, bottom: 0, width: 1 }} />
      <span className={s.cross} style={{ top: "50%", left: 0, right: 0, height: 1 }} />
      <motion.div
        className={s.cone}
        animate={{ rotate: 360 }}
        transition={{ duration: speed, ease: "linear", repeat: Number.POSITIVE_INFINITY }}
        style={{
          maskImage: "radial-gradient(circle, #000 69%, transparent 70.5%)",
          WebkitMaskImage: "radial-gradient(circle, #000 69%, transparent 70.5%)",
        }}
      />
      <motion.span
        className={s.beam}
        animate={{ rotate: 360 }}
        transition={{ duration: speed, ease: "linear", repeat: Number.POSITIVE_INFINITY }}
      />
      {dots.slice(0, Math.max(10, found)).map((d) => (
        <motion.span
          key={d.i}
          className={s.dot}
          style={{
            left: `${d.x}%`,
            top: `${d.y}%`,
            background: `oklch(0.78 0.15 ${d.hue})`,
            boxShadow: `0 0 12px oklch(0.78 0.15 ${d.hue})`,
          }}
          animate={{ opacity: [0.15, 1, 0.15], scale: [0.7, 1.15, 0.7] }}
          transition={{
            duration: speed,
            delay: d.delay,
            repeat: Number.POSITIVE_INFINITY,
            ease: "easeOut",
            times: [0, 0.04, 1],
          }}
        />
      ))}
      <div className={s.center}>
        <motion.div
          animate={{ scale: [1, 1.06, 1] }}
          transition={{ duration: 2.4, repeat: Number.POSITIVE_INFINITY }}
        >
          <Logo size={68} />
        </motion.div>
      </div>
    </div>
  );
}

const fade = {
  initial: { opacity: 0, x: 24, filter: "blur(6px)" },
  animate: { opacity: 1, x: 0, filter: "blur(0px)" },
  exit: { opacity: 0, x: -24, filter: "blur(6px)" },
  transition: { type: "spring" as const, stiffness: 260, damping: 30 },
};

export function Onboarding() {
  const { data: auth } = useAuth();
  const client = useQueryClient();
  const sweep = useSweep();
  const [step, setStep] = useState<Step>("welcome");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"token" | "gh" | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [report, setReport] = useState<SweepReport | null>(null);

  const startSweep = async (v: Viewer) => {
    setViewer(v);
    setStep("sweep");
    try {
      const r = await api.sweepNow(false);
      setReport(r);
      refreshLists(client);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const connect = async (kind: "token" | "gh") => {
    setBusy(kind);
    setError(null);
    try {
      const v = kind === "gh" ? await api.importGhToken() : await api.signIn(token);
      await startSweep(v);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const pct = sweep.total ? sweep.done / sweep.total : sweep.running ? 0.04 : report ? 1 : 0;
  const index = step === "welcome" ? 0 : step === "connect" ? 1 : 2;

  return (
    <div className={s.wrap}>
      <Background />
      <div className={s.drag} data-tauri-drag-region />
      <div className={s.stage}>
        <Radar
          speed={step === "sweep" && !report ? 1.6 : 4.2}
          found={step === "sweep" ? Math.round(pct * 34) : 12}
        />
      </div>
      <div className={s.panel}>
        <div className={s.steps}>
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className={s.stepDot}
              animate={{
                width: i === index ? 34 : 12,
                background: i <= index ? "var(--accent)" : "var(--line-3)",
              }}
              transition={{ type: "spring", stiffness: 400, damping: 30 }}
            />
          ))}
        </div>
        <AnimatePresence mode="wait">
          {step === "welcome" && (
            <motion.div key="welcome" {...fade}>
              <div className={s.kicker}>ZIssueSweep</div>
              <h1 className={s.h1}>
                Every issue.
                <br />
                Every repo.
                <br />
                <em>One sweep.</em>
              </h1>
              <p className={s.lede}>
                GitHub buries new issues in email. ZIssueSweep checks every repository you own or
                contribute to and puts what's new in a single inbox you can work through from the
                keyboard.
              </p>
              <div className={s.points}>
                {[
                  {
                    icon: "sweep" as const,
                    title: "Batched sweeps",
                    text: "200 repos in about a dozen API calls, every few minutes.",
                  },
                  {
                    icon: "reply" as const,
                    title: "Reply without leaving",
                    text: "Comment, quote-reply, react, label and assign in place.",
                  },
                  {
                    icon: "shield" as const,
                    title: "Private by default",
                    text: "Your token stays in the system keychain. Nothing leaves your machine except calls to GitHub.",
                  },
                ].map((pt, i) => (
                  <motion.div
                    key={pt.title}
                    className={s.point}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.15 + i * 0.08 }}
                  >
                    <i>
                      <Icon name={pt.icon} size={15} />
                    </i>
                    <div>
                      <b>{pt.title}</b>
                      <span>{pt.text}</span>
                    </div>
                  </motion.div>
                ))}
              </div>
              <div className={s.actions}>
                <Button
                  variant="primary"
                  size="lg"
                  trailing="arrowRight"
                  onClick={() => setStep("connect")}
                >
                  Connect GitHub
                </Button>
              </div>
            </motion.div>
          )}
          {step === "connect" && (
            <motion.div key="connect" {...fade}>
              <div className={s.kicker}>Step 2 · Connect</div>
              <h1 className={s.h1} style={{ fontSize: "clamp(32px, 3.4vw, 48px)" }}>
                Let ZIssueSweep
                <br />
                see your issues.
              </h1>
              <p className={s.lede}>
                It needs a GitHub token with access to your repositories. The token is kept in your
                OS keychain and only used to talk to api.github.com.
              </p>
              {auth?.ghAvailable && (
                <button
                  type="button"
                  className={s.ghCard}
                  onClick={() => connect("gh")}
                  disabled={!!busy}
                >
                  <span className={s.ghIcon}>
                    {busy === "gh" ? (
                      <Icon name="refresh" size={20} />
                    ) : (
                      <Icon name="bolt" size={20} />
                    )}
                  </span>
                  <span className={s.ghText}>
                    <b>Use my GitHub CLI login</b>
                    <span>Found the gh CLI on this machine. One click, no copy-paste.</span>
                  </span>
                  <Icon name="arrowRight" size={18} />
                </button>
              )}
              {auth?.ghAvailable && <div className={s.or}>or paste a token</div>}
              <div className={s.tokenRow}>
                <TextField
                  icon="lock"
                  type="password"
                  placeholder="ghp_… or github_pat_…"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && token.trim() && connect("token")}
                  autoFocus={!auth?.ghAvailable}
                />
                <Button
                  variant="primary"
                  size="lg"
                  busy={busy === "token"}
                  disabled={!token.trim() || !!busy}
                  onClick={() => connect("token")}
                >
                  Connect
                </Button>
              </div>
              {error && (
                <motion.div
                  className={s.error}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  {error}
                </motion.div>
              )}
              <div className={s.help}>
                <button
                  type="button"
                  onClick={() =>
                    openExternal(
                      "https://github.com/settings/tokens/new?scopes=repo,read:org&description=ZIssueSweep",
                    )
                  }
                >
                  Create a classic token
                </button>{" "}
                with the <code>repo</code> and <code>read:org</code> scopes, or a fine-grained token
                with <code>Issues: read & write</code> and <code>Metadata: read</code> on all
                repositories.
              </div>
            </motion.div>
          )}
          {step === "sweep" && (
            <motion.div key="sweep" {...fade}>
              <div className={s.kicker}>Step 3 · First sweep</div>
              <h1 className={s.h1} style={{ fontSize: "clamp(32px, 3.4vw, 48px)" }}>
                {report
                  ? "All swept."
                  : sweep.phase === "discover"
                    ? "Finding your repos…"
                    : "Sweeping…"}
              </h1>
              {viewer && (
                <p className={s.lede} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Avatar login={viewer.login} url={viewer.avatarUrl} size={26} /> Signed in as{" "}
                  <b style={{ color: "var(--text-0)" }}>@{viewer.login}</b>
                </p>
              )}
              {!report && !error && (
                <div className={s.progress}>
                  <div className={s.track}>
                    <motion.div
                      className={s.fill}
                      animate={{ width: `${Math.max(4, pct * 100)}%` }}
                      transition={{ type: "spring", stiffness: 80, damping: 20 }}
                    />
                  </div>
                  <div className={s.progressText}>
                    <span>{sweep.current ?? "contacting GitHub"}</span>
                    <span>
                      {sweep.done}/{sweep.total || "…"}
                    </span>
                  </div>
                </div>
              )}
              {report && (
                <div className={s.stats}>
                  <div className={s.stat}>
                    <b>
                      <RollingNumber value={report.reposSwept} />
                    </b>
                    <span>repositories</span>
                  </div>
                  <div className={s.stat}>
                    <b>
                      <RollingNumber value={report.issuesTouched} />
                    </b>
                    <span>issues gathered</span>
                  </div>
                </div>
              )}
              {error && <div className={s.error}>{error}</div>}
              <div className={s.actions}>
                <Button
                  variant={report ? "primary" : "secondary"}
                  size="lg"
                  trailing="arrowRight"
                  onClick={() => client.invalidateQueries({ queryKey: qk.auth })}
                >
                  {report || error ? "Open my inbox" : "Open inbox now"}
                </Button>
                {!report && !error && (
                  <span className={s.hint}>The sweep keeps running in the background.</span>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
