"use client";

import { checkAnswer, planAnswer, type Hit, type Plan } from "@femtech/assistant";
import type { DayLog } from "@femtech/schemas";
import type { Vault } from "@femtech/vault";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AppNav, Header, UnlockScreen } from "@/components/AppShell";
import { MODELS, useLocalModel, type ModelSize } from "@/lib/ai/engine";
import { todayLocal } from "@/lib/dates";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function AskPage() {
  const { state } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (state.status === "signedOut") router.replace("/login");
  }, [state.status, router]);

  if (state.status === "locked") return <UnlockScreen email={state.session.user.email} />;
  if (state.status !== "unlocked") return <main className="shell" aria-busy="true" />;
  return <Ask vault={state.vault} email={state.session.user.email} />;
}

type Turn = {
  id: number;
  question: string;
  plan: Plan;
  /** Model output so far (answer mode with the model on). */
  text: string;
  phase: "thinking" | "streaming" | "done";
  /** The model answered but broke a rule: show passages instead. */
  failedCheck: boolean;
};

function Ask({ vault, email }: { vault: Vault; email: string }) {
  const { t, lang } = useI18n();
  const ta = t.ask;
  const model = useLocalModel();
  const [logs, setLogs] = useState<DayLog[]>(() => vault.listDayLogs());
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [size, setSize] = useState<ModelSize>("standard");
  const busy = turns.some((x) => x.phase !== "done");
  const nextId = useRef(1);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsubscribe = vault.subscribe(() => setLogs(vault.listDayLogs()));
    return () => {
      unsubscribe();
    };
  }, [vault]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length]);

  const update = (id: number, patch: Partial<Turn>) => setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  async function ask(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    setQuestion("");
    const plan = planAnswer(text, { logs, today: todayLocal(), lang });
    const id = nextId.current++;
    const useModel = plan.mode === "answer" && model.state.status === "ready";
    setTurns((ts) => [...ts, { id, question: text, plan, text: "", phase: useModel ? "thinking" : "done", failedCheck: false }]);
    if (!useModel || plan.mode !== "answer") return;
    try {
      const answer = await model.generate(plan.messages, (soFar) => update(id, { text: soFar, phase: "streaming" }));
      update(id, { text: answer, phase: "done", failedCheck: !checkAnswer(answer, plan.hits.length).ok });
    } catch {
      update(id, { phase: "done", failedCheck: true });
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(question);
  }

  const ms = model.state;
  const tm = ta.model;

  return (
    <main className="shell ask">
      <Header email={email} nav={<AppNav />} />

      <section className="card ask-intro">
        <h1>{ta.title}</h1>
        <p className="lead">{ta.lead}</p>
      </section>

      <section className="model-card" aria-labelledby="model-heading" data-testid="model-status" data-state={ms.status}>
        <h2 id="model-heading">{tm.heading}</h2>
        {ms.status === "checking" && <p className="muted small">{tm.checking}</p>}
        {ms.status === "unsupported" && <p className="small">{tm.unsupported}</p>}
        {ms.status === "off" && (
          <>
            <p className="small">{tm.offLead}</p>
            <fieldset className="model-choice">
              <legend className="sr-only">{tm.heading}</legend>
              {(["standard", "light"] as const).map((s) => (
                <label key={s} className="chip">
                  <input type="radio" name="model-size" checked={size === s} onChange={() => setSize(s)} />
                  {s === "standard" ? tm.standard(MODELS.standard.sizeMb) : tm.light(MODELS.light.sizeMb)}
                </label>
              ))}
            </fieldset>
            <div className="actions" style={{ marginTop: 14 }}>
              <button type="button" onClick={() => void model.load(size)}>{tm.turnOn}</button>
            </div>
          </>
        )}
        {ms.status === "loading" && (
          <>
            <p className="small">{tm.loading}</p>
            <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ms.progress * 100)}>
              <span style={{ width: `${Math.round(ms.progress * 100)}%`, background: "var(--accent)" }} />
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>{ms.text}</p>
          </>
        )}
        {ms.status === "ready" && (
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <p className="small model-on" style={{ margin: 0 }}>{tm.ready(ms.name)}</p>
            <button type="button" className="ghost" onClick={() => void model.remove()}>{tm.remove}</button>
          </div>
        )}
        {ms.status === "error" && (
          <>
            <p className="small">{tm.error(ms.message)}</p>
            <button type="button" className="secondary" onClick={() => void model.load(size)}>{tm.retry}</button>
          </>
        )}
      </section>

      <section className="thread" aria-live="polite" data-testid="thread">
        {turns.map((turn) => (
          <TurnView key={turn.id} turn={turn} />
        ))}
        <div ref={bottom} />
      </section>

      {turns.length === 0 && (
        <div className="chips suggestions">
          {ta.suggestions.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => void ask(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

      <form className="card ask-form" onSubmit={onSubmit}>
        <label htmlFor="question">{ta.title}</label>
        <div className="ask-row">
          <textarea
            id="question"
            rows={2}
            maxLength={500}
            placeholder={ta.placeholder}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(question);
              }
            }}
          />
          <button type="submit" disabled={busy || question.trim() === ""}>{ta.submit}</button>
        </div>
      </form>
      <p className="muted small">{ta.footer}</p>
    </main>
  );
}

