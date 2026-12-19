import { limitedText } from "./body.js";
import { starters } from "./catalog.js";
import { canonical, duplicate, type Hack, status } from "./data.js";
import {
  registrationRules,
  candidate,
  devfolio,
  devpost,
  organizer,
  safePost,
  accept,
  plain,
  type Listing,
} from "./providers.js";

export type Report = {
  attempt: string;
  attemptMs?: number;
  successMs?: number;
  success: string;
  page: number;
  verified: number;
  added: number;
  unavailable: number;
  failures?: Record<string, number>;
  review: number;
  scanned: number;
  discovery: boolean;
  log: { name: string; detail: string; at: string }[];
  alerts: string[];
};
export type Cache = {
  report: Report;
  events: Hack[];
  hashes: Record<string, string>;
  offset: number;
  pending?: Hack[];
};
export const emptyCache: Cache = {
  report: {
    attempt: "",
    success: "",
    page: 0,
    verified: 0,
    added: 0,
    unavailable: 0,
    review: 0,
    scanned: 0,
    discovery: false,
    log: [],
    alerts: [],
  },
  events: [],
  hashes: {},
  offset: 0,
};
const endpoint = "https://devpost.com/api/hackathons";
async function read(url: string) {
  const r = await fetch(url, {
    headers: {
      Accept: url.startsWith(endpoint) ? "application/json" : "text/html",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(5100),
  });
  if (!r.ok || Number(r.headers.get("content-length")) > 2200000)
    throw Error("HTTP " + r.status);
  const body = await limitedText(r.body, 2200000);
  if (!body || body.length > 2200000) throw Error("Source unavailable");
  return body;
}
const tracked = [
  "start",
  "end",
  "deadline",
  "time",
  "submission",
  "submissionTime",
  "opens",
  "registration",
  "prizes",
  "team",
  "venue",
  "mode",
  "name",
  "eligibility",
  "fees",
] as const;
export async function collect(
  previous: Cache,
  now: string,
  request = read,
): Promise<Cache> {
  const prev = previous.report;
  const report: Report = {
    ...emptyCache.report,
    log: [...prev.log],
    alerts: [...prev.alerts],
    attempt: now,
    failures: {},
    success: prev.success,
    page: prev.page < 2 || prev.page >= 60 ? 2 : prev.page + 1,
  };
  const hashes = { ...previous.hashes };
  const events = new Map(
    previous.events
      .filter(
        (e) =>
          !e.submission ||
          Date.parse(now.slice(0, 10)) - Date.parse(e.submission) <
            45 * 86400000,
      )
      .map((e) => [canonical(e.link), e]),
  );
  const known = starters.map((e) => events.get(canonical(e.link)) || e);
  const queue: Hack[] = [];
  const log = (name: string, detail: string) =>
    report.log.unshift({ name, detail, at: now });
  function failed(reason: unknown) {
    report.unavailable++;
    const failure =
      reason instanceof Error
        ? /^HTTP \d+$/.test(reason.message)
          ? reason.message
          : reason.name
        : "Unavailable";
    report.failures![failure] = (report.failures![failure] || 0) + 1;
  }
  const jobs = [1, report.page];
  const results = await Promise.allSettled(
    jobs.map(async (page) => {
      const response = JSON.parse(
        await request(endpoint + (page === 1 ? "" : "?page=" + page)),
      );
      if (!Array.isArray(response?.hackathons)) throw Error();
      return response.hackathons.slice(0, 12) as Listing[];
    }),
  );
  report.discovery =
    results[0].status === "fulfilled" && !!results[0].value.length;
  for (const [k, res] of results.entries()) {
    if (res.status === "rejected") {
      failed(res.reason);
      continue;
    }
    if (!res.value.length && k === 1) {
      report.page = 1;
      continue;
    }
    for (const row of res.value) {
      const e = candidate(row);
      if (!e || Date.parse(now.slice(0, 10)) - Date.parse(e.end) > 86400000)
        continue;
      if (
        events.has(canonical(e.link)) ||
        known.some((v) => v.link === e.link) ||
        duplicate([...queue, ...known], e) ||
        queue.some((v) => v.link === e.link)
      )
        continue;
      queue.push(e);
    }
  }
  const fixed = known.filter(
    (e) =>
      !e.end || Date.parse(now.slice(0, 10)) - Date.parse(e.end) < 2 * 86400000,
  );
  const dynamic = [...events.values()]
    .filter(
      (e) =>
        !starters.some((s) => s.link === e.link) && status(e, now) !== "Closed",
    )
    .sort((a, b) => (a.refreshed || "").localeCompare(b.refreshed || ""));
  const rotated = (arr: Hack[], n: number) =>
    arr.length
      ? Array.from(
          { length: Math.min(n, arr.length) },
          (_, i) => arr[(previous.offset + i) % arr.length],
        )
      : [];
  const plan = [...queue.slice(0, 14), ...dynamic.slice(0, 8)];
  const follow = rotated(fixed, 37 - plan.length);
  plan.push(...follow);
  const verified: Hack[] = [];
  const started = Date.now();
  async function next() {
    for (let job = plan.shift(); job; job = plan.shift()) {
      if (Date.now() - started > 20000) {
        report.unavailable++;
        continue;
      }
      const e = job,
        key = canonical(e.link),
        fresh = !e.verified;
      // URLs come only from the fixed catalog or a validated single Devpost subdomain.
      const dp = safePost(e.link),
        df = /^https:\/\/[a-z\d-]+\.devfolio\.co\/overview$/.test(e.link);
      if (!dp && !starters.some((s) => s.link === e.link)) continue;
      const url = df ? e.link.replace(/overview$/, "schedule") : e.link;
      report.scanned++;
      try {
        const html = await request(url);
        let item = dp
          ? devpost(e, html, fresh)
          : df
            ? devfolio(e, html, now)
            : organizer(e, html, now);
        if (
          dp &&
          item &&
          item.registration !== "Closed" &&
          starters.some((s) => s.link === e.link && s.deadline)
        ) {
          try {
            const rules = registrationRules(
              item,
              await request(e.link + "rules"),
            );
            if (rules) item = rules;
            else if (
              item.submission !== e.submission ||
              item.submissionTime !== e.submissionTime
            ) {
              item = { ...item, deadline: "", time: "" };
              report.review++;
            }
          } catch (reason) {
            failed(reason);
          }
        }
        if (!dp && !df && !item) {
          const lines = plain(html)
            .match(
              /.{0,24}(?:registrations?|applications?|deadlines?|eligibility|team size|prizes?).{0,85}/gi,
            )
            ?.slice(0, 30)
            .join(" ");
          if (!lines) {
            report.unavailable++;
            continue;
          }
          const hash = lines
            .split("")
            .reduce(
              (n, x) => Math.imul(n ^ x.charCodeAt(0), 16777619) >>> 0,
              2166136261,
            )
            .toString(16);
          if (
            hashes[key] &&
            hashes[key] !== hash &&
            !report.alerts.includes(key)
          ) {
            report.alerts.push(key);
            log(e.name, "Organizer text changed · review the official page");
          }
          hashes[key] = hash;
          report.review++;
          continue;
        }
        if (!item || !accept(item, now, fresh)) {
          report.review++;
          continue;
        }
        verified.push({
          ...item,
          refreshed: now,
          checked: fresh ? now.slice(0, 10) : e.checked,
        });
        report.alerts = report.alerts.filter((x) => x !== key);
      } catch (reason) {
        failed(reason);
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, () => next()));
  for (const e of verified) {
    const key = canonical(e.link),
      old = events.get(key) || known.find((x) => canonical(x.link) === key);
    if (!old) {
      if (
        events.size >= 650 ||
        duplicate([...known, ...events.values()], e) ||
        [...events.values()].some((v) => v.id === e.id)
      )
        continue;
      report.added++;
      log(e.name, "New verified listing");
    } else {
      const changes = tracked
        .filter((k) => old[k] !== e[k])
        .map((k) => k + " · " + (old[k] || "—") + " → " + (e[k] || "—"));
      if (changes.length) log(e.name, changes.join(", ").slice(0, 320));
    }
    events.set(key, e);
    report.verified++;
  }
  if (report.verified) report.success = now;
  report.log = report.log.slice(0, 40);
  return {
    report,
    events: [...events.values()],
    hashes,
    offset: previous.offset + follow.length,
    pending: [
      ...new Map(
        [...queue, ...(previous.pending || [])]
          .filter(
            (e) => !events.has(canonical(e.link)) && e.end >= now.slice(0, 10),
          )
          .map((e) => [e.link, e]),
      ).values(),
    ].slice(0, 45),
  };
}
