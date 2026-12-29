import { blank, canonical, isTamilNaduEvent, normalize, type Hack } from "./data.js";
import { plain } from "./providers.js";
import { extractEdition } from "./deduplication.js";

export type DiscoveryProviderId =
  | "unstop"
  | "devfolio"
  | "devpost"
  | "hackerearth"
  | "knowafest"
  | "mlh"
  | "techsnap"
  | "eventnews"
  | "hackindia"
  | "hack2skill"
  | "reskilll"
  | "hackquest"
  | "brave_search"
  | "organizer_jsonld"
  | "devnovate"
  | "dorahacks";

export type ProviderAvailability =
  | "WORKING"
  | "PARTIALLY_WORKING"
  | "OPTIONAL_KEY_MISSING"
  | "UNSUPPORTED_SPA"
  | "ACCESS_RESTRICTED";

export type ProviderMeta = {
  id: DiscoveryProviderId;
  name: string;
  url: string;
  method: "json_api" | "html_parse" | "search_api" | "none";
  availability: ProviderAvailability;
  note: string;
};

export const PROVIDER_REGISTRY: readonly ProviderMeta[] = [
  {
    id: "unstop",
    name: "Unstop",
    url: "https://unstop.com/hackathons",
    method: "json_api",
    availability: "WORKING",
    note: "Public opportunity search API with pagination across hackathons, ideathons & innovation challenges.",
  },
  {
    id: "devfolio",
    name: "Devfolio",
    url: "https://devfolio.co/hackathons",
    method: "json_api",
    availability: "WORKING",
    note: "Public search API for application_open and upcoming hackathons.",
  },
  {
    id: "devpost",
    name: "Devpost",
    url: "https://devpost.com/hackathons",
    method: "json_api",
    availability: "WORKING",
    note: "Public hackathons JSON API with rotating page verification.",
  },
  {
    id: "hackerearth",
    name: "HackerEarth",
    url: "https://www.hackerearth.com/challenges/hackathon/",
    method: "json_api",
    availability: "WORKING",
    note: "Public ongoing & upcoming challenges JSON feed.",
  },
  {
    id: "knowafest",
    name: "KnowAFest",
    url: "https://www.knowafest.com/feed.xml",
    method: "html_parse",
    availability: "WORKING",
    note: "Public RSS feed (feed.xml) discovering upcoming college festivals, symposiums & hackathons with heavy Tamil Nadu coverage.",
  },
  {
    id: "mlh",
    name: "MLH",
    url: "https://mlh.io/seasons/2027/events",
    method: "html_parse",
    availability: "PARTIALLY_WORKING",
    note: "Public 2027 season HTML listing extractor.",
  },
  {
    id: "hackindia",
    name: "HackIndia",
    url: "https://hackindia.xyz/",
    method: "html_parse",
    availability: "PARTIALLY_WORKING",
    note: "HTML/embedded data extractor for HackIndia regional chapters.",
  },
  {
    id: "techsnap",
    name: "Techsnap.in",
    url: "https://techsnap.in/",
    method: "html_parse",
    availability: "PARTIALLY_WORKING",
    note: "HTML/JSON-LD event extractor.",
  },
  {
    id: "eventnews",
    name: "EventNews.in",
    url: "https://eventnews.in/",
    method: "html_parse",
    availability: "PARTIALLY_WORKING",
    note: "HTML/JSON-LD event extractor.",
  },
  {
    id: "hack2skill",
    name: "Hack2skill",
    url: "https://hack2skill.com/",
    method: "html_parse",
    availability: "PARTIALLY_WORKING",
    note: "HTML/embedded link extractor.",
  },
  {
    id: "reskilll",
    name: "Reskilll",
    url: "https://reskilll.com/allhacks",
    method: "html_parse",
    availability: "PARTIALLY_WORKING",
    note: "HTML listing extractor for Reskilll hackathons.",
  },
  {
    id: "hackquest",
    name: "HackQuest",
    url: "https://www.hackquest.io/hackathons",
    method: "html_parse",
    availability: "PARTIALLY_WORKING",
    note: "HTML/embedded link extractor for Web3 & AI hackathons.",
  },
  {
    id: "brave_search",
    name: "Brave Search (LinkedIn / Colleges / Social)",
    url: "https://api.search.brave.com/",
    method: "search_api",
    availability: "OPTIONAL_KEY_MISSING",
    note: "Optional free-tier search adapter (BRAVE_SEARCH_API_KEY). Routes social hits strictly to PENDING_REVIEW.",
  },
  {
    id: "organizer_jsonld",
    name: "Official College & Organizer Pages",
    url: "https://schema.org/Event",
    method: "html_parse",
    availability: "WORKING",
    note: "Schema.org JSON-LD & HTML verification on official URLs and submitted links.",
  },
  {
    id: "devnovate",
    name: "Devnovate",
    url: "https://devnovate.co/",
    method: "none",
    availability: "UNSUPPORTED_SPA",
    note: "Returns a 1.5KB client-side SPA shell with no public listing API observed.",
  },
  {
    id: "dorahacks",
    name: "DoraHacks",
    url: "https://dorahacks.io/hackathon",
    method: "none",
    availability: "ACCESS_RESTRICTED",
    note: "Public listing API returned HTTP 405 Method Not Allowed from this environment.",
  },
];

export type ProviderCursor = {
  page: number;
  categoryIndex?: number;
  offset?: number;
  totalKnown?: number;
  lastRunAt?: string;
  exhaustedAt?: string;
};

export type SubmittedOpportunity = {
  id: string;
  url: string;
  canonicalUrl: string;
  title?: string;
  sourceType: "social_post" | "platform_listing" | "official_page";
  submittedBy: string;
  submittedAt: string;
  status: "PENDING_REVIEW" | "APPROVED" | "REJECTED";
  note?: string;
};

export type DiscoveredEvent = {
  hack: Hack;
  trustLevel: "auto_publish" | "partial_publish" | "pending_review";
  providerId: DiscoveryProviderId;
  sourceUrl: string;
  reason?: string;
};

export type ProviderBatchResult = {
  providerId: DiscoveryProviderId;
  events: DiscoveredEvent[];
  nextCursor: ProviderCursor;
  fetchedCount: number;
  rejectedCount: number;
  rejectReasons: Record<string, number>;
  error?: string;
};

export type DiscoveryRequestFn = (
  url: string,
  init?: {
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
  },
) => Promise<string>;

