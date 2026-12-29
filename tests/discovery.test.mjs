import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema.ts";
import { localDb } from "../scripts/database.mjs";
import { getDb } from "../db/index.ts";
import { collect, emptyCache, MAX_CATALOG_EVENTS } from "../app/feed.ts";
import {
  buildDiscoveryQueries,
  discoverBraveSearch,
  discoverDevfolio,
  discoverEventNews,
  discoverHackerEarth,
  discoverHack2skill,
  discoverHackIndia,
  discoverHackQuest,
  discoverKnowAFest,
  discoverMLH,
  discoverReskilll,
  discoverTechsnap,
  discoverUnstop,
  isDuplicateSubmission,
  isRelevantEventFormat,
  parseJsonLdEvents,
  PROVIDER_REGISTRY,
  TAMIL_NADU_COLLEGES,
  validateSubmittedUrl,
} from "../app/discovery.ts";
import { blank, isTamilNaduEvent, region } from "../app/data.ts";
import { GET as subGET, POST as subPOST, PATCH as subPATCH } from "../app/api/submissions/route.ts";
import { createSession } from "../app/auth.ts";

const NOW = "2026-12-26T20:00";

test("Unstop adapter parses open events, preserves identity, advances pagination and rotates categories", async () => {
  const calls = [];
  const mockReq = async (url) => {
    calls.push(url);
    return JSON.stringify({
      data: {
        current_page: 1,
        last_page: 1,
        total: 1,
        data: [
          {
            id: 900101,
            title: "KPRIET Algo15 2027",
            public_url: "hackathons/kpriet-algo15-900101",
            type: "hackathons",
            region: "hybrid",
            visibility: "public",
            regn_open: 1,
            end_date: "2027-02-12T23:59:00+05:30",
            organisation: { id: 12, name: "KPRIET Coimbatore" },
            address_with_country_logo: { city: "Coimbatore", state: "Tamil Nadu", country: "India" },
            regnRequirements: {
              start_regn_dt: "2026-12-01T00:00:00+05:30",
              end_regn_dt: "2027-02-12T23:59:00+05:30",
              min_team_size: 2,
              max_team_size: 4,
              reg_status: "STARTED",
              eligibility: JSON.stringify({ sector: ["students"] }),
            },
            prizes: [{ cash: 50000, currency: "INR" }],
            details: "<p>AI & IoT 24-hour SDG innovation challenge</p>",
          },
          {
            id: 900102,
            title: "Expired Event",
            public_url: "hackathons/expired-900102",
            region: "online",
            visibility: "public",
            regn_open: 0,
            regnRequirements: { end_regn_dt: "2026-11-01T00:00:00+05:30", reg_status: "ENDED" },
          },
        ],
      },
    });
  };
  const batch = await discoverUnstop(mockReq, NOW, { page: 1, categoryIndex: 0 }, { maxPages: 1 });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /opportunity=hackathons&page=1/);
  assert.equal(batch.events.length, 1);
  assert.equal(batch.rejectedCount, 1);
  const h = batch.events[0].hack;
  assert.equal(h.id, "unstop-900101");
  assert.equal(h.providerId, "unstop");
  assert.equal(h.sourceListingId, "900101");
  assert.equal(h.organizer, "KPRIET Coimbatore");
  assert.equal(h.mode, "Hybrid");
  assert.equal(h.team, "2–4");
  assert.equal(h.deadline, "2027-02-12");
  assert.equal(h.verificationStatus, "VERIFIED");
  assert.equal(batch.events[0].trustLevel, "auto_publish");
  // Category rotated from 0 (hackathons) to 1 (ideathons)
  assert.equal(batch.nextCursor.categoryIndex, 1);
  assert.equal(batch.nextCursor.page, 1);
});

