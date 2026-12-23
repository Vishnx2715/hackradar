import { blank, initial, schema, duplicate, cities } from "./data.js";
import type { Board, Hack } from "./data.js";
import { confirmed, canonical } from "./data.js";
import international from "./confirmed.json" with {type:"json"};

const dev = (name: string) => "https://" + name + ".devfolio.co/overview";
const unstop = (path: string) => "https://unstop.com/hackathons/" + path;
const post = (name: string) => "https://" + name + ".devpost.com/";

const worldwide = "Global";
const open: Hack = {
  ...blank,
  registration: "Open",
  verified: true,
  country: "India",
  mode: "Offline",
};
const online: Hack = {
  ...open,
  mode: "Online",
  country: worldwide,
  venue: "Virtual",
};
const india: Hack = { ...online, country: "India", fees: "Free" };
const additions: Hack[] = [
  {
    ...india,
    id: "chai",
    name: "ChaiAndCode",
    themes: ["AI", "Software Development"],
    start: "2027-01-09",
    end: "2027-01-19",
    deadline: "2027-01-08",
    time: "13:00",
    eligibility:
      "Students, developers, designers and tech enthusiasts across India",
    team: "1–6",
    prizes: "₹30,000 prize pool",
    link: unstop("chaiandcode-hackathon-hackwithpune-1849847"),
    notes:
      "Three online rounds. Build with agentic AI or full-stack development.",
  },
  {
    ...india,
    id: "asia",
    name: "Asia Hackathon 2027",
    themes: ["AI", "Open Innovation"],
    start: "2027-01-03",
    opens: "2026-12-13",
    deadline: "2027-01-03",
    time: "00:00",
    eligibility: "Open to all",
    team: "Solo",
    prizes: "₹5,000 / ₹3,500 / ₹2,000 cash plus sponsor rewards",
    link: unstop("asia-hackathon-2027-devharbour-1859609"),
    notes:
      "National online event by DevHarbour. Register by 2 January to avoid the midnight cutoff.",
  },
  {
    ...open,
    id: "innerve",
    name: "Innerve 11.0",
    themes: ["Open Innovation", "Software Development"],
    city: "Pune",
    venue: "Army Institute of Technology",
    start: "2027-01-29",
    end: "2027-01-30",
    opens: "2026-11-07",
    deadline: "2026-12-30",
    time: "23:59",
    team: "2–4",
    fees: "Free",
    prizes: "₹12 lakh+ in prizes",
    link: dev("innerve-11"),
  },
  {
    ...open,
    id: "goa",
    name: "Goa Buildathon ’27",
    themes: ["Open Innovation"],
    city: "",
    venue: "Goa",
    start: "2027-01-16",
    end: "2027-01-17",
    opens: "2026-10-29",
    deadline: "2026-12-31",
    time: "23:59",
    team: "2–4",
    prizes: "₹10 lakh+ in prizes",
    link: dev("goa-buildathon"),
  },
  {
    ...open,
    id: "hamirpur",
    name: "HACK 6.0",
    themes: ["Open Innovation"],
    city: "Hamirpur",
    venue: "NIT Hamirpur",
    start: "2027-01-22",
    end: "2027-01-24",
    opens: "2026-10-22",
    deadline: "2027-01-03",
    time: "23:59",
    team: "2–4",
    fees: "Free",
    link: dev("hack-1736"),
  },
  {
    ...open,
    id: "techacks",
    name: "TecHacks 5.0",
    themes: ["AI", "IoT", "Cybersecurity"],
    city: "Rajpura",
    venue: "Chitkara University, Punjab",
    start: "2027-01-15",
    end: "2027-01-16",
    deadline: "2026-12-31",
    time: "23:59",
    opens: "2026-11-08",
    team: "2–4",
    fees: "Free",
    prizes: "₹6 lakh worth of prizes",
    eligibility: "Students and professionals aged 18+",
    link: dev("techacks05"),
  },
  {
    ...open,
    id: "vidisha",
    name: "DevNexus Vidisha",
    themes: ["Open Innovation"],
    city: "Vidisha",
    start: "2027-01-24",
    opens: "2026-12-15",
    deadline: "2027-01-15",
    time: "23:59",
    team: "1–4",
    eligibility: "Aimed at university students",
    link: dev("devnexus-3"),
  },
  {
    ...open,
    id: "texus",
    name: "Hackverse ’27 · Texus",
    themes: ["AI", "Software Development"],
    city: "Chennai",
    venue: "SRM IST Ramapuram",
    start: "2027-01-31",
    end: "2027-02-01",
    opens: "2026-11-25",
    deadline: "2027-01-25",
    time: "00:00",
    team: "2–4",
    eligibility: "Undergraduate and postgraduate students",
    link: dev("texus27"),
  },
  {
    ...open,
    id: "hft",
    name: "Hack For Tomorrow 2026",
    themes: ["AI"],
    city: "Kochi",
    venue: "Government Model Engineering College",
    start: "2027-01-02",
    end: "2027-01-03",
    opens: "2026-10-12",
    deadline: "2026-12-05",
    registration: "Closed",
    team: "2–4",
    link: dev("hft2026"),
  },
  {
    ...online,
    id: "twilio",
    name: "Twilio Voice AI Hackathon",
    themes: ["AI", "Software Development"],
    start: "2026-12-01",
    end: "2027-01-25",
    deadline: "2027-01-26",
    time: "06:30",
    submission: "2027-01-26",
    submissionTime: "06:30",
    eligibility:
      "Legal adults, teams and organizations subject to the official country and eligibility rules",
    link: post("twilio"),
    notes:
      "Original registration and submission cutoff is 25 January, 5 pm Pacific time. A Twilio account is required.",
  },
  {
    ...online,
    id: "agentic",
    name: "Open Agentic Web Challenge",
    themes: ["AI", "Software Development"],
    start: "2026-11-11",
    end: "2027-01-11",
    submission: "2027-01-11",
    submissionTime: "21:30",
    prizes: "US$10,000 cash",
    eligibility: "Legal adults, subject to country restrictions",
    link: post("cognizant-agenticweb"),
  },
  {
    ...online,
    id: "sunny",
    name: "SunnyHacks Jan 2027",
    themes: ["Software Development"],
    start: "2027-01-25",
    end: "2027-01-31",
    submission: "2027-02-01",
    submissionTime: "13:15",
    fees: "Free",
    team: "1–4",
    eligibility:
      "Students age 13+ worldwide, subject to the Devpost exclusions",
    link: post("sunnyhacks-jan-2027"),
  },
  {
    ...online,
    id: "forge",
    name: "ForgeHacks December",
    themes: ["AI"],
    start: "2026-12-19",
    end: "2026-12-27",
    submission: "2026-12-27",
    submissionTime: "22:30",
    team: "1–4",
    fees: "Free",
    eligibility:
      "Current students 13+ worldwide, subject to the rules. Minors need guardian permission.",
    link: post("forgehacks-december-2026"),
  },
  {
    ...online,
    id: "united",
    name: "United Hacks V8",
    themes: ["Open Innovation"],
    start: "2027-01-08",
    end: "2027-01-10",
    submission: "2027-01-10",
    submissionTime: "22:30",
    eligibility: "Students age 13+",
    prizes: "US$18,700 listed on Devpost",
    link: post("unitedhacksv8"),
  },
  {
    ...open,
    id: "devweek",
    name: "DeveloperWeek 2027",
    mode: "Hybrid",
    country: "United States",
    city: "Santa Clara",
    venue: "Santa Clara Convention Center and online",
    themes: ["Software Development"],
    start: "2027-01-25",
    end: "2027-02-11",
    prizes: "US$11,000 cash",
    eligibility: "Legal adults, subject to the listed country exclusions",
    link: post("developerweek-2027-hackathon"),
    notes:
      "Register on both Devpost and Eventbrite through the instructions on the event page.",
  },
  {
    ...open,
    id: "ticket",
    name: "Ticket to Hack 2027",
    country: "United States",
    city: "Charlottesville",
    venue: "Rice Hall, University of Virginia",
    themes: ["Game Development"],
    start: "2027-02-20",
    end: "2027-02-21",
    eligibility: "College students aged 18+",
    fees: "Free",
    link: post("ticket-to-hack"),
  },
  {
    ...open,
    id: "bridge",
    name: "Hackbridge AI Hackathon",
    country: "United Kingdom",
    city: "Cambridge",
    themes: ["AI"],
    start: "2027-01-23",
    end: "2027-01-24",
    eligibility: "University students, subject to acceptance",
    team: "1–4",
    fees: "Free",
    link: "https://luma.com/nywthv75",
    source: "https://www.maths.ox.ac.uk/node/86547",
    notes: "Individual applicants can find teammates through the organizer.",
  },
  {
    ...open,
    id: "impact",
    name: "ImpactHack 2027",
    country: "United Kingdom",
    city: "Bristol",
    otherCountries: "India",
    venue: "Two in-person hubs in Bristol and Mumbai, India",
    themes: ["Open Innovation"],
    start: "2027-02-13",
    end: "2027-02-14",
    registration: "Upcoming",
    opens: "2027-01-11",
    fees: "Free",
    eligibility: "Students and recent graduates aged 18+ from any country",
    link: "https://impact-hack.com/",
    notes:
      "Pre-registration available before tickets open. Choose the Bristol or Mumbai venue.",
  },
  {
    ...online,
    id: "aicd",
    name: "AICD Global Hackathon",
    themes: ["AI", "Software Development"],
    otherCountries:
      "India, Tunisia, South Africa, Morocco, Nigeria, United Arab Emirates, Saudi Arabia, Singapore, South Korea, China, Philippines, Japan, France, Belgium, Switzerland, Germany, Italy, United Kingdom, North Macedonia, Canada, United States, Brazil, Australia, New Zealand",
    start: "2027-01-16",
    end: "2027-04-24",
    opens: "2026-12-01",
    deadline: "2027-01-06",
    time: "04:29",
    fees: "Free",
    team: "2–5",
    eligibility:
      "Students and professionals. Choose the country where most members live.",
    link: "https://www.aicommunitydays.ai/hackathon",
    notes:
      "Applications close 5 January at 23:59 Paris time. Select India for the India round. Other countries can use the open continental rounds.",
  },
  {
    ...online,
    id: "prompt",
    name: "Beyond the Prompt 2027",
    themes: ["AI", "Automation"],
    country: "Australia",
    start: "2027-01-23",
    end: "2027-01-25",
    deadline: "2027-01-20",
    time: "17:30",
    team: "1–4",
    fees: "Free",
    eligibility:
      "18+ worldwide. Prize teams require an eligible Australian resident. International teams without one can join the showcase.",
    link: "https://www.fundexglobal.vc/hackathon/register",
    source: "https://www.fundexglobal.vc/hackathon/rules",
    notes: "Each member registers individually. Team matching is available.",
  },
  ...international.map((e) =>
    schema.shape.events.element.parse({ ...blank, ...e }),
  ),
];
export const starters = [...initial.events, ...additions].map((e) => ({
  ...e,
  checked: "2026-12-18",
}));
export function initialCatalog(): Board {
  return upgrade(structuredClone(initial));
}

