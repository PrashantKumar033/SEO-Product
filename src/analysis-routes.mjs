import { sandboxPlans } from "./billing.mjs";
import { get, all, run, tx, log } from "./db.mjs";
import { quota, queue, recent, tracking } from "./analysis-db.mjs";
import {
  available,
  mentions,
  recommendationsConfigured,
  performanceEnabled,
} from "./providers.mjs";
import { domainOf } from "./security.mjs";
const lines = (s) =>
  String(s || "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
const short = (v, n) => {
  const x = String(v || "").trim();
  if (!x || x.length > n) throw Error("Enter a valid tracking value");
  return x;
};
export function context(project, p, q) {
  const runs = recent(project.id, p);
  const chosen = q.get("run")
    ? get(
        "SELECT id,status,created,finished,error,result FROM runs WHERE id=? AND project_id=? AND product=?",
        q.get("run"),
        project.id,
        p,
      )
    : null;
  const selected = chosen
    ? { ...chosen, result: chosen.result ? JSON.parse(chosen.result) : null }
    : null;
  return {
    runs,
    selected,
    notifications: all(
      "SELECT kind,message,created,run_id FROM scan_notifications WHERE project_id=? AND product=? ORDER BY id DESC LIMIT 20",
      project.id,
      p,
    ),
    quota: quota(project.workspace_id, p),
    tracking: tracking(project.id),
    providers: available(),
    billingPlans: sandboxPlans(),
    billing: get(
      "SELECT plan,status,period_end FROM billing_subscriptions WHERE workspace_id=?",
      project.workspace_id,
    ),
    schedule: get(
      "SELECT * FROM schedules WHERE project_id=? AND product=?",
      project.id,
      p,
    ),
    performanceConfigured: performanceEnabled(),
    aiConfigured: recommendationsConfigured(),
  };
}
export function handleAction(project, p, action, b, user) {
  const t = tracking(project.id),
    q = quota(project.workspace_id, p);
  if (action === "tracking" && p === "visibility") {
    const prompts = [
      ...lines(b.discovery).map((text) => ({ kind: "discovery", text })),
      ...lines(b.branded).map((text) => ({ kind: "branded", text })),
    ];
    if (
      prompts.length > 10 ||
      prompts.some((x) => x.text.length > 400) ||
      !prompts.some((x) => x.kind === "discovery")
    )
      throw Error(
        "Enter 1–10 questions, including at least one discovery question, each at most 400 characters",
      );
    if (
      prompts.some(
        (x) =>
          x.kind === "discovery" &&
          (mentions(x.text, project.brand) ||
            x.text.toLowerCase().includes(project.domain.toLowerCase())),
      )
    )
      throw Error(
        "Discovery questions must not name your tracked brand or domain",
      );
    if (
      new Set(prompts.map((x) => x.text.toLowerCase())).size !== prompts.length
    )
      throw Error("Duplicate questions are not allowed");
    const competitors = lines(b.competitors).map((line) => {
      const parts = line.split("|");
      if (parts.length !== 2) throw Error("Use brand | domain for competitors");
      return { brand: short(parts[0], 100), domain: domainOf(parts[1]) };
    });
    if (
      competitors.length > 5 ||
      new Set(competitors.map((x) => x.domain.replace(/^www\./, ""))).size !==
        competitors.length ||
      competitors.some(
        (x) =>
          x.domain.replace(/^www\./, "") ===
            project.domain.replace(/^www\./, "") ||
          x.brand.toLowerCase() === project.brand.toLowerCase(),
      )
    )
      throw Error(
        "Use up to five unique competitors other than your own brand",
      );
    const providers = available().filter((k) => b["provider_" + k] === "on");
    const region = short(b.region, 80),
      language = short(b.language, 80);
    tx(() => {
      run(
        "INSERT INTO tracking(project_id,prompts,competitors,providers,region,language) VALUES(?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET prompts=excluded.prompts,competitors=excluded.competitors,providers=excluded.providers,region=excluded.region,language=excluded.language",
        project.id,
        JSON.stringify(prompts),
        JSON.stringify(competitors),
        JSON.stringify(providers),
        region,
        language,
      );
      run(
        "DELETE FROM schedules WHERE project_id=? AND product='visibility'",
        project.id,
      );
      log(user.id, "tracking_updated", project.id);
    });
    return {
      section: "prompt-tracker",
      message:
        "Tracking saved. Any previous visibility schedule was disabled; enable again to approve new settings.",
    };
  }
  if (action === "run") {
    if (b.consent !== "on")
      throw Error("Confirm scan authorization and usage costs");
    let input;
    if (p === "audit") {
      const pages = Number(b.pages);
      if (!Number.isInteger(pages) || pages < 1 || pages > q.pages)
        throw Error("Invalid page limit for this plan");
      const performance = b.performance === "on",
        ai = b.ai === "on";
      if (
        (performance && !performanceEnabled()) ||
        (ai && !recommendationsConfigured())
      )
        throw Error("Requested API is not configured");
      input = { pages, performance, ai };
    } else {
      if (
        !t.prompts.length ||
        !t.providers.length ||
        !t.providers.every((k) => available().includes(k))
      )
        throw Error("Configure prompts and available providers first");
      input = t;
    }
    queue(project, p, input, user.id);
    return {
      section: "overview",
      message: "Scan queued. Refresh the dashboard to check progress.",
    };
  }
  if (action === "schedule") {
    if (b.interval === "off") {
      run(
        "DELETE FROM schedules WHERE project_id=? AND product=?",
        project.id,
        p,
      );
      return { section: "monitoring", message: "Schedule disabled" };
    }
    if (!["1", "7"].includes(b.interval) || b.consent !== "on")
      throw Error("Choose a frequency and confirm authorization");
    if (q.limit === 0)
      throw Error("This local plan does not support this product");
    if (
      p === "visibility" &&
      (!t.prompts.length ||
        !t.providers.length ||
        !t.providers.every((k) => available().includes(k)))
    )
      throw Error("Configure prompts and available providers first");
    run(
      "INSERT INTO schedules VALUES(?,?,?,?) ON CONFLICT(project_id,product) DO UPDATE SET interval_days=excluded.interval_days,next_at=excluded.next_at",
      project.id,
      p,
      Number(b.interval),
      Date.now() + Number(b.interval) * 86400000,
    );
    log(user.id, "schedule_updated", project.id);
    return { section: "monitoring", message: "Schedule saved" };
  }
  throw Error("Unknown analysis action");
}
