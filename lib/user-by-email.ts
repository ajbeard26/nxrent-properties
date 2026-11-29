import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { googleEmailLookupVariants } from "@/lib/google-consumer-email";

type UserLookupArgs = {
  select?: Prisma.UserSelect;
  include?: Prisma.UserInclude;
};

/** Resolve a user row when the owner typed a Gmail alias or googlemail.com variant. */
export async function findUserByEmailVariants<T extends UserLookupArgs>(
  email: string,
  args: T,
): Promise<Prisma.UserGetPayload<T> | null> {
  const variants = googleEmailLookupVariants(email);
  for (const variant of variants) {
    const user = await prisma.user.findUnique({
      where: { email: variant },
      ...args,
    });
    if (user) return user as Prisma.UserGetPayload<T>;
  }
  return null;
}
