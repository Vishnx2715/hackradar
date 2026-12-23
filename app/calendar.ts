import type { Hack } from "./data";

type CalendarSlot = {
  label: string;
  date: string;
  time: string;
  allDay: boolean;
  startUtc: string;
  endUtc: string;
};

function toIcsUtc(ms: number) {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function nextDay(date: string) {
  const dt = new Date(date + "T00:00:00Z");
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10).replace(/-/g, "");
}

export function calendarSlot(e: Hack): CalendarSlot | null {
  const pick = e.deadline
    ? { label: "Registration deadline", date: e.deadline, time: e.time }
    : e.submission
      ? {
          label: "Submission deadline",
          date: e.submission,
          time: e.submissionTime,
        }
      : e.start
        ? { label: "Starts", date: e.start, time: "" }
        : null;
  if (!pick) return null;

  if (!pick.time) {
    const compact = pick.date.replace(/-/g, "");
    return {
      ...pick,
      allDay: true,
      startUtc: compact,
      endUtc: nextDay(pick.date),
    };
  }

  // Event times in HackRadar are stored in IST (+05:30).
  const startMs = Date.parse(`${pick.date}T${pick.time}:00+05:30`);
  if (!Number.isFinite(startMs)) return null;
  const endMs = startMs + 60 * 60 * 1000;
  return {
    ...pick,
    allDay: false,
    startUtc: toIcsUtc(startMs),
    endUtc: toIcsUtc(endMs),
  };
}

function eventSummary(e: Hack, slot: CalendarSlot) {
  return `${e.name} — ${slot.label}`;
}

function eventDescription(e: Hack, slot: CalendarSlot) {
  return [
    `${slot.label}: ${slot.date}${slot.time ? ` ${slot.time} IST` : ""}`,
    e.mode !== "Unknown" ? `Format: ${e.mode}` : "",
    e.team ? `Team size: ${e.team}` : "",
    e.fees ? `Fees: ${e.fees}` : "",
    e.prizes ? `Prizes: ${e.prizes}` : "",
    e.link ? `Registration: ${e.link}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function eventLocation(e: Hack) {
  return [e.venue, e.city, e.country].filter(Boolean).join(", ");
}

export function googleCalendarUrl(e: Hack): string | null {
  const slot = calendarSlot(e);
  if (!slot) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: eventSummary(e, slot),
    dates: `${slot.startUtc}/${slot.endUtc}`,
    details: eventDescription(e, slot),
  });
  const loc = eventLocation(e);
  if (loc) params.set("location", loc);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export type CalendarMilestone = CalendarSlot & {
  uid: string;
  kind: "registration_deadline" | "submission_deadline" | "event_start" | "event_end";
};

function buildSlot(
  kind: CalendarMilestone["kind"],
  eventId: string,
  label: string,
  date: string,
  time = "",
): CalendarMilestone | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const uid = `${eventId}:${kind}:${date}`;
  if (!time) {
    const compact = date.replace(/-/g, "");
    return {
      uid,
      kind,
      label,
      date,
      time: "",
      allDay: true,
      startUtc: compact,
      endUtc: nextDay(date),
    };
  }
  const startMs = Date.parse(`${date}T${time}:00+05:30`);
  if (!Number.isFinite(startMs)) return null;
  return {
    uid,
    kind,
    label,
    date,
    time,
    allDay: false,
    startUtc: toIcsUtc(startMs),
    endUtc: toIcsUtc(startMs + 60 * 60 * 1000),
  };
}

export function calendarMilestones(e: Hack): CalendarMilestone[] {
  return [
    e.deadline
      ? buildSlot("registration_deadline", e.id, "Registration deadline", e.deadline, e.time)
      : null,
    e.submission
      ? buildSlot("submission_deadline", e.id, "Submission deadline", e.submission, e.submissionTime)
      : null,
    e.start ? buildSlot("event_start", e.id, "Event starts", e.start) : null,
    e.end && e.end !== e.start
      ? buildSlot("event_end", e.id, "Event ends", e.end)
      : null,
  ].filter((x): x is CalendarMilestone => x !== null);
}

export function googleCalendarMilestoneUrl(
  e: Hack,
  milestone: CalendarMilestone,
): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: eventSummary(e, milestone),
    dates: `${milestone.startUtc}/${milestone.endUtc}`,
    details: eventDescription(e, milestone),
  });
  const loc = eventLocation(e);
  if (loc) params.set("location", loc);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
