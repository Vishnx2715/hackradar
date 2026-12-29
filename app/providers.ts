import {
  blank,
  schema,
  status,
  confirmed,
  invalid,
  normalize,
  type Hack,
} from "./data.js";
import type examples from "../tests/devpost.json";
export type Listing = (typeof examples)[number];
export function plain(source: string) {
  return source
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:amp|#38);/gi, "&")
    .replace(/&(?:apos|#39|#x27|rsquo);/gi, "'")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/&(?:ndash|mdash);/gi, "–")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/gu, " ")
    .trim();
}
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function date(y: string, m: string, d: string) {
  const i = months.indexOf(m.toLowerCase().slice(0, 3));
  if (i < 0 || !/^20\d\d$/.test(y)) return "";
  const v = new Date(Date.UTC(+y, i, +d));
  return v.getUTCMonth() === i ? v.toISOString().slice(0, 10) : "";
}
export function period(raw: string) {
  const m = raw.match(
    /^([a-z]{3}) (\d\d?)(?:, (20\d\d))?\s*[-–]\s*(?:([a-z]{3}) )?(\d\d?), (20\d\d)$/i,
  );
  if (!m) return;
  const start = date(m[3] || m[6], m[1], m[2]),
    end = date(m[6], m[4] || m[1], m[5]);
  if (start && end && start <= end) return { start, end };
}
const zones: Record<string, number> = {
  IST: 330,
  PST: -480,
  PDT: -420,
  EST: -300,
  EDT: -240,
  CST: -360,
  CDT: -300,
  MST: -420,
  MDT: -360,
  UTC: 0,
  GMT: 0,
  PKT: 300,
  BST: 60,
  CET: 60,
  CEST: 120,
  JST: 540,
  KST: 540,
  SGT: 480,
  AEST: 600,
  AEDT: 660,
};
function clock(hr: string, min: string, ap: string) {
  return (
    String((+hr % 12) + (/^pm$/i.test(ap) ? 12 : 0)).padStart(2, "0") +
    ":" +
    min
  );
}
export function cutoff(body: string) {
  const match = body.match(
    /Deadline\s*:\s*([a-z]{3}) (\d\d?), (20\d\d) @ (0?[1-9]|1[0-2]):([0-5]\d)\s*(am|pm) ([A-Z]{3,4})\b/i,
  );
  if (!match) return;
  const [, mon, d, y, h, min, ap, z] = match,
    zone = zones[z.toUpperCase()],
    end = date(y, mon, d);
  if (!end || zone === undefined) return;
  const ist = new Date(
    Date.parse(end + "T" + clock(h, min, ap) + "Z") + (330 - zone) * 60000,
  ).toISOString();
  return {
    end,
    submission: ist.slice(0, 10),
    submissionTime: ist.slice(11, 16),
  };
}
export function safePost(link: string) {
  return (
    /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.devpost\.com\/$/.test(link) &&
    !/^https:\/\/(www|secure|info|code-for-humanity|visionhacks|ryzehacks|innovart2027|hackthefashion-global-26|ai-agents-founders-hetic-26)\./.test(
      link,
    )
  );
}
export function candidate(x: Listing) {
  if (
    !x ||
    x.invite_only !== false ||
    !["open", "upcoming"].includes(x.open_state) ||
    !Number.isSafeInteger(x.id) ||
    typeof x.title !== "string" ||
    typeof x.url !== "string" ||
    !safePost(x.url.split("?")[0]) ||
    typeof x.submission_period_dates !== "string" ||
    typeof x.displayed_location?.location !== "string" ||
    !Array.isArray(x.themes)
  )
    return;
  const dates = period(x.submission_period_dates),
    location = x.displayed_location.location.trim();
  if (
    !dates ||
    !location ||
    !x.title.trim() ||
    x.title.length > 140 ||
    !x.themes.length
  )
    return;
  const tags = x.themes
    .map((t) => t?.name)
    .filter((t) => typeof t === "string" && !!t.trim())
    .map((t) =>
      /machine learning|^AI$/i.test(t)
        ? "AI"
        : /internet of things/i.test(t)
          ? "IoT"
          : /^(web|mobile)$/i.test(t)
            ? "Software Development"
            : t,
    );
  const online = /^online$/i.test(location);
  const hybrid = /hybrid/i.test(location);
  const virtualLoose = !online && !hybrid && /virtual|online/i.test(location);
  const tbd = /^(tbd|to be announced|tba)$/i.test(location);
  const resolvedMode: Hack["mode"] = online || virtualLoose
    ? "Online"
    : hybrid
      ? "Hybrid"
      : tbd
        ? "Unknown"
        : "Offline";
  const parts = location.split(",").map((s) => s.trim());
  const country = online || virtualLoose
    ? "Global"
    : /\bIndia$/i.test(location)
      ? "India"
      : /^(USA|United States|US)$/.test(parts.at(-1)!)
        ? "United States"
        : parts.length > 1 &&
            /^(Canada|Australia|Germany|France|Japan|United Kingdom|Singapore|Pakistan|Brazil|Spain|Portugal|Italy|Netherlands)$/i.test(
              parts.at(-1)!,
            )
          ? parts.at(-1)!
          : "";
  return {
    ...blank,
    ...dates,
    id: "devpost-" + x.id,
    name: x.title.trim(),
    link: x.url.split("?")[0],
    mode: resolvedMode,
    country,
    venue: tbd ? "" : location,
    city: parts.length > 1 ? parts[0] : "",
    registration:
      x.open_state === "open" ? ("Open" as const) : ("Upcoming" as const),
    themes: [...new Set(tags)],
    windowOnly: true,
    providerId: "devpost",
    sourceListingId: String(x.id),
    officialUrl: x.url.split("?")[0],
  };
}
export function devpost(
  e: Hack,
  body: string,
  isNew = false,
): Hack | undefined {
  const t = plain(body);
  if (
    !normalize(t.slice(0, 4800)).includes(normalize(e.name)) ||
    !/Who can participate/i.test(t)
  )
    return;
  if (
    /(?:hackathon (?:has been |is )?cancel(?:l)?ed|registrations? (?:are |is )?closed|submissions? (?:have |has )?ended)/i.test(
      t,
    )
  )
    return isNew ? undefined : { ...e, registration: "Closed" };
  if (
    !/Join hackathon/i.test(t) &&
    !(e.registration === "Upcoming" && /registration opens|starts in/i.test(t))
  )
    return;
  if (!/\bPublic\b/i.test(t) || /invite.only/i.test(t)) return;
  if (
    e.mode === "Online" &&
    (!/\bonline\s*\|?\s*Public\b/i.test(t) ||
      /hybrid mode|mandatory in[- ]person|in[- ]person (?:finals?|round)/i.test(
        t,
      ))
  )
    return;
  const dates = cutoff(t);
  if (isNew) {
    if (
      !dates ||
      Math.abs(Date.parse(dates.end) - Date.parse(e.end)) > 86400000
    )
      return;
    if (
      e.mode === "Offline" &&
      (!e.country || !normalize(t).includes(normalize(e.venue)))
    )
      return;
    const who = t.match(
      /Who can participate\s+(.{5,540}?)\s+(?:View full rules|×|Specific countries|Filter countries)/i,
    )?.[1];
    if (
      !who ||
      !/(?:students|ages|majority|countries|everyone|years old)/i.test(who) ||
      /specific countries|see rules|restricted to/i.test(who)
    )
      return;
    const age = who.match(/ages (\d+(?: to \d+|\+)) only/i)?.[1];
    const eligibility = [
      /high school students only/i.test(who)
        ? "High school students"
        : /college students only/i.test(who)
          ? "College students"
          : /students only/i.test(who)
            ? "Students"
            : "Participants",
      age
        ? "age " + age
        : /age of majority/i.test(who)
          ? "of legal adult age"
          : "",
    ]
      .filter(Boolean)
      .join(" ");
    const team = who.match(/Team required:\s*(\d+) to (\d+) members/i);
    e = {
      ...e,
      team: team
        ? team[1] + "–" + team[2]
        : /Team required/i.test(who)
          ? "Team required"
          : "",
      eligibility:
        eligibility +
        ". Check the official rules for country and entry restrictions.",
      verified: true,
      source: e.link + "rules",
    };
  }
  if (dates) {
    if (e.windowOnly && dates.end < e.start) return;
    e = { ...e, ...dates, end: e.windowOnly ? dates.end : e.end };
  } else {
    const range = period(
      t.match(
        /[A-Z][a-z]{2} \d\d?(?:, 20\d\d)?\s*[-–]\s*(?:[A-Z][a-z]{2} )?\d\d?, 20\d\d/,
      )?.[0] || "",
    );
    if (!range || isNew) return;
    e = { ...e, ...range };
  }
  const amount = t.match(
    /((?:US|CA|AU)?\$\s*(?:CAD |USD )?[\d,]+)\s+in cash\b/i,
  )?.[1];
  return {
    ...e,
    ...(amount && e.id !== "devpost-30789"
      ? { prizes: amount.replace("$CAD ", "CA$") }
      : {}),
    registration: /Join hackathon/i.test(t) ? "Open" : "Upcoming",
  };
}
export function devfolio(e: Hack, body: string, now: string): Hack | undefined {
  const txt = plain(body);
  if (!/(?:Kolkata|Calcutta)\s*\(\+05:30 UTC\)/i.test(txt)) return;
  const fields: Record<string, string> = {};
  for (const m of txt.matchAll(
    /(\d\d?) ([A-Za-z]{3}) (20\d\d) \([a-z]{3}\) (0?[1-9]|1[0-2]):([0-5]\d) (AM|PM) (Registrations begin|Registrations end|Hackathon starts|Hackathon ends)/gi,
  )) {
    const [, day, mon, y, h, min, ap, label] = m,
      dt = date(y, mon, day);
    const k = label.toLowerCase(),
      val = dt + "T" + clock(h, min, ap);
    if (!dt || (fields[k] && fields[k] !== val)) return;
    fields[k] = val;
  }
  const sameDay = txt.match(
    /Hackathon starts (0?[1-9]|1[0-2]):([0-5]\d) (AM|PM) Hackathon ends/i,
  );
  if (!fields["hackathon ends"] && fields["hackathon starts"] && sameDay)
    fields["hackathon ends"] =
      fields["hackathon starts"].slice(0, 10) +
      "T" +
      clock(sameDay[1], sameDay[2], sameDay[3]);
  const a = fields["registrations begin"],
    b = fields["registrations end"],
    c = fields["hackathon starts"],
    d = fields["hackathon ends"];
  if (
    !a ||
    !b ||
    !c ||
    !d ||
    a > b ||
    c > d ||
    b > d ||
    Math.abs(Date.parse(c) - Date.parse(e.start)) > 180 * 86400000
  )
    return;
  return {
    ...e,
    opens: a.slice(0, 10),
    openingTime: a.slice(11),
    deadline: b.slice(0, 10),
    time: b.slice(11),
    start: c.slice(0, 10),
    end: d.slice(0, 10),
    registration: now < a ? "Upcoming" : now > b ? "Closed" : "Open",
  };
}
export function organizer(
  e: Hack,
  body: string,
  now: string,
): Hack | undefined {
  const t = plain(body);
  if (!normalize(t).includes(normalize(e.name))) return;
  if (
    /\b(?:registration|registrations|applications) (?:are |is )?(?:now )?closed\b/i.test(
      t,
    )
  )
    return { ...e, registration: "Closed" };
  if (e.id === "make") {
    const m = t.match(
      /Registrations for Makeathon 2027 are now open and close on (\d\d?) ([a-z]+) (20\d\d)/i,
    );
    if (m && date(m[3], m[2], m[1]))
      return { ...e, deadline: date(m[3], m[2], m[1]), registration: "Open" };
  }
  const m = t.match(
    /Registration Deadline\s*(\d\d?) ([a-z]{3}) (20\d\d|\d\d)[, ]+([01]?\d|2[0-3]):([0-5]\d)\s*(AM|PM)\s*IST/i,
  );
  if (!m || +m[4] < 1 || +m[4] > 12) return;
  const deadline = date(m[3].length === 2 ? "20" + m[3] : m[3], m[2], m[1]),
    time = clock(m[4], m[5], m[6]);
  if (!deadline || deadline > (e.end || e.start)) return;
  return {
    ...e,
    deadline,
    time,
    registration: now > deadline + "T" + time ? "Closed" : "Open",
  };
}
export function accept(e: Hack, now: string, fresh = false) {
  return !!(
    confirmed(e) &&
    !invalid(e) &&
    schema.shape.events.element.safeParse(e).success &&
    (!fresh || status(e, now) !== "Closed")
  );
}

// Only treat a submission cutoff as a registration cutoff if the dated rules agree.
export function registrationRules(e: Hack, html: string) {
  const text = plain(html);
  if (!normalize(text).includes(normalize(e.name))) return;
  const m = text.match(
    /Registration(?: and Submission)? Period: .{1,90}?[-–—] (?:[a-z]+, )?([a-z]+) (\d\d?), (20\d\d) \((\d\d?:\d\d) (am|pm) Pacific Time\)/i,
  );
  if (!m) return;
  const local = date(m[3], m[1], m[2]);
  // Pacific winter cutoffs only. Skip ambiguous daylight-saving transitions.
  if (!local || !["12", "01", "02"].includes(local.slice(5, 7))) return;
  const verified = cutoff(
    "Deadline: " +
      m[1].slice(0, 3) +
      " " +
      m[2] +
      ", " +
      m[3] +
      " @ " +
      m[4] +
      m[5] +
      " PST",
  );
  return verified
    ? { ...e, deadline: verified.submission, time: verified.submissionTime }
    : undefined;
}
