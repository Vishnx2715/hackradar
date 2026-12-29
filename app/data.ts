import { z } from "zod";
const s = z.string().max(1000),
  name = z.string().trim().min(1).max(140),
  date = z.string().date().or(z.literal("")),
  long = z.string().max(20000),
  optUrl = z
    .string()
    .trim()
    .max(1000)
    .refine(
      (v) => !v || /^https?:\/\/\S+$/i.test(v),
      "Use a valid http:// or https:// URL.",
    )
    .default("");
const event = z.object({
  id: name,
  name,
  themes: z.array(name),
  city: s,
  country: s.default(""),
  otherCountries: s.default(""),
  mode: z.enum(["Unknown", "Online", "Offline", "Hybrid"]).default("Unknown"),
  category: s.default(""),
  submission: date.default(""),
  submissionTime: z
    .string()
    .regex(/^(?:([01]\d|2[0-3]):[0-5]\d)?$/)
    .default(""),
  source: z
    .string()
    .url()
    .regex(/^https?:\/\//i)
    .or(z.literal(""))
    .default(""),
  venue: s,
  start: date,
  end: date,
  eligibility: s,
  deadline: date,
  time: z.string().regex(/^(?:([01]\d|2[0-3]):[0-5]\d)?$/),
  opens: date,
  openingTime: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  registration: z.enum(["Open", "Upcoming", "Closed", "Unknown"]),
  link: z
    .string()
    .url()
    .regex(/^https?:\/\//i)
    .or(z.literal("")),
  team: s,
  fees: s,
  prizes: s,
  verified: z.boolean(),
  reviewed: z.string().max(40).optional(),
  checked: date.optional(),
  personal: z.boolean().optional(),
  refreshed: z.string().max(40).optional(),
  windowOnly: z.boolean().optional(),
  saved: z.boolean(),
  notes: long,
  // Phase P2 identity & discovery metadata (all optional for full backward compatibility).
  organizer: s.optional(),
  providerId: s.optional(),
  sourceListingId: s.optional(),
  edition: s.optional(),
  officialUrl: z
    .string()
    .trim()
    .max(1000)
    .refine(
      (v) => !v || /^https?:\/\/\S+$/i.test(v),
      "Use a valid http:// or https:// URL.",
    )
    .optional(),
  discoveredAt: z.string().max(40).optional(),
  lastVerifiedAt: z.string().max(40).optional(),
  verificationStatus: z
    .enum([
      "VERIFIED",
      "PARTIALLY_VERIFIED",
      "PENDING_REVIEW",
      "CONFLICTING",
      "EXPIRED",
      "CANCELLED",
    ])
    .optional(),
});
export const availabilities = [
  "Available",
  "Busy with exams",
  "Already participating",
  "Available for online events only",
  "Unavailable",
] as const;
const availabilitySchema = z.enum(availabilities).optional();
const member = z.object({
  id: name,
  name,
  role: s,
  email: s,
  college: s,
  availability: availabilitySchema,
  skills: s.optional(),
});
const task = z.object({
  id: name,
  name,
  owner: s,
  due: date,
  done: z.boolean(),
});
const project = z.object({
  eventId: name,
  title: s,
  idea: long,
  status: name,
  due: date,
  notes: long,
  leaderId: s.optional(),
  leaderName: s.optional(),
  members: z.array(member),
  tasks: z.array(task),
});
const personalMetaEntry = z.object({
  saved: z.boolean().optional(),
  category: s.optional(),
  notes: long.optional(),
});
export const schema = z.object({
  events: z.array(event),
  catalog: z.number().optional(),
  profile: z
    .object({
      name: s.default(""),
      email: s.default(""),
      team: s.default(""),
      college: s.default(""),
      role: s.default(""),
      phone: s.default(""),
      location: s.default(""),
      bio: z.string().max(4000).default(""),
      skills: s.default(""),
      education: s.default(""),
      experience: z.string().max(4000).default(""),
      github: optUrl,
      linkedin: optUrl,
      portfolio: optUrl,
      resumeUrl: optUrl,
      availability: availabilitySchema.optional(),
    })
    .prefault({}),
  muted: z.array(z.string().max(2048)).default([]),
  personalMeta: z.record(name, personalMetaEntry).optional(),
  projects: z.array(project),
  members: z.array(member),
});
export type Board = z.infer<typeof schema>;
export type Hack = z.infer<typeof event>;
export type Project = z.infer<typeof project>;
export type Member = z.infer<typeof member>;
export const cities = [
  "Coimbatore",
  "Chennai",
  "Vellore",
  "Erode",
  "Salem",
  "Tiruppur",
  "Trichy",
  "Madurai",
];
export const themes = [
  "AI",
  "Software Development",
  "IoT",
  "Hardware",
  "Web3",
  "Cybersecurity",
  "Open Innovation",
];
export const blank: Hack = {
  id: "",
  name: "",
  city: "",
  country: "",
  otherCountries: "",
  mode: "Unknown",
  category: "",
  submission: "",
  submissionTime: "",
  source: "",
  venue: "",
  start: "",
  end: "",
  eligibility: "",
  time: "",
  opens: "",
  deadline: "",
  link: "",
  team: "",
  fees: "",
  prizes: "",
  registration: "Unknown",
  themes: [],
  verified: false,
  saved: false,
  notes: "",
};
const open: Hack = {
  ...blank,
  registration: "Open",
  country: "India",
  mode: "Offline",
  verified: true,
  fees: "Free",
};
const unstop = "https://unstop.com/hackathons/";
const students = "Undergraduate and postgraduate students";
export const initial: Board = {
  members: [],
  muted: [],
  profile: {
    name: "",
    team: "",
    college: "",
    email: "",
    role: "",
    phone: "",
    location: "",
    bio: "",
    skills: "",
    education: "",
    experience: "",
    github: "",
    linkedin: "",
    portfolio: "",
    resumeUrl: "",
  },
  events: [
    {
      ...open,
      id: "sprint",
      mode: "Hybrid",
      name: "HackSprint 3.0",
      themes: ["AI", "Software Development"],
      city: "Coimbatore",
      venue: "Karpagam Academy of Higher Education",
      start: "2027-02-05",
      end: "2027-02-06",
      eligibility: students + " across disciplines",
      opens: "2026-11-08",
      deadline: "2026-12-28",
      time: "23:59",
      link: "https://hacksprint-3.devfolio.co/overview",
      team: "2–5",
      prizes: "₹1,00,000 in prizes and rewards",
      notes:
        "Online idea presentation followed by a 36-hour final at KAHE. The organizer directs submissions to Devfolio.",
    },
    {
      ...open,
      id: "defy",
      mode: "Hybrid",
      name: "DeFy ’27",
      city: "Chennai",
      venue: "Kasturba Auditorium, VIT Chennai",
      themes: ["Web3", "Software Development"],
      start: "2027-01-09",
      end: "2027-01-10",
      deadline: "2026-12-24",
      time: "23:59",
      eligibility: students + " across disciplines",
      team: "4–6",
      prizes: "₹20 lakh+ including sponsor credits",
      link:
        unstop + "defy27-vellore-institute-of-technology-vit-chennai-1806122",
      notes:
        "Submit the first-round answers and complete the individual participant check-in linked on Unstop. Tracks include DeFi, Public Goods and Open Innovation.",
    },
    {
      ...open,
      id: "make",
      name: "Makeathon 2027",
      city: "Vellore",
      venue: "Anna Auditorium, VIT Vellore",
      themes: ["Hardware", "Software Development"],
      start: "2027-01-19",
      end: "2027-01-20",
      deadline: "2026-12-27",
      eligibility: students + " and research scholars",
      team: "3–5",
      fees: "₹500 per external student, free for VIT students",
      prizes: "₹1,00,000 prize pool",
      link: "https://www.makeathon.in/",
      notes:
        "Hardware and software hackathon. An assembled system is required.",
    },
    {
      ...open,
      id: "agent",
      name: "AI-Agentathon",
      city: "Coimbatore",
      venue: "Sri Eshwar College of Engineering",
      themes: ["AI", "Software Development"],
      start: "2027-01-28",
      end: "2027-01-28",
      deadline: "2027-01-18",
      time: "12:00",
      eligibility: students,
      team: "3–5",
      fees: "₹400 one-day pass",
      prizes: "₹20,000 / ₹10,000 / ₹5,000",
      link:
        unstop +
        "ai-agentathon-thiran-2027-sri-eshwar-college-of-engineering-sece-1855669",
      notes:
        "Part of Thiran 2027. Follow the registration page for problem submission and pass booking.",
    },
    {
      ...open,
      id: "celerate",
      name: "HackCelerate ’27",
      city: "Chennai",
      venue: "SRM IST, Ramapuram",
      themes: ["IoT", "Web3", "Open Innovation"],
      start: "2027-01-29",
      end: "2027-01-30",
      opens: "2026-12-01",
      deadline: "2027-01-28",
      time: "00:00",
      eligibility:
        "Students, graduates, PhD candidates and working professionals",
      team: "2–4",
      prizes: "Over ₹1,00,000",
      link: "https://hackcelerate27.devfolio.co/overview",
      notes:
        "The Devfolio cutoff is midnight at the start of 28 January. Submit by 27 January.",
    },
    {
      ...open,
      id: "nexus",
      name: "HackNexus ’27",
      city: "Coimbatore",
      venue: "KPR Institute of Engineering and Technology",
      themes: ["AI", "Cybersecurity", "Open Innovation"],
      start: "2027-02-05",
      end: "2027-02-06",
      deadline: "2027-01-27",
      time: "00:00",
      eligibility: "Undergraduate engineering students",
      team: "2–4",
      fees: "₹599 per person",
      prizes: "₹20,000+ prize pool and an internship opportunity",
      link:
        unstop +
        "hacknexus27-kpr-institution-of-engineering-and-technology-1825823",
      notes:
        "The listed cutoff is midnight at the start of 27 January. Submit by 26 January.",
    },
  ],
  projects: [],
};
export function normalize(t: string) {
  return t
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");
}
export function canonical(link: string) {
  if (!link) return "";
  try {
    const u = new URL(link);
    for (const key of [...u.searchParams.keys()])
      if (/^(utm_|ref_|ref$|fbclid|gclid)/i.test(key))
        u.searchParams.delete(key);
    u.searchParams.sort();
    return (
      u.hostname.toLowerCase().replace(/^www\./, "") +
      u.pathname.replace(/\/(overview|amp)\/?$|\/$/i, "") +
      u.search
    );
  } catch {
    return "";
  }
}
// Index names by edition, and compare normalized URLs without tracking parameters.
export function hasDuplicate(events: Hack[]) {
  const names = new Map<string, Set<string>>(),
    links = new Set<string>();
  for (const e of events) {
    const n = normalize(e.name),
      yr = e.start.slice(0, 4),
      link = canonical(e.link);
    const years = names.get(n);
    if (years && (!yr || years.has("") || years.has(yr))) return true;
    if (link && links.has(link)) return true;
    names.set(n, (years || new Set<string>()).add(yr));
    if (link) links.add(link);
  }
  return false;
}
export function duplicate(list: Hack[], e: Hack) {
  const key = normalize(e.name),
    link = canonical(e.link);
  return list.find(
    (x) =>
      x.id !== e.id &&
      ((normalize(x.name) === key &&
        (!x.start ||
          !e.start ||
          x.start.slice(0, 4) === e.start.slice(0, 4))) ||
        (link && canonical(x.link) === link)),
  );
}
export function nowIST() {
  return new Date(Date.now() + 19800000).toISOString().slice(0, 16);
}
export function hostCountries(e: Hack) {
  return [
    ...new Set(
      [e.country, ...e.otherCountries.split(",")]
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
}
// All 38 districts of Tamil Nadu plus common city/campus aliases.
export const TAMIL_NADU_DISTRICTS = [
  "ariyalur",
  "chengalpattu",
  "chennai",
  "coimbatore",
  "cuddalore",
  "dharmapuri",
  "dindigul",
  "erode",
  "kallakurichi",
  "kancheepuram",
  "kanchipuram",
  "kanniyakumari",
  "kanyakumari",
  "karur",
  "krishnagiri",
  "madurai",
  "mayiladuthurai",
  "nagapattinam",
  "namakkal",
  "nilgiris",
  "perambalur",
  "pudukkottai",
  "ramanathapuram",
  "ranipet",
  "salem",
  "sivaganga",
  "tenkasi",
  "thanjavur",
  "theni",
  "thoothukudi",
  "tiruchirappalli",
  "tirunelveli",
  "tirupattur",
  "tiruppur",
  "tiruvallur",
  "tiruvannamalai",
  "tiruvarur",
  "vellore",
  "viluppuram",
  "villupuram",
  "virudhunagar",
] as const;

const TN_PATTERNS = new RegExp(
  "\\b(?:" +
    [
      "tamil\\s*nadu",
      ...TAMIL_NADU_DISTRICTS,
      "trichy",
      "tuticorin",
      "nagercoil",
      "hosur",
      "sivakasi",
      "kumbakonam",
      "pollachi",
      "ambattur",
      "avadi",
      "kattankulathur",
      "srivilliputhur",
      "perundurai",
      "ooty",
      "kovai",
      "nellai",
      "tanjore",
      "tambaram",
      "kelambakkam",
      "guindy",
      "sholinganallur",
      "potheri",
      "ramapuram",
      "karunya",
      "psg\\s*(?:college|tech|institute)",
      "psgtech",
      "vit\\s*(?:chennai|vellore|univ\\w*\\s+vellore)",
      "srm\\s*(?:ist|ramapuram|kattankulathur|chennai|vadapalani|trichy|tiruchirappalli)",
      "ssn\\s*(?:college|chennai)",
      "sathyabama",
      "kpriet",
      "simats",
      "saveetha",
      "panimalar",
      "muthayammal",
      "easwari",
      "iit\\s*madras",
      "anna\\s*university",
      "nit\\s*(?:trichy|tiruchirappalli)",
      "sastra\\s*university",
      "thiagarajar",
      "kumaraguru",
      "bannari\\s*amman",
      "kongu\\s*engineering",
      "karpagam",
    ].join("|") +
    ")\\b",
  "i",
);

// Explicit non-Tamil-Nadu Indian states and major cities (prevents cross-campus / substring false positives like "VIT Bhopal" or "SRM AP").
const NON_TN_PATTERNS = new RegExp(
  "\\b(?:" +
    [
      "andhra\\s*pradesh",
      "arunachal\\s*pradesh",
      "assam",
      "bihar",
      "chhattisgarh",
      "goa",
      "gujarat",
      "haryana",
      "himachal\\s*pradesh",
      "jharkhand",
      "karnataka",
      "kerala",
      "madhya\\s*pradesh",
      "maharashtra",
      "manipur",
      "meghalaya",
      "mizoram",
      "nagaland",
      "odisha",
      "orissa",
      "punjab",
      "rajasthan",
      "sikkim",
      "telangana",
      "tripura",
      "uttar\\s*pradesh",
      "uttarakhand",
      "west\\s*bengal",
      "delhi",
      "new\\s*delhi",
      "noida",
      "greater\\s*noida",
      "ghaziabad",
      "gurgaon",
      "gurugram",
      "faridabad",
      "chandigarh",
      "puducherry",
      "pondicherry",
      "jammu",
      "srinagar",
      "bhopal",
      "indore",
      "gwalior",
      "jabalpur",
      "mumbai",
      "pune",
      "nagpur",
      "nashik",
      "thane",
      "bengaluru",
      "bangalore",
      "mysuru",
      "mysore",
      "mangaluru",
      "mangalore",
      "hubballi",
      "hyderabad",
      "secunderabad",
      "warangal",
      "visakhapatnam",
      "vizag",
      "vijayawada",
      "amaravati",
      "guntur",
      "tirupati",
      "kochi",
      "cochin",
      "ernakulam",
      "trivandrum",
      "thiruvananthapuram",
      "kozhikode",
      "thrissur",
      "irinjalakuda",
      "palakkad",
      "kolkata",
      "howrah",
      "jaipur",
      "jodhpur",
      "udaipur",
      "kota",
      "ahmedabad",
      "surat",
      "vadodara",
      "rajkot",
      "gandhinagar",
      "lucknow",
      "kanpur",
      "varanasi",
      "prayagraj",
      "agra",
      "patna",
      "ranchi",
      "bhubaneswar",
      "cuttack",
      "dehradun",
      "roorkee",
      "amritsar",
      "ludhiana",
      "jalandhar",
      "patiala",
      "raipur",
      "guwahati",
      "shimla",
      "hamirpur",
      "sonipat",
      "sonepat",
      "kurukshetra",
      "vidisha",
      "pilani",
    ].join("|") +
    ")\\b",
  "i",
);

const EXPLICIT_TN_STATE = /\btamil\s*nadu\b/i;

export function isTamilNaduEvent(e: Partial<Hack>): boolean {
  const loc = [e.city, e.venue].filter(Boolean).join(" ");
  // 1. If city/venue explicitly says "Tamil Nadu", trust it immediately.
  if (EXPLICIT_TN_STATE.test(loc)) return true;
  // 2. If city/venue explicitly names another Indian state or major non-TN city, reject immediately.
  if (loc && NON_TN_PATTERNS.test(loc)) return false;
  // 3. Check city, venue, and organizer using strict word boundaries (never raw substring match on brand prefixes).
  const place = [e.city, e.venue, e.organizer].filter(Boolean).join(" ");
  if (place) {
    if (NON_TN_PATTERNS.test(place) && !EXPLICIT_TN_STATE.test(place)) return false;
    return TN_PATTERNS.test(place);
  }
  // 4. Fallback to title ONLY when city, venue, and organizer are all absent.
  const name = e.name || "";
  if (NON_TN_PATTERNS.test(name) && !EXPLICIT_TN_STATE.test(name)) return false;
  return TN_PATTERNS.test(name);
}
export function region(e: Hack, where: string) {
  if (!where) return true;
  const countries = hostCountries(e).map(normalize);
  if (where === "Tamil Nadu") {
    return isTamilNaduEvent(e);
  }
  if (where === "India") return countries.includes("india");
  return where === "International"
    ? countries.some((c) => c !== "india")
    : !countries.length;
}
export function limits(team: string) {
  const t = team.trim().toLowerCase();
  if (/^(solo|individual|individual participation)$/.test(t)) return [1, 1];
  const m = t.match(
    /^(?:up to )?(\d{1,3})(?:\s*(?:-|–|—|to)\s*(\d{1,3}))?(?: members| people| participants)?$/,
  );
  return m ? [t.startsWith("up to ") ? 1 : +m[1], +(m[2] || m[1])] : null;
}
export function status(e: Hack, now: string) {
  if (
    e.registration === "Closed" ||
    (e.deadline && now > e.deadline + "T" + (e.time || "23:59")) ||
    (!e.deadline &&
      e.submission &&
      now > e.submission + "T" + (e.submissionTime || "23:59")) ||
    (!e.deadline &&
      !e.submission &&
      (e.end || e.start) &&
      now.slice(0, 10) > (e.end || e.start))
  )
    return "Closed";
  if (e.opens)
    return e.opens + "T" + (e.openingTime || "00:00") > now
      ? "Upcoming"
      : "Open";
  return e.registration;
}
export function days(date: string, today: string) {
  return (Date.parse(date) - Date.parse(today.slice(0, 10))) / 86400000;
}
export function confirmed(e: Hack) {
  return !!(
    e.verified &&
    e.link &&
    e.start &&
    e.mode !== "Unknown" &&
    (e.mode === "Online" || e.venue.trim() || e.city.trim()) &&
    e.registration !== "Unknown" &&
    e.themes.length
  );
}
export function invalid(e: Hack) {
  if (!normalize(e.name)) return "Enter a name with letters or numbers.";
  if (e.end && (!e.start || e.end < e.start))
    return "Set the event start date on or before the end date.";
  if (e.opens && e.deadline && e.opens > e.deadline)
    return "Registration must open before the deadline.";
  if (e.submissionTime && !e.submission)
    return "Set a submission date for the cutoff time.";
  if (e.time && !e.deadline) return "Set a deadline date for the cutoff time.";
  if (e.verified && !e.link)
    return "Add an official registration link before marking this event verified.";
  return "";
}
