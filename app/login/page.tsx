"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Briefcase,
  CalendarClock,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";

type Mode = "login" | "register";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [college, setCollege] = useState("");
  const [team, setTeam] = useState("");
  const [invite, setInvite] = useState("");
  const [policy, setPolicy] = useState<"invite" | "open" | "disabled">("invite");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/policy", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { policy?: "invite" | "open" | "disabled" } | null) => {
        if (active && data?.policy) setPolicy(data.policy);
      })
      .catch(() => {});
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => {
        if (active && res.ok) {
          window.location.replace("/");
        } else if (active) {
          setChecking(false);
        }
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function switchMode(next: Mode) {
    setMode(next);
    setShowPassword(false);
    setPassword("");
    setError("");
    setConfirmPassword("");
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setError("");

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();
    if (!trimmedEmail || !password) {
      setError("Enter both your email and password.");
      return;
    }
    if (mode === "register") {
      if (policy === "disabled") {
        setError("New registrations are currently disabled.");
        return;
      }
      if (trimmedName.length < 2) {
        setError("Enter your full name.");
        return;
      }
      if (policy === "invite" && !invite.trim()) {
        setError("Enter your invitation code.");
        return;
      }
      if (password.length < 8) {
        setError("Password must be at least 8 characters.");
        return;
      }
      if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
        setError(
          "Password needs an uppercase letter, a lowercase letter, and a number.",
        );
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

    setBusy(true);
    try {
      const payload =
        mode === "register"
          ? {
              name: trimmedName,
              ...(policy === "invite" ? { invite: invite.trim() } : {}),
              email: trimmedEmail,
              role: role.trim(),
              college: college.trim(),
              team: team.trim(),
              password,
            }
          : { email: trimmedEmail, password };

      const res = await fetch(
        mode === "register" ? "/api/auth/register" : "/api/auth/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Authentication failed. Please try again.");
        return;
      }
      window.location.replace("/");
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <main className="authShell">
        <p className="loading">Checking session…</p>
      </main>
    );
  }

  return (
    <main className="authShell">
      <div className="authFrame">
        <section className="authHero" aria-label="About HackRadar">
          <div className="authBrand">
            <span className="brandIcon" aria-hidden="true" />
            <span>HackRadar</span>
          </div>
          <h1>Find hackathons. Plan your next submission.</h1>
          <p>
            Compare verified events, convert deadlines to IST automatically, and
            plan every team submission without losing track of a cutoff.
          </p>
          <ul className="authPoints">
            <li>
              <Sparkles aria-hidden="true" />
              <span>Verified Devpost, Devfolio &amp; organizer listings</span>
            </li>
            <li>
              <CalendarClock aria-hidden="true" />
              <span>12-hour smart refresh and on-demand checks</span>
            </li>
            <li>
              <ShieldCheck aria-hidden="true" />
              <span>Your notes and projects stay in your account</span>
            </li>
          </ul>
        </section>

        <section className="authCard" aria-label="Account access">
          <div className="authTabs" role="tablist" aria-label="Auth mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "on" : ""}
              onClick={() => switchMode("login")}
              disabled={busy}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={mode === "register" ? "on" : ""}
              onClick={() => switchMode("register")}
              disabled={busy}
            >
              Register
            </button>
          </div>

          <div className="authHead">
            <h2>{mode === "login" ? "Welcome back" : "Create your account"}</h2>
            <p>
              {mode === "login"
                ? "Access your private event tracker and projects."
                : policy === "invite"
                  ? "Enter your invitation code to create your account."
                  : policy === "disabled"
                    ? "New registrations are currently disabled. Existing users can sign in."
                    : "Set up your personal HackRadar workspace."}
            </p>
          </div>

          {error && (
            <div className="authAlert" role="alert">
              {error}
            </div>
          )}

          <form className="authForm" onSubmit={handleSubmit} noValidate>
            {mode === "register" && (
              <>
                <label className="authField">
                  <span>Full name</span>
                  <div className="authInput">
                    <UserRound aria-hidden="true" />
                    <input
                      type="text"
                      name="name"
                      autoComplete="name"
                      placeholder="Your full name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={busy || policy === "disabled"}
                      required
                    />
                  </div>
                </label>
                {policy === "invite" && (
                  <label className="authField">
                    <span>Invitation code</span>
                    <div className="authInput">
                      <ShieldCheck aria-hidden="true" />
                      <input
                        type="password"
                        name="invite"
                        autoComplete="off"
                        maxLength={128}
                        placeholder="Private invitation code"
                        value={invite}
                        onChange={(e) => setInvite(e.target.value)}
                        disabled={busy}
                        required
                      />
                    </div>
                  </label>
                )}
              </>
            )}

            <label className="authField">
              <span>Email address</span>
              <div className="authInput">
                <Mail aria-hidden="true" />
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>
            </label>

            <label className="authField">
              <span>Password</span>
              <div className="authInput">
                <Lock aria-hidden="true" />
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  placeholder={
                    mode === "register"
                      ? "Create a strong password"
                      : "Enter your password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  required
                />
                <button
                  type="button"
                  className="authEye"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff /> : <Eye />}
                </button>
              </div>
              {mode === "register" && (
                <small className="authHint">
                  Use 8+ characters with an uppercase letter, lowercase letter,
                  and number.
                </small>
              )}
            </label>

            {mode === "register" && (
              <label className="authField">
                <span>Confirm password</span>
                <div className="authInput">
                  <Lock aria-hidden="true" />
                  <input
                    type={showPassword ? "text" : "password"}
                    name="confirmPassword"
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={busy}
                    required
                  />
                </div>
              </label>
            )}

            {mode === "register" && (
              <details className="extraFields">
                <summary>Team and college details (optional)</summary>
                <div className="authRow">
                  <label className="authField">
                    <span>
                      Role <em className="authOpt">(optional)</em>
                    </span>
                    <div className="authInput">
                      <Briefcase aria-hidden="true" />
                      <input
                        type="text"
                        name="role"
                        placeholder="e.g. Developer"
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                        disabled={busy}
                      />
                    </div>
                  </label>

                  <label className="authField">
                    <span>
                      Team <em className="authOpt">(optional)</em>
                    </span>
                    <div className="authInput">
                      <Users aria-hidden="true" />
                      <input
                        type="text"
                        name="team"
                        placeholder="e.g. ByteForge"
                        value={team}
                        onChange={(e) => setTeam(e.target.value)}
                        disabled={busy}
                      />
                    </div>
                  </label>
                </div>

                <label className="authField">
                  <span>
                    College / Organization{" "}
                    <em className="authOpt">(optional)</em>
                  </span>
                  <div className="authInput">
                    <GraduationCap aria-hidden="true" />
                    <input
                      type="text"
                      name="college"
                      autoComplete="organization"
                      placeholder="University or company name"
                      value={college}
                      onChange={(e) => setCollege(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                </label>
              </details>
            )}
            <button
              type="submit"
              className="primary authSubmit"
              disabled={busy}
            >
              <span>
                {busy
                  ? mode === "register"
                    ? "Creating account…"
                    : "Signing in…"
                  : mode === "register"
                    ? "Create account"
                    : "Sign in"}
              </span>
              <ArrowRight aria-hidden="true" />
            </button>
          </form>

          <p className="authSwitch">
            {mode === "login" ? (
              <>
                New to HackRadar?{" "}
                <button
                  type="button"
                  className="link"
                  onClick={() => switchMode("register")}
                  disabled={busy}
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already registered?{" "}
                <button
                  type="button"
                  className="link"
                  onClick={() => switchMode("login")}
                  disabled={busy}
                >
                  Sign in instead
                </button>
              </>
            )}
          </p>
        </section>
      </div>
    </main>
  );
}
