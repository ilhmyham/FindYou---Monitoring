import { redirect } from "next/navigation";
import { getWebSession } from "@/lib/auth/guards";

export default async function HomePage() {
  const session = await getWebSession();
  if (session) {
    redirect("/dashboard");
  }
  redirect("/login");
}
