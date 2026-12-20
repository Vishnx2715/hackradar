import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getDb } from "../../../db/index.js";
import { boards } from "../../../db/schema.js";
import { getSessionUser, unauthorizedResponse } from "../../auth.js";
import { isAdminEmail, jsonInput, problem, take } from "../../security.js";

const HUB_KEY = "hub-v1";
const httpUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => !v || /^https?:\/\/\S+$/i.test(v), "Use an http:// or https:// URL.");

export type ParticipationRequest = {
  id: string;
  eventId: string;
  eventName: string;
  userId: string;
  userName: string;
  userEmail: string;
  note: string;
  status: "Pending" | "Approved" | "Declined";
  createdAt: string;
};

export type IdeaItem = {
  id: string;
  eventId: string;
  eventName: string;
  title: string;
  problem: string;
  solution: string;
  tech: string;
  authorId: string;
  authorName: string;
  votes: string[];
  finalized: boolean;
  createdAt: string;
};

export type VaultItem = {
  id: string;
  title: string;
  category:
    | "PPT template"
    | "Previous project"
    | "Reusable code"
    | "Abstract"
    | "Certificate"
    | "Design asset"
    | "Registration doc";
  url: string;
  note: string;
  addedBy: string;
  addedByName: string;
  createdAt: string;
};

export type ExpenseItem = {
  id: string;
  eventName: string;
  category:
    | "Registration fee"
    | "Travel"
    | "Accommodation"
    | "Food"
    | "Other"
    | "Prize money";
  amount: number;
  currency: string;
  paidBy: string;
  note: string;
  status: "Pending" | "Approved" | "Settled";
  submittedBy: string;
  createdAt: string;
};

export type Announcement = {
  id: string;
  title: string;
  body: string;
  authorName: string;
  createdAt: string;
};

export type AuditEntry = {
  id: string;
  actor: string;
  action: string;
  detail: string;
  at: string;
};

export type ProjectLeader = {
  email: string;
  name: string;
};

export type NotificationItem = {
  id: string;
  scope: "all" | "event";
  isChat?: boolean;
  eventId: string;
  eventName: string;
  title: string;
  body: string;
  authorName: string;
  readBy: string[];
  createdAt: string;
};

export type HubState = {
  requests: ParticipationRequest[];
  ideas: IdeaItem[];
  vault: VaultItem[];
  expenses: ExpenseItem[];
  announcements: Announcement[];
  audit: AuditEntry[];
  leaders: Record<string, ProjectLeader>;
  notifications: NotificationItem[];
  pinnedChats: string[];
};