const UNSTOP_CATEGORIES = [
  "hackathons",
  "ideathons",
  "innovation-challenges",
] as const;

export const TAMIL_NADU_COLLEGES = [
  { name: "IIT Madras", city: "Chennai", domain: "iitm.ac.in" },
  { name: "Anna University", city: "Chennai", domain: "annauniv.edu" },
  { name: "CEG Guindy", city: "Chennai", domain: "ceg.annauniv.edu" },
  { name: "MIT Chennai", city: "Chennai", domain: "mitindia.edu" },
  { name: "VIT Chennai", city: "Chennai", domain: "chennai.vit.ac.in" },
  { name: "VIT Vellore", city: "Vellore", domain: "vit.ac.in" },
  { name: "SRM Institute of Science and Technology", city: "Chengalpattu", domain: "srmist.edu.in" },
  { name: "SSN College of Engineering", city: "Chennai", domain: "ssn.edu.in" },
  { name: "SASTRA University", city: "Thanjavur", domain: "sastra.edu" },
  { name: "PSG College of Technology", city: "Coimbatore", domain: "psgtech.edu" },
  { name: "Coimbatore Institute of Technology", city: "Coimbatore", domain: "cit.edu.in" },
  { name: "Kumaraguru College of Technology", city: "Coimbatore", domain: "kct.ac.in" },
  { name: "Amrita Vishwa Vidyapeetham", city: "Coimbatore", domain: "amrita.edu" },
  { name: "Karpagam Academy of Higher Education", city: "Coimbatore", domain: "kahedu.edu.in" },
  { name: "Sri Krishna College of Engineering", city: "Coimbatore", domain: "skcet.ac.in" },
  { name: "Rathinam Technical Campus", city: "Coimbatore", domain: "rathinamtechnicalcampus.com" },
  { name: "Bannari Amman Institute of Technology", city: "Erode", domain: "bitsathy.ac.in" },
  { name: "Kongu Engineering College", city: "Erode", domain: "kongu.ac.in" },
  { name: "NIT Tiruchirappalli", city: "Tiruchirappalli", domain: "nitt.edu" },
  { name: "Thiagarajar College of Engineering", city: "Madurai", domain: "tce.edu" },
  { name: "Sathyabama Institute of Science and Technology", city: "Chennai", domain: "sathyabama.ac.in" },
  { name: "SIMATS Engineering", city: "Chennai", domain: "saveetha.com" },
  { name: "Panimalar Engineering College", city: "Chennai", domain: "panimalar.ac.in" },
  { name: "Muthayammal Engineering College", city: "Namakkal", domain: "mec.edu.in" },
  { name: "KPRIET", city: "Coimbatore", domain: "kpriet.ac.in" },
] as const;

// Detects relevant hackathon/innovation formats (English & Tamil) while excluding plain quizzes/webinars.
export function isRelevantEventFormat(title: string, description = ""): boolean {
  const text = `${title} ${description}`.toLowerCase();
  const positive =
    /\b(hackathon|hackfest|hack\s*sprint|ideathon|buildathon|makeathon|datathon|designathon|innovation\s+challenge|prototype\s+challenge|engineering\s+challenge|product\s+development|robotics?\s+challenge|ai\s+challenge|startup\s+challenge|24[- ]?hour|36[- ]?hour|48[- ]?hour|problem[- ]solving\s+challenge|ctf|capture\s+the\s+flag|techfest|symposium)\b|ஹேக்கத்தான்|ஹேக்கதான்|புத்தாக்க|போட்டி/i;
  const negativeOnly =
    /^\s*(webinar|seminar|quiz|orientation|workshop only|guest lecture|info session)\b/i;
  if (negativeOnly.test(title) && !positive.test(text)) return false;
  return positive.test(text);
}

const THEME_PATTERNS: [RegExp, string][] = [
  [/\b(ai|ml|machine learning|llm|genai|deep learning|agentic|gpt|neural)\b/i, "AI"],
  [/\b(iot|internet of things|embedded|robotics|arduino|esp32|sensor|automation|mechatronic)\b/i, "IoT"],
  [/\b(hardware|mechanical|thermal|cad|ansys|solidworks|automobile|drone|fpga|pcb|circuits?)\b/i, "Hardware"],
  [/\b(web3|blockchain|crypto|defi|solana|ethereum|smart contract)\b/i, "Web3"],
  [/\b(cyber|security|ctf|infosec|forensic|privacy|malware)\b/i, "Cybersecurity"],
  [/\b(web|mobile|app|full[- ]?stack|software|cloud|devops|dsa|coding|saas)\b/i, "Software Development"],
  [/\b(startup|pitch|entrepreneur|ideathon|innovation|sdg|sustainability|sustainable|health|edtech|fintech|agri)\b/i, "Open Innovation"],
];

export function inferThemes(text: string): string[] {
  const found = new Set<string>();
  for (const [re, label] of THEME_PATTERNS) {
    if (re.test(text)) found.add(label);
  }
  if (!found.size) found.add("Open Innovation");
  return [...found];
}

function isoDateToYmd(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return "";
  return new Date(ts + 330 * 60000).toISOString().slice(0, 10);
}

function isoDateToIstTime(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return "";
  const ist = new Date(ts + 330 * 60000).toISOString();
  const hhmm = ist.slice(11, 16);
  return /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : "";
}

function safeHttpsUrl(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return "";
  try {
    const u = new URL(trimmed);
    if (!["http:", "https:"].includes(u.protocol)) return "";
    return u.toString();
  } catch {
    return "";
  }
}

function extractFreeOrPaidPrize(prizes: unknown): string {
  if (!Array.isArray(prizes) || !prizes.length) return "";
  const parts: string[] = [];
  for (const p of prizes.slice(0, 3)) {
    if (!p || typeof p !== "object") continue;
    const obj = p as Record<string, unknown>;
    const cash = obj.cash;
    const currency = String(obj.currency || "").toUpperCase();
    if (typeof cash === "number" && cash > 0) {
      const sym = currency.includes("USD") ? "$" : "₹";
      parts.push(`${sym}${cash.toLocaleString("en-IN")}`);
    } else if (typeof obj.others === "string" && obj.others.trim()) {
      parts.push(obj.others.trim().slice(0, 60));
    }
  }
  return parts.join(" · ").slice(0, 160);
}

