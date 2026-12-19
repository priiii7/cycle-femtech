"use client";

import { decryptShare, fromBase64Url } from "@femtech/crypto";
import { ReportData } from "@femtech/schemas";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Brand } from "@/components/Brand";
import { Report } from "@/components/Report";
import { api, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/dates";

type ViewState =
  | { kind: "loading" }
  | { kind: "ready"; report: ReportData; expiresAt: string }
  | { kind: "error"; title: string; message: string };

/**
 * The doctor's view of a shared report. No account needed. The decryption key is in
 * the URL fragment (#k=…): browsers never send fragments to servers, and this page
 * only ever sends the token.
 */
export default function SharedReportPage() {
  const params = useParams<{ token: string }>();
  const [state, setState] = useState<ViewState>({ kind: "loading" });

  useEffect(() => {
    const keyText = new URLSearchParams(window.location.hash.slice(1)).get("k");
    if (!keyText) {
      setState({
        kind: "error",
        title: "This link is incomplete",
        message: "The end of the link is missing. Ask the person who shared it to send the full link again.",
      });
      return;
    }
    (async () => {
      let shared;
      try {
        shared = await api.publicShare(params.token);
      } catch (e) {
        const title =
          e instanceof ApiError && e.code === "expired"
            ? "This link has expired"
            : e instanceof ApiError && e.code === "revoked"
              ? "This link was turned off"
              : e instanceof ApiError && e.status === 404
                ? "This link doesn't exist"
                : "Couldn't open this report";
        setState({ kind: "error", title, message: e instanceof ApiError ? e.message : "Please try again." });
        return;
      }
      try {
        const report = ReportData.parse(await decryptShare(fromBase64Url(keyText), shared.id, shared.box));
        setState({ kind: "ready", report, expiresAt: shared.expiresAt });
      } catch {
        setState({
          kind: "error",
          title: "This link is damaged",
          message: "The report couldn't be decrypted. The link may have been cut off or changed when it was copied.",
        });
      }
    })();
  }, [params.token]);

  return (
    <main className="shell report-shell">
      <header className="top no-print">
        <Brand />
        {state.kind === "ready" && (
          <button type="button" className="secondary" onClick={() => window.print()}>
            Print
          </button>
        )}
      </header>

      {state.kind === "loading" && <p className="muted" aria-busy="true">Decrypting report…</p>}

      {state.kind === "error" && (
        <section className="card" data-testid="share-error">
          <h1 style={{ fontSize: "1.25rem" }}>{state.title}</h1>
          <p className="muted" style={{ margin: 0 }}>{state.message}</p>
        </section>
      )}

      {state.kind === "ready" && (
        <>
          <p className="notice small no-print">
            Shared with you privately. This report was encrypted on the patient&apos;s device and only opens with this
            exact link. The link stops working on {formatDate(state.expiresAt.slice(0, 10))}.
          </p>
          <div className="card surface report-card">
            <Report data={state.report} />
          </div>
        </>
      )}
    </main>
  );
}