const emptyHub = (): HubState => ({
  requests: [],
  ideas: [],
  vault: [],
  expenses: [],
  announcements: [],
  audit: [],
  leaders: {},
  notifications: [],
  pinnedChats: [],
});

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("interest"),
    eventId: z.string().trim().min(1).max(140),
    eventName: z.string().trim().min(1).max(140),
    note: z.string().trim().max(500).optional().default(""),
  }),
  z.object({
    action: z.literal("withdrawInterest"),
    eventId: z.string().trim().min(1).max(140),
  }),
  z.object({
    action: z.literal("reviewRequest"),
    id: z.string().min(1).max(140),
    status: z.enum(["Pending", "Approved", "Declined"]),
  }),
  z.object({
    action: z.literal("addIdea"),
    eventId: z.string().trim().min(1).max(140),
    eventName: z.string().trim().min(1).max(140),
    title: z.string().trim().min(2).max(140),
    problem: z.string().trim().max(2000).optional().default(""),
    solution: z.string().trim().max(2000).optional().default(""),
    tech: z.string().trim().max(400).optional().default(""),
  }),
  z.object({
    action: z.literal("voteIdea"),
    id: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("finalizeIdea"),
    id: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("deleteIdea"),
    id: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("addVault"),
    title: z.string().trim().min(2).max(140),
    category: z.enum([
      "PPT template",
      "Previous project",
      "Reusable code",
      "Abstract",
      "Certificate",
      "Design asset",
      "Registration doc",
    ]),
    url: httpUrl.refine((v) => v.length > 0, "Enter a valid URL."),
    note: z.string().trim().max(500).optional().default(""),
  }),
  z.object({
    action: z.literal("deleteVault"),
    id: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("addExpense"),
    eventName: z.string().trim().min(1).max(140),
    category: z.enum([
      "Registration fee",
      "Travel",
      "Accommodation",
      "Food",
      "Other",
      "Prize money",
    ]),
    amount: z.number().finite().min(0).max(10_000_000),
    currency: z.string().trim().min(1).max(8).optional().default("INR"),
    paidBy: z.string().trim().min(1).max(140),
    note: z.string().trim().max(500).optional().default(""),
  }),
  z.object({
    action: z.literal("updateExpenseStatus"),
    id: z.string().min(1).max(140),
    status: z.enum(["Pending", "Approved", "Settled"]),
  }),
  z.object({
    action: z.literal("deleteExpense"),
    id: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("addAnnouncement"),
    title: z.string().trim().min(2).max(140),
    body: z.string().trim().min(2).max(2000),
  }),
  z.object({
    action: z.literal("deleteAnnouncement"),
    id: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("setProjectLeader"),
    eventId: z.string().trim().min(1).max(140),
    email: z.string().trim().max(254),
    name: z.string().trim().max(140).optional().default(""),
  }),
  z.object({
    action: z.literal("sendNotification"),
    scope: z.enum(["all", "event"]),
    eventId: z.string().trim().max(140).optional().default(""),
    eventName: z.string().trim().max(140).optional().default(""),
    title: z.string().trim().min(2).max(140),
    body: z.string().trim().min(2).max(2000),
  }),
  z.object({
    action: z.literal("markNotificationRead"),
    id: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("deleteNotification"),
    id: z.string().min(1).max(140),
  }),
  z.object({
    action: z.literal("togglePinnedChat"),
    eventId: z.string().trim().min(1).max(140),
  }),
]);

async function readHub() {
  const [row] = await getDb()
    .select()
    .from(boards)
    .where(eq(boards.id, HUB_KEY));
  if (!row) return { revision: 0, state: emptyHub() };
  try {
    const parsed = JSON.parse(row.payload) as Partial<HubState>;
    return {
      revision: row.revision,
      state: {
        requests: Array.isArray(parsed.requests) ? parsed.requests : [],
        ideas: Array.isArray(parsed.ideas) ? parsed.ideas : [],
        vault: Array.isArray(parsed.vault) ? parsed.vault : [],
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        announcements: Array.isArray(parsed.announcements)
          ? parsed.announcements
          : [],
        audit: Array.isArray(parsed.audit) ? parsed.audit : [],
        leaders:
          parsed.leaders && typeof parsed.leaders === "object"
            ? parsed.leaders
            : {},
        notifications: Array.isArray(parsed.notifications)
          ? parsed.notifications
          : [],
        pinnedChats: Array.isArray(parsed.pinnedChats)
          ? parsed.pinnedChats
          : [],
      },
    };
  } catch {
    return { revision: row.revision, state: emptyHub() };
  }
}

async function writeHub(revision: number, state: HubState) {
  const db = getDb();
  const payload = JSON.stringify({
    ...state,
    audit: state.audit.slice(0, 150),
  });
  if (revision === 0) {
    const saved = await db
      .insert(boards)
      .values({ id: HUB_KEY, revision: 1, payload })
      .onConflictDoNothing()
      .returning({ r: boards.revision });
    return saved.length > 0;
  }
  const saved = await db
    .update(boards)
    .set({ revision: revision + 1, payload })
    .where(and(eq(boards.id, HUB_KEY), eq(boards.revision, revision)))
    .returning({ r: boards.revision });
  return saved.length > 0;
}

const log = (
  state: HubState,
  actor: string,
  action: string,
  detail: string,
): AuditEntry[] => [
  {
    id: crypto.randomUUID(),
    actor,
    action,
    detail: detail.slice(0, 200),
    at: new Date().toISOString(),
  },
  ...state.audit.slice(0, 149),
];

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

function isLeaderOf(state: HubState, eventId: string, userEmail: string) {
  const leader = state.leaders[eventId];
  return (
    !!leader?.email &&
    leader.email.trim().toLowerCase() === userEmail.trim().toLowerCase()
  );
}

