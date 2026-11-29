type OwnerOnboardingResourceKind = "link" | "attachment" | "text";

export type OwnerOnboardingResource = {
  id: string;
  kind: OwnerOnboardingResourceKind;
  label: string;
  url: string;
  /** Shown under the label for `text` resources (renter instructions). */
  hint?: string;
};

export type OwnerOnboardingTask = {
  id: string;
  title: string;
  notes: string;
  resources: OwnerOnboardingResource[];
  /**
   * When set, overrides the default rule for showing the renter “Upload” shortcut on the portal checklist.
   * Default: show when the task title matches /upload/i.
   */
  renterShowsUpload?: boolean;
};

export type OwnerOnboardingSection = {
  id: string;
  title: string;
  description: string;
  tasks: OwnerOnboardingTask[];
};

function safeText(value: unknown, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function makeId(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeUrl(value: unknown) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

function sanitizeResources(value: unknown): OwnerOnboardingResource[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const rawKind =
        item && typeof item === "object" && typeof (item as { kind?: unknown }).kind === "string"
          ? String((item as { kind: string }).kind).toLowerCase()
          : "";
      const kind: OwnerOnboardingResourceKind =
        rawKind === "attachment" ? "attachment" : rawKind === "text" ? "text" : "link";
      const label = safeText(item && typeof item === "object" ? item.label : "", kind === "text" ? 200 : 80);
      const url = sanitizeUrl(item && typeof item === "object" ? item.url : "");
      const hintRaw =
        item && typeof item === "object" ? (item as { hint?: unknown }).hint : undefined;
      const hint =
        typeof hintRaw === "string" && hintRaw.trim()
          ? hintRaw.trim().slice(0, 600)
          : kind === "text" && url && !/^https?:\/\//i.test(url)
            ? url.slice(0, 600)
            : undefined;

      if (kind === "text") {
        if (!label) return null;
        return {
          id: safeText(item && typeof item === "object" ? item.id : "", 80) || makeId("text"),
          kind: "text",
          label,
          url: "",
          ...(hint ? { hint } : {}),
        } satisfies OwnerOnboardingResource;
      }

      if (!label || !url) return null;
      return {
        id: safeText(item && typeof item === "object" ? item.id : "", 80) || makeId(kind),
        kind,
        label,
        url,
      } satisfies OwnerOnboardingResource;
    })
    .filter((item): item is OwnerOnboardingResource => Boolean(item))
    .slice(0, 8);
}

function sanitizeTasks(value: unknown): OwnerOnboardingTask[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const title = safeText(item && typeof item === "object" ? item.title : "", 120);
      const notes = safeText(item && typeof item === "object" ? item.notes : "", 400);
      if (!title) return null;
      const rawUpload =
        item && typeof item === "object" ? (item as { renterShowsUpload?: unknown }).renterShowsUpload : undefined;
      const renterShowsUpload = typeof rawUpload === "boolean" ? rawUpload : undefined;
      return {
        id: safeText(item && typeof item === "object" ? item.id : "", 80) || makeId("task"),
        title,
        notes,
        resources: sanitizeResources(item && typeof item === "object" ? item.resources : []),
        ...(renterShowsUpload !== undefined ? { renterShowsUpload } : {}),
      } satisfies OwnerOnboardingTask;
    })
    .filter((item): item is OwnerOnboardingTask => Boolean(item))
    .slice(0, 20);
}

/** Renter portal checklist: show the Documents upload shortcut for this flow task. */
export function taskShowsRenterUploadButton(task: Pick<OwnerOnboardingTask, "title" | "renterShowsUpload">): boolean {
  if (typeof task.renterShowsUpload === "boolean") return task.renterShowsUpload;
  return /\bupload\b/i.test(task.title.trim());
}

export function sanitizeOwnerOnboardingFlow(value: unknown): OwnerOnboardingSection[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const title = safeText(item && typeof item === "object" ? item.title : "", 120);
      const description = safeText(item && typeof item === "object" ? item.description : "", 240);
      const tasks = sanitizeTasks(item && typeof item === "object" ? item.tasks : []);
      if (!title) return null;
      return {
        id: safeText(item && typeof item === "object" ? item.id : "", 80) || makeId("section"),
        title,
        description,
        tasks,
      } satisfies OwnerOnboardingSection;
    })
    .filter((item): item is OwnerOnboardingSection => Boolean(item))
    .slice(0, 8);
}