function parseUnstopEligibility(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const sectors = Array.isArray(parsed.sector)
      ? parsed.sector.filter((v): v is string => typeof v === "string")
      : [];
    if (sectors.includes("students") && sectors.includes("professionals")) {
      return "Students and working professionals";
    }
    if (sectors.includes("students")) return "Students";
    if (sectors.includes("professionals")) return "Working professionals";
    return sectors.join(", ").slice(0, 140);
  } catch {
    return raw.slice(0, 140);
  }
}

function bumpReject(reasons: Record<string, number>, reason: string) {
  reasons[reason] = (reasons[reason] || 0) + 1;
}

function parseUnstopRow(
  row: Record<string, unknown>,
  now: string,
): DiscoveredEvent | { reject: string } {
  const id = row.id;
  const title = typeof row.title === "string" ? row.title.trim() : "";
  const pubUrl = typeof row.public_url === "string" ? row.public_url.trim() : "";
  const seoUrl = safeHttpsUrl(typeof row.seo_url === "string" ? row.seo_url : "");
  const link =
    seoUrl ||
    (pubUrl ? safeHttpsUrl(`https://unstop.com/${pubUrl.replace(/^\/+/, "")}`) : "");

  if (!id || !title || title.length > 140) return { reject: "invalid_title_or_id" };
  if (!link) return { reject: "missing_url" };
  if (row.visibility && row.visibility !== "public") return { reject: "private_listing" };

  const reg = (row.regnRequirements || {}) as Record<string, unknown>;
  const regStatus = String(reg.reg_status || "").toUpperCase();
  const regOpenFlag = Number(row.regn_open) === 1;
  const deadline = isoDateToYmd(String(reg.end_regn_dt || row.end_date || ""));
  const time = isoDateToIstTime(String(reg.end_regn_dt || ""));
  const opens = isoDateToYmd(String(reg.start_regn_dt || ""));
  const today = now.slice(0, 10);

  if (deadline && deadline < today) return { reject: "expired_deadline" };
  if (["ENDED", "CLOSED", "EXPIRED"].includes(regStatus)) {
    return { reject: "registration_closed" };
  }

  const start = isoDateToYmd(String(row.start_date || "")) || deadline;
  const end = isoDateToYmd(String(row.end_date || "")) || start;
  const safeStart = start && end && start > end ? end : start;

  const orgObj = (row.organisation || {}) as Record<string, unknown>;
  const organizer =
    typeof orgObj.name === "string" ? orgObj.name.trim().slice(0, 140) : "";

  const addrObj = (row.address_with_country_logo || {}) as Record<string, unknown>;
  const city = typeof addrObj.city === "string" ? addrObj.city.trim() : "";
  const state = typeof addrObj.state === "string" ? addrObj.state.trim() : "";
  const rawCountry = addrObj.country;
  const countryRaw =
    typeof rawCountry === "string"
      ? rawCountry.trim()
      : rawCountry && typeof rawCountry === "object" && "name" in rawCountry && typeof (rawCountry as { name?: unknown }).name === "string"
        ? (rawCountry as { name: string }).name.trim()
        : "";
  const country = countryRaw || (city || state ? "India" : "India");
  const addressLine = typeof addrObj.address === "string" ? addrObj.address.trim() : "";
  const venue = [addressLine || organizer, city, state]
    .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
    .join(", ")
    .slice(0, 300);

  const regionRaw = String(row.region || "").toLowerCase();
  const mode: Hack["mode"] =
    regionRaw === "online"
      ? "Online"
      : regionRaw === "hybrid"
        ? "Hybrid"
        : regionRaw === "offline"
          ? "Offline"
          : "Unknown";

  const minTeam = Number(reg.min_team_size);
  const maxTeam = Number(reg.max_team_size);
  const team =
    Number.isFinite(minTeam) && minTeam > 0
      ? Number.isFinite(maxTeam) && maxTeam > minTeam
        ? `${minTeam}–${maxTeam}`
        : `${minTeam}`
      : "";

  const detailsPlain =
    typeof row.details === "string" ? plain(row.details).slice(0, 2000) : "";
  const themes = inferThemes(`${title} ${row.subtype || ""} ${detailsPlain.slice(0, 600)}`);
  const filterEligible = Array.isArray(row.filters)
    ? row.filters
        .filter((f): f is { type?: string; name?: string } => !!f && typeof f === "object")
        .filter((f) => f.type === "eligible" && typeof f.name === "string" && f.name.trim())
        .map((f) => f.name!.trim())
    : [];
  const eligibility =
    parseUnstopEligibility(typeof reg.eligibility === "string" ? reg.eligibility : "") ||
    filterEligible.slice(0, 4).join(", ").slice(0, 140);
  const prizes = extractFreeOrPaidPrize(row.prizes);
  const edition = extractEdition(title);
  // Explicit fee only — NEVER assume missing fee is free.
  const fees =
    row.isPaid === false
      ? "Free"
      : row.isPaid === true
        ? "Paid"
        : "";

  const registration: Hack["registration"] =
    regStatus === "YET_TO_START" || (opens && opens > today)
      ? "Upcoming"
      : regOpenFlag || regStatus === "STARTED"
        ? "Open"
        : "Unknown";

  const hasStrongEvidence = Boolean(
    title && link && (deadline || safeStart) && mode !== "Unknown" && registration !== "Unknown",
  );
  const isComplete = Boolean(hasStrongEvidence && eligibility);

  const hack: Hack = {
    ...blank,
    id: `unstop-${String(id)}`,
    name: title,
    organizer,
    providerId: "unstop",
    sourceListingId: String(id),
    edition: edition || undefined,
    source: link,
    officialUrl: link,
    link,
    city,
    country,
    venue,
    mode,
    start: safeStart,
    end: end || safeStart,
    opens,
    deadline,
    time,
    registration,
    team,
    fees,
    eligibility,
    prizes,
    themes,
    category: String(row.type || "hackathon"),
    verified: isComplete,
    verificationStatus: isComplete ? "VERIFIED" : "PARTIALLY_VERIFIED",
    discoveredAt: now,
    lastVerifiedAt: now,
    refreshed: now,
    checked: today,
  };

  return {
    hack,
    trustLevel: isComplete ? "auto_publish" : "partial_publish",
    providerId: "unstop",
    sourceUrl: link,
    reason: isComplete ? "Unstop public API" : "Unstop public API (partial fields)",
  };
}

