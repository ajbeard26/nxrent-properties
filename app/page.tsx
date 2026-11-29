import { redirect } from "next/navigation";

/** Properties product home → owner sign-in (or portfolio when already in-app). */
export default function HomePage() {
  redirect("/p/owner/login");
}