function createDefaultOwnerOnboardingFlow(salonName?: string | null): OwnerOnboardingSection[] {
  const workspaceName = safeText(salonName, 120) || "Your salon";
  return [
    {
      id: makeId("section"),
      title: "Setup",
      description: `Customize how ${workspaceName} introduces renters, policies, and opening steps.`,
      tasks: [
        {
          id: makeId("task"),
          title: "Welcome renters with your first-step checklist",
          notes: "Use this task for house rules, opening expectations, key handoff, or first-day reminders.",
          resources: [],
        },
        {
          id: makeId("task"),
          title: "Share forms, policies, or training references",
          notes: "Attach links or files your team wants every new renter to review before move-in.",
          resources: [],
        },
      ],
    },
  ];
}

export type OwnerOnboardingFlowPreset = "basic" | "starter" | "multi_location" | "compliance" | "minimal";

/** Replace the entire flow with a curated template (new IDs). */
export function createOwnerOnboardingFlowPreset(
  preset: OwnerOnboardingFlowPreset,
  salonName?: string | null,
): OwnerOnboardingSection[] {
  const w = safeText(salonName, 120) || "Your salon";

  if (preset === "starter") {
    return createDefaultOwnerOnboardingFlow(salonName);
  }

  if (preset === "basic" || preset === "minimal") {
    const title = preset === "basic" ? "Basics" : "Getting started";
    const description =
      preset === "basic"
        ? `A short checklist for ${w}. Add links or tasks when you are ready.`
        : `Essential first steps for new renters at ${w}.`;
    return [
      {
        id: makeId("section"),
        title,
        description,
        tasks: [
          {
            id: makeId("task"),
            title: preset === "basic" ? "Review welcome steps" : "Complete your workspace checklist",
            notes:
              preset === "basic"
                ? "Cover keys, hours, house rules, and who to ask for help."
                : "Review policies, confirm booth details, and note who to contact for keys or supplies.",
            resources: [],
          },
        ],
      },
    ];
  }

  if (preset === "multi_location") {
    return [
      {
        id: makeId("section"),
        title: "Locations & access",
        description: `Which site renters work from, parking, and how to check in at ${w}.`,
        tasks: [
          {
            id: makeId("task"),
            title: "Primary vs secondary sites",
            notes: "Clarify if renters float between addresses or stay at one location. Link to maps or directory.",
            resources: [],
          },
          {
            id: makeId("task"),
            title: "Parking, access, and building hours",
            notes: "Gate codes, visitor policy, after-hours rules, and loading zones per address.",
            resources: [],
          },
        ],
      },
      {
        id: makeId("section"),
        title: "Day-to-day operations",
        description: "Expectations once someone is on the floor.",
        tasks: [
          {
            id: makeId("task"),
            title: "Opening and closing checklist",
            notes: "Keys, lights, music, sanitation baseline, and handoff between shifts.",
            resources: [],
          },
          {
            id: makeId("task"),
            title: "Shared resources",
            notes: "Laundry, retail, booking tools, and how to request supplies or maintenance.",
            resources: [],
          },
        ],
      },
    ];
  }

  // compliance
  return [
    {
      id: makeId("section"),
      title: "Licenses & insurance",
      description: `What ${w} needs on file before someone works behind the chair.`,
      tasks: [
        {
          id: makeId("task"),
          title: "Professional license and ID",
          notes: "Collect professional licenses, renewal dates, continuing education, and state-board requirements. Use Professional license and Continuing education on the renter Documents tab.",
          resources: [],
          renterShowsUpload: true,
        },
        {
          id: makeId("task"),
          title: "Liability coverage (COI)",
          notes: "Minimum limits, named insured, additional insured language, and update cadence.",
          resources: [],
          renterShowsUpload: true,
        },
      ],
    },
    {
      id: makeId("section"),
      title: "Policies & agreements",
      description: "Lease acknowledgment, house rules, and payment expectations.",
      tasks: [
        {
          id: makeId("task"),
          title: "Sign lease and addenda",
          notes: "Point renters to your portal agreement flow or attach the packet here.",
          resources: [],
        },
        {
          id: makeId("task"),
          title: "House rules acknowledgment",
          notes: "Cleaning, guests, subletting, noise, termination triggers, and dispute path.",
          resources: [],
        },
      ],
    },
  ];
}

export function countOwnerOnboardingItems(flow: OwnerOnboardingSection[]) {
  const taskCount = flow.reduce((sum, section) => sum + section.tasks.length, 0);
  const resourceCount = flow.reduce(
    (sum, section) => sum + section.tasks.reduce((inner, task) => inner + task.resources.length, 0),
    0,
  );

  return {
    sectionCount: flow.length,
    taskCount,
    resourceCount,
  };
}
