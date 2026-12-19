"use client";

import type { ChatMessage } from "@femtech/assistant";
import type { WebWorkerMLCEngine } from "@mlc-ai/web-llm";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The on-device model. Weights are downloaded once from Hugging Face (public files, no
 * user data in the request) and cached by the browser. Questions, logs and answers
 * never leave the device: generation runs on the user's GPU through WebGPU.
 */
export type ModelSize = "standard" | "light";

export const MODELS: Record<ModelSize, { name: string; f16: string; f32: string; sizeMb: number }> = {
  standard: { name: "Qwen2.5 1.5B", f16: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", f32: "Qwen2.5-1.5B-Instruct-q4f32_1-MLC", sizeMb: 1000 },
  light: { name: "Qwen2.5 0.5B", f16: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", f32: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC", sizeMb: 300 },
};

export type EngineState =
  | { status: "checking" }
  | { status: "unsupported" }
  | { status: "off" }
  | { status: "loading"; size: ModelSize; progress: number; text: string }
  | { status: "ready"; size: ModelSize; name: string }
  | { status: "error"; message: string };

const PREF_KEY = "cycle.ask.model";

function readPref(): ModelSize | null {
  try {
    const v = window.localStorage.getItem(PREF_KEY);
    return v === "standard" || v === "light" ? v : null;
  } catch {
    return null;
  }
}
function writePref(v: ModelSize | null) {
  try {
    if (v) window.localStorage.setItem(PREF_KEY, v);
    else window.localStorage.removeItem(PREF_KEY);
  } catch {
    /* storage can be unavailable; the user just picks again next time */
  }
}

/**
 * Test hook: a scripted reply instead of a real model. Only honoured in development
 * and in the e2e build (NEXT_PUBLIC_E2E_FAKE_MODEL=1); a normal production build
 * compiles it out.
 */
declare global {
  interface Window {
    __CYCLE_FAKE_MODEL__?: { reply: string };
  }
}
const FAKE_ALLOWED = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_E2E_FAKE_MODEL === "1";
const fakeModel = () => (FAKE_ALLOWED ? window.__CYCLE_FAKE_MODEL__ : undefined);

async function gpuInfo(): Promise<{ ok: boolean; f16: boolean }> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  if (!gpu) return { ok: false, f16: false };
  try {
    const adapter = await gpu.requestAdapter();
    return adapter ? { ok: true, f16: adapter.features.has("shader-f16") } : { ok: false, f16: false };
  } catch {
    return { ok: false, f16: false };
  }
}

export function useLocalModel() {
  const [state, setState] = useState<EngineState>({ status: "checking" });
  const engine = useRef<WebWorkerMLCEngine | null>(null);
  const worker = useRef<Worker | null>(null);
  const modelId = useRef<string | null>(null);

  const load = useCallback(async (size: ModelSize) => {
    if (fakeModel()) {
      setState({ status: "ready", size, name: "Test model" });
      return;
    }
    const gpu = await gpuInfo();
    if (!gpu.ok) {
      setState({ status: "unsupported" });
      return;
    }
    const id = gpu.f16 ? MODELS[size].f16 : MODELS[size].f32;
    setState({ status: "loading", size, progress: 0, text: "" });
    try {
      const webllm = await import("@mlc-ai/web-llm");
      worker.current?.terminate();
      worker.current = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      engine.current = await webllm.CreateWebWorkerMLCEngine(worker.current, id, {
        initProgressCallback: (r) => setState({ status: "loading", size, progress: r.progress, text: r.text }),
      });
      modelId.current = id;
      writePref(size);
      setState({ status: "ready", size, name: MODELS[size].name });
    } catch (err) {
      worker.current?.terminate();
      worker.current = null;
      engine.current = null;
      setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  // On first visit: is WebGPU there, and did the user already turn the model on?
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (fakeModel()) {
        if (!cancelled) setState({ status: "off" });
        return;
      }
      const gpu = await gpuInfo();
      if (cancelled) return;
      if (!gpu.ok) return setState({ status: "unsupported" });
      const pref = readPref();
      if (pref) void load(pref);
      else setState({ status: "off" });
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => () => worker.current?.terminate(), []);

  /** Streams the answer; onToken gets the text so far. */
  const generate = useCallback(async (messages: ChatMessage[], onToken: (soFar: string) => void): Promise<string> => {
    const fake = fakeModel();
    if (fake) {
      let soFar = "";
      for (const word of fake.reply.split(/(?<= )/)) {
        soFar += word;
        onToken(soFar);
        await new Promise((r) => setTimeout(r, 5));
      }
      return soFar;
    }
    if (!engine.current) throw new Error("Model not loaded");
    const chunks = await engine.current.chat.completions.create({
      messages,
      stream: true,
      temperature: 0.2,
      max_tokens: 320,
    });
    let soFar = "";
    for await (const chunk of chunks) {
      soFar += chunk.choices[0]?.delta?.content ?? "";
      onToken(soFar);
    }
    return soFar;
  }, []);

  /** Turns the model off and deletes the downloaded files from this browser. */
  const remove = useCallback(async () => {
    worker.current?.terminate();
    worker.current = null;
    engine.current = null;
    writePref(null);
    if (modelId.current) {
      try {
        const webllm = await import("@mlc-ai/web-llm");
        await webllm.deleteModelAllInfoInCache(modelId.current);
      } catch {
        /* nothing cached */
      }
    }
    modelId.current = null;
    setState({ status: "off" });
  }, []);

  return { state, load, generate, remove };
}
