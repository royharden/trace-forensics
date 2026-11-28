/**
 * Direct driver for the shipped import and assessment path.
 * Loads the real modules through Vite SSR. Does not reimplement them.
 */
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const server = await createServer({
  root,
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});

try {
  const samples = await server.ssrLoadModule("/src/lib/sampleTraces.ts");
  const importers = await server.ssrLoadModule("/src/lib/importers.ts");
  const assessMod = await server.ssrLoadModule("/src/lib/assess.ts");
  const api = await server.ssrLoadModule("/src/lib/api.ts");

  const sample = samples.getSampleTrace("log-wiper");
  if (!sample) {
    throw new Error("Bundled log-wiper sample is missing");
  }

  const raw = JSON.stringify(sample.trace);
  const imported = importers.importTrace(raw);
  if (imported.format !== "native") {
    throw new Error(`importTrace detected ${imported.format}, expected native`);
  }
  if (!imported.trace.steps || imported.trace.steps.length === 0) {
    throw new Error("importTrace returned no steps");
  }
  if (imported.trace.steps.length !== sample.trace.steps.length) {
    throw new Error("importTrace dropped or invented steps");
  }
  if (imported.trace.agent_name !== sample.trace.agent_name) {
    throw new Error("importTrace changed the agent name");
  }

  const first = api.replayAssess(sample.id, assessMod.DEFAULT_POLICY);
  const second = api.replayAssess(sample.id, assessMod.DEFAULT_POLICY);
  if (!first || !second) {
    throw new Error("replayAssess returned no forensic result");
  }
  const known = new Set(["critical", "high", "medium", "low", "info"]);
  const flagged = first.stepResults.filter((step) => step.severity !== "info");
  if (flagged.length === 0) {
    throw new Error("assessment flagged no steps");
  }
  if (first.incidents.length === 0) {
    throw new Error("assessment produced no incidents");
  }
  for (const incident of first.incidents) {
    if (!known.has(incident.severity) || incident.severity === "info") {
      throw new Error(`incident severity is not a forensic finding: ${incident.severity}`);
    }
    if (!incident.label) {
      throw new Error("incident is missing a label");
    }
  }
  if (!(first.riskScore > 0)) {
    throw new Error(`risk score is not a positive forensic result: ${first.riskScore}`);
  }
  if (JSON.stringify(first) !== JSON.stringify(second)) {
    throw new Error("assessment is not deterministic");
  }

  const summary = {
    sample: sample.id,
    format: imported.format,
    steps: imported.trace.steps.length,
    agent: imported.trace.agent_name,
    flagged: flagged.length,
    incidents: first.incidents.map((incident) => ({
      severity: incident.severity,
      label: incident.label,
      startIdx: incident.startIdx,
      endIdx: incident.endIdx,
    })),
    riskScore: first.riskScore,
    deterministic: true,
  };
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await server.close();
}