test("Unstop adapter preserves next page cursor when more pages remain", async () => {
  const mockReq = async () =>
    JSON.stringify({
      data: {
        current_page: 2,
        last_page: 10,
        total: 200,
        data: [
          {
            id: 777,
            title: "Partial Unstop Event",
            public_url: "hackathons/partial-777",
            region: "online",
            visibility: "public",
            regn_open: 1,
            regnRequirements: { end_regn_dt: "2027-03-01T18:00:00+05:30", reg_status: "STARTED" },
          },
        ],
      },
    });
  const batch = await discoverUnstop(mockReq, NOW, { page: 2, categoryIndex: 0 }, { maxPages: 1 });
  assert.equal(batch.nextCursor.page, 3);
  assert.equal(batch.nextCursor.categoryIndex, 0);
  // Missing eligibility -> PARTIALLY_VERIFIED instead of silently dropped!
  assert.equal(batch.events.length, 1);
  assert.equal(batch.events[0].hack.verificationStatus, "PARTIALLY_VERIFIED");
  assert.equal(batch.events[0].trustLevel, "partial_publish");
});

test("Devfolio adapter parses application_open events and advances offset cursor", async () => {
  const mockReq = async (_url, init) => {
    assert.equal(init?.method, "POST");
    return JSON.stringify({
      hits: {
        total: { value: 40 },
        hits: [
          {
            _source: {
              uuid: "df-uuid-1",
              slug: "simats-hack-27",
              name: "Hack 2027 SIMATS",
              city: "Chennai",
              state: "Tamil Nadu",
              country: "India",
              is_online: false,
              apply_mode: "both",
              private: false,
              starts_at: "2027-02-18T09:00:00+05:30",
              ends_at: "2027-02-19T18:00:00+05:30",
              team_min: 2,
              team_max: 4,
              hackathon_setting: {
                reg_starts_at: "2026-12-01T00:00:00+05:30",
                reg_ends_at: "2027-01-19T23:59:00+05:30",
                site: "https://simatshack.example.com",
              },
            },
          },
        ],
      },
    });
  };
  const batch = await discoverDevfolio(mockReq, NOW, { page: 1, offset: 0 }, { size: 5 });
  assert.equal(batch.events.length, 1);
  assert.equal(batch.events[0].hack.id, "devfolio-simats-hack-27");
  assert.equal(batch.events[0].hack.officialUrl, "https://simatshack.example.com/");
  assert.equal(batch.nextCursor.offset, 0);
  assert.equal(batch.nextCursor.page, 1);
});

test("HackerEarth adapter parses ongoing & upcoming events only", async () => {
  const mockReq = async () =>
    JSON.stringify({
      response: [
        {
          title: "AI Buildathon 2027",
          url: "https://www.hackerearth.com/challenges/hackathon/ai-buildathon-2027/",
          status: "ONGOING",
          start_utc_tz: "2026-12-01 00:00:00+00:00",
          end_utc_tz: "2027-01-20 00:00:00+00:00",
          description: "Build AI apps",
        },
        {
          title: "Past Challenge",
          url: "https://www.hackerearth.com/challenges/hackathon/past/",
          status: "ENDED",
        },
      ],
    });
  const batch = await discoverHackerEarth(mockReq, NOW);
  assert.equal(batch.events.length, 1);
  assert.equal(batch.rejectedCount, 1);
  assert.equal(batch.events[0].hack.providerId, "hackerearth");
});