function present(
  state: HubState,
  userId: string,
  userEmail: string,
  admin: boolean,
) {
  const normalized = userEmail.trim().toLowerCase();
  const leadingEvents = Object.entries(state.leaders)
    .filter(([, l]) => l.email.trim().toLowerCase() === normalized)
    .map(([eid]) => eid);
  const leadingSet = new Set(leadingEvents);
  const approvedEvents = new Set(
    state.requests
      .filter((r) => r.userId === userId && r.status === "Approved")
      .map((r) => r.eventId),
  );
  const visibleNotifications = admin
    ? state.notifications
    : state.notifications.filter(
        (n) =>
          n.scope === "all" ||
          n.isChat === true ||
          approvedEvents.has(n.eventId) ||
          leadingSet.has(n.eventId),
      );
  const unreadNotifications = visibleNotifications.filter(
    (n) => !n.readBy.includes(userId),
  ).length;
  return {
    isAdmin: admin,
    currentUserId: userId,
    leadingEvents,
    leaders: state.leaders,
    pinnedChats: state.pinnedChats,
    notifications: visibleNotifications,
    unreadNotifications,
    requests: admin
      ? state.requests
      : state.requests.filter(
          (r) => r.userId === userId || leadingSet.has(r.eventId),
        ),
    requestCounts: state.requests.reduce<Record<string, number>>((acc, r) => {
      acc[r.eventId] = (acc[r.eventId] || 0) + 1;
      return acc;
    }, {}),
    ideas: state.ideas,
    vault: state.vault,
    expenses: state.expenses,
    announcements: state.announcements,
    audit: admin ? state.audit : [],
  };
}

