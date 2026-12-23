import { and, eq } from "drizzle-orm";
import { getDb } from "../db/index.js";
import {
  admins,
  projectMemberships,
  reviewers,
  teamMemberships,
} from "../db/schema.js";

export type TeamRole = "owner" | "member" | null;
export type ProjectRole = "leader" | "member";

export type AccessContext = {
  userId: string;
  isAdmin: boolean;
  isReviewer: boolean;
  teamRole: TeamRole;
  isTeamMember: boolean;
  projectRoles: Map<string, ProjectRole>;
  pendingProjects: Set<string>;
};

// Centralized server-side authorization lookup keyed strictly by immutable user_id.
// Never derives privilege from email addresses or client-supplied profile/role fields.
export async function getAccessContext(userId: string): Promise<AccessContext> {
  const db = getDb();
  const [adminRows, reviewerRows, teamRows, projectRows] = await Promise.all([
    db.select({ userId: admins.userId }).from(admins).where(eq(admins.userId, userId)),
    db.select({ userId: reviewers.userId }).from(reviewers).where(eq(reviewers.userId, userId)),
    db
      .select({ role: teamMemberships.role, status: teamMemberships.status })
      .from(teamMemberships)
      .where(eq(teamMemberships.userId, userId)),
    db
      .select({
        eventId: projectMemberships.eventId,
        role: projectMemberships.role,
        status: projectMemberships.status,
      })
      .from(projectMemberships)
      .where(eq(projectMemberships.userId, userId)),
  ]);

  const isAdmin = adminRows.length > 0;
  const isReviewer = reviewerRows.length > 0;
  const teamRow = teamRows[0];
  const teamRole: TeamRole =
    teamRow && teamRow.status === "active"
      ? teamRow.role === "owner"
        ? "owner"
        : "member"
      : null;
  const isTeamMember = isAdmin || teamRole !== null;

  const projectRoles = new Map<string, ProjectRole>();
  const pendingProjects = new Set<string>();
  for (const row of projectRows) {
    if (row.status === "approved") {
      projectRoles.set(row.eventId, row.role === "leader" ? "leader" : "member");
    } else if (row.status === "pending") {
      pendingProjects.add(row.eventId);
    }
  }

  return {
    userId,
    isAdmin,
    isReviewer,
    teamRole,
    isTeamMember,
    projectRoles,
    pendingProjects,
  };
}

export function canManagePlatform(ctx: AccessContext): boolean {
  return ctx.isAdmin;
}

export function canReviewCatalog(ctx: AccessContext): boolean {
  return ctx.isReviewer || ctx.isAdmin;
}

export function canManageTeam(ctx: AccessContext): boolean {
  return ctx.isAdmin || ctx.teamRole === "owner";
}

export function canAccessTeamData(ctx: AccessContext): boolean {
  return ctx.isTeamMember;
}

export function canAccessProject(ctx: AccessContext, eventId: string): boolean {
  return ctx.isAdmin || ctx.projectRoles.has(eventId);
}

export function canLeadProject(ctx: AccessContext, eventId: string): boolean {
  return ctx.isAdmin || ctx.projectRoles.get(eventId) === "leader";
}

export function canAccessEventChat(ctx: AccessContext, eventId: string): boolean {
  return canAccessProject(ctx, eventId);
}

export function canModerateEventChat(ctx: AccessContext, eventId: string): boolean {
  return canLeadProject(ctx, eventId);
}

export async function setTeamMembership(
  userId: string,
  role: "owner" | "member",
  status: "active" | "removed",
) {
  const updatedAt = new Date().toISOString();
  await getDb()
    .insert(teamMemberships)
    .values({ userId, role, status, updatedAt })
    .onConflictDoUpdate({
      target: teamMemberships.userId,
      set: { role, status, updatedAt },
    });
}

export async function setProjectMembership(
  eventId: string,
  userId: string,
  role: "leader" | "member",
  status: "pending" | "approved" | "removed",
) {
  const updatedAt = new Date().toISOString();
  await getDb()
    .insert(projectMemberships)
    .values({ eventId, userId, role, status, updatedAt })
    .onConflictDoUpdate({
      target: [projectMemberships.eventId, projectMemberships.userId],
      set: { role, status, updatedAt },
    });
}

export async function removeProjectLeader(eventId: string, userId: string) {
  const updatedAt = new Date().toISOString();
  await getDb()
    .update(projectMemberships)
    .set({ role: "member", updatedAt })
    .where(
      and(
        eq(projectMemberships.eventId, eventId),
        eq(projectMemberships.userId, userId),
      ),
    );
}
