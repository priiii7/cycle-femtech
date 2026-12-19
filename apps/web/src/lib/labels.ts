import type { FlowLevel, Symptom } from "@femtech/schemas";

export const FLOW_LABELS: Record<FlowLevel, string> = {
  none: "None",
  spotting: "Spotting",
  light: "Light",
  medium: "Medium",
  heavy: "Heavy",
};

export const SYMPTOM_LABELS: Record<Symptom, string> = {
  cramps: "Cramps",
  bloating: "Bloating",
  headache: "Headache",
  fatigue: "Fatigue",
  acne: "Acne",
  excessHairGrowth: "Excess hair growth",
  hairThinning: "Hair thinning",
  breastTenderness: "Breast tenderness",
  lowMood: "Low mood",
  anxiety: "Anxiety",
};
