// A data version alone cannot distinguish two runs of different scoring code.
// Bind results to the scorer, registry and the particular test that produced them.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const modules = ["calculator", "categoryB", "categoryC", "dataWorker", "hkust", "results",
  "retake", "scoreBasis", "selection", "subjects"];
const harnesses = {
  profiles: ["scripts/audit_student_profiles.mjs", "scripts/utils/profile_strata.mjs",
    "scripts/score_ties.json", "scripts/verify_profiles.mjs"],
  weights: ["scripts/audit_weight_coverage.mjs", "scripts/utils/hkust_weight_coverage.mjs"],
  boundaries: ["scripts/audit_boundaries.mjs"],
};

export function scoringFingerprint(cycle, extraFiles = []) {
  const files = [
    ...modules.map(name => `src/lib/${name}.ts`),
    "data/raw/subjects.canonical.json", "data/processed/interview_translations.json",
    "scripts/utils/build_defines.mjs",
    `data/processed/JUPAS_${cycle}_Unified_Data.json`, ...extraFiles,
  ];
  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(file).update("\0").update(readFileSync(new URL(file, root))).update("\0");
  }
  return hash.digest("hex");
}

export function auditFingerprint(cycle, name) {
  return scoringFingerprint(cycle, harnesses[name]);
}

export function cohort2026Fingerprint() {
  return scoringFingerprint("2026", [
    "data/processed/JUPAS_2027_Unified_Data.json", "scripts/audit_cohort_2026.mjs",
  ]);
}