// Safely repair legacy incomplete workspaces (such as 6-event snapshots)
// by adding missing eligible starters while NEVER resurrecting muted/removed events
// or overwriting existing edits/personal fields.
export function repairCatalog(
  board: Board,
  muted: string[] = board.muted,
): Board {
  // board.muted normally stores already-canonicalized strings (no scheme),
  // so normalize full URLs with canonical() and keep schemeless entries as-is.
  const mutedSet = new Set(
    muted
      .map((m) => (m.includes("://") ? canonical(m) : m.trim().toLowerCase()))
      .filter(Boolean),
  );
  const events = board.events.slice();
  const authoritative = initialCatalog().events;
  let changed = false;
  for (const starter of authoritative) {
    const link = canonical(starter.link);
    if (link && mutedSet.has(link)) continue;
    const exists = events.some(
      (e) =>
        e.id === starter.id ||
        (e.link && link && canonical(e.link) === link) ||
        duplicate(events, starter),
    );
    if (!exists) {
      events.push({ ...starter });
      changed = true;
    }
  }
  return changed ? { ...board, events, catalog: 3 } : board;
}

export function mergeFeed(board: Board, incoming: Hack[]): Board {
  const events = board.events.slice();
  for (const e of incoming) {
    if (!confirmed(e) || board.muted.includes(canonical(e.link))) continue;
    const i = events.findIndex((x) => canonical(x.link) === canonical(e.link));
    if (i === -1) {
      if (!events.some((x) => x.id === e.id) && !duplicate(events, e))
        events.unshift(e);
      continue;
    }
    const old = events[i];
    if ((old.refreshed || "") >= (e.refreshed || "") && old.checked) continue;
    if (old.personal && !e.refreshed) continue;
    const next = {
      ...e,
      id: old.id,
      saved: old.saved,
      category: old.category,
      notes: old.notes,
      reviewed: old.reviewed,
    };
    if (!duplicate(events, next)) events[i] = next;
  }
  return { ...board, events };
}
// Only remove untouched members supplied by the earlier starter. Project rosters are independent.
function wasExample(m: Board["members"][number]) {
  const h = JSON.stringify([m.id, m.name, m.role, m.email, m.college])
    .split("")
    .reduce(
      (n, x) => Math.imul(n ^ x.charCodeAt(0), 16777619) >>> 0,
      2166136261,
    );
  return [1468968380, 3769978843, 119853057, 115391955, 2671603700].includes(h);
}
export function upgrade(input: unknown): Board {
  const b = schema.parse(input);
  if (b.catalog === 3) return b;
  b.members = b.members.filter((m) => !wasExample(m));
  const added = additions.filter(
    (x) =>
      b.catalog !== 2 || x.id.startsWith("devpost-") || x.id.startsWith("mlh-"),
  );
  b.events = b.events.map((e) => {
    const base = starters.find((x) => x.id === e.id);
    if (base && canonical(e.link) === canonical(base.link) && e.verified)
      return {
        ...e,
        checked: base.checked,
        mode: e.mode === "Unknown" ? base.mode : e.mode,
        country: e.country || base.country,
      };
    return {
      ...e,
      personal: true,
      country: e.country || (cities.includes(e.city) ? "India" : ""),
    };
  });
  for (const e of added) {
    const base = starters.find((x) => x.id === e.id)!;
    const found = b.events.find(
      (x) => x.id === e.id || canonical(x.link) === canonical(e.link),
    );
    if (!found && !duplicate(b.events, e)) b.events.push(base);
    else if (
      found &&
      !found.verified &&
      (canonical(found.link) === canonical(e.link) ||
        (e.id === "mlh-21" && found.link === e.source))
    )
      Object.assign(found, base, {
        id: found.id,
        saved: found.saved,
        category: found.category,
        personal: false,
        notes: /^(Devpost listing\.|Listed in the MLH)/.test(found.notes)
          ? base.notes
          : found.notes,
      });
  }
  b.events = b.events.filter(
    (e) =>
      confirmed(e) ||
      e.saved ||
      e.category ||
      b.projects.some((p) => p.eventId === e.id) ||
      !/^(mlh-\d+|devengers|hackonline|vision|hackroll|harbour)$/.test(e.id),
  );
  for (const e of starters)
    if (
      !b.events.some(
        (x) => x.id === e.id || canonical(x.link) === canonical(e.link),
      )
    )
      b.muted.push(canonical(e.link));
  b.catalog = 3;
  return b;
}