export async function discoverUnstop(
  request: DiscoveryRequestFn,
  now: string,
  cursor?: ProviderCursor,
  options: { perPage?: number; maxPages?: number } = {},
): Promise<ProviderBatchResult> {
  const perPage = Math.max(5, Math.min(options.perPage ?? 20, 30));
  const maxPages = Math.max(1, Math.min(options.maxPages ?? 2, 4));
  const catIdx =
    typeof cursor?.categoryIndex === "number" &&
    cursor.categoryIndex >= 0 &&
    cursor.categoryIndex < UNSTOP_CATEGORIES.length
      ? cursor.categoryIndex
      : 0;
  const startPage = Math.max(1, cursor?.page || 1);
  const category = UNSTOP_CATEGORIES[catIdx];

  const events: DiscoveredEvent[] = [];
  const rejectReasons: Record<string, number> = {};
  let fetchedCount = 0;
  let rejectedCount = 0;
  let lastPageSeen = startPage;
  let totalKnown = cursor?.totalKnown;
  let error: string | undefined;

  for (let i = 0; i < maxPages; i++) {
    const page = startPage + i;
    const url =
      `https://unstop.com/api/public/opportunity/search-result` +
      `?opportunity=${encodeURIComponent(category)}` +
      `&page=${page}&per_page=${perPage}&oppstatus=open`;
    try {
      const body = await request(url, {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": "HackRadar/3.0" },
      });
      const json = JSON.parse(body) as {
        data?: {
          data?: Record<string, unknown>[];
          current_page?: number;
          last_page?: number;
          total?: number;
        };
      };
      const rows = json?.data?.data;
      if (!Array.isArray(rows)) {
        error = "Invalid Unstop JSON payload";
        break;
      }
      fetchedCount += rows.length;
      if (typeof json.data?.total === "number") totalKnown = json.data.total;
      const serverLastPage =
        typeof json.data?.last_page === "number" ? json.data.last_page : page;

      for (const row of rows) {
        const res = parseUnstopRow(row, now);
        if ("reject" in res) {
          rejectedCount++;
          bumpReject(rejectReasons, res.reject);
        } else {
          events.push(res);
        }
      }

      if (rows.length === 0 || page >= serverLastPage) {
        // Move to the next category (hackathons -> ideathons -> innovation-challenges) and reset page to 1.
        const nextCat = (catIdx + 1) % UNSTOP_CATEGORIES.length;
        return {
          providerId: "unstop",
          events,
          nextCursor: {
            page: 1,
            categoryIndex: nextCat,
            totalKnown,
            lastRunAt: now,
            exhaustedAt: nextCat === 0 ? now : cursor?.exhaustedAt,
          },
          fetchedCount,
          rejectedCount,
          rejectReasons,
        };
      }
      lastPageSeen = page + 1;
    } catch (err) {
      error = err instanceof Error ? err.message : "Unstop fetch failed";
      break;
    }
  }

  return {
    providerId: "unstop",
    events,
    nextCursor: {
      page: lastPageSeen,
      categoryIndex: catIdx,
      totalKnown,
      lastRunAt: now,
    },
    fetchedCount,
    rejectedCount,
    rejectReasons,
    error,
  };
}

export async function discoverDevfolio(
  request: DiscoveryRequestFn,
  now: string,
  cursor?: ProviderCursor,
  options: { size?: number } = {},
): Promise<ProviderBatchResult> {
  const size = Math.max(5, Math.min(options.size ?? 25, 40));
  const from = Math.max(0, cursor?.offset || 0);
  const events: DiscoveredEvent[] = [];
  const rejectReasons: Record<string, number> = {};
  const today = now.slice(0, 10);
  let fetchedCount = 0;
  let rejectedCount = 0;
  let totalKnown = cursor?.totalKnown;

  try {
    const body = await request("https://api.devfolio.co/api/search/hackathons", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ type: "application_open", from, size }),
    });
    const json = JSON.parse(body) as {
      hits?: {
        total?: { value?: number };
        hits?: Array<{ _source?: Record<string, unknown> }>;
      };
    };
    const hits = json?.hits?.hits;
    if (!Array.isArray(hits)) {
      return {
        providerId: "devfolio",
        events: [],
        nextCursor: { page: cursor?.page || 1, offset: from, lastRunAt: now },
        fetchedCount: 0,
        rejectedCount: 0,
        rejectReasons,
        error: "Invalid Devfolio JSON payload",
      };
    }
    totalKnown = json.hits?.total?.value;
    fetchedCount = hits.length;

    for (const hit of hits) {
      const s = hit?._source;
      if (!s || s.private === true) {
        rejectedCount++;
        bumpReject(rejectReasons, "private_or_empty");
        continue;
      }
      const name = typeof s.name === "string" ? s.name.trim() : "";
      const slug = typeof s.slug === "string" ? s.slug.trim() : "";
      if (!name || !slug || name.length > 140) {
        rejectedCount++;
        bumpReject(rejectReasons, "invalid_name_or_slug");
        continue;
      }
      const setting = (s.hackathon_setting || {}) as Record<string, unknown>;
      const link = `https://${slug}.devfolio.co/overview`;
      const officialUrl = safeHttpsUrl(
        typeof setting.site === "string" ? setting.site : "",
      );
      const start = isoDateToYmd(String(s.starts_at || ""));
      const end = isoDateToYmd(String(s.ends_at || "")) || start;
      const opens = isoDateToYmd(String(setting.reg_starts_at || ""));
      const deadline = isoDateToYmd(String(setting.reg_ends_at || ""));
      const time = isoDateToIstTime(String(setting.reg_ends_at || ""));

      if ((deadline && deadline < today) || (!deadline && end && end < today)) {
        rejectedCount++;
        bumpReject(rejectReasons, "expired");
        continue;
      }

      const isOnline = s.is_online === true;
      const city = typeof s.city === "string" ? s.city.trim() : "";
      const state = typeof s.state === "string" ? s.state.trim() : "";
      const country = typeof s.country === "string" ? s.country.trim() : isOnline ? "Global" : "India";
      const mode: Hack["mode"] = isOnline
        ? "Online"
        : s.apply_mode === "both"
          ? "Hybrid"
          : "Offline";

      const rawThemes = Array.isArray(s.themes)
        ? s.themes
            .map((t) =>
              typeof t === "string"
                ? t
                : t && typeof t === "object" && "theme" in t
                  ? String((t as { theme?: { name?: string } }).theme?.name || "")
                  : "",
            )
            .filter(Boolean)
        : [];
      const themes = rawThemes.length ? inferThemes(rawThemes.join(" ")) : inferThemes(name);

      const minT = Number(s.team_min);
      const maxT = Number(s.team_max);
      const team =
        Number.isFinite(minT) && minT > 0
          ? Number.isFinite(maxT) && maxT > minT
            ? `${minT}–${maxT}`
            : `${minT}`
          : "";

      const registration: Hack["registration"] =
        opens && opens > today ? "Upcoming" : "Open";

      const hack: Hack = {
        ...blank,
        id: `devfolio-${slug}`,
        name,
        organizer: typeof s.hosted_by === "string" ? s.hosted_by : "",
        providerId: "devfolio",
        sourceListingId: String(s.uuid || slug),
        edition: extractEdition(name) || undefined,
        source: link,
        officialUrl: officialUrl || link,
        link,
        city,
        country,
        venue: [city, state, country].filter(Boolean).join(", "),
        mode,
        start: start && end && start > end ? end : start,
        end: end || start,
        opens,
        deadline,
        time,
        registration,
        team,
        themes,
        verified: Boolean(start && deadline),
        verificationStatus: start && deadline ? "VERIFIED" : "PARTIALLY_VERIFIED",
        discoveredAt: now,
        lastVerifiedAt: now,
        refreshed: now,
        checked: today,
      };

      events.push({
        hack,
        trustLevel: hack.verified ? "auto_publish" : "partial_publish",
        providerId: "devfolio",
        sourceUrl: link,
      });
    }

    const nextOffset =
      hits.length < size || (typeof totalKnown === "number" && from + hits.length >= totalKnown)
        ? 0
        : from + hits.length;

    return {
      providerId: "devfolio",
      events,
      nextCursor: {
        page: nextOffset === 0 ? 1 : Math.floor(nextOffset / size) + 1,
        offset: nextOffset,
        totalKnown,
        lastRunAt: now,
      },
      fetchedCount,
      rejectedCount,
      rejectReasons,
    };
  } catch (err) {
    return {
      providerId: "devfolio",
      events: [],
      nextCursor: { page: cursor?.page || 1, offset: from, lastRunAt: now },
      fetchedCount: 0,
      rejectedCount: 0,
      rejectReasons,
      error: err instanceof Error ? err.message : "Devfolio fetch failed",
    };
  }
}

