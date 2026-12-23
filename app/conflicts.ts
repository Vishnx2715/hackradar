import {
  equivalentValues,
  SOURCE_AUTHORITY_RANK,
  type FieldConflict,
  type FieldMeta,
  type SourceAuthority,
} from "./verification.js";

export type VerificationHistoryEntry = {
  eventId: string;
  field: string;
  previousValue: unknown;
  newValue: unknown;
  method: string;
  evidenceRef?: string;
  at: string;
  reason: string;
  reviewer?: string;
};

export type ReconciliationInput = {
  eventId: string;
  field: string;
  existing?: FieldMeta;
  candidateValue: unknown;
  sourceUrl: string;
  sourceAuthority: SourceAuthority;
  observedAt: string;
  method: string;
  evidenceRef?: string;
  explicitSupersede?: boolean;
  reviewer?: string;
};

export type ReconciliationResult = {
  nextField: FieldMeta;
  conflict?: FieldConflict;
  historyEntry?: VerificationHistoryEntry;
  accepted: boolean;
};

// Deterministic conflict resolution rules (Cases A-G).
export function reconcileField(input: ReconciliationInput): ReconciliationResult {
  const {
    eventId,
    field,
    existing,
    candidateValue,
    sourceUrl,
    sourceAuthority,
    observedAt,
    method,
    evidenceRef,
    explicitSupersede,
    reviewer,
  } = input;

  const isEmpty =
    candidateValue === undefined ||
    candidateValue === null ||
    String(candidateValue).trim() === "";

  // Case E: Missing extraction never overwrites previously verified data.
  if (isEmpty) {
    if (existing && existing.value !== undefined && String(existing.value).trim() !== "") {
      return {
        accepted: false,
        nextField: {
          ...existing,
          checkedAt: observedAt,
          freshnessStatus: "STALE",
        },
      };
    }
    return {
      accepted: false,
      nextField: {
        value: "",
        verificationStatus: "MISSING",
        checkedAt: observedAt,
        freshnessStatus: "NEVER_CHECKED",
      },
    };
  }

  // First verified observation for this field.
  if (!existing || existing.verificationStatus === "MISSING" || !existing.value) {
    return {
      accepted: true,
      nextField: {
        value: candidateValue,
        verificationStatus:
          sourceAuthority === "DISCOVERY_DIRECTORY" ? "PENDING_REVIEW" : "VERIFIED",
        sourceUrl,
        sourceType: sourceAuthority,
        checkedAt: observedAt,
        verifiedAt:
          sourceAuthority === "DISCOVERY_DIRECTORY" ? undefined : observedAt,
        lastSuccessfulVerificationAt:
          sourceAuthority === "DISCOVERY_DIRECTORY" ? undefined : observedAt,
        verificationMethod: method,
        evidenceRef,
        conflictStatus: false,
        freshnessStatus: "FRESH",
      },
      historyEntry: {
        eventId,
        field,
        previousValue: existing?.value ?? "",
        newValue: candidateValue,
        method,
        evidenceRef,
        at: observedAt,
        reason: "Initial evidence recorded",
        reviewer,
      },
    };
  }

  // Case A: Equivalent normalized values agree — update freshness, NO conflict, NO duplicate history!
  if (equivalentValues(field, existing.value, candidateValue)) {
    return {
      accepted: true,
      nextField: {
        ...existing,
        checkedAt: observedAt,
        lastSuccessfulVerificationAt:
          sourceAuthority === "DISCOVERY_DIRECTORY"
            ? existing.lastSuccessfulVerificationAt
            : observedAt,
        evidenceRef: evidenceRef || existing.evidenceRef,
        conflictStatus: false,
        freshnessStatus: "FRESH",
      },
    };
  }

  const prevRank = existing.sourceType
    ? SOURCE_AUTHORITY_RANK[existing.sourceType]
    : 0;
  const candRank = SOURCE_AUTHORITY_RANK[sourceAuthority];

  // Case C / J: Weaker evidence (e.g. discovery directory after organizer or reviewer) cannot overwrite.
  if (candRank < prevRank && !explicitSupersede) {
    return {
      accepted: false,
      nextField: existing,
      conflict: {
        field,
        previousValue: existing.value,
        candidateValue,
        existingSource: {
          url: existing.sourceUrl || "",
          authority: existing.sourceType || "AUTHORIZED_REGISTRATION_PLATFORM",
          observedAt: existing.verifiedAt || existing.checkedAt || observedAt,
        },
        candidateSource: {
          url: sourceUrl,
          authority: sourceAuthority,
          observedAt,
        },
        observedAt,
        status: "IGNORED",
        reason: "Weaker source authority cannot overwrite verified or reviewed value.",
      },
    };
  }

  // Case B: Higher authority, explicit organizer extension/reviewer supersession,
  // OR the exact same authoritative source URL updating its own published value
  // (never allowing a stale earlier deadline to silently replace a newer verified extension
  // when publication timestamp metadata indicates an older observation).
  const isDeadlineField = field === "deadline" || field === "submission";
  const prevMs =
    isDeadlineField && /^\d{4}-\d{2}-\d{2}$/.test(String(existing.value))
      ? Date.parse(String(existing.value))
      : NaN;
  const candMs =
    isDeadlineField && /^\d{4}-\d{2}-\d{2}$/.test(String(candidateValue))
      ? Date.parse(String(candidateValue))
      : NaN;
  const isEarlierDeadline =
    Number.isFinite(prevMs) && Number.isFinite(candMs) && candMs < prevMs;
  const sameSourceUpdate =
    Boolean(existing.sourceUrl) &&
    existing.sourceUrl === sourceUrl &&
    candRank === prevRank &&
    sourceAuthority !== "DISCOVERY_DIRECTORY" &&
    !isEarlierDeadline;
  if (explicitSupersede || candRank > prevRank || sameSourceUpdate) {
    return {
      accepted: true,
      nextField: {
        value: candidateValue,
        verificationStatus: "VERIFIED",
        sourceUrl,
        sourceType: sourceAuthority,
        checkedAt: observedAt,
        verifiedAt: observedAt,
        lastSuccessfulVerificationAt: observedAt,
        verificationMethod: method,
        evidenceRef,
        conflictStatus: false,
        freshnessStatus: "FRESH",
      },
      historyEntry: {
        eventId,
        field,
        previousValue: existing.value,
        newValue: candidateValue,
        method,
        evidenceRef,
        at: observedAt,
        reason: explicitSupersede
          ? "Official update or reviewer supersession"
          : sameSourceUpdate
            ? "Authoritative source updated its published value"
            : "Higher source authority update",
        reviewer,
      },
    };
  }

  // Case D: Equal authoritative sources contradict with no supersession -> mark CONFLICTING.
  return {
    accepted: false,
    nextField: {
      ...existing,
      verificationStatus: "CONFLICTING",
      conflictStatus: true,
      checkedAt: observedAt,
    },
    conflict: {
      field,
      previousValue: existing.value,
      candidateValue,
      existingSource: {
        url: existing.sourceUrl || "",
        authority: existing.sourceType || sourceAuthority,
        observedAt: existing.verifiedAt || existing.checkedAt || observedAt,
      },
      candidateSource: {
        url: sourceUrl,
        authority: sourceAuthority,
        observedAt,
      },
      observedAt,
      status: "UNRESOLVED",
      reason:
        "Contradictory values from equal-authority sources. Authorized review required.",
    },
  };
}

// Append bounded verification history, skipping identical consecutive changes.
export function appendHistory(
  history: VerificationHistoryEntry[],
  entry: VerificationHistoryEntry,
  maxEntries = 100,
): VerificationHistoryEntry[] {
  const latest = history.find(
    (h) => h.eventId === entry.eventId && h.field === entry.field,
  );
  if (
    latest &&
    equivalentValues(entry.field, latest.previousValue, entry.previousValue) &&
    equivalentValues(entry.field, latest.newValue, entry.newValue)
  ) {
    return history;
  }
  return [entry, ...history].slice(0, maxEntries);
}
