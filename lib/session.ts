import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth";
import { getAuthSessionToken } from "@/lib/auth-session-token";
import {
  getSupportImpersonationClaims,
  type SupportImpersonationTargetType,
} from "@/lib/support-impersonation";

const sessionUserLiteSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  adminStaffTier: true,
  isActive: true,
  sessionVersion: true,
  ownerEmailVerifiedAt: true,
  ownerVerifyExpiresAt: true,
  googleSub: true,
  salonOwner: {
    select: {
      id: true,
      userId: true,
      email: true,
      name: true,
      salonName: true,
      selectedPlan: true,
      paymentMode: true,
      closureRequestedAt: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      onboardingCompleted: true,
      isGuidedSandbox: true,
      sandboxExpiresAt: true,
      sandboxConvertedAt: true,
    },
  },
  tenant: {
    select: {
      id: true,
      userId: true,
      name: true,
      email: true,
      status: true,
      suiteId: true,
      paymentMethod: true,
      paymentLast4: true,
      leaseAgreementRendered: true,
      location: {
        select: {
          owner: {
            select: {
              id: true,
              workspaceStanding: true,
              workspaceStandingNote: true,
            },
          },
        },
      },
      suite: {
        select: {
          location: {
            select: {
              owner: {
                select: {
                  id: true,
                  workspaceStanding: true,
                  workspaceStandingNote: true,
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

async function findSessionUserLite(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: sessionUserLiteSelect,
  });
}

async function resolveSupportTarget(actual: {
  id: string;
  role: string;
}) {
  if (actual.role !== "ADMIN") return null;
  const support = await getSupportImpersonationClaims();
  if (!support || support.actorUserId !== actual.id) return null;
  return support;
}

async function resolveEffectiveSessionIdentity(data: {
  userId: string;
  sessionVersion: number;
}): Promise<{
  userId: string;
  supportMode: boolean;
  targetType: SupportImpersonationTargetType | null;
} | null> {
  const support = await getSupportImpersonationClaims();
  if (!support) return { userId: data.userId, supportMode: false, targetType: null };

  const actual = await findSessionUserLite(data.userId);
  if (
    !actual?.isActive ||
    actual.sessionVersion !== data.sessionVersion ||
    actual.role !== "ADMIN" ||
    support.actorUserId !== actual.id
  ) {
    return null;
  }
  return {
    userId: support.targetUserId,
    supportMode: true,
    targetType: support.targetType,
  };
}

/**
 * Lightweight session check — resolves only fields needed for auth/RBAC.
 * Use this in API routes that perform their own scoped DB queries.
 * Falls back to getSessionUser() only for pages that need the full workspace.
 */
export async function getActualSessionUserLite() {
  const token = await getAuthSessionToken();
  if (!token) return null;

  const data = verifyToken(token);
  if (!data) return null;

  const user = await findSessionUserLite(data.userId);

  if (!user?.isActive) return null;
  if (user.sessionVersion !== data.sessionVersion) return null;

  return user;
}

export async function getSessionUserLite() {
  const actual = await getActualSessionUserLite();
  if (!actual) return null;

  const support = await resolveSupportTarget(actual);
  if (!support) return actual;

  const target = await findSessionUserLite(support.targetUserId);
  if (!target?.isActive || target.role === "ADMIN") return null;
  return support.targetType === "RENTER"
    ? { ...target, role: "TENANT" as const, salonOwner: null }
    : { ...target, role: "OWNER" as const, tenant: null };
}

export async function getActiveSupportImpersonation() {
  const support = await getSupportImpersonationClaims();
  if (!support) return null;
  const actual = await getActualSessionUserLite();
  if (!actual || actual.role !== "ADMIN" || support.actorUserId !== actual.id) return null;
  return support;
}

/** Session for workspace-standing / closure gates — includes inactive owners pending reactivation. */
export async function getSessionUserForWorkspaceGate() {
  const token = await getAuthSessionToken();
  if (!token) return null;

  const data = verifyToken(token);
  if (!data) return null;

  const identity = await resolveEffectiveSessionIdentity(data);
  if (!identity) return null;

  const user = await prisma.user.findUnique({
    where: { id: identity.userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      adminStaffTier: true,
      isActive: true,
      sessionVersion: true,
      ownerEmailVerifiedAt: true,
      ownerVerifyExpiresAt: true,
      googleSub: true,
  salonOwner: {
    select: {
      id: true,
      userId: true,
      email: true,
      name: true,
      salonName: true,
      selectedPlan: true,
      paymentMode: true,
      closureRequestedAt: true,
      workspaceStanding: true,
      workspaceStandingNote: true,
      onboardingCompleted: true,
      isGuidedSandbox: true,
      sandboxExpiresAt: true,
      sandboxConvertedAt: true,
    },
  },
  tenant: {
    select: {
      id: true,
      userId: true,
      name: true,
      email: true,
      status: true,
      suiteId: true,
      paymentMethod: true,
      paymentLast4: true,
      leaseAgreementRendered: true,
      location: {
        select: {
          owner: {
            select: {
              id: true,
              workspaceStanding: true,
              workspaceStandingNote: true,
              closureRequestedAt: true,
            },
          },
        },
      },
      suite: {
        select: {
          location: {
            select: {
              owner: {
                select: {
                  id: true,
                      workspaceStanding: true,
                      workspaceStandingNote: true,
                      closureRequestedAt: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!user || (identity.supportMode && user.role === "ADMIN")) return null;
  if (identity.supportMode && !user.isActive) return null;
  if (!identity.supportMode && user.sessionVersion !== data.sessionVersion) return null;

  if (identity.supportMode && identity.targetType === "RENTER") {
    return { ...user, role: "TENANT" as const, salonOwner: null };
  }
  if (identity.supportMode && identity.targetType === "OWNER") {
    return { ...user, role: "OWNER" as const, tenant: null };
  }
  return user;
}

const tenantSessionInclude = {
  location: {
    include: {
      owner: {
        select: {
          id: true,
          workspaceStanding: true,
          workspaceStandingNote: true,
        },
      },
    },
  },
  suite: {
    include: {
      location: {
        include: {
          owner: {
            select: {
              id: true,
              workspaceStanding: true,
              workspaceStandingNote: true,
            },
          },
        },
      },
    },
  },
  invoices: {
    include: {
      payments: true,
    },
    orderBy: { createdAt: "desc" as const },
  },
  payments: {
    orderBy: { createdAt: "desc" as const },
  },
  messages: {
    orderBy: { createdAt: "asc" as const },
  },
  workOrders: {
    orderBy: { createdAt: "desc" as const },
  },
  supportTickets: {
    orderBy: { createdAt: "desc" as const },
  },
};

export async function getSessionUser() {
  const token = await getAuthSessionToken();
  if (!token) return null;

  const data = verifyToken(token);
  if (!data) return null;

  const identity = await resolveEffectiveSessionIdentity(data);
  if (!identity) return null;

  const user = await prisma.user.findUnique({
    where: { id: identity.userId },
    include: {
      salonOwner: {
        include: {
          supportTickets: {
            orderBy: { createdAt: "desc" },
          },
          locations: {
            include: {
              suites: {
                include: {
                  tenants: {
                    include: {
                      invoices: {
                        include: {
                          payments: true,
                        },
                      },
                      payments: true,
                      messages: {
                        orderBy: { createdAt: "asc" },
                      },
                      workOrders: {
                        orderBy: { createdAt: "desc" },
                      },
                      supportTickets: {
                        orderBy: { createdAt: "desc" },
                      },
                      suite: {
                        include: {
                          location: true,
                        },
                      },
                    },
                  },
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
        },
      },
      tenant: {
        include: tenantSessionInclude,
      },
    },
  });

  if (!user?.isActive || (identity.supportMode && user.role === "ADMIN")) {
    return null;
  }

  if (!identity.supportMode && user.sessionVersion !== data.sessionVersion) {
    return null;
  }

  if (user.role === "TENANT" && !user.tenant) {
    const tenant = await prisma.tenant.findFirst({
      where: { userId: user.id },
      include: tenantSessionInclude,
    });
    if (tenant) {
      return { ...user, tenant };
    }
  }

  if (identity.supportMode && identity.targetType === "RENTER") {
    return { ...user, role: "TENANT" as const, salonOwner: null };
  }
  if (identity.supportMode && identity.targetType === "OWNER") {
    return { ...user, role: "OWNER" as const, tenant: null };
  }
  return user;
}