export async function discoverHackerEarth(
  request: DiscoveryRequestFn,
  now: string,
): Promise<ProviderBatchResult> {
  const events: DiscoveredEvent[] = [];
  const rejectReasons: Record<string, number> = {};
  const today = now.slice(0, 10);
  let fetchedCount = 0;
  let rejectedCount = 0;

  try {
    const body = await request("https://www.hackerearth.com/chrome-extension/events/", {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const json = JSON.parse(body) as { response?: Record<string, unknown>[] };
    const rows = json?.response;
    if (!Array.isArray(rows)) {
      return {
        providerId: "hackerearth",
        events: [],
        nextCursor: { page: 1, lastRunAt: now },
        fetchedCount: 0,
        rejectedCount: 0,
        rejectReasons,
        error: "Invalid HackerEarth JSON payload",
      };
    }
    fetchedCount = rows.length;
    for (const row of rows) {
      const title = typeof row.title === "string" ? row.title.trim() : "";
      const link = safeHttpsUrl(typeof row.url === "string" ? row.url : "");
      const st = String(row.status || "").toUpperCase();
      if (!title || !link) {
        rejectedCount++;
        bumpReject(rejectReasons, "missing_title_or_url");
        continue;
      }
      if (!["ONGOING", "UPCOMING"].includes(st)) {
        rejectedCount++;
        bumpReject(rejectReasons, "not_open");
        continue;
      }
      const start = isoDateToYmd(String(row.start_utc_tz || row.date || ""));
      const end = isoDateToYmd(String(row.end_utc_tz || row.end_date || "")) || start;
      if (end && end < today) {
        rejectedCount++;
        bumpReject(rejectReasons, "expired");
        continue;
      }
      const desc = typeof row.description === "string" ? plain(row.description) : "";
      const slug = link.split("/").filter(Boolean).at(-1) || title.toLowerCase().replace(/\W+/g, "-");
      const hack: Hack = {
        ...blank,
        id: `he-${slug.slice(0, 60)}`,
        name: title.slice(0, 140),
        providerId: "hackerearth",
        sourceListingId: slug.slice(0, 80),
        edition: extractEdition(title) || undefined,
        source: link,
        officialUrl: link,
        link,
        mode: "Online",
        country: "Global",
        start,
        end,
        submission: end,
        registration: st === "UPCOMING" ? "Upcoming" : "Open",
        themes: inferThemes(`${title} ${desc.slice(0, 240)}`),
        verified: Boolean(start && end),
        verificationStatus: start && end ? "VERIFIED" : "PARTIALLY_VERIFIED",
        discoveredAt: now,
        lastVerifiedAt: now,
        refreshed: now,
        checked: today,
      };
      events.push({
        hack,
        trustLevel: hack.verified ? "auto_publish" : "partial_publish",
        providerId: "hackerearth",
        sourceUrl: link,
      });
    }
    return {
      providerId: "hackerearth",
      events,
      nextCursor: { page: 1, lastRunAt: now },
      fetchedCount,
      rejectedCount,
      rejectReasons,
    };
  } catch (err) {
    return {
      providerId: "hackerearth",
      events: [],
      nextCursor: { page: 1, lastRunAt: now },
      fetchedCount: 0,
      rejectedCount: 0,
      rejectReasons,
      error: err instanceof Error ? err.message : "HackerEarth fetch failed",
    };
  }
}

// Reusable schema.org JSON-LD Event extractor for official college & aggregator pages.
export function parseJsonLdEvents(
  html: string,
  baseUrl: string,
  providerId: DiscoveryProviderId,
  now: string,
): DiscoveredEvent[] {
  const out: DiscoveredEvent[] = [];
  const today = now.slice(0, 10);
  const blocks = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const m of blocks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && "@graph" in parsed && Array.isArray((parsed as { "@graph": unknown[] })["@graph"])
        ? (parsed as { "@graph": unknown[] })["@graph"]
        : [parsed];
    for (const raw of items) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const typeStr = String(item["@type"] || "");
      if (!/event|hackathon/i.test(typeStr)) continue;
      const name = typeof item.name === "string" ? plain(item.name).slice(0, 140) : "";
      const link = safeHttpsUrl(
        typeof item.url === "string" ? new URL(item.url, baseUrl).toString() : baseUrl,
      );
      if (!name || !link) continue;
      const start = isoDateToYmd(String(item.startDate || ""));
      const end = isoDateToYmd(String(item.endDate || "")) || start;
      if (end && end < today) continue;
      const loc = (item.location || {}) as Record<string, unknown>;
      const locType = String(loc["@type"] || "");
      const mode: Hack["mode"] = /virtual/i.test(locType)
        ? "Online"
        : loc.name || loc.address
          ? "Offline"
          : "Unknown";
      const addr = (loc.address || {}) as Record<string, unknown>;
      const city = typeof addr.addressLocality === "string" ? addr.addressLocality : "";
      const country = typeof addr.addressCountry === "string" ? addr.addressCountry : city ? "India" : "";
      const venue = typeof loc.name === "string" ? plain(loc.name) : "";
      const org = (item.organizer || {}) as Record<string, unknown>;
      const organizer = typeof org.name === "string" ? plain(org.name) : "";
      const slug = canonical(link).replace(/[^a-z0-9]+/gi, "-").slice(0, 60);
      out.push({
        hack: {
          ...blank,
          id: `${providerId}-${slug}`,
          name,
          organizer,
          providerId,
          source: link,
          officialUrl: link,
          link,
          city,
          country,
          venue,
          mode,
          start,
          end,
          registration: start && start >= today ? "Upcoming" : "Open",
          themes: inferThemes(`${name} ${item.description || ""}`),
          verified: false,
          verificationStatus: "PARTIALLY_VERIFIED",
          discoveredAt: now,
          lastVerifiedAt: now,
        },
        trustLevel: start && mode !== "Unknown" ? "partial_publish" : "pending_review",
        providerId,
        sourceUrl: link,
        reason: "Schema.org JSON-LD Event",
      });
    }
  }
  return out;
}