test("HTML/JSON-LD adapters parse listings safely and route unverified items to pending_review", async () => {
  const jsonLdHtml = `<script type="application/ld+json">${JSON.stringify({
    "@type": "Event",
    name: "TN Cyber Symposium 2027",
    url: "https://college.edu.in/cyber2027",
    startDate: "2027-02-25",
    endDate: "2027-02-26",
    location: { "@type": "Place", name: "Madurai Hall", address: { addressLocality: "Madurai", addressCountry: "India" } },
    organizer: { name: "Thiagarajar College" },
  })}</script>`;
  const ld = parseJsonLdEvents(jsonLdHtml, "https://college.edu.in/", "organizer_jsonld", NOW);
  assert.equal(ld.length, 1);
  assert.equal(ld[0].hack.organizer, "Thiagarajar College");
  assert.equal(ld[0].hack.city, "Madurai");

  const html = `
    <a href="https://www.knowafest.com/explore/events/2027-microhack-chennai">MICROHACK 27 Chennai</a>
    <a href="https://mlh-event.example.com/hack2027">MLH Winter Hackathon 2027</a>
    <a href="https://hackindia.xyz/chennai-overdrive">HackIndia Chennai Overdrive</a>
    <a href="https://techsnap.in/events/ai-sprint-2027">Techsnap AI Sprint</a>
    <a href="https://eventnews.in/hackathon-2027">EventNews Hackathon 2027</a>
    <a href="https://hack2skill.com/hack/vision2027">Hack2skill Vision 2027</a>
    <a href="https://reskilll.com/hack/tn-build">Reskilll TN Build Hackathon</a>
    <a href="https://www.hackquest.io/hackathons/web3-2027">HackQuest Web3 2027</a>
  `;
  const req = async () => html;
  const results = await Promise.all([
    discoverKnowAFest(req, NOW),
    discoverMLH(req, NOW),
    discoverHackIndia(req, NOW),
    discoverTechsnap(req, NOW),
    discoverEventNews(req, NOW),
    discoverHack2skill(req, NOW),
    discoverReskilll(req, NOW),
    discoverHackQuest(req, NOW),
  ]);
  for (const r of results) {
    assert.ok(r.events.length >= 1, `${r.providerId} should parse >=1 event`);
    assert.equal(r.events[0].trustLevel, "pending_review");
  }
  assert.ok(PROVIDER_REGISTRY.some((p) => p.id === "devnovate" && p.availability === "UNSUPPORTED_SPA"));
  assert.ok(PROVIDER_REGISTRY.some((p) => p.id === "dorahacks" && p.availability === "ACCESS_RESTRICTED"));
});

test("Brave Search adapter builds dynamic date-aware queries and never auto-publishes social posts", async () => {
  const queries = buildDiscoveryQueries(NOW, "tn");
  assert.ok(queries.some((q) => q.includes("linkedin.com/posts") && q.includes("Tamil Nadu")));
  const noKey = await discoverBraveSearch("", async () => "{}", NOW, "tn");
  assert.equal(noKey.events.length, 0);
  assert.equal(noKey.rejectReasons.api_key_not_configured, 1);

  const withKey = await discoverBraveSearch(
    "test-key",
    async () =>
      JSON.stringify({
        web: {
          results: [
            { title: "TN Police Hackathon", url: "https://www.linkedin.com/posts/tn-police-hackathon", description: "Chennai cyber hackathon" },
          ],
        },
      }),
    NOW,
    "tn",
  );
  assert.equal(withKey.events.length, 1);
  assert.equal(withKey.events[0].trustLevel, "pending_review");
  assert.equal(withKey.events[0].hack.verificationStatus, "PENDING_REVIEW");
  assert.equal(withKey.events[0].hack.officialUrl, "");
});

test("validateSubmittedUrl blocks SSRF / malicious URLs and accepts valid public URLs", () => {
  for (const bad of [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "http://127.0.0.1/admin",
    "http://localhost:3000/api",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/internal",
    "http://192.168.1.5/",
    "https://user:pass@example.com/hack",
    "https://example.com:8443/hack",
  ]) {
    assert.equal(validateSubmittedUrl(bad).ok, false, `Should reject ${bad}`);
  }
  const social = validateSubmittedUrl("https://www.linkedin.com/posts/example-hackathon");
  assert.equal(social.ok, true);
  if (social.ok) assert.equal(social.sourceType, "social_post");

  const plat = validateSubmittedUrl("https://unstop.com/hackathons/demo-123");
  assert.equal(plat.ok, true);
  if (plat.ok) assert.equal(plat.sourceType, "platform_listing");

  const college = validateSubmittedUrl("https://www.annauniv.edu/hackathon2027");
  assert.equal(college.ok, true);
  if (college.ok) assert.equal(college.sourceType, "official_page");
});

