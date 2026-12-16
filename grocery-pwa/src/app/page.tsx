import { redirect } from "next/navigation";
import { createClient } from "@/src/lib/supabase/server";
import { LogoutButton } from "../features/auth/components/logout-button";

export default async function HomePage() {
  const supabase = await createClient();

  const { data, error } = await supabase.auth.getClaims();

  if (error || !data?.claims?.sub) {
    redirect("/");
  }

  return (
    <main>
      <h1>Grocery PWA</h1>
      <p>Welcome, {data.claims.email}</p>

      <LogoutButton />
    </main>
  );
}