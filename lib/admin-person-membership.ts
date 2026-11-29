type PersonMembershipFlags = {
  isSalonOwner: boolean;
  isRenter: boolean;
  isTeamMember: boolean;
};

export function formatPersonMembershipLabel(flags: PersonMembershipFlags): string {
  const parts: string[] = [];
  if (flags.isSalonOwner) parts.push("Salon owner");
  if (flags.isTeamMember) parts.push("Staff");
  if (flags.isRenter) parts.push("Renter");
  return parts.length > 0 ? parts.join(" & ") : "-";
}

type TeamMembershipRow = { ownerId: string };
type SalonOwnerRow = { id: string; userId: string | null };

export function resolvePersonMembership(
  userId: string | null | undefined,
  opts: {
    salonOwner: SalonOwnerRow | null | undefined;
    hasTenant: boolean;
    teamMemberships: TeamMembershipRow[];
  },
): PersonMembershipFlags {
  if (!userId) {
    return { isSalonOwner: false, isRenter: false, isTeamMember: false };
  }

  const isSalonOwner = Boolean(opts.salonOwner?.userId === userId);
  const isRenter = opts.hasTenant;
  const isTeamMember = opts.teamMemberships.some(
    (membership) => !(isSalonOwner && opts.salonOwner && membership.ownerId === opts.salonOwner.id),
  );

  return { isSalonOwner, isRenter, isTeamMember };
}
