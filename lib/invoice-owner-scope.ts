/** Renter belongs to owner via direct location assignment or suite location. */
export function tenantBelongsToOwner(ownerId: string) {
  return {
    OR: [{ location: { ownerId } }, { suite: { location: { ownerId } } }],
  };
}
