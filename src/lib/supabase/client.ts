import "client-only";
import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/src/types/database.types";
import { supabaseConfig } from "./config";

export function createClient() {
    return createBrowserClient<Database>(
        supabaseConfig.url,
        supabaseConfig.publishableKey,
    )
}