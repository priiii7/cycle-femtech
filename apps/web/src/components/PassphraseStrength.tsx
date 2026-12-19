"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { checkStrength, MIN_LENGTH, type Strength } from "@/lib/strength";

const METER_COLOURS = ["#b42318", "#b42318", "#dc6803", "#1f7a4d", "#1f7a4d"];

/** Strength meter + hint for a new passphrase. Reports the result to the parent. */
export function PassphraseStrength({
  passphrase,
  email,
  onChange,
  id = "strength-hint",
}: {
  passphrase: string;
  email: string;
  onChange: (s: Strength | null) => void;
  id?: string;
}) {
  const { t, lang } = useI18n();
  const [strength, setStrength] = useState<Strength | null>(null);

  useEffect(() => {
    if (!passphrase) {
      setStrength(null);
      onChange(null);
      return;
    }
    let stale = false;
    void checkStrength(passphrase, email).then((s) => {
      if (stale) return;
      setStrength(s);
      onChange(s);
    });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passphrase, email]);

  if (!strength) return null;
  const hint =
    strength.kind === "tooShort"
      ? t.signup.strength.tooShort(MIN_LENGTH)
      : strength.kind === "weak"
        ? (lang === "en" && strength.advice) || t.signup.strength.weak
        : t.signup.strength[strength.kind];

  return (
    <>
      <div className="meter" aria-hidden="true">
        <span style={{ width: `${(strength.score + 1) * 20}%`, background: METER_COLOURS[strength.score] }} />
      </div>
      <p id={id} className="small" style={{ color: strength.ok ? "var(--ok)" : "var(--muted)" }}>
        {hint}
      </p>
    </>
  );
}
