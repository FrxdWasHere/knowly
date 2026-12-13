/**
 * Self-service account deletion (FOSS compliance audit, item 7).
 *
 * Calls the `delete_my_account` RPC (see
 * supabase/migrations/20261213180000_delete_my_account.sql), which
 * deletes the caller's auth user plus their profile, chat, social,
 * sync, share-link and published-deck rows. Until Fred runs that
 * migration, the RPC does not exist; that case is reported distinctly
 * (`not-enabled`) so the UI can point at the privacy contact instead
 * of pretending deletion happened.
 */
import { getSocialClient } from "./social/social-client";

export type DeleteAccountResult =
  | { ok: true }
  | { ok: false; reason: "not-enabled" | "signed-out" | "unavailable" | "failed"; message: string };

/** True when a Supabase error means the delete_my_account RPC is absent. */
export function isMissingDeleteAccountFunctionError(error: {
  code?: string;
  message?: string;
}): boolean {
  const message = (error.message ?? "").toLowerCase();
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    message.includes("delete_my_account") ||
    message.includes("could not find the function")
  );
}

export async function deleteMyAccount(): Promise<DeleteAccountResult> {
  const client = getSocialClient();
  if (!client) {
    return {
      ok: false,
      reason: "unavailable",
      message: "Account deletion needs Supabase configured for this build.",
    };
  }
  const { data } = await client.auth.getUser();
  if (!data.user) {
    return { ok: false, reason: "signed-out", message: "Sign in first, then delete the account." };
  }
  const { error } = await client.rpc("delete_my_account");
  if (!error) return { ok: true };
  if (isMissingDeleteAccountFunctionError(error)) {
    return {
      ok: false,
      reason: "not-enabled",
      message:
        "Account deletion is not enabled on the server yet. Use the contact in the Privacy Policy to request deletion.",
    };
  }
  return {
    ok: false,
    reason: "failed",
    message: error.message || "Could not delete the account. Nothing was deleted.",
  };
}