// Generic safe HTML link extractor for public aggregator directories (KnowAFest, HackIndia, Techsnap, EventNews, etc.).
function extractAnchorEvents(
  html: string,
  baseUrl: string,
  providerId: DiscoveryProviderId,
  now: string,
  linkPattern: RegExp,
  trustLevel: DiscoveredEvent["trustLevel"] = "pending_review",
  maxItems = 20,
): DiscoveredEvent[] {
  const out: DiscoveredEvent[] = [];
  const seen = new Set<string>();
  const matches = html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const m of matches) {
    if (out.length >= maxItems) break;
    let absUrl = "";
    try {
      absUrl = new URL(m[1], baseUrl).toString();
    } catch {
      continue;
    }
    if (!safeHttpsUrl(absUrl) || !linkPattern.test(absUrl)) continue;
    const text = plain(m[2]).slice(0, 140);
    if (text.length < 5 || /^(read more|view all|register|home|about|contact|login|sign in|next|previous|more)$/i.test(text)) {
      continue;
    }
    if (!/(hack|ideathon|code|makeathon|symposium|innovation|techfest|ctf|sprint|build|ai\b|iot\b|cyber)/i.test(text + " " + absUrl)) {
      continue;
    }
    const key = canonical(absUrl);
    if (seen.has(key)) continue;
    seen.add(key);
    const idSlug = key.replace(/[^a-z0-9]+/gi, "-").slice(0, 60);
    const isTN = isTamilNaduEvent({ name: text, venue: absUrl });
    out.push({
      hack: {
        ...blank,
        id: `${providerId}-${idSlug}`,
        name: text,
        providerId,
        source: absUrl,
        officialUrl: absUrl,
        link: absUrl,
        country: isTN ? "India" : "",
        mode: "Unknown",
        registration: "Unknown",
        themes: inferThemes(text),
        verified: false,
        verificationStatus:
          trustLevel === "partial_publish" ? "PARTIALLY_VERIFIED" : "PENDING_REVIEW",
        discoveredAt: now,
        lastVerifiedAt: now,
      },
      trustLevel,
      providerId,
      sourceUrl: absUrl,
      reason: `${providerId} public HTML listing (verify dates on source page)`,
    });
  }
  return out;
}

async function runHtmlProvider(
  request: DiscoveryRequestFn,
  providerId: DiscoveryProviderId,
  url: string,
  now: string,
  linkPattern: RegExp,
  trustLevel: DiscoveredEvent["trustLevel"] = "pending_review",
): Promise<ProviderBatchResult> {
  try {
    const html = await request(url, {
      method: "GET",
      headers: { Accept: "text/html", "User-Agent": "HackRadar/3.0" },
    });
    const jsonLd = parseJsonLdEvents(html, url, providerId, now);
    const anchors = extractAnchorEvents(html, url, providerId, now, linkPattern, trustLevel, 20);
    const mergedMap = new Map<string, DiscoveredEvent>();
    for (const ev of [...jsonLd, ...anchors]) {
      const k = canonical(ev.sourceUrl);
      if (!mergedMap.has(k)) mergedMap.set(k, ev);
    }
    const events = [...mergedMap.values()];
    return {
      providerId,
      events,
      nextCursor: { page: 1, lastRunAt: now },
      fetchedCount: events.length,
      rejectedCount: 0,
      rejectReasons: {},
    };
  } catch (err) {
    return {
      providerId,
      events: [],
      nextCursor: { page: 1, lastRunAt: now },
      fetchedCount: 0,
      rejectedCount: 0,
      rejectReasons: {},
      error: err instanceof Error ? err.message : `${providerId} fetch failed`,
    };
  }
}