test("isTamilNaduEvent recognizes all Tamil Nadu districts and rejects non-TN false positives", () => {
  assert.equal(isTamilNaduEvent({ city: "Dindigul" }), true);
  assert.equal(isTamilNaduEvent({ city: "Tirunelveli" }), true);
  assert.equal(isTamilNaduEvent({ city: "Tenkasi" }), true);
  assert.equal(isTamilNaduEvent({ venue: "KPRIET Campus" }), true);
  assert.equal(isTamilNaduEvent({ organizer: "VIT Chennai", city: "Chennai" }), true);
  assert.equal(isTamilNaduEvent({ organizer: "VIT Vellore", city: "Vellore" }), true);
  assert.equal(isTamilNaduEvent({ venue: "SRM IST Ramapuram, Chennai" }), true);
  assert.equal(region({ ...blank, city: "Mayiladuthurai" }, "Tamil Nadu"), true);
  // Regression cases: multi-campus universities & substrings must NEVER falsely match Tamil Nadu!
  assert.equal(region({ ...blank, city: "Bengaluru", country: "India" }, "Tamil Nadu"), false);
  assert.equal(isTamilNaduEvent({ name: "UNBound 1.0", city: "Bhopal", venue: "VIT Bhopal University, Bhopal, Madhya Pradesh", organizer: "VIT Bhopal" }), false);
  assert.equal(isTamilNaduEvent({ city: "Amaravati", venue: "SRM University AP, Andhra Pradesh", organizer: "SRM University AP" }), false);
  assert.equal(isTamilNaduEvent({ city: "Sonipat", venue: "SRM University Delhi-NCR, Haryana", organizer: "SRM University" }), false);
  assert.equal(isTamilNaduEvent({ city: "Jerusalem", venue: "Hebrew University" }), false);
  assert.equal(isTamilNaduEvent({ name: "Strengthening Tech", city: "Mumbai", venue: "IIT Bombay" }), false);
  assert.equal(isTamilNaduEvent({ name: "Eroded Systems CTF", city: "Pune" }), false);
});

test("collect() auto-inserts verified Unstop events, preserves muted URLs, prevents duplicates, and handles outages", async () => {
  const req = async (url) => {
    if (url.includes("unstop.com")) {
      return JSON.stringify({
        data: {
          current_page: 1,
          last_page: 1,
          total: 2,
          data: [
            {
              id: 55501,
              title: "Auto Insert TN Hack 2027",
              public_url: "hackathons/auto-insert-tn-55501",
              region: "offline",
              visibility: "public",
              regn_open: 1,
              organisation: { name: "Demo College" },
              address_with_country_logo: { city: "Salem", state: "Tamil Nadu", country: "India" },
              regnRequirements: { end_regn_dt: "2027-02-20T23:59:00+05:30", reg_status: "STARTED", eligibility: JSON.stringify({ sector: ["students"] }) },
            },
            {
              id: 55502,
              title: "Muted Hack 2027",
              public_url: "hackathons/muted-hack-55502",
              region: "online",
              visibility: "public",
              regn_open: 1,
              regnRequirements: { end_regn_dt: "2027-02-20T23:59:00+05:30", reg_status: "STARTED", eligibility: JSON.stringify({ sector: ["students"] }) },
            },
          ],
        },
      });
    }
    if (url.includes("devpost.com/api")) return JSON.stringify({ hackathons: [] });
    if (url.includes("api.devfolio.co")) throw new Error("HTTP 429");
    return "<html></html>";
  };

  const next = await collect(emptyCache, NOW, req, {
    enableMultiProvider: true,
    providers: ["unstop", "devfolio"],
    mutedUrls: ["https://unstop.com/hackathons/muted-hack-55502"],
    multiRequest: req,
  });

  assert.ok(next.events.some((e) => e.id === "unstop-55501"), "Verified Unstop event must auto-insert");
  assert.ok(!next.events.some((e) => e.id === "unstop-55502"), "Muted URL must stay excluded");
  assert.equal(next.report.sources?.["unstop:discovery"]?.newEventCount, 1);
  assert.equal(next.report.sources?.["devfolio:discovery"]?.consecutiveFailures, 1);
  assert.ok(next.cursors?.unstop, "Unstop cursor must persist");
  assert.ok(MAX_CATALOG_EVENTS >= 2500, "Rigid 650 cap removed");

  // Re-run with same event must not duplicate!
  const dup = await collect(next, NOW, req, {
    enableMultiProvider: true,
    providers: ["unstop"],
    mutedUrls: ["https://unstop.com/hackathons/muted-hack-55502"],
    multiRequest: req,
  });
  const count = dup.events.filter((e) => e.id === "unstop-55501").length;
  assert.equal(count, 1);
});

