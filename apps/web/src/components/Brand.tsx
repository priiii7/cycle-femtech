"use client";

import { useI18n } from "@/lib/i18n";

/** The smiling moon doodle: the cycle as a moon. */
function Mark() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="brand-mark" src="/doodles/moon.svg" alt="" />;
}

export function Brand() {
  const { t } = useI18n();
  return (
    <div className="brand">
      <Mark />
      <div>
        <div className="brand-name">{t.brand.name}</div>
        <small>{t.brand.tagline}</small>
      </div>
    </div>
  );
}