export async function discoverKnowAFest(
  req: DiscoveryRequestFn,
  now: string,
): Promise<ProviderBatchResult> {
  try {
    const body = await req("https://www.knowafest.com/feed.xml", {
      method: "GET",
      headers: { Accept: "application/rss+xml, application/xml, text/xml, text/html", "User-Agent": "HackRadar/3.0" },
    });
    const events: DiscoveredEvent[] = [];
    const seen = new Set<string>();
    const items = body.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
    for (const m of items) {
      const xml = m[1];
      const titleMatch = xml.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
      const linkMatch = xml.match(/<link>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/i);
      const descMatch = xml.match(/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i);
      const title = plain(titleMatch?.[1] || "").slice(0, 140);
      const link = safeHttpsUrl((linkMatch?.[1] || "").trim());
      const desc = plain(descMatch?.[1] || "").slice(0, 500);
      if (!title || !link) continue;
      if (!/(hack|ideathon|code|makeathon|symposium|innovation|techfest|ctf|sprint|pitch|buildathon|robot|iot|ai\b|cyber)/i.test(`${title} ${desc}`)) {
        continue;
      }
      const key = canonical(link);
      if (seen.has(key)) continue;
      seen.add(key);
      const isTN = isTamilNaduEvent({ name: title, venue: desc });
      events.push({
        hack: {
          ...blank,
          id: `knowafest-${key.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}`,
          name: title,
          providerId: "knowafest",
          source: link,
          officialUrl: link,
          link,
          country: "India",
          venue: isTN ? "Tamil Nadu, India" : "",
          mode: "Unknown",
          registration: "Open",
          themes: inferThemes(`${title} ${desc}`),
          verified: false,
          verificationStatus: "PARTIALLY_VERIFIED",
          discoveredAt: now,
          lastVerifiedAt: now,
        },
        trustLevel: "partial_publish",
        providerId: "knowafest",
        sourceUrl: link,
        reason: "KnowAFest public RSS feed (verify exact deadlines on official page)",
      });
    }
    if (events.length > 0) {
      return {
        providerId: "knowafest",
        events,
        nextCursor: { page: 1, lastRunAt: now },
        fetchedCount: events.length,
        rejectedCount: 0,
        rejectReasons: {},
      };
    }
    // Fallback to HTML anchor extraction when feed XML is not returned (e.g. legacy mock tests).
    const anchors = extractAnchorEvents(
      body,
      "https://www.knowafest.com/explore/category/Hackathon",
      "knowafest",
      now,
      /knowafest\.com\/(?:explore\/)?events?\//i,
      "pending_review",
      20,
    );
    return {
      providerId: "knowafest",
      events: anchors,
      nextCursor: { page: 1, lastRunAt: now },
      fetchedCount: anchors.length,
      rejectedCount: 0,
      rejectReasons: {},
    };
  } catch (err) {
    return {
      providerId: "knowafest",
      events: [],
      nextCursor: { page: 1, lastRunAt: now },
      fetchedCount: 0,
      rejectedCount: 0,
      rejectReasons: {},
      error: err instanceof Error ? err.message : "knowafest fetch failed",
    };
  }
}

export const discoverMLH = (req: DiscoveryRequestFn, now: string) =>
  runHtmlProvider(
    req,
    "mlh",
    "https://mlh.io/seasons/2027/events",
    now,
    /^https?:\/\/(?!.*mlh\.io\/seasons)/i,
    "pending_review",
  );

export const discoverTechsnap = (req: DiscoveryRequestFn, now: string) =>
  runHtmlProvider(
    req,
    "techsnap",
    "https://techsnap.in/",
    now,
    /techsnap\.in\//i,
    "pending_review",
  );

export const discoverEventNews = (req: DiscoveryRequestFn, now: string) =>
  runHtmlProvider(
    req,
    "eventnews",
    "https://eventnews.in/",
    now,
    /eventnews\.in\//i,
    "pending_review",
  );

export const discoverHackIndia = (req: DiscoveryRequestFn, now: string) =>
  runHtmlProvider(
    req,
    "hackindia",
    "https://hackindia.xyz/",
    now,
    /(hackindia\.xyz|unstop\.com|devfolio\.co)/i,
    "pending_review",
  );

export const discoverHack2skill = (req: DiscoveryRequestFn, now: string) =>
  runHtmlProvider(
    req,
    "hack2skill",
    "https://hack2skill.com/",
    now,
    /hack2skill\.com\//i,
    "pending_review",
  );

export const discoverReskilll = (req: DiscoveryRequestFn, now: string) =>
  runHtmlProvider(
    req,
    "reskilll",
    "https://reskilll.com/allhacks",
    now,
    /reskilll\.com\/(hack|event)\//i,
    "pending_review",
  );

export const discoverHackQuest = (req: DiscoveryRequestFn, now: string) =>
  runHtmlProvider(
    req,
    "hackquest",
    "https://www.hackquest.io/hackathons",
    now,
    /hackquest\.io\/hackathons\//i,
    "pending_review",
  );

// Dynamic rolling 30/60/90/180-day queries for permitted search API (zero hardcoded years/months).
export function buildDiscoveryQueries(
  nowIso: string,
  scope: "tn" | "india" | "worldwide" = "tn",
): string[] {
  const base = Date.parse(nowIso.slice(0, 10)) || Date.now();
  const months = [...new Set([0, 30, 60, 90, 180].map((d) => {
    const dt = new Date(base + d * 86400000);
    return dt.toLocaleString("en-US", { month: "long", timeZone: "UTC" }) + " " + dt.getUTCFullYear();
  }))];
  const years = [...new Set([0, 90, 180].map((d) => String(new Date(base + d * 86400000).getUTCFullYear())))];
  const yrExpr = years.length > 1 ? `(${years.join(" OR ")})` : years[0];
  const mExpr = `("${months[0].split(" ")[0]}" OR "${months[1]?.split(" ")[0] || months[0].split(" ")[0]}")`;

  if (scope === "tn") {
    return [
      `site:linkedin.com/posts "hackathon" "Tamil Nadu" ${yrExpr}`,
      `site:linkedin.com/posts ("hackathon" OR "ideathon" OR "symposium") ("Chennai" OR "Coimbatore" OR "Madurai" OR "Vellore" OR "Trichy") ${mExpr} ${yrExpr}`,
      `site:linkedin.com/posts ("ASME" OR "IEEE" OR "ACM" OR "GDG") "hackathon" "Tamil Nadu" ${yrExpr}`,
      `(site:ac.in OR site:edu.in) ("hackathon" OR "ideathon" OR "innovation challenge") "Tamil Nadu" ${yrExpr}`,
      `site:instagram.com ("hackathon" OR "ideathon") "Tamil Nadu" "registration" ${yrExpr}`,
    ];
  }
  if (scope === "india") {
    return [
      `site:linkedin.com/posts "hackathon" "India" "registration" ${yrExpr}`,
      `site:reddit.com/r/hackathons OR site:x.com "hackathon" "India" ${yrExpr}`,
      `(site:ac.in OR site:edu.in) ("hackathon" OR "cybersecurity" OR "IoT" OR "robotics") "India" ${yrExpr}`,
    ];
  }
  return [
    `"hackathon" ("AI" OR "cybersecurity" OR "hardware" OR "robotics") "registration open" ${yrExpr}`,
    `site:linkedin.com/posts "global hackathon" "registration" ${yrExpr}`,
  ];
}