export async function GET(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const { state } = await readHub();
  return reply(present(state, user.id, user.email, isAdminEmail(user.email)));
}

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return unauthorizedResponse();
  const body = await jsonInput(req, 16000);
  if (body instanceof Response) return body;
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return reply(
      { error: parsed.error.issues[0]?.message || "Invalid hub request." },
      400,
    );
  }
  if (!(await take("hub:" + user.id, 60, 60))) {
    return problem(429, "Too many actions. Please wait a moment.");
  }
  const admin = isAdminEmail(user.email);
  const actor = user.name || user.email;
  const now = new Date().toISOString();
  const cmd = parsed.data;

  const adminOnly = new Set([
    "setProjectLeader",
    "togglePinnedChat",
    "deleteNotification",
    "updateExpenseStatus",
    "deleteExpense",
    "addAnnouncement",
    "deleteAnnouncement",
  ]);
  if (adminOnly.has(cmd.action) && !admin) {
    return problem(403, "Administrator access required.");
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const { revision, state } = await readHub();
    let next = state;

    if (cmd.action === "interest") {
      const exists = state.requests.find(
        (r) => r.eventId === cmd.eventId && r.userId === user.id,
      );
      if (exists) {
        return reply(present(state, user.id, user.email, admin));
      }
      next = {
        ...state,
        requests: [
          {
            id: crypto.randomUUID(),
            eventId: cmd.eventId,
            eventName: cmd.eventName,
            userId: user.id,
            userName: user.name || user.email,
            userEmail: user.email,
            note: cmd.note,
            status: "Pending",
            createdAt: now,
          },
          ...state.requests,
        ],
        audit: log(state, actor, "Participation request", cmd.eventName),
      };
    } else if (cmd.action === "withdrawInterest") {
      next = {
        ...state,
        requests: state.requests.filter(
          (r) => !(r.eventId === cmd.eventId && r.userId === user.id),
        ),
        audit: log(state, actor, "Withdrew interest", cmd.eventId),
      };
    } else if (cmd.action === "reviewRequest") {
      const target = state.requests.find((r) => r.id === cmd.id);
      if (!target) return problem(404, "Request not found.");
      if (!admin && !isLeaderOf(state, target.eventId, user.email)) {
        return problem(
          403,
          "Only the admin or this event's Project Leader can review requests.",
        );
      }
      next = {
        ...state,
        requests: state.requests.map((r) =>
          r.id === cmd.id ? { ...r, status: cmd.status } : r,
        ),
        audit: log(
          state,
          actor,
          `Request ${cmd.status}`,
          `${target.userName} · ${target.eventName}`,
        ),
      };
    } else if (cmd.action === "addIdea") {
      next = {
        ...state,
        ideas: [
          {
            id: crypto.randomUUID(),
            eventId: cmd.eventId,
            eventName: cmd.eventName,
            title: cmd.title,
            problem: cmd.problem,
            solution: cmd.solution,
            tech: cmd.tech,
            authorId: user.id,
            authorName: actor,
            votes: [user.id],
            finalized: false,
            createdAt: now,
          },
          ...state.ideas,
        ],
        audit: log(state, actor, "Submitted idea", cmd.title),
      };
    } else if (cmd.action === "voteIdea") {
      const target = state.ideas.find((i) => i.id === cmd.id);
      if (!target) return problem(404, "Idea not found.");
      const has = target.votes.includes(user.id);
      next = {
        ...state,
        ideas: state.ideas.map((i) =>
          i.id === cmd.id
            ? {
                ...i,
                votes: has
                  ? i.votes.filter((v) => v !== user.id)
                  : [...i.votes, user.id],
              }
            : i,
        ),
      };
    } else if (cmd.action === "finalizeIdea") {
      const target = state.ideas.find((i) => i.id === cmd.id);
      if (!target) return problem(404, "Idea not found.");
      if (!admin && !isLeaderOf(state, target.eventId, user.email)) {
        return problem(
          403,
          "Only the admin or this event's Project Leader can finalize ideas.",
        );
      }
      next = {
        ...state,
        ideas: state.ideas.map((i) =>
          i.eventId === target.eventId
            ? { ...i, finalized: i.id === cmd.id ? !i.finalized : false }
            : i,
        ),
        audit: log(state, actor, "Finalized idea", target.title),
      };
    } else if (cmd.action === "deleteIdea") {
      const target = state.ideas.find((i) => i.id === cmd.id);
      if (!target) return problem(404, "Idea not found.");
      if (
        !admin &&
        target.authorId !== user.id &&
        !isLeaderOf(state, target.eventId, user.email)
      ) {
        return problem(
          403,
          "Only the author, Project Leader, or admin can delete this idea.",
        );
      }
      next = {
        ...state,
        ideas: state.ideas.filter((i) => i.id !== cmd.id),
        audit: log(state, actor, "Deleted idea", target.title),
      };
    } else if (cmd.action === "addVault") {
      next = {
        ...state,
        vault: [
          {
            id: crypto.randomUUID(),
            title: cmd.title,
            category: cmd.category,
            url: cmd.url,
            note: cmd.note,
            addedBy: user.id,
            addedByName: actor,
            createdAt: now,
          },
          ...state.vault,
        ],
        audit: log(state, actor, "Added vault resource", cmd.title),
      };
    } else if (cmd.action === "deleteVault") {
      const target = state.vault.find((v) => v.id === cmd.id);
      if (!target) return problem(404, "Resource not found.");
      if (!admin && target.addedBy !== user.id) {
        return problem(403, "Only the creator or admin can delete this item.");
      }
      next = {
        ...state,
        vault: state.vault.filter((v) => v.id !== cmd.id),
        audit: log(state, actor, "Deleted vault resource", target.title),
      };
    } else if (cmd.action === "addExpense") {
      next = {
        ...state,
        expenses: [
          {
            id: crypto.randomUUID(),
            eventName: cmd.eventName,
            category: cmd.category,
            amount: cmd.amount,
            currency: cmd.currency,
            paidBy: cmd.paidBy,
            note: cmd.note,
            status: admin ? "Approved" : "Pending",
            submittedBy: user.id,
            createdAt: now,
          },
          ...state.expenses,
        ],
        audit: log(
          state,
          actor,
          "Logged expense",
          `${cmd.category} · ${cmd.currency} ${cmd.amount}`,
        ),
      };
    } else if (cmd.action === "updateExpenseStatus") {
      const target = state.expenses.find((e) => e.id === cmd.id);
      if (!target) return problem(404, "Expense not found.");
      next = {
        ...state,
        expenses: state.expenses.map((e) =>
          e.id === cmd.id ? { ...e, status: cmd.status } : e,
        ),
        audit: log(
          state,
          actor,
          `Expense ${cmd.status}`,
          `${target.eventName} · ${target.currency} ${target.amount}`,
        ),
      };
    } else if (cmd.action === "deleteExpense") {
      next = {
        ...state,
        expenses: state.expenses.filter((e) => e.id !== cmd.id),
        audit: log(state, actor, "Deleted expense", cmd.id),
      };
    } else if (cmd.action === "addAnnouncement") {
      next = {
        ...state,
        announcements: [
          {
            id: crypto.randomUUID(),
            title: cmd.title,
            body: cmd.body,
            authorName: actor,
            createdAt: now,
          },
          ...state.announcements,
        ],
        audit: log(state, actor, "Posted announcement", cmd.title),
      };
    } else if (cmd.action === "deleteAnnouncement") {
      next = {
        ...state,
        announcements: state.announcements.filter((a) => a.id !== cmd.id),
        audit: log(state, actor, "Deleted announcement", cmd.id),
      };
    } else if (cmd.action === "setProjectLeader") {
      const leaders = { ...state.leaders };
      const normalized = cmd.email.trim().toLowerCase();
      if (!normalized) {
        delete leaders[cmd.eventId];
      } else {
        leaders[cmd.eventId] = {
          email: normalized,
          name: cmd.name.trim() || normalized,
        };
      }
      next = {
        ...state,
        leaders,
        audit: log(
          state,
          actor,
          "Project leader updated",
          `${cmd.eventId} → ${normalized || "none"}`,
        ),
      };
    } else if (cmd.action === "sendNotification") {
      if (cmd.scope === "all" && !admin) {
        return problem(403, "Only admin can send general notifications.");
      }
      if (cmd.scope === "event") {
        if (!cmd.eventId) return problem(400, "Select a hackathon event.");
        if (!admin && !isLeaderOf(state, cmd.eventId, user.email)) {
          return problem(
            403,
            "Only admin or this event's Project Leader can notify its team.",
          );
        }
      }
      const item: NotificationItem = {
        id: crypto.randomUUID(),
        scope: cmd.scope,
        eventId: cmd.scope === "event" ? cmd.eventId : "",
        eventName: cmd.scope === "event" ? cmd.eventName || cmd.eventId : "",
        title: cmd.title,
        body: cmd.body,
        authorName: actor,
        readBy: [user.id],
        createdAt: now,
      };
      next = {
        ...state,
        notifications: [item, ...state.notifications].slice(0, 100),
        audit: log(
          state,
          actor,
          cmd.scope === "all" ? "Sent general notice" : "Sent event notice",
          cmd.scope === "all" ? cmd.title : `${item.eventName} · ${cmd.title}`,
        ),
      };
    } else if (cmd.action === "markNotificationRead") {
      next = {
        ...state,
        notifications: state.notifications.map((n) =>
          (cmd.id === "all" || n.id === cmd.id) && !n.readBy.includes(user.id)
            ? { ...n, readBy: [...n.readBy, user.id] }
            : n,
        ),
      };
    } else if (cmd.action === "deleteNotification") {
      next = {
        ...state,
        notifications: state.notifications.filter((n) => n.id !== cmd.id),
        audit: log(state, actor, "Deleted notification", cmd.id),
      };
    } else if (cmd.action === "togglePinnedChat") {
      const exists = state.pinnedChats.includes(cmd.eventId);
      const pinnedChats = exists
        ? state.pinnedChats.filter((id) => id !== cmd.eventId)
        : [cmd.eventId, ...state.pinnedChats];
      next = {
        ...state,
        pinnedChats,
        audit: log(
          state,
          actor,
          exists ? "Unpinned chat" : "Pinned chat",
          cmd.eventId,
        ),
      };
    }

    if (await writeHub(revision, next)) {
      return reply(present(next, user.id, user.email, admin));
    }
  }
  return problem(409, "Hub busy. Please retry.");
}
