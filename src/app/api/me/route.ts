import { apiRoute } from "@/server/http";
import { hasRecentReauth } from "@/server/auth/session";

export const GET = apiRoute({}, async ({ user }) => ({
  id: user!.id, email: user!.email, displayName: user!.displayName, role: user!.role, recentReauth: hasRecentReauth(user!),
}));