// Optional permitted Brave Search API integration (never throws if key is absent).
export async function discoverBraveSearch(
  apiKey: string | undefined,
  request: DiscoveryRequestFn,
  now: string,
  scope: "tn" | "india" | "worldwide" = "tn",
): Promise<ProviderBatchResult> {
  if (!apiKey || !apiKey.trim()) {
    return {
      providerId: "brave_search",
      events: [],
      nextCursor: { page: 1, lastRunAt: now },
      fetchedCount: 0,
      rejectedCount: 0,
      rejectReasons: { api_key_not_configured: 1 },
    };
  }
  const queries = buildDiscoveryQueries(now, scope).slice(0, 2);
  const events: DiscoveredEvent[] = [];
  const seen = new Set<string>();
  let fetchedCount = 0;
  let error: string | undefined;

  for (const q of queries) {
    try {
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=10`;
      const body = await request(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": apiKey.trim(),
        },
      });
      const json = JSON.parse(body) as {
        web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
      };
      const rows = json?.web?.results || [];
      fetchedCount += rows.length;
      for (const r of rows) {
        const link = safeHttpsUrl(r.url);
        const title = plain(r.title || "").slice(0, 140);
        if (!link || title.length < 5) continue;
        const key = canonical(link);
        if (seen.has(key)) continue;
        seen.add(key);
        const isSocial = /linkedin\.com|instagram\.com|facebook\.com|x\.com|twitter\.com|reddit\.com/i.test(link);
        events.push({
          hack: {
            ...blank,
            id: `search-${key.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}`,
            name: title,
            providerId: "brave_search",
            source: link,
            officialUrl: isSocial ? "" : link,
            link,
            country: scope === "worldwide" ? "" : "India",
            mode: "Unknown",
            registration: "Unknown",
            themes: inferThemes(`${title} ${r.description || ""}`),
            verified: false,
            verificationStatus: "PENDING_REVIEW",
            discoveredAt: now,
            lastVerifiedAt: now,
          },
          // NEVER auto-publish social media or search-engine results without official verification.
          trustLevel: "pending_review",
          providerId: "brave_search",
          sourceUrl: link,
          reason: isSocial
            ? "Social media announcement — verify official registration page before publishing"
            : "Indexed web result — pending official verification",
        });
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "Brave Search request failed";
    }
  }

  return {
    providerId: "brave_search",
    events,
    nextCursor: { page: 1, lastRunAt: now },
    fetchedCount,
    rejectedCount: 0,
    rejectReasons: {},
    error,
  };
}

// Strict SSRF-safe validation for manually submitted event URLs or social posts.
export function validateSubmittedUrl(raw: string):
  | { ok: true; url: string; canonicalUrl: string; sourceType: SubmittedOpportunity["sourceType"] }
  | { ok: false; error: string } {
  const trimmed = (raw || "").trim();
  if (!trimmed || trimmed.length > 1000) {
    return { ok: false, error: "Enter a valid URL (max 1000 characters)." };
  }
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid URL format." };
  }
  if (!["http:", "https:"].includes(u.protocol)) {
    return { ok: false, error: "Only http:// and https:// URLs are allowed." };
  }
  if (u.username || u.password) {
    return { ok: false, error: "URLs with embedded credentials are not allowed." };
  }
  if (u.port && !["80", "443"].includes(u.port)) {
    return { ok: false, error: "Non-standard ports are not allowed." };
  }
  const host = u.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::1" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^0\./.test(host) ||
    /^\[.*\]$/.test(host)
  ) {
    return { ok: false, error: "Private or local network URLs are not allowed." };
  }
  const isSocial = /(linkedin\.com|instagram\.com|facebook\.com|x\.com|twitter\.com|reddit\.com|t\.me)$/i.test(
    host.replace(/^www\./, ""),
  );
  const isPlatform = /(unstop\.com|devfolio\.co|devpost\.com|hackerearth\.com|hack2skill\.com|reskilll\.com|hackquest\.io|mlh\.io|knowafest\.com|hackindia\.xyz)$/i.test(
    host.replace(/^www\./, ""),
  );
  const sourceType: SubmittedOpportunity["sourceType"] = isSocial
    ? "social_post"
    : isPlatform
      ? "platform_listing"
      : "official_page";
  return {
    ok: true,
    url: u.toString(),
    canonicalUrl: canonical(u.toString()),
    sourceType,
  };
}

export function isDuplicateSubmission(
  canonicalUrl: string,
  events: Hack[],
  pending: Hack[],
  submissions: SubmittedOpportunity[],
): boolean {
  if (events.some((e) => canonical(e.link) === canonicalUrl || (e.officialUrl && canonical(e.officialUrl) === canonicalUrl))) {
    return true;
  }
  if (pending.some((e) => canonical(e.link) === canonicalUrl)) {
    return true;
  }
  return submissions.some((s) => s.canonicalUrl === canonicalUrl && s.status !== "REJECTED");
}

export function summarizeProviderHealth(
  sources: Record<string, { failedCount: number; successfulCount: number; deferredCount: number; newEventCount: number; lastAttemptAt: string; lastSuccessAt?: string; lastFailureReason?: string }> | undefined,
  cursors: Record<string, ProviderCursor> | undefined,
  hasBraveKey: boolean,
) {
  return PROVIDER_REGISTRY.map((meta) => {
    const src = sources?.[`${meta.id}:discovery`] || sources?.[`${meta.id}:verify`];
    const cursor = cursors?.[meta.id];
    const availability: ProviderAvailability =
      meta.id === "brave_search" && hasBraveKey ? "WORKING" : meta.availability;
    return {
      ...meta,
      availability,
      cursorPage: cursor?.page || 0,
      lastAttemptAt: src?.lastAttemptAt || "",
      lastSuccessAt: src?.lastSuccessAt || "",
      newEventCount: src?.newEventCount || 0,
      failedCount: src?.failedCount || 0,
      deferredCount: src?.deferredCount || 0,
      lastFailureReason: src?.lastFailureReason || "",
    };
  });
}

export { normalize };
