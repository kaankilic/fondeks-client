"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";

import { signInAction, type AuthFormState } from "@/lib/auth/actions";
import { Button } from "@/components/ui/Button";
import { useAnalytics } from "@/lib/analytics/useAnalytics";

import { GoogleButton } from "./GoogleButton";
import styles from "./LoginForm.module.scss";

const EMPTY: AuthFormState = {};

export function LoginForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState(signInAction, EMPTY);
  const { track } = useAnalytics();

  // See RegisterForm — the server-action attribute is a `javascript: throw`
  // placeholder until React hydrates; keep the submit disabled until then.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  // A successful sign-in redirects, so the component unmounts without ever
  // reaching a "success" state here — only failures come back as new state.
  useEffect(() => {
    if (state.error || state.fieldErrors) {
      track("login_failed", { reason: state.error ?? "validation" });
    }
  }, [state, track]);

  return (
    <form
      className={styles.form}
      action={formAction}
      onSubmit={() => track("login_submitted", { method: "password" })}
    >
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <h1 className={styles.title}>Hesabına giriş yap</h1>
      <p className={styles.subtitle}>
        Hesabın yok mu?{" "}
        <Link
          href={next ? `/kayit?next=${encodeURIComponent(next)}` : "/kayit"}
          className={styles.link}
          onClick={() =>
            track("auth_cta_click", { target: "signup", location: "login_form" })
          }
        >
          Ücretsiz kaydol
        </Link>
      </p>

      {state.error ? (
        <p className={styles.alert} role="alert">
          {state.error}
        </p>
      ) : null}

      <GoogleButton next={next} intent="signin" />

      <label className={styles.label} htmlFor="email">
        E-posta
      </label>
      <input
        id="email"
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={state.values?.email}
        aria-invalid={Boolean(state.fieldErrors?.email)}
        className={styles.input}
        placeholder="ornek@eposta.com"
      />
      <FieldError messages={state.fieldErrors?.email} />

      <div className={styles.labelRow}>
        <label className={styles.label} htmlFor="password">
          Şifre
        </label>
        <span className={styles.muted}>Şifre sıfırlama yakında</span>
      </div>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        aria-invalid={Boolean(state.fieldErrors?.password)}
        className={`${styles.input} ${styles.password}`}
        placeholder="••••••••••"
      />
      <FieldError messages={state.fieldErrors?.password} />

      <div className={styles.submit}>
        <Button type="submit" size="lg" block disabled={pending || !hydrated}>
          {pending ? "Giriş yapılıyor…" : "Giriş Yap"}
        </Button>
      </div>
    </form>
  );
}

export function FieldError({ messages }: { messages?: string[] }) {
  if (!messages?.length) return <div className={styles.spacer} />;

  return (
    <p className={styles.fieldError} role="alert">
      {messages[0]}
    </p>
  );
}