test("isDuplicateSubmission detects matches across events, pending and submissions", () => {
  const subs = [
    {
      id: "s1",
      url: "https://unstop.com/hackathons/foo-1",
      canonicalUrl: "unstop.com/hackathons/foo-1",
      sourceType: "platform_listing",
      submittedBy: "u1",
      submittedAt: NOW,
      status: "PENDING_REVIEW",
    },
  ];
  assert.equal(isDuplicateSubmission("unstop.com/hackathons/foo-1", [], [], subs), true);
  assert.equal(isDuplicateSubmission("unstop.com/hackathons/new-2", [], [], subs), false);
});

test("/api/submissions enforces auth, SSRF validation, duplicate 409, and reviewer PATCH permissions", async () => {
  const local = await localDb();
  const db = getDb();

  await db.insert(schema.users).values([
    { id: "u-mem", email: "member-sub@example.com", name: "Member", passwordHash: "x", createdAt: NOW },
    { id: "u-rev", email: "rev-sub@example.com", name: "Reviewer", passwordHash: "x", createdAt: NOW },
  ]);
  await db.insert(schema.admins).values({
    userId: "u-rev",
    grantedAt: NOW,
    grantedBy: "test",
  });
  await db.insert(schema.reviewers).values({ userId: "u-rev" });

  const memCookie = (await createSession("u-mem", new Request("https://app.test/"))).split(";")[0];
  const revCookie = (await createSession("u-rev", new Request("https://app.test/"))).split(";")[0];

  const req = (url, method, body, cookie) =>
    new Request(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        origin: "https://app.test",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  // Unauthenticated rejected
  const unauth = await subPOST(req("https://app.test/api/submissions", "POST", { url: "https://example.com" }));
  assert.equal(unauth.status, 401);

  // SSRF URL rejected
  const ssrf = await subPOST(
    req("https://app.test/api/submissions", "POST", { url: "http://169.254.169.254/latest/meta-data/" }, memCookie),
  );
  assert.equal(ssrf.status, 400);

  // Valid submission accepted
  const ok = await subPOST(
    req(
      "https://app.test/api/submissions",
      "POST",
      { url: "https://www.linkedin.com/posts/tn-police-hack-2027", title: "TN Police Hackathon" },
      memCookie,
    ),
  );
  assert.equal(ok.status, 201);
  const created = await ok.json();
  assert.equal(created.submission.sourceType, "social_post");

  // Duplicate rejected with 409
  const dup = await subPOST(
    req("https://app.test/api/submissions", "POST", { url: "https://www.linkedin.com/posts/tn-police-hack-2027" }, memCookie),
  );
  assert.equal(dup.status, 409);

  // Member cannot approve/reject (403)
  const denied = await subPATCH(
    req("https://app.test/api/submissions", "PATCH", { id: created.submission.id, action: "approve" }, memCookie),
  );
  assert.equal(denied.status, 403);

  // Reviewer can reject (200)
  const approved = await subPATCH(
    req("https://app.test/api/submissions", "PATCH", { id: created.submission.id, action: "reject" }, revCookie),
  );
  assert.equal(approved.status, 200);

  const listRes = await subGET(req("https://app.test/api/submissions", "GET", undefined, memCookie));
  assert.equal(listRes.status, 200);
  const listed = await listRes.json();
  assert.equal(listed.submissions[0].status, "REJECTED");

  const [stored] = await db.select().from(schema.boards).where(eq(schema.boards.id, "public-feed-v3"));
  assert.ok(stored);

  await local.close();
});

test("Regression: MechNova: New Year Edition (ASME VIT Chennai) is discovered via Unstop API without hardcoding", async () => {
  const mechnovaPayload = {
    data: {
      current_page: 2,
      last_page: 15,
      total: 297,
      data: [
        {
          id: 1894842,
          title: "MechNova: New Year Edition",
          type: "hackathons",
          subtype: "online_coding_challenge",
          region: "hybrid",
          visibility: "public",
          regn_open: 1,
          isPaid: false,
          end_date: "2027-01-06T18:00:00+05:30",
          seo_url: "https://unstop.com/hackathons/mechnova-new-year-edition-vellore-institute-of-technology-vit-chennai-1894842",
          organisation: { name: "Vellore Institute of Technology (VIT), Chennai" },
          address_with_country_logo: {
            address: "Vellore Institute of Technology, Chennai",
            city: "Chennai",
            state: "Tamil Nadu",
            country: { id: 94, name: "India", alpha_2: "in" },
          },
          regnRequirements: {
            start_regn_dt: "2026-12-27T15:30:00+05:30",
            end_regn_dt: "2027-01-06T12:00:00+05:30",
            min_team_size: 1,
            max_team_size: 5,
            reg_status: "STARTED",
          },
          filters: [
            { type: "eligible", name: "Engineering Students" },
            { type: "eligible", name: "Undergraduate" },
            { type: "eligible", name: "Postgraduate" },
          ],
          details: "<p>24-hour hybrid mechanical, robotics &amp; smart-systems hackathon organized by ASME VIT Chennai.</p>",
        },
      ],
    },
  };
  const req = async () => JSON.stringify(mechnovaPayload);
  const res = await collect(emptyCache, "2026-12-29T22:00", req, {
    enableMultiProvider: true,
    providers: ["unstop"],
    multiRequest: req,
  });
  const ev = res.events.find((e) => e.id === "unstop-1894842");
  assert.ok(ev, "MechNova must be auto-inserted into shared events");
  assert.equal(ev.name, "MechNova: New Year Edition");
  assert.equal(ev.country, "India");
  assert.equal(ev.city, "Chennai");
  assert.equal(ev.mode, "Hybrid");
  assert.equal(ev.team, "1–5");
  assert.equal(ev.fees, "Free");
  assert.equal(ev.deadline, "2027-01-06");
  assert.equal(ev.time, "12:00");
  assert.equal(ev.registration, "Open");
  assert.equal(ev.verificationStatus, "VERIFIED");
  assert.equal(isTamilNaduEvent(ev), true);
  assert.equal(region(ev, "Tamil Nadu"), true);
});

test("Event format classifier (English & Tamil) and TN college registry", () => {
  assert.ok(TAMIL_NADU_COLLEGES.length >= 20);
  assert.equal(isRelevantEventFormat("MechNova: New Year Edition", "24-hour hybrid robotics challenge"), true);
  assert.equal(isRelevantEventFormat("Buildathon 2027"), true);
  assert.equal(isRelevantEventFormat("புத்தாக்க போட்டி 2027"), true);
  assert.equal(isRelevantEventFormat("Web Development Webinar"), false);
  assert.equal(isRelevantEventFormat("Online Quiz Competition"), false);
});