function TurnView({ turn }: { turn: Turn }) {
  const { t } = useI18n();
  const ta = t.ask;
  const p = turn.plan;

  let body: ReactNode;
  if (p.mode === "stop") {
    body = (
      <div className="answer stop" role="alert" data-testid="answer" data-mode="stop" data-kind={p.kind}>
        <strong>{ta.stopHeading}</strong>
        <p>{p.message}</p>
      </div>
    );
  } else if (p.mode === "noSource") {
    body = (
      <div className="answer" data-testid="answer" data-mode="noSource">
        <p>{ta.noSource}</p>
      </div>
    );
  } else {
    const modelText = turn.text !== "" || turn.phase !== "done";
    const showModel = modelText && !turn.failedCheck;
    body = (
      <div className="answer" data-testid="answer" data-mode={showModel ? "model" : "passages"} data-phase={turn.phase}>
        {showModel ? (
          <p className="answer-text">
            {turn.phase === "thinking" ? <span className="muted">{ta.thinking}</span> : <Cited text={turn.text} />}
          </p>
        ) : (
          <>
            <p className="muted small">{turn.failedCheck ? ta.checkFailed : ta.fromArticles}</p>
            <ol className="passages">
              {p.hits.map((h) => (
                <li key={h.passage.id}>{h.passage.text}</li>
              ))}
            </ol>
          </>
        )}
        {p.notes.map((n) => (
          <p key={n} className="notice small" data-testid="answer-note">{n}</p>
        ))}
        <Sources hits={p.hits} />
      </div>
    );
  }

  return (
    <article className="turn">
      <p className="bubble">
        <span className="sr-only">{ta.you}: </span>
        {turn.question}
      </p>
      {body}
    </article>
  );
}

/** Renders [1], [2] as small numbered markers that jump to the source list. */
function Cited({ text }: { text: string }) {
  const parts = text.split(/(\[\d+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = /^\[(\d+)\]$/.exec(part);
        return m ? (
          <sup key={i} className="cite">{m[1]}</sup>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        );
      })}
    </>
  );
}

function Sources({ hits }: { hits: Hit[] }) {
  const { t } = useI18n();
  return (
    <div className="sources">
      <p className="sources-heading">{t.ask.sourcesHeading}</p>
      <ol>
        {hits.map((h) => (
          <li key={h.passage.id}>
            <Link href={`/learn#${h.passage.explainerId}`}>{h.passage.title}</Link>
            {h.passage.sources.length > 0 && (
              <span className="muted"> · {h.passage.sources.map((s) => s.label).join("; ")}</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
